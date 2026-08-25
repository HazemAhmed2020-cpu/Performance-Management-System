-- ============================================================
-- CTPM — 0004 RPCs (Security Definer + فحص الدور داخلياً)
-- send_task / cancel_task / close_task / add_task_member
-- ============================================================

-- فحص الصلاحية الموحد
create or replace function public.require_editor()
returns uuid
language plpgsql stable security definer set search_path = public, auth as $$
declare
  v_user uuid := auth.uid();
  v_role text;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  select role into v_role from public.app_users
    where id = v_user and is_active;
  if v_role not in ('admin', 'supervisor') then
    raise exception 'Forbidden — active admin/supervisor required' using errcode = '42501';
  end if;
  return v_user;
end $$;

-- ============================================================
-- send_task(): إنشاء + ربط + تخصيص ذرّي واحد (Flow B)
-- التفريد عبر UNIQUE(task_id, member_id) + ON CONFLICT DO NOTHING
-- ============================================================
create or replace function public.send_task(
  p_title        text,
  p_description  text default null,
  p_deadline     timestamptz default null,
  p_points       integer default 1,
  p_group_ids    uuid[] default null
)
returns table (task_id uuid, assignments_created bigint, groups_targeted bigint)
language plpgsql security definer set search_path = public, auth as $$
declare
  v_user   uuid  := public.require_editor();
  v_task   uuid;
  v_count  bigint;
  v_gcount bigint;
begin
  if coalesce(btrim(p_title), '') = '' then
    raise exception 'Title is required' using errcode = '23514';
  end if;
  if p_points is null or p_points not between 1 and 100 then
    raise exception 'Points must be between 1 and 100' using errcode = '23514';
  end if;
  if p_group_ids is null or cardinality(p_group_ids) = 0 then
    raise exception 'At least one target group is required' using errcode = '23514';
  end if;

  select count(*) into v_gcount
    from (select distinct unnest(p_group_ids) as g) s
    join public.groups gr on gr.id = s.g and gr.status = 'active';
  if v_gcount <> (select count(distinct x) from unnest(p_group_ids) as x) then
    raise exception 'One or more groups do not exist or are archived' using errcode = '23514';
  end if;

  insert into public.tasks (title, description, deadline, points, status, created_by)
    values (btrim(p_title), p_description, p_deadline, p_points, 'active', v_user)
    returning id into v_task;

  insert into public.task_groups (task_id, group_id)
    select v_task, s.g from (select distinct unnest(p_group_ids) as g) s
    on conflict do nothing;

  -- الأعضاء النشطون فقط، بلا تكرار، مع Snapshot للمجموعات المستهدفة المتقاطعة
  with eligible as (
    select distinct mg.member_id
    from public.member_groups mg
    join (select distinct unnest(p_group_ids) as g) s on s.g = mg.group_id
    where mg.removed_at is null
      and exists (select 1 from public.members m
                  where m.id = mg.member_id and m.status = 'active')
  ),
  snap as (
    select e.member_id,
           coalesce(array_agg(distinct mg2.group_id), '{}'::uuid[]) as gids
    from eligible e
    join public.member_groups mg2
      on mg2.member_id = e.member_id and mg2.removed_at is null
     and mg2.group_id = any (p_group_ids)
    group by e.member_id
  )
  insert into public.task_assignments (task_id, member_id, points_snapshot, assigned_group_ids, updated_by)
  select v_task, snap.member_id, p_points, snap.gids, v_user from snap
  on conflict on constraint task_assignments_task_member_uidx do nothing;

  get diagnostics v_count = row_count;

  return query select v_task, v_count, v_gcount;
end $$;

-- ============================================================
-- cancel_task(): إلغاء ذرّي — pending → cancelled، والمحسوم يحتفظ بنقاطه
-- ============================================================
create or replace function public.cancel_task(p_task_id uuid)
returns integer
language plpgsql security definer set search_path = public, auth as $$
declare
  v_user uuid := public.require_editor();
  v_rows integer;
begin
  perform set_config('app.task_transition', 'cancel', true);  -- محلي للمعاملة

  update public.tasks
     set status = 'cancelled', updated_at = now()
   where id = p_task_id and status = 'active';
  if not found then
    raise exception 'Task not found or not active' using errcode = '55006';
  end if;

  update public.task_assignments
     set status = 'cancelled', updated_by = v_user, updated_at = now()
   where task_id = p_task_id and status = 'pending';
  get diagnostics v_rows = row_count;

  return v_rows;  -- عدد السجلات التي أُلغيت
end $$;

-- ============================================================
-- close_task(): إغلاق يدوي — يجمد التحديثات (BR-17)
-- ============================================================
create or replace function public.close_task(p_task_id uuid)
returns void
language plpgsql security definer set search_path = public, auth as $$
declare
  v_user uuid := public.require_editor();
begin
  perform set_config('app.task_transition', 'close', true);

  update public.tasks
     set status = 'completed', closed_at = now(), closed_by = v_user, updated_at = now()
   where id = p_task_id and status = 'active';
  if not found then
    raise exception 'Task not found or not active' using errcode = '55006';
  end if;
end $$;

-- ============================================================
-- add_task_member(): إضافة عضو يدوياً لمهمة قائمة (§6 — سياسة تغيّر العضوية)
-- ============================================================
create or replace function public.add_task_member(p_task_id uuid, p_member_id uuid)
returns boolean
language plpgsql security definer set search_path = public, auth as $$
declare
  v_user uuid := public.require_editor();
  v_points integer;
  v_gids uuid[];
begin
  select points into v_points from public.tasks
    where id = p_task_id and status = 'active';
  if v_points is null then
    raise exception 'Task not found or not active' using errcode = '55006';
  end if;
  if not exists (select 1 from public.members where id = p_member_id and status = 'active') then
    raise exception 'Member not found or not active' using errcode = '55006';
  end if;

  select coalesce(array_agg(tg.group_id), '{}'::uuid[]) into v_gids
    from public.task_groups tg
    where tg.task_id = p_task_id
      and exists (select 1 from public.member_groups mg
                  where mg.group_id = tg.group_id and mg.member_id = p_member_id
                    and mg.removed_at is null);

  insert into public.task_assignments (task_id, member_id, points_snapshot, assigned_group_ids, updated_by)
  values (p_task_id, p_member_id, v_points, v_gids, v_user)
  on conflict on constraint task_assignments_task_member_uidx do nothing;

  return found;  -- true إذا أُدرج فعلاً، false إذا كان موجوداً
end $$;
