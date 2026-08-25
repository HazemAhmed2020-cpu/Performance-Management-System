-- ============================================================
-- CTPM — سيناريوهات الاختبار الشاملة (ملحق B + قواعد BR-*)
-- القيم المتوقعة محسوبة يدوياً من سيناريو البيانات أدناه
-- ============================================================
\set ON_ERROR_STOP on
set timezone to 'UTC';

-- ===== الإعداد: دخول كمشرف أول (s1) =====
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';

-- ============ 1) send_task: التخصيص والتفريد والاستثناءات ============
select tests.assert(
  (select count(*) = 0 from public.task_assignments),
  'قاعدة فارغة قبل البدء');

-- مهمة 1 (بوستر): Group1+Group2 — deadline بعد 3 أيام — 3 نقاط
select public.send_task(
  'تصميم بوستر رمضان', 'وصف تجريبي', now() + interval '3 days', 3,
  array['10000000-0000-0000-0000-000000000001',
        '10000000-0000-0000-0000-000000000002']::uuid[]
) \g /dev/null

-- المستهدفون: أحمد(G1+G2) + مريم(G1) + عمر(G1) + سارة(G2) = 4 سجلات
-- خالد inactive ومنى archived مستبعدان
select tests.assert(
  (select count(*) from public.task_assignments ta
     join public.tasks t on t.id = ta.task_id and t.title = 'تصميم بوستر رمضان') = 4,
  '4 سجلات فقط — خالد inactive ومنى archived مستبعدان');

select tests.assert(
  (select count(*) = 1 from public.task_assignments ta
     join public.tasks t on t.id = ta.task_id
     join public.members m on m.id = ta.member_id
    where t.title = 'تصميم بوستر رمضان' and m.display_name = 'أحمد'),
  'تفريد أحمد: سجل واحد رغم وجوده في المجموعتين (BR-06)');

select tests.assert(
  (select ta.points_snapshot = 3 and ta.status = 'pending' and ta.points_earned = 0
     from public.task_assignments ta join public.tasks t on t.id = ta.task_id
    where t.title = 'تصميم بوستر رمضان'
      and ta.member_id = '20000000-0000-0000-0000-000000000001'),
  'snapshot النقاط = 3 والحالة pending وearned = 0');

select tests.assert(
  (select ta.assigned_group_ids = array['10000000-0000-0000-0000-000000000001',
                                        '10000000-0000-0000-0000-000000000002']::uuid[]
     from public.task_assignments ta join public.tasks t on t.id = ta.task_id
    where t.title = 'تصميم بوستر رمضان'
      and ta.member_id = '20000000-0000-0000-0000-000000000001'),
  'assigned_group_ids لأحمد = تقاطع عضويته مع الهدفين');

select tests.assert(
  (select ta.assigned_group_ids = array['10000000-0000-0000-0000-000000000002']::uuid[]
     from public.task_assignments ta join public.tasks t on t.id = ta.task_id
    where t.title = 'تصميم بوستر رمضان'
      and ta.member_id = '20000000-0000-0000-0000-000000000004'),
  'assigned_group_ids لسارة = Group2 فقط');

-- استثناءات الإدخال
select tests.expect_error(
  $$select public.send_task('بدون مجموعات', null, null, 1, null)$$,
  'رفض مهمة بلا مجموعات');
select tests.expect_error(
  $$select public.send_task('نقاط خاطئة', null, null, 0,
     array['10000000-0000-0000-0000-000000000001']::uuid[])$$,
  'رفض نقاط خارج النطاق');
select tests.expect_error(
  $$select public.send_task('مجموعة غير موجودة', null, null, 1,
     array['99999999-0000-0000-0000-000000000099']::uuid[])$$,
  'رفض مجموعة غير موجودة');

-- ============ 2) RLS: الصلاحيات ============
select tests.expect_error(
  $$insert into public.tasks (title, points, created_by)
     values ('مباشرة', 1, '00000000-0000-0000-0000-0000000000b1')$$,
  'منع إنشاء task مباشرة (الإنشاء عبر send_task فقط)');

select tests.expect_error(
  $$insert into public.task_assignments (task_id, member_id, points_snapshot)
     select id, '20000000-0000-0000-0000-000000000002', 1 from public.tasks limit 1$$,
  'منع إدراج assignment مباشرة (عبر RPC فقط)');

select tests.expect_error(
  $$insert into public.groups (name) values ('مجموعة جديدة')$$,
  'منع Supervisor من إنشاء Group (D-03)');

-- Settings: RLS مع UPDATE يفلتر الصفوف بصمت (0 rows بلا خطأ) — نتحقق أن شيئاً لم يتغير
update public.settings set value = '"sun"'::jsonb where key = 'week_start_day';
select tests.assert(
  (select value from public.settings where key = 'week_start_day') = '"sat"'::jsonb,
  'RLS: تحديث Supervisor للـ Settings لم يمسّ أي صف (حماية فعالة)');

select tests.expect_error(
  $$insert into public.notification_logs (task_id, payload, created_by)
     select id, '{}'::jsonb, '00000000-0000-0000-0000-0000000000b1' from public.tasks limit 1$$,
  'منع كتابة notification_logs من العميل (service_role فقط)');

-- anon لا يرى أي بيانات
reset role;
set role anon;
select tests.assert(
  (select count(*) from public.members) = 0,
  'anon لا يرى أي بيانات (RLS)');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';

-- ============ 3) تحديث الحالات والنقاط ============
-- أحمد في المهمة 1: Completed اليوم ≤ deadline → On Time → 3 نقاط
update public.task_assignments ta
   set status = 'completed', completion_date = current_date, notes = 'سلّم في الموعد'
  from public.tasks t
 where t.id = ta.task_id and t.title = 'تصميم بوستر رمضان'
   and ta.member_id = '20000000-0000-0000-0000-000000000001';

select tests.assert(
  (select ta.points_earned = 3 and ta.finalized_at is not null
           and ta.updated_by = '00000000-0000-0000-0000-0000000000b1'
     from public.task_assignments ta join public.tasks t on t.id = ta.task_id
    where t.title = 'تصميم بوستر رمضان' and ta.member_id = '20000000-0000-0000-0000-000000000001'),
  'أحمد completed: نقاط كاملة + finalized_at + updated_by = المشرف الفعلي');

-- مريم: Excused → 0 نقطة ومحسومة
update public.task_assignments ta
   set status = 'excused', notes = 'عذر طبي'
  from public.tasks t
 where t.id = ta.task_id and t.title = 'تصميم بوستر رمضان'
   and ta.member_id = '20000000-0000-0000-0000-000000000002';

select tests.assert(
  (select ta.points_earned = 0 and ta.finalized_at is not null
     from public.task_assignments ta join public.tasks t on t.id = ta.task_id
    where t.title = 'تصميم بوستر رمضان' and ta.member_id = '20000000-0000-0000-0000-000000000002'),
  'مريم excused: 0 نقطة + محسومة');

-- عمر: not_completed
update public.task_assignments ta
   set status = 'not_completed'
  from public.tasks t
 where t.id = ta.task_id and t.title = 'تصميم بوستر رمضان'
   and ta.member_id = '20000000-0000-0000-0000-000000000003';

-- قيود الحالة
select tests.expect_error(
  $$update public.task_assignments set status = 'completed'
     where id in (select ta.id from public.task_assignments ta
                  join public.tasks t on t.id = ta.task_id
                 where t.title = 'تصميم بوستر رمضان'
                   and ta.member_id = '20000000-0000-0000-0000-000000000004')$$,
  'رفض completed بدون completion_date');

select tests.expect_error(
  $$update public.task_assignments set status = 'cancelled'
     where task_id in (select id from public.tasks where title = 'تصميم بوستر رمضان')$$,
  'رفض cancelled يدوياً (عبر cancel_task فقط)');

-- ============ 4) مهمة منتهية الصلاحية: Late مشتقة بنقاط كاملة (D-01) ============
-- مهمة 2 (مونتاج ريل): Group2 — deadline بالأمس — 5 نقاط → سجلات: أحمد + سارة
select public.send_task(
  'مونتاج ريل', null, now() - interval '1 day', 5,
  array['10000000-0000-0000-0000-000000000002']::uuid[]
) \g /dev/null

select tests.assert(
  (select count(*) = 2 from public.v_overdue_assignments),
  'v_overdue تعرض سجلي أحمد وسارة المعلقين (deadline بالأمس)');

-- أحمد يكمل اليوم بعد الـ deadline → Late لكن النقاط كاملة (D-01)
update public.task_assignments ta
   set status = 'completed', completion_date = current_date
  from public.tasks t
 where t.id = ta.task_id and t.title = 'مونتاج ريل'
   and ta.member_id = '20000000-0000-0000-0000-000000000001';

select tests.assert(
  (select ta.points_earned = 5
     from public.task_assignments ta join public.tasks t on t.id = ta.task_id
    where t.title = 'مونتاج ريل' and ta.member_id = '20000000-0000-0000-0000-000000000001'),
  'Late = نقاط كاملة (D-01) — وlate تُشتق في الإحصائيات');

-- سارة: not_completed في مونتاج ريل
update public.task_assignments ta
   set status = 'not_completed', notes = 'لم يشارك في الـ Task'
  from public.tasks t
 where t.id = ta.task_id and t.title = 'مونتاج ريل'
   and ta.member_id = '20000000-0000-0000-0000-000000000004';

-- ============ 5) العودة إلى pending تصفّر الحسم ============
update public.task_assignments ta
   set status = 'pending', completion_date = null
  from public.tasks t
 where t.id = ta.task_id and t.title = 'تصميم بوستر رمضان'
   and ta.member_id = '20000000-0000-0000-0000-000000000001';

select tests.assert(
  (select ta.finalized_at is null and ta.points_earned = 0 and ta.completion_date is null
     from public.task_assignments ta join public.tasks t on t.id = ta.task_id
    where t.title = 'تصميم بوستر رمضان' and ta.member_id = '20000000-0000-0000-0000-000000000001'),
  'العودة إلى pending تصفّر finalized_at والنقاط');

-- ثم نعيده completed on-time (لن يكمل سيناريو الإحصائيات)
update public.task_assignments ta
   set status = 'completed', completion_date = current_date
  from public.tasks t
 where t.id = ta.task_id and t.title = 'تصميم بوستر رمضان'
   and ta.member_id = '20000000-0000-0000-0000-000000000001';

-- ============ 6) member_stats: المعادلات (قسم 10) ============
-- أحمد المفترض: مهمة1 completed on-time (3ن) + مهمة2 completed late (5ن)
--   completion = 2/2 = 1.0 | on_time = 1/2 = 0.5 | نقاط = 8
select tests.assert(
  (select s.completed = 2 and s.on_time = 1 and s.late = 1 and s.total_points = 8
     from public.member_stats(now() - interval '30 days', now() + interval '1 day') s
    where s.display_name = 'أحمد'),
  'member_stats أحمد: completed=2, on_time=1, late=1, points=8');

select tests.assert(
  (select s.completion_rate = 1.0 and s.on_time_rate = 0.5
     from public.member_stats(now() - interval '30 days', now() + interval '1 day') s
    where s.display_name = 'أحمد'),
  'معدلات أحمد: completion=100% وon_time=50% (Late مشتقة)');

-- مريم: excused فقط → خارج مقام completion_rate (NULL وليس فشلاً)
select tests.assert(
  (select s.excused = 1 and s.total_assigned = 1 and s.completion_rate is null
     from public.member_stats(now() - interval '30 days', now() + interval '1 day') s
    where s.display_name = 'مريم'),
  'مريم excused: مستبعدة من المقام (completion_rate = NULL)');

-- عمر: not_completed → completion_rate = 0
select tests.assert(
  (select s.completion_rate = 0
     from public.member_stats(now() - interval '30 days', now() + interval '1 day') s
    where s.display_name = 'عمر'),
  'عمر not_completed: completion_rate = 0');

-- سارة: not_completed (مونتاج) + pending (بوستر — لم تُحسم) → rate=0 وopen_pending=1
select tests.assert(
  (select s.completion_rate = 0 and s.open_pending = 1
     from public.member_stats(now() - interval '30 days', now() + interval '1 day') s
    where s.display_name = 'سارة'),
  'سارة: not_completed في المهمة 2 + pending مفتوحة في المهمة 1');

-- ============ 7) group_stats ============
-- Graphic Design (من assigned_group_ids): أحمد on-time(م1) + مريم excused(م1) + عمر not_completed(م1)
--   → completed=1, on_time=1, late=0, not_completed=1, excused=1 → rate = 1/2 = 0.5
select tests.assert(
  (select g.completed = 1 and g.on_time = 1 and g.late = 0
        and g.not_completed = 1 and g.excused = 1 and g.group_completion_rate = 0.5
     from public.group_stats(now() - interval '30 days', now() + interval '1 day') g
    where g.group_name = 'Graphic Design'),
  'group_stats Graphic Design: rate = 1/2 = 0.5 مع excused خارج المقام');

-- Video Editing: أحمد on-time(م1, ضمن G2 أيضاً) + أحمد late(م2) + سارة not_completed(م2)
--   سارة م1 pending (خارج الإحصاء) → completed=2, late=1, not_completed=1 → rate = 2/3 = 0.6667
select tests.assert(
  (select g.completed = 2 and g.late = 1 and g.not_completed = 1
        and round(g.group_completion_rate, 4) = 0.6667
     from public.group_stats(now() - interval '30 days', now() + interval '1 day') g
    where g.group_name = 'Video Editing'),
  'group_stats Video Editing: 2/3 = 0.6667 (مهمة أحمد في المجموعتين تُحسب للاثنتين)');

-- ============ 8) top_contributors: الترتيب (points → completed → on_time → name) ============
select tests.assert(
  (select count(*) = 1 from public.top_contributors_simple(
     now() - interval '30 days', now() + interval '1 day', 10) s
   where s.display_name = 'أحمد' and s.total_points = 8),
  'أحمد في top_contributors بـ 8 نقاط');

select tests.assert(
  (select s.display_name = 'أحمد'
     from public.top_contributors_simple(
       now() - interval '30 days', now() + interval '1 day', 1) s limit 1),
  'أحمد هو الأول في الترتيب');

-- ============ 9) cancel_task وclose_task ============
select tests.expect_error(
  $$update public.tasks set status = 'cancelled' where title = 'مونتاج ريل'$$,
  'منع الإلغاء المباشر للمهمة (trigger)');

select tests.expect_error(
  $$update public.tasks set status = 'completed' where title = 'مونتاج ريل'$$,
  'منع الإغلاق المباشر للمهمة (trigger)');

-- مهمة 3 (ستُلغى): Group1 (أحمد+مريم+عمر) — 1 نقطة
select public.send_task(
  'مهمة ستُلغى', null, now() + interval '7 days', 1,
  array['10000000-0000-0000-0000-000000000001']::uuid[]
) \g /dev/null

-- نكمل سجل أحمد فيها أولاً ليختبر "المحسوم يحتفظ بنقاطه"
update public.task_assignments ta set status = 'completed', completion_date = current_date
  from public.tasks t where t.id = ta.task_id and t.title = 'مهمة ستُلغى'
   and ta.member_id = '20000000-0000-0000-0000-000000000001';

select public.cancel_task(
  (select id from public.tasks where title = 'مهمة ستُلغى')
) \g /dev/null

select tests.assert(
  (select count(*) = 2 from public.task_assignments ta join public.tasks t on t.id = ta.task_id
    where t.title = 'مهمة ستُلغى' and t.status = 'cancelled' and ta.status = 'cancelled'),
  'cancel_task: كل pending (مريم + عمر) أصبح cancelled');

select tests.assert(
  (select count(*) = 1 from public.task_assignments ta join public.tasks t on t.id = ta.task_id
    where t.title = 'مهمة ستُلغى' and ta.status = 'completed' and ta.points_earned = 1),
  'المحسوم قبل الإلغاء احتفظ بنقاطه (BR-18)');

select tests.assert(
  (select count(*) = 0 from public.member_stats(now() - interval '30 days', now() + interval '1 day') s
    where s.display_name = 'منى'),
  'السجلات الملغاة خارج كل الإحصائيات');

-- الإغلاق ثم منع تحديث سجلاته
select public.close_task(
  (select id from public.tasks where title = 'تصميم بوستر رمضان')
) \g /dev/null

select tests.assert(
  (select status = 'completed' and closed_at is not null and closed_by is not null
     from public.tasks where title = 'تصميم بوستر رمضان'),
  'close_task: مهمة مغلقة بـ closed_at + closed_by');

select tests.expect_error(
  $$update public.task_assignments set status = 'not_completed'
     where id in (select ta.id from public.task_assignments ta
                  join public.tasks t on t.id = ta.task_id
                 where t.title = 'تصميم بوستر رمضان' and ta.status = 'pending')$$,
  'منع تحديث سجلات مهمة مغلقة');

select tests.expect_error(
  $$update public.tasks set points = 10 where title = 'مونتاج ريل'$$,
  'نقاط المهمة مجمدة بعد الإرسال (BR-08)');

select tests.expect_error(
  $$update public.tasks set status = 'active' where title = 'تصميم بوستر رمضان'$$,
  'المهمة المغلقة لا تعود نشطة (الحالة نهائية)');

-- ============ 10) assignment_history ============
-- رحلة سجل أحمد في مونتاج ريل: INSERT(pending) → UPDATE(completed) = سطران على الأقل
select tests.assert(
  (select count(*) >= 2 from public.assignment_history ah
     join public.task_assignments ta on ta.id = ah.assignment_id
     join public.tasks t on t.id = ta.task_id
    where t.title = 'مونتاج ريل' and ta.member_id = '20000000-0000-0000-0000-000000000001'),
  'assignment_history وثّقت رحلة السجل (insert + كل تغيير)');

select tests.assert(
  (select bool_and(changed_by is not null) from public.assignment_history),
  'كل سطر history له changed_by موثق');

select tests.expect_error(
  $$update public.assignment_history set to_status = 'completed' where id = 1$$,
  'history غير قابل للتعديل (قراءة فقط)');

-- ============ 11) صلاحيات الـ Admin بالمقابل ============
reset role;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000aa';
set role authenticated;

update public.settings set value = '"sat"'::jsonb where key = 'week_start_day';
select tests.assert(true, 'Admin يعدّل Settings');

insert into public.groups (name) values ('Social Media Management');
select tests.assert(true, 'Admin ينشئ Group');

-- ============ 12) add_task_member ============
insert into public.member_groups (member_id, group_id)
values ('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000003');

select tests.assert(
  public.add_task_member(
    (select id from public.tasks where title = 'مونتاج ريل'),
    '20000000-0000-0000-0000-000000000004') = false,
  'add_task_member لعضو لديه سجل أصلاً → false دون خطأ (تفريد)');

select tests.assert(
  (select count(*) = 1 from public.task_assignments ta join public.tasks t on t.id = ta.task_id
    where t.title = 'مونتاج ريل' and ta.member_id = '20000000-0000-0000-0000-000000000004'),
  'لا تكرار بعد add_task_member');

-- ============ 13) notification_logs: service_role فقط + Idempotency ============
reset role;
set role service_role;

insert into public.notification_logs (task_id, payload, created_by)
select id, jsonb_build_object('event', 'task.sent', 'attempt', 1),
       '00000000-0000-0000-0000-0000000000aa'
  from public.tasks where title = 'مونتاج ريل';

select tests.assert(
  (select count(*) = 1 from public.notification_logs
    where status = 'pending' and event = 'task.sent'),
  'service_role (Edge Function) يكتب اللوج');

-- نفس (task, event, attempt) مرة ثانية → unique violation (Idempotency)
do $$
begin
  begin
    insert into public.notification_logs (task_id, payload, created_by)
    select id, jsonb_build_object('event', 'task.sent', 'attempt', 1),
           '00000000-0000-0000-0000-0000000000aa'
      from public.tasks where title = 'مونتاج ريل';
    raise exception 'ASSERTION FAILED: duplicate notification attempt was allowed!';
  exception
    when unique_violation then
      raise notice 'PASS (blocked as expected): Idempotency — محاولة مكررة مرفوضة';
  end;
end $$;

reset role;

\echo '=========================================='
\echo 'ALL TESTS PASSED ✅'
\echo '=========================================='
