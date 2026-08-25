-- ============================================================
-- CTPM — 0005 Views & Stats Functions (قواعد قسم 10 في وثيقة المتطلبات)
-- قاعدة النسب: completed → completion_date | not_completed/excused → finalized_at
-- Late مشتقة: completed ∧ deadline موجود ∧ completion_date > deadline::date
-- ============================================================

-- ---------- العضويات النشطة ----------
create or replace view public.v_active_memberships as
  select member_id, group_id, added_at
  from public.member_groups
  where removed_at is null;

-- ---------- السجلات المتأخرة الآن (قائمة Overdue اليومية) ----------
create or replace view public.v_overdue_assignments as
  select a.id as assignment_id,
         a.task_id,
         t.title,
         t.deadline,
         a.member_id,
         m.display_name,
         a.status,
         (now() - t.deadline) as overdue_by
  from public.task_assignments a
  join public.tasks   t on t.id = a.task_id and t.status = 'active'
  join public.members m on m.id = a.member_id
  where a.status = 'pending'
    and t.deadline is not null
    and t.deadline < now();

-- ============================================================
-- member_stats(from, to): كل مؤشرات العضو داخل نافذة زمنية
-- - completion_rate = completed / (completed + not_completed)  [مستبعد Excused وPending — D-05]
-- - on_time_rate  = on_time / completed
-- - open_pending = مهام مفتوحة الآن (خارج نافذة التقييم — عرض مستقل)
-- ============================================================
create or replace function public.member_stats(p_from timestamptz, p_to timestamptz)
returns table (
  member_id       uuid,
  display_name    text,
  total_assigned  bigint,   -- المحسوم داخل النافذة (completed + not_completed + excused)
  completed       bigint,   -- on_time + late
  on_time         bigint,
  late            bigint,
  not_completed   bigint,
  excused         bigint,
  open_pending    bigint,
  total_points    bigint,
  completion_rate numeric,
  on_time_rate    numeric
)
language sql stable security definer set search_path = public as $$
  with fin as (
    select a.member_id, a.status, a.points_earned, a.completion_date,
           case when a.status = 'completed'
                 and (t.deadline is null or a.completion_date <= t.deadline::date)
                then 1 else 0 end as is_on_time
    from public.task_assignments a
    join public.tasks t on t.id = a.task_id
    where a.status in ('completed', 'not_completed', 'excused')
      and (
        (a.status = 'completed'
          and a.completion_date::timestamptz >= p_from
          and a.completion_date::timestamptz <  p_to)
        or
        (a.status in ('not_completed', 'excused')
          and a.finalized_at >= p_from
          and a.finalized_at <  p_to)
      )
  ),
  agg as (
    select member_id,
           count(*)                                              as total_assigned,
           count(*) filter (where status = 'completed')          as completed,
           count(*) filter (where status = 'completed' and is_on_time = 1) as on_time,
           count(*) filter (where status = 'completed' and is_on_time = 0) as late,
           count(*) filter (where status = 'not_completed')      as not_completed,
           count(*) filter (where status = 'excused')            as excused,
           coalesce(sum(points_earned), 0)                       as total_points
    from fin
    group by member_id
  )
  select m.id, m.display_name,
         agg.total_assigned, agg.completed, agg.on_time, agg.late,
         agg.not_completed, agg.excused,
         (select count(*) from public.task_assignments pa
           where pa.member_id = m.id and pa.status = 'pending') as open_pending,
         agg.total_points,
         round(agg.completed::numeric  / nullif(agg.completed + agg.not_completed, 0), 4),
         round(agg.on_time::numeric    / nullif(agg.completed, 0), 4)
  from agg
  join public.members m on m.id = agg.member_id;
$$;

-- ============================================================
-- group_stats(from, to): أداء المجموعات من assigned_group_ids المجمّدة
-- + متوسط نقاط العضو النشط + المهام المفتوحة الآن
-- ============================================================
create or replace function public.group_stats(p_from timestamptz, p_to timestamptz)
returns table (
  group_id                uuid,
  group_name              text,
  finalized_in_window     bigint,
  completed               bigint,
  on_time                 bigint,
  late                    bigint,
  not_completed           bigint,
  excused                 bigint,
  total_points            bigint,
  group_completion_rate   numeric,   -- completed / (completed + not_completed)
  active_members          bigint,
  avg_points_per_member   numeric,
  open_tasks              bigint     -- مهام active مرتبطة بالمجموعة الآن
)
language sql stable security definer set search_path = public as $$
  with fin as (
    select g.g as group_id, a.status, a.points_earned,
           case when a.status = 'completed'
                 and (t.deadline is null or a.completion_date <= t.deadline::date)
                then 1 else 0 end as is_on_time
    from public.task_assignments a
    join public.tasks t on t.id = a.task_id
    cross join lateral unnest(a.assigned_group_ids) as g(g)
    where a.status in ('completed', 'not_completed', 'excused')
      and (
        (a.status = 'completed'
          and a.completion_date::timestamptz >= p_from
          and a.completion_date::timestamptz <  p_to)
        or
        (a.status in ('not_completed', 'excused')
          and a.finalized_at >= p_from
          and a.finalized_at <  p_to)
      )
  ),
  agg as (
    select group_id,
           count(*)                                              as finalized_in_window,
           count(*) filter (where status = 'completed')          as completed,
           count(*) filter (where status = 'completed' and is_on_time = 1) as on_time,
           count(*) filter (where status = 'completed' and is_on_time = 0) as late,
           count(*) filter (where status = 'not_completed')      as not_completed,
           count(*) filter (where status = 'excused')            as excused,
           coalesce(sum(points_earned), 0)                       as total_points
    from fin group by group_id
  ),
  members_count as (
    select group_id, count(*) as n
    from public.v_active_memberships vam
    join public.members m on m.id = vam.member_id and m.status = 'active'
    join public.groups  gr on gr.id = vam.group_id and gr.status = 'active'
    group by group_id
  ),
  open_tasks as (
    select tg.group_id, count(distinct tg.task_id) as n
    from public.task_groups tg
    join public.tasks t on t.id = tg.task_id and t.status = 'active'
    group by tg.group_id
  )
  select gr.id, gr.name,
         coalesce(agg.finalized_in_window, 0), coalesce(agg.completed, 0),
         coalesce(agg.on_time, 0), coalesce(agg.late, 0),
         coalesce(agg.not_completed, 0), coalesce(agg.excused, 0),
         coalesce(agg.total_points, 0),
         round(coalesce(agg.completed, 0)::numeric
               / nullif(coalesce(agg.completed, 0) + coalesce(agg.not_completed, 0), 0), 4),
         coalesce(members_count.n, 0),
         round(coalesce(agg.total_points, 0)::numeric / nullif(coalesce(members_count.n, 0), 0), 2),
         coalesce(open_tasks.n, 0)
  from public.groups gr
  left join agg          on agg.group_id = gr.id
  left join members_count on members_count.group_id = gr.id
  left join open_tasks   on open_tasks.group_id = gr.id
  where gr.status = 'active';
$$;

-- ============================================================
-- top_contributors(from, to, limit): الترتيب المعتمد (§10.4)
-- points DESC → completed DESC → on_time_rate DESC → name ASC
-- ============================================================
create or replace function public.top_contributors(
  p_from timestamptz,
  p_to   timestamptz,
  p_limit integer default 10
)
returns setof record
language sql stable security definer set search_path = public as $$
  select * from public.member_stats(p_from, p_to)
  order by total_points desc nulls last,
           completed desc nulls last,
           on_time_rate desc nulls last,
           display_name asc
  limit least(greatest(coalesce(p_limit, 10), 1), 100);
$$;

-- ملاحظة: استدعاء top_contributors يتطلب قائمة الأعمدة:
-- select * from top_contributors(...) as (member_id uuid, display_name text, ...)
-- لتجنب ذلك في الـ SPA نستدعي member_stats مباشرة مع الترتيب في العميل،
-- أو نستخدم هذا الـ helper الأبسط:
create or replace function public.top_contributors_simple(
  p_from timestamptz,
  p_to   timestamptz,
  p_limit integer default 10
)
returns table (
  member_id uuid, display_name text, total_assigned bigint, completed bigint,
  on_time bigint, late bigint, not_completed bigint, excused bigint,
  open_pending bigint, total_points bigint, completion_rate numeric, on_time_rate numeric
)
language sql stable security definer set search_path = public as $$
  select * from public.member_stats(p_from, p_to)
  order by total_points desc nulls last,
           completed desc nulls last,
           on_time_rate desc nulls last,
           display_name asc
  limit least(greatest(coalesce(p_limit, 10), 1), 100);
$$;
