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
