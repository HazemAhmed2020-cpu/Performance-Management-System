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
