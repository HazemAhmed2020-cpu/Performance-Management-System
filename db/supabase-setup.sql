-- ============================================================
-- CTPM — Supabase Setup (شغّله مرة واحدة)
-- Supabase Dashboard → SQL Editor → New query → الصق الملف كله → Run
-- ============================================================

-- ============================================================
-- CTPM — 0001 Core Schema
-- Community Task & Performance Management System (MVP)
-- Requires: PostgreSQL 14+ (Supabase). pgcrypto for gen_random_uuid fallback.
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- app_users (المشرفون فقط — مرتبطون بـ Supabase Auth) ----------
create table public.app_users (
  id          uuid primary key references auth.users (id) on delete restrict,
  email       text not null unique,
  full_name   text not null,
  role        text not null default 'supervisor' check (role in ('admin', 'supervisor')),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index app_users_role_idx on public.app_users (role);

-- ---------- groups ----------
create table public.groups (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  description     text,
  channel_type    text not null default 'whatsapp'
                    check (channel_type in ('whatsapp', 'telegram', 'discord', 'email', 'none')),
  channel_config  jsonb not null default '{}'::jsonb,
  status          text not null default 'active' check (status in ('active', 'archived')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  archived_at     timestamptz
);
-- لا تكرار في أسماء المجموعات النشطة (case-insensitive)
create unique index groups_active_name_uidx on public.groups (lower(name)) where status = 'active';
create index groups_status_idx on public.groups (status);

-- ---------- members (صفوف بيانات — بلا حسابات دخول) ----------
create table public.members (
  id            uuid primary key default gen_random_uuid(),
  display_name  text not null,
  status        text not null default 'active' check (status in ('active', 'inactive', 'archived')),
  join_date     date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  archived_at   timestamptz
);
create index members_status_idx on public.members (status);

-- ---------- member_groups (العضويات — many-to-many) ----------
create table public.member_groups (
  member_id   uuid not null references public.members (id) on delete restrict,
  group_id    uuid not null references public.groups (id) on delete restrict,
  added_at    timestamptz not null default now(),
  added_by    uuid references public.app_users (id) on delete restrict,
  removed_at  timestamptz,
  removed_by  uuid references public.app_users (id) on delete restrict,
  primary key (member_id, group_id)
);
create index member_groups_group_active_idx on public.member_groups (group_id) where removed_at is null;

-- ---------- tasks ----------
create table public.tasks (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (char_length(title) between 1 and 200),
  description  text,
  deadline     timestamptz,
  points       integer not null check (points between 1 and 100),
  status       text not null default 'active' check (status in ('active', 'completed', 'cancelled')),
  created_by   uuid not null references public.app_users (id) on delete restrict,
  sent_at      timestamptz not null default now(),
  closed_at    timestamptz,
  closed_by    uuid references public.app_users (id) on delete restrict,
  updated_at   timestamptz not null default now()
);
create index tasks_status_sent_idx on public.tasks (status, sent_at desc);
create index tasks_overdue_idx on public.tasks (deadline) where status = 'active' and deadline is not null;
create index tasks_created_by_idx on public.tasks (created_by);

-- ---------- task_groups (ربط المهام بالمجموعات المختارة) ----------
create table public.task_groups (
  task_id     uuid not null references public.tasks (id) on delete restrict,
  group_id    uuid not null references public.groups (id) on delete restrict,
  assigned_at timestamptz not null default now(),
  primary key (task_id, group_id)
);
create index task_groups_group_idx on public.task_groups (group_id);

-- ---------- task_assignments ★ جدول قلب النظام ----------
create table public.task_assignments (
  id                  uuid primary key default gen_random_uuid(),
  task_id             uuid not null references public.tasks (id) on delete restrict,
  member_id           uuid not null references public.members (id) on delete restrict,
  status              text not null default 'pending'
                        check (status in ('pending', 'completed', 'not_completed', 'excused', 'cancelled')),
  points_snapshot     integer not null check (points_snapshot >= 1),
  points_earned       integer not null default 0 check (points_earned >= -points_snapshot),  -- يسمح بخصم Not Completed
  assigned_group_ids  uuid[] not null default '{}'::uuid[],
  completion_date     date,
  finalized_at        timestamptz,
  notes               text,
  updated_by          uuid references public.app_users (id) on delete restrict,
  updated_at          timestamptz not null default now(),
  created_at          timestamptz not null default now(),
  -- ★ التفريد الجذري: سجل واحد فقط لكل (مهمة، عضو) مهما تعددت المجموعات
  constraint task_assignments_task_member_uidx unique (task_id, member_id),
  -- completed يتطلب completion_date، وغيره يمنعه (سلامة على مستوى القاعدة)
  constraint task_assignments_completion_rule check (
    (status = 'completed' and completion_date is not null)
    or (status <> 'completed' and completion_date is null)
  )
);
create index ta_member_status_idx on public.task_assignments (member_id, status);
create index ta_task_idx on public.task_assignments (task_id);
create index ta_finalized_at_idx on public.task_assignments (finalized_at);
create index ta_completion_date_idx on public.task_assignments (completion_date);
create index ta_assigned_groups_gin_idx on public.task_assignments using gin (assigned_group_ids);
create index ta_overdue_idx on public.task_assignments (task_id) where status = 'pending';

-- ---------- notification_logs (تُكتب من Edge Function فقط عبر service_role) ----------
create table public.notification_logs (
  id                uuid primary key default gen_random_uuid(),
  task_id           uuid not null references public.tasks (id) on delete restrict,
  event             text not null default 'task.sent',
  attempt           integer not null default 1 check (attempt >= 1),
  status            text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  payload           jsonb not null,
  response_summary  text,
  error             text,
  created_by        uuid not null references public.app_users (id) on delete restrict,
  created_at        timestamptz not null default now(),
  sent_at           timestamptz,
  -- ★ Idempotency: محاولة واحدة لكل (مهمة، حدث، رقم)
  constraint notification_logs_idem_uidx unique (task_id, event, attempt)
);
create index notification_logs_task_idx on public.notification_logs (task_id);
create index notification_logs_retry_idx on public.notification_logs (status)
  where status in ('pending', 'failed');

-- ---------- settings (سلوكية فقط — الأسرار في Environment Variables) ----------
create table public.settings (
  key         text primary key,
  value       jsonb not null,
  updated_by  uuid references public.app_users (id) on delete restrict,
  updated_at  timestamptz not null default now()
);

-- ---------- assignment_history (O-03 — معتمد بالتفعيل) ----------
-- يُكتب حصراً عبر Trigger (security definer) — لا يُعدَّل من أي دور
create table public.assignment_history (
  id              bigint generated always as identity primary key,
  assignment_id   uuid not null references public.task_assignments (id) on delete restrict,
  from_status     text,
  to_status       text not null check (to_status in ('pending', 'completed', 'not_completed', 'excused', 'cancelled')),
  completion_date date,
  notes           text,
  changed_by      uuid not null references public.app_users (id) on delete restrict,
  changed_at      timestamptz not null default now()
);
create index assignment_history_assignment_idx on public.assignment_history (assignment_id, changed_at);

-- ============================================================
-- CTPM — 0002 Triggers: سلامة الحالات + النقاط + التاريخ + updated_at
-- ============================================================

-- ---------- updated_at تلقائي ----------
create or replace function public.tg_set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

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
create trigger set_updated_at before update on public.settings
  for each row execute function public.tg_set_updated_at();

-- ---------- حارس المهام: status transitions + ثبات النقاط ----------
-- الإغلاق/الإلغاء لا يحدثان إلا عبر RPCs (close_task/cancel_task) التي ترفع علم
-- app.task_transition داخل نفس المعاملة — أي محاولة مباشرة من العميل تُرفض.
create or replace function public.tg_tasks_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_transition text := coalesce(current_setting('app.task_transition', true), '');
begin
  if tg_op = 'UPDATE' then
    -- النقاط مجمدة بعد الإنشاء (Snapshot داخل السجلات — BR-08)
    if new.points <> old.points then
      raise exception 'Task points are immutable after send (assignments hold a snapshot)'
        using errcode = '55006';
    end if;
    if new.status <> old.status then
      if old.status <> 'active' then
        raise exception 'Task is already % — status is final', old.status using errcode = '55006';
      end if;
      if new.status = 'completed' and v_transition <> 'close' then
        raise exception 'Direct close is not allowed — use close_task()' using errcode = '42501';
      end if;
      if new.status = 'cancelled' and v_transition <> 'cancel' then
        raise exception 'Direct cancel is not allowed — use cancel_task()' using errcode = '42501';
      end if;
      if new.status not in ('completed', 'cancelled') then
        raise exception 'Invalid task status transition' using errcode = '23514';
      end if;
      if new.status = 'completed' and (new.closed_at is null or new.closed_by is null) then
        raise exception 'Closing requires closed_at and closed_by' using errcode = '23514';
      end if;
    end if;
  end if;
  return new;
end $$;

create trigger tasks_guard before insert or update on public.tasks
  for each row execute function public.tg_tasks_guard();

-- ---------- حارس السجلات: منطق الحالة + النقاط (D-01: Late كاملة) ----------
create or replace function public.tg_assignments_guard()
returns trigger language plpgsql security definer set search_path = public, auth as $$
declare
  v_task_status text;
  v_transition  text := coalesce(current_setting('app.task_transition', true), '');
begin
  select status into v_task_status from public.tasks where id = new.task_id;
  if v_task_status is null then
    raise exception 'Task % does not exist', new.task_id using errcode = '23503';
  end if;

  if tg_op = 'UPDATE' then
    -- هوية العضو/المهمة/الـ snapshot غير قابلة للتغيير
    if new.task_id <> old.task_id or new.member_id <> old.member_id
       or new.points_snapshot <> old.points_snapshot then
      raise exception 'task_id, member_id and points_snapshot are immutable'
        using errcode = '55006';
    end if;
    -- cancelled لا تُضبط يدوياً — فقط cancel_task() (علم معاملة لا يمكن للعميل وضعه)
    if new.status = 'cancelled' and v_transition <> 'cancel' then
      raise exception 'Direct set to cancelled is not allowed — use cancel_task()'
        using errcode = '42501';
    end if;
    -- خارج مسار cancel_task: سجلات المهمة غير النشطة مقفلة
    if v_transition <> 'cancel' and v_task_status <> 'active' then
      raise exception 'Parent task is % — assignments are locked', v_task_status
        using errcode = '55006';
    end if;
  else -- INSERT
    if new.status = 'cancelled' then
      raise exception 'Cannot create a cancelled assignment' using errcode = '23514';
    end if;
    if v_task_status <> 'active' then
      raise exception 'Parent task is not active' using errcode = '55006';
    end if;
    new.updated_by := coalesce(new.updated_by, auth.uid());
  end if;

  -- منطق النقاط والحسم (D-01: completed = النقاط كاملة حتى لو Late)
  if new.status = 'completed' then
    new.points_earned := new.points_snapshot;
    new.finalized_at  := case when tg_op = 'UPDATE' then coalesce(old.finalized_at, now())
                              else now() end;
  elsif new.status = 'not_completed' then
    new.points_earned := -new.points_snapshot;  -- خصم نقاط المهمة (قرار المالك 2026-08-30)
  elsif new.status = 'excused' then
    new.points_earned := 0;                      -- العذر لا يُحسب فشلاً ولا خصماً
    new.finalized_at  := case when tg_op = 'UPDATE' then coalesce(old.finalized_at, now())
                              else now() end;
  else -- pending / cancelled
    new.points_earned := 0;
    new.finalized_at  := null;
  end if;

  -- من يعدّل يُسجل تلقائياً (لا يُوثق به العميل)
  if tg_op = 'UPDATE' then
    new.updated_by := auth.uid();
  end if;

  return new;
end $$;

create trigger assignments_guard before insert or update on public.task_assignments
  for each row execute function public.tg_assignments_guard();

-- ---------- كاتب سجل التغييرات (assignment_history) ----------
-- security definer: يتجاوز RLS — الكتابة من التريغر فقط، والقراءة للجميع
create or replace function public.tg_write_assignment_history()
returns trigger language plpgsql security definer set search_path = public, auth as $$
begin
  insert into public.assignment_history
    (assignment_id, from_status, to_status, completion_date, notes, changed_by)
  values
    (new.id,
     case when tg_op = 'INSERT' then null else old.status end,
     new.status,
     new.completion_date,
     new.notes,
     coalesce(new.updated_by, auth.uid()));
  return new;
end $$;

create trigger write_assignment_history after insert or update of status, completion_date, notes
  on public.task_assignments
  for each row execute function public.tg_write_assignment_history();

-- ============================================================
-- CTPM — 0003 Row Level Security
-- النموذج: authenticated يقرأ كل شيء؛ الكتابة حسب الجدول (مصفوفة §8 في M1)؛
-- لا سياسات DELETE إطلاقاً (الحذف مغلق لغوياً — AD-09).
-- ============================================================

-- هل المستخدم الحالي Admin نشط؟
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public, auth as $$
  select exists (
    select 1 from public.app_users u
    where u.id = auth.uid() and u.role = 'admin' and u.is_active
  );
$$;

alter table public.app_users         enable row level security;
alter table public.groups            enable row level security;
alter table public.members           enable row level security;
alter table public.member_groups     enable row level security;
alter table public.tasks             enable row level security;
alter table public.task_groups       enable row level security;
alter table public.task_assignments  enable row level security;
alter table public.notification_logs enable row level security;
alter table public.settings          enable row level security;
alter table public.assignment_history enable row level security;

-- ============ app_users: قراءة للجميع، كتابة للـ Admin فقط ============
create policy app_users_select on public.app_users
  for select to authenticated using (true);
create policy app_users_insert on public.app_users
  for insert to authenticated with check (public.is_admin());
create policy app_users_update on public.app_users
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- ============ groups: قراءة وإضافة (إنشاء مجموعة) للجميع — التعديل/الأرشفة Admin فقط ============
create policy groups_select on public.groups
  for select to authenticated using (true);
-- الإضافة متاحة للأدمن والمشرف (تحديث قرار D-03 بتاريخ 2026-08-26)
create policy groups_insert on public.groups
  for insert to authenticated with check (true);
create policy groups_update on public.groups
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- ============ members / member_groups: إدارة كاملة للمشرفين ============
create policy members_select on public.members
  for select to authenticated using (true);
create policy members_insert on public.members
  for insert to authenticated with check (true);
create policy members_update on public.members
  for update to authenticated using (true) with check (true);

create policy member_groups_select on public.member_groups
  for select to authenticated using (true);
create policy member_groups_insert on public.member_groups
  for insert to authenticated with check (true);
create policy member_groups_update on public.member_groups
  for update to authenticated using (true) with check (true);

-- ============ tasks: قراءة وتحديث للجميع — الإنشاء عبر send_task() فقط ============
create policy tasks_select on public.tasks
  for select to authenticated using (true);
-- لا tasks_insert: الإنشاء عبر RPC (security definer يتحقق من الدور)
create policy tasks_update on public.tasks
  for update to authenticated using (true) with check (true);

-- ============ task_groups: قراءة فقط — الربط عبر send_task() ============
create policy task_groups_select on public.task_groups
  for select to authenticated using (true);

-- ============ task_assignments: تحديث الحالات مباشرة من الـ SPA — الإدراج عبر RPC ============
create policy task_assignments_select on public.task_assignments
  for select to authenticated using (true);
create policy task_assignments_update on public.task_assignments
  for update to authenticated using (true) with check (true);

-- ============ notification_logs: قراءة فقط — الكتابة من Edge Function (service_role) ============
create policy notification_logs_select on public.notification_logs
  for select to authenticated using (true);

-- ============ settings: قراءة للجميع، كتابة للـ Admin ============
create policy settings_select on public.settings
  for select to authenticated using (true);
create policy settings_insert on public.settings
  for insert to authenticated with check (public.is_admin());
create policy settings_update on public.settings
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- ============ assignment_history: قراءة فقط — يُكتب بالتريغر ============
create policy assignment_history_select on public.assignment_history
  for select to authenticated using (true);

-- ============ Defense in Depth: سجلات التدقيق للقراءة فقط على مستوى الصلاحيات ============
-- RLS تفلتر بصمت في UPDATE (0 rows) — سحب الصلاحية يجعل أي محاولة خطأً صريحاً.
-- service_role (Edge Function) يحتفظ بصلاحياته؛ والتريغر يعمل بصلاحية المالك.
revoke insert, update, delete on public.notification_logs  from anon, authenticated;
revoke insert, update, delete on public.assignment_history from anon, authenticated;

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

-- ============================================================
-- CTPM — Seed (بيانات أولية فقط — لا مستخدمين ولا أعضاء)
-- شغّلها مرة واحدة بعد الـ Migrations على مشروع Supabase الجديد
-- ============================================================

-- الإعدادات السلوكية الافتراضية
insert into public.settings (key, value) values
  ('week_start_day', '"sat"'::jsonb),               -- D-07: الأسبوع يبدأ السبت
  ('default_points_presets', '[1, 3, 5]'::jsonb)    -- نقاط مقترحة في نموذج الإرسال
on conflict (key) do nothing;

-- المجموعات الثمانية للـ Media Committee | 2026–27
-- ⚠️ المعرّف الفعلي لجروب الواتساب (JID) يُكتب في العمود `wa_target_id` —
--    وهو اللي بيوجّه رسالة الـ Task فعليًا. تُستخرج المعرّفات من بوابة واتساب
--    (اكتشاف تلقائي بالاسم أو POST /bind) — راجع wa-tools/DEPLOY.md.
-- 🛡️ للانتقال من Media Community القديم: نفّذ db/migrations/0006 أولًا.
insert into public.groups (name, description, channel_type, channel_config) values
  ('Media Team — General', 'القناة العامة لفريق الميديا — إعلانات وتنسيق عام', 'whatsapp',
     '{"target": "REPLACE_WITH_WA_GROUP_JID"}'::jsonb),
  ('Design Team',          'فريق التصميم الجرافيكي والهوية البصرية',          'whatsapp',
     '{"target": "REPLACE_WITH_WA_GROUP_JID"}'::jsonb),
  ('Photography',          'فريق التصوير والتغطية الفوتوغرافية',             'whatsapp',
     '{"target": "REPLACE_WITH_WA_GROUP_JID"}'::jsonb),
  ('Media Management',     'إدارة منصات التواصل والنشر والتقويم',             'whatsapp',
     '{"target": "REPLACE_WITH_WA_GROUP_JID"}'::jsonb),
  ('Video & Motion',       'فريق المونتاج والموشن جرافيك',                    'whatsapp',
     '{"target": "REPLACE_WITH_WA_GROUP_JID"}'::jsonb),
  ('On-Camera Team',       'فريق الظهور أمام الكاميرا والتقديم',              'whatsapp',
     '{"target": "REPLACE_WITH_WA_GROUP_JID"}'::jsonb),
  ('Creative & Ideas',     'فريق الأفكار الإبداعية وتطوير المحتوى',           'whatsapp',
     '{"target": "REPLACE_WITH_WA_GROUP_JID"}'::jsonb),
  ('Content Team',         'فريق صناعة المحتوى والكتابة',                     'whatsapp',
     '{"target": "REPLACE_WITH_WA_GROUP_JID"}'::jsonb)
on conflict do nothing;


-- ============================================================
-- بعد إنشاء مستخدم الأدمن من: Authentication → Users → Add user
-- شغّل الجزء ده لربطه بملف الصلاحيات (عدّل الإيميل لو حبيت):
-- ============================================================
-- insert into public.app_users (id, email, full_name, role)
-- select u.id, u.email, 'Hazem (Admin)', 'admin'
-- from auth.users u where u.email = 'admin@example.com';   -- ← ضع بريدك وقت التنفيذ، لا تكتبه في ملف داخل Git
