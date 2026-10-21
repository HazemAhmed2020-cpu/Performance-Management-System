-- ============================================================
-- CTPM — Neon PostgreSQL Schema (بدون اعتماديات Supabase)
-- الأمان مطبق في طبقة الـ API (JWT) وليس RLS
-- ============================================================
create extension if not exists pgcrypto;

-- ---------- app_users (المشرفون — الدخول عبر API بـ bcrypt) ----------
create table public.app_users (
  id            uuid primary key default gen_random_uuid(),
  email         text not null unique,
  full_name     text not null,
  role          text not null default 'supervisor' check (role in ('admin','supervisor')),
  is_active     boolean not null default true,
  password_hash text not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- ---------- groups ----------
create table public.groups (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  description     text,
  channel_type    text not null default 'whatsapp',
  channel_config  jsonb not null default '{}'::jsonb,
  wa_target_id    text,
  status          text not null default 'active' check (status in ('active','archived')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  archived_at     timestamptz
);
create unique index groups_active_name_uidx on public.groups (lower(name)) where status='active';

-- ---------- members ----------
create table public.members (
  id              uuid primary key default gen_random_uuid(),
  display_name    text not null,
  status          text not null default 'active' check (status in ('active','inactive','archived')),
  join_date       date,
  phone           text,
  -- مفتاح منع التكرار غير المقصود (دابل-كليك/retry) — راجع migration 0008
  idempotency_key text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  archived_at     timestamptz
);
-- أول طلب إضافة بس اللي بيتسجّل؛ أي إعادة بنفس المفتاح بترجع نفس العضو
create unique index if not exists members_idem_uidx
  on public.members (idempotency_key) where idempotency_key is not null;
-- نفس رقم الهاتف ماينفعش لعضوين (شخص = رقم) — راجع migration 0009
create unique index if not exists members_phone_uidx
  on public.members (phone) where phone is not null and phone <> '';

-- ---------- member_groups ----------
create table public.member_groups (
  member_id   uuid not null references public.members(id),
  group_id    uuid not null references public.groups(id),
  added_at    timestamptz not null default now(),
  added_by    uuid references public.app_users(id),
  removed_at  timestamptz,
  removed_by  uuid references public.app_users(id),
  primary key (member_id, group_id)
);

-- ---------- tasks ----------
create table public.tasks (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (char_length(title) between 1 and 200),
  description  text,
  deadline     timestamptz,
  points       integer not null check (points between 1 and 100),
  status       text not null default 'active' check (status in ('active','completed','cancelled')),
  created_by   uuid not null references public.app_users(id),
  sent_at      timestamptz not null default now(),
  closed_at    timestamptz,
  closed_by    uuid references public.app_users(id),
  updated_at   timestamptz not null default now()
);
create index tasks_status_sent_idx on public.tasks (status, sent_at desc);

-- ---------- task_groups ----------
create table public.task_groups (
  task_id     uuid not null references public.tasks(id),
  group_id    uuid not null references public.groups(id),
  assigned_at timestamptz not null default now(),
  primary key (task_id, group_id)
);

-- ---------- task_assignments ----------
create table public.task_assignments (
  id                 uuid primary key default gen_random_uuid(),
  task_id            uuid not null references public.tasks(id),
  member_id          uuid not null references public.members(id),
  status             text not null default 'pending'
                       check (status in ('pending','completed','not_completed','excused','cancelled')),
  points_snapshot    integer not null check (points_snapshot >= 1),
  points_earned      integer not null default 0 check (points_earned >= -points_snapshot),
  assigned_group_ids uuid[] not null default '{}'::uuid[],
  completion_date    date,
  finalized_at       timestamptz,
  notes              text,
  updated_by         uuid references public.app_users(id),
  updated_at         timestamptz not null default now(),
  created_at         timestamptz not null default now(),
  constraint task_assignments_task_member_uidx unique (task_id, member_id),
  constraint task_assignments_completion_rule check (
    (status='completed' and completion_date is not null) or
    (status<>'completed' and completion_date is null)
  )
);
create index ta_member_status_idx on public.task_assignments (member_id, status);

-- ---------- bonus_adjustments (البونص والخصم اليدوي) ----------
create table public.bonus_adjustments (
  id         uuid primary key default gen_random_uuid(),
  member_id  uuid not null references public.members(id),
  delta      integer not null check (delta <> 0),
  reason     text,
  by_user    uuid not null references public.app_users(id),
  at         timestamptz not null default now()
);
create index bonus_adj_member_idx on public.bonus_adjustments (member_id, at desc);

-- ---------- assignment_history ----------
create table public.assignment_history (
  id              bigint generated always as identity primary key,
  assignment_id   uuid not null references public.task_assignments(id),
  from_status     text,
  to_status       text not null,
  completion_date date,
  notes           text,
  changed_by      uuid references public.app_users(id),
  changed_at      timestamptz not null default now()
);

-- ---------- member_score_events (Bonus/Minus Ledger — Append-only) ----------
create table public.member_score_events (
  id            uuid primary key default gen_random_uuid(),
  member_id     uuid not null references public.members(id),
  task_id       uuid references public.tasks(id),
  group_id      uuid references public.groups(id),
  type          text not null check (type in ('bonus','minus')),
  points        integer not null check (points > 0),
  reason        text,
  supervisor_id uuid not null references public.app_users(id),
  created_at    timestamptz not null default now()
);
create index score_events_member_idx on public.member_score_events (member_id, created_at desc);

-- (الأحداث يدوية بالكامل من نموذج التقييم — لا Trigger تلقائي)

-- ---------- settings ----------
create table public.settings (
  key        text primary key,
  value      jsonb not null,
  updated_by uuid references public.app_users(id),
  updated_at timestamptz not null default now()
);

-- ============ Triggers ============
create or replace function public.tg_set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create trigger set_updated_at before update on public.app_users
  for each row execute function public.tg_set_updated_at();
create trigger set_updated_at before update on public.groups
  for each row execute function public.tg_set_updated_at();
create trigger set_updated_at before update on public.members
  for each row execute function public.tg_set_updated_at();
create trigger set_updated_at before update on public.tasks
  for each row execute function public.tg_set_updated_at();
create trigger set_updated_at before update on public.task_assignments
  for each row execute function public.tg_set_updated_at();

-- هوية المستخدم الحالي (تضبطها الـ API في كل طلب: set_config('app.user_id', ...))
create or replace function public.current_user_id()
returns uuid language sql stable as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

-- حارس المهام
create or replace function public.tg_tasks_guard()
returns trigger language plpgsql as $$
declare v_transition text := coalesce(current_setting('app.task_transition', true), '');
begin
  if tg_op='UPDATE' then
    if new.points <> old.points then
      raise exception 'Task points are immutable after send' using errcode='55006';
    end if;
    if new.status <> old.status then
      if old.status <> 'active' then raise exception 'Task already % — final', old.status using errcode='55006'; end if;
      if new.status='completed' and (v_transition<>'close' or new.closed_at is null or new.closed_by is null) then
        raise exception 'Use close_task()' using errcode='42501';
      end if;
      if new.status='cancelled' and v_transition<>'cancel' then
        raise exception 'Use cancel_task()' using errcode='42501';
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger tasks_guard before update on public.tasks
  for each row execute function public.tg_tasks_guard();

-- حارس السجلات + النقاط (Completed=كاملة | NotCompleted=خصم | Excused=0)
create or replace function public.tg_assignments_guard()
returns trigger language plpgsql as $$
declare v_task_status text; v_transition text := coalesce(current_setting('app.task_transition', true), '');
begin
  select status into v_task_status from public.tasks where id = new.task_id;
  if tg_op='UPDATE' then
    if new.points_snapshot <> old.points_snapshot then
      raise exception 'points_snapshot immutable' using errcode='55006';
    end if;
    if v_task_status <> 'active' and v_transition <> 'cancel' then
      raise exception 'Parent task locked (%)', v_task_status using errcode='55006';
    end if;
    if new.status='cancelled' and v_transition<>'cancel' then
      raise exception 'Use cancel_task()' using errcode='42501';
    end if;
    new.updated_by := public.current_user_id();
  else
    if new.status='cancelled' then raise exception 'cannot insert cancelled' using errcode='23514'; end if;
  end if;

  if new.status='completed' then
    new.points_earned := new.points_snapshot;
    new.finalized_at  := case when tg_op='UPDATE' then coalesce(old.finalized_at, now()) else now() end;
  elsif new.status='not_completed' then
    new.points_earned := -new.points_snapshot;
    new.finalized_at  := case when tg_op='UPDATE' then coalesce(old.finalized_at, now()) else now() end;
  elsif new.status='excused' then
    new.points_earned := 0;
    new.finalized_at  := case when tg_op='UPDATE' then coalesce(old.finalized_at, now()) else now() end;
  else
    new.points_earned := 0; new.finalized_at := null;
  end if;
  return new;
end $$;
create trigger assignments_guard before insert or update on public.task_assignments
  for each row execute function public.tg_assignments_guard();

-- سجل التغييرات
create or replace function public.tg_write_assignment_history()
returns trigger language plpgsql as $$
begin
  insert into public.assignment_history (assignment_id, from_status, to_status, completion_date, notes, changed_by)
  values (new.id, case when tg_op='INSERT' then null else old.status end, new.status, new.completion_date, new.notes, public.current_user_id());
  return new;
end $$;
create trigger write_assignment_history after insert or update of status, completion_date, notes
  on public.task_assignments for each row execute function public.tg_write_assignment_history();

-- ============ RPCs ============
create or replace function public.require_editor()
returns uuid language plpgsql stable as $$
declare v_user uuid := public.current_user_id(); v_role text;
begin
  if v_user is null then raise exception 'Not authenticated' using errcode='42501'; end if;
  select role into v_role from public.app_users where id=v_user and is_active;
  if v_role not in ('admin','supervisor') then raise exception 'Forbidden' using errcode='42501'; end if;
  return v_user;
end $$;

create or replace function public.send_task(
  p_title text, p_description text default null, p_deadline timestamptz default null,
  p_points integer default 1, p_group_ids uuid[] default null
)
returns table (task_id uuid, assignments_created bigint, groups_targeted bigint)
language plpgsql as $$
declare
  v_user uuid := public.require_editor(); v_task uuid; v_count bigint; v_gcount bigint;
begin
  if coalesce(btrim(p_title),'')='' then raise exception 'Title is required' using errcode='23514'; end if;
  if p_points is null or p_points not between 1 and 100 then raise exception 'Points 1..100' using errcode='23514'; end if;
  if p_group_ids is null or cardinality(p_group_ids)=0 then raise exception 'At least one group' using errcode='23514'; end if;
  select count(*) into v_gcount from (select distinct unnest(p_group_ids) g) s
    join public.groups gr on gr.id=s.g and gr.status='active';
  if v_gcount <> (select count(distinct x) from unnest(p_group_ids) x) then
    raise exception 'Invalid/archived group in list' using errcode='23514';
  end if;

  insert into public.tasks (title, description, deadline, points, status, created_by)
    values (btrim(p_title), p_description, p_deadline, p_points, 'active', v_user)
    returning id into v_task;
  insert into public.task_groups (task_id, group_id)
    select v_task, s.g from (select distinct unnest(p_group_ids) g) s on conflict do nothing;

  with eligible as (
    select distinct mg.member_id from public.member_groups mg
    join (select distinct unnest(p_group_ids) g) s on s.g=mg.group_id
    where mg.removed_at is null and exists (select 1 from public.members m where m.id=mg.member_id and m.status='active')
  ), snap as (
    select e.member_id, coalesce(array_agg(distinct mg2.group_id),'{}'::uuid[]) gids
    from eligible e join public.member_groups mg2 on mg2.member_id=e.member_id and mg2.removed_at is null and mg2.group_id=any(p_group_ids)
    group by e.member_id
  )
  insert into public.task_assignments (task_id, member_id, points_snapshot, assigned_group_ids, updated_by)
  select v_task, snap.member_id, p_points, snap.gids, v_user from snap
  on conflict on constraint task_assignments_task_member_uidx do nothing;
  get diagnostics v_count = row_count;
  return query select v_task, v_count, v_gcount;
end $$;

create or replace function public.cancel_task(p_task_id uuid)
returns integer language plpgsql as $$
declare v_user uuid := public.require_editor(); v_rows integer;
begin
  perform set_config('app.task_transition','cancel',true);
  update public.tasks set status='cancelled', updated_at=now() where id=p_task_id and status='active';
  if not found then raise exception 'Task not active' using errcode='55006'; end if;
  update public.task_assignments set status='cancelled', updated_by=v_user, updated_at=now()
   where task_id=p_task_id and status='pending';
  get diagnostics v_rows = row_count;
  return v_rows;
end $$;

create or replace function public.close_task(p_task_id uuid)
returns void language plpgsql as $$
declare v_user uuid := public.require_editor();
begin
  perform set_config('app.task_transition','close',true);
  update public.tasks set status='completed', closed_at=now(), closed_by=v_user, updated_at=now()
   where id=p_task_id and status='active';
  if not found then raise exception 'Task not active' using errcode='55006'; end if;
end $$;

-- ============ Stats ============
create or replace function public.member_stats(p_from timestamptz, p_to timestamptz)
returns table (member_id uuid, display_name text, total_assigned bigint, completed bigint,
  on_time bigint, late bigint, not_completed bigint, excused bigint, pending bigint,
  total_points bigint, bonus_adjusted bigint, completion_rate numeric, on_time_rate numeric)
language sql stable as $$
  with fin as (
    select a.member_id, a.status, a.points_earned, a.completion_date,
           case when a.status='completed' and (t.deadline is null or a.completion_date <= t.deadline::date) then 1 else 0 end is_on_time
    from public.task_assignments a join public.tasks t on t.id=a.task_id
    where a.status in ('completed','not_completed','excused')
      and ((a.status='completed' and a.completion_date::timestamptz >= p_from and a.completion_date::timestamptz < p_to)
        or (a.status in ('not_completed','excused') and a.finalized_at >= p_from and a.finalized_at < p_to))
  ), agg as (
    select member_id, count(*) total_assigned,
      count(*) filter (where status='completed') completed,
      count(*) filter (where status='completed' and is_on_time=1) on_time,
      count(*) filter (where status='completed' and is_on_time=0) late,
      count(*) filter (where status='not_completed') not_completed,
      count(*) filter (where status='excused') excused,
      coalesce(sum(points_earned),0) total_points
    from fin group by member_id
  )
  select m.id, m.display_name, agg.total_assigned, agg.completed, agg.on_time, agg.late,
         agg.not_completed, agg.excused,
         (select count(*) from public.task_assignments pa where pa.member_id=m.id and pa.status='pending'),
         agg.total_points,
         (select coalesce(sum(b.delta),0) from public.bonus_adjustments b where b.member_id=m.id),
         round(agg.completed::numeric/nullif(agg.completed+agg.not_completed,0),4),
         round(agg.on_time::numeric/nullif(agg.completed,0),4)
  from agg join public.members m on m.id=agg.member_id;
$$;

-- ============ Seed ============
insert into public.settings (key, value) values
  ('week_start_day','"sat"'::jsonb), ('default_points_presets','[1,3,5]'::jsonb)
on conflict (key) do nothing;

-- المجموعات الثمانية للـ Media Committee | 2026–27
-- wa_target_id يُملأ من بوابة واتساب (اكتشاف تلقائي بالاسم أو POST /bind)
insert into public.groups (name, description) values
  ('Media Team — General','القناة العامة لفريق الميديا — إعلانات وتنسيق عام'),
  ('Design Team','فريق التصميم الجرافيكي والهوية البصرية'),
  ('Photography','فريق التصوير والتغطية الفوتوغرافية'),
  ('Media Management','إدارة منصات التواصل والنشر والتقويم'),
  ('Video & Motion','فريق المونتاج والموشن جرافيك'),
  ('On-Camera Team','فريق الظهور أمام الكاميرا والتقديم'),
  ('Creative & Ideas','فريق الأفكار الإبداعية وتطوير المحتوى'),
  ('Content Team','فريق صناعة المحتوى والكتابة')
on conflict do nothing;

-- 🔒 حساب الأدمن — **لا تُكتب كلمة السر في ملف داخل Git**
-- كانت مكتوبة هنا plaintext واتسحبت. أنشئ الحساب من الـ API أو نفّذ يدويًا
-- من SQL Editor بكلمة سر تولّدها وقتها (راجل الإرشادات في db/README.md):
--
--   insert into public.app_users (email, full_name, role, password_hash)
--   values ('admin@example.com','اسم الأدمن','admin', crypt('<كلمة سر قوية جديدة>', gen_salt('bf')))
--   on conflict (email) do nothing;
--
-- ⚠️ كلمة السر القديمة اعتُبرت مكشوفة — غيّرها فورًا، وامسحها من git history
--    لو الريبو اتشارك مع حد (git filter-repo أو BFG).
