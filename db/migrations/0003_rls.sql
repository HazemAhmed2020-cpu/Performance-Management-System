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
