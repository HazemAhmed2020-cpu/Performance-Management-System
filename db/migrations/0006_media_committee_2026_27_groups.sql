-- ============================================================
-- CTPM — 0006 Media Committee | 2026–27
--          حذف المجموعات القديمة + إنشاء المجموعات الثمانية الجديدة
-- ------------------------------------------------------------
-- ⚠️⚠️ هذا الملف **يحذف بيانات**. اقرأ §2 قبل التنفيذ.
--
-- 📌 الـ JIDs (wa_target_id) **مثبّتة جاهزة** في الـ INSERT أدناه:
--    اتستخرجت من اقتران فعلي برقم الإرسال في 2026-10-17 (كود اقتران بدل الـ QR).
--    يعني بعد تنفيذ الملف ده التوجيه شغال فورًا — من غير ما تستنى بوابة.
--    زر «🔗 اربط الجروبات تلقائيًا» في Settings فضل شغال لإعادة المزامنة
--    مستقبلًا لو اتغيّرت أسماء الجروبات. (POST /api/groups-sync-jids)
-- ============================================================

-- ============================================================
-- §1) الإعدادات + توحيد الـ Schema
-- ============================================================
begin;

-- الـ API والواجهة بيستخدموا العمود ده، وهو موجود في neon-schema.sql بس
-- مش في migrations/0001 → بنقفل الفجوة (وإلا أي مشروع جديد من الـ migrations هيكسر).
alter table public.groups      add column if not exists wa_target_id text;
alter table public.app_users   add column if not exists password_hash text;

insert into public.settings (key, value) values
  ('community_name',   '"Media Committee | 2026–27"'::jsonb),
  ('community_season', '"2026-27"'::jsonb)
on conflict (key) do update
  set value = excluded.value, updated_at = now();

commit;


-- ============================================================
-- §2) 🗑️ الحذف الفعلي للمجموعات القديمة وكل ما يتعلق بها
-- ------------------------------------------------------------
-- ⚠️ تحذير: الـ FKs في الـ schema الحية `references public.groups(id)` من غير
--    `on delete cascade`، وفي migrations/0001 `on delete restrict`.
--    يعني **حذف مجموعة ليها أعضاء أو مهام هيفشل** إلا لو مسحت البيانات
--    المرتبطة الأول — وده بالظبط اللي البلوك ده بيعمله.
--
-- 🔴 اللي بيتمسح: عضويات الأعضاء في المجموعات القديمة · المهام المخصصة لها
--    وكل سجلاتها ونقاطها · البونص/الخصم المرتبط بها · أحداث النقاط المرتبطة بها.
--    الأعضاء نفسهم (public.members) **ما بيتمسحوش** — بيفضلوا من غير مجموعات.
--
-- 👈 لو مش عايز تخسر سجل الأداء: استخدم §5 (الأرشفة) بدل البلوك ده.
-- ============================================================
begin;

-- المجموعات المستهدفة بالحذف: كل النشطة اللي **مش** من الثمانية الجديدة
create temp table if not exists _old_groups on commit drop as
select id, name from public.groups
 where status = 'active'
   and lower(name) not in (
     'media team — general', 'design team', 'photography', 'media management',
     'video & motion', 'on-camera team', 'creative & ideas', 'content team'
   );

-- المؤرشفة كمان (لو اتنفّذت نسخة أقدم من الملف ده)
insert into _old_groups (id, name)
select id, name from public.groups
 where status = 'archived'
   and lower(name) in (
     'graphic design', 'video editing', 'social media management',
     'social media management and content creation',
     'media coverage and photography', 'media core', 'media core team'
   )
on conflict do nothing;

-- المهام المخصصة لأي مجموعة قديمة
create temp table if not exists _old_tasks on commit drop as
select distinct tg.task_id as id
  from public.task_groups tg
  join _old_groups og on og.id = tg.group_id;

-- 1) عضويات الأعضاء
delete from public.member_groups where group_id in (select id from _old_groups);

-- 2) أحداث النقاط + البونص/الخصم المرتبطة بمجموعة قديمة
--    (الجداول دي مش في migrations/0001 — موجودة في القاعدة الحية بس،
--     فبنفّذ الحذف شرطياً عشان الملف يشتغل على الاتنين)
-- درع مستقل لكل جدول مش مؤكد الشكل (Neon الحقيقي شكله بيختلف عن الـ migrations):
-- لو العمود مش موجود أو أي خطأ، بيطبع NOTICE ويكمّل من غير ما يفجّر الترانزاكشن.
do $$
begin
  execute 'delete from public.member_score_events where group_id in (select id from _old_groups)';
exception when others then
  raise notice '⏭ تخطيت member_score_events: %', sqlerrm;
end $$;

do $$
begin
  execute 'delete from public.bonus_adjustments where group_id in (select id from _old_groups)';
exception when others then
  raise notice '⏭ تخطيت bonus_adjustments: %', sqlerrm;
end $$;

-- 3) سجلات المهام القديمة + تاريخها
delete from public.assignment_history
 where assignment_id in (select id from public.task_assignments where task_id in (select id from _old_tasks));
delete from public.task_assignments
 where task_id in (select id from _old_tasks)
    or assigned_group_ids && (select array_agg(id) from _old_groups);

-- 4) ربط المهام بالمجموعات، ثم المهام نفسها
delete from public.task_groups
 where group_id in (select id from _old_groups)
    or task_id in (select id from _old_tasks);
delete from public.tasks where id in (select id from _old_tasks);

-- 5) أي مهمة فضلت مربوطة بمجموعة قديمة في assigned_group_ids
delete from public.task_groups where group_id in (select id from _old_groups);

-- 6) المجموعات القديمة نفسها
delete from public.groups where id in (select id from _old_groups);

commit;


-- ============================================================
-- §3) المجموعات الثمانية الجديدة — بالأسماء كما هي في واتساب
-- ------------------------------------------------------------
-- wa_target_id مثبّت بالـ JIDs الحقيقية المستخرجة من الاقتران الفعلي (2026-10-17).
-- لو احتجت تغيّرها يدويًا لاحقًا: UPDATE أو زر «اربط الجروبات تلقائيًا».
-- ============================================================
begin;

insert into public.groups (name, description, channel_type, wa_target_id, status) values
  ('Media Team — General', 'القناة العامة لفريق الميديا — إعلانات وتنسيق عام', 'whatsapp', '120363415591852649@g.us', 'active'), 'active'),
  ('Design Team',          'فريق التصميم الجرافيكي والهوية البصرية',           'whatsapp', '120363431732086783@g.us', 'active'), 'active'),
  ('Photography',          'فريق التصوير والتغطية الفوتوغرافية',              'whatsapp', '120363412236035328@g.us', 'active'), 'active'),
  ('Media Management',     'إدارة منصات التواصل والنشر والتقويم',              'whatsapp', '120363431079547736@g.us', 'active'), 'active'),
  ('Video & Motion',       'فريق المونتاج والموشن جرافيك',                     'whatsapp', '120363430619328963@g.us', 'active'), 'active'),
  ('On-Camera Team',       'فريق الظهور أمام الكاميرا والتقديم',               'whatsapp', '120363411949423165@g.us', 'active'), 'active'),
  ('Creative & Ideas',     'فريق الأفكار الإبداعية وتطوير المحتوى',            'whatsapp', '120363430577070774@g.us', 'active'), 'active'),
  ('Content Team',         'فريق صناعة المحتوى والكتابة',                      'whatsapp', '120363431423561409@g.us', 'active'), 'active')
on conflict do nothing;

-- لو مجموعة بالاسم موجودة أصلاً (مؤرشفة من محاولة سابقة) → فعّلها من جديد
update public.groups
   set status = 'active', archived_at = null, updated_at = now()
 where status <> 'active'
   and lower(name) in (
     'media team — general', 'design team', 'photography', 'media management',
     'video & motion', 'on-camera team', 'creative & ideas', 'content team'
   );

commit;


-- ============================================================
-- §4) ✅ تحقق بعد التنفيذ
-- ============================================================
-- لازم يرجع 8:
--   select count(*) from public.groups where status = 'active';
--
-- لازم يرجع 0 صفوف (مفيش مجموعة قديمة فضلت):
--   select name from public.groups
--    where lower(name) in ('graphic design','video editing','social media management',
--                          'social media management and content creation',
--                          'media coverage and photography','media core','media core team');
--
-- الأسماء والـ JIDs (مثبّتة من الاقتران الفعلي — المفروض كلها غير NULL):
--   select name, wa_target_id from public.groups where status='active' order by name;
--
-- 🛡️ لازم يرجع 0 صفوف (مفيش هدف قديم عايش):
--   select id, name, wa_target_id from public.groups
--    where wa_target_id in ('120363408540676681@g.us','120363426494659715@g.us',
--                           '120363424659242813@g.us','120363424311439802@g.us',
--                           '120363405744712790@g.us');


-- ============================================================
-- §5) بديل — الأرشفة بدل الحذف (يحافظ على سجل الأداء والنقاط)
-- ------------------------------------------------------------
-- لو رجعت تفضّل الاحتفاظ بالتاريخ: **ما تنفّذش §2**، ونفّذ ده بدلًا منه.
-- المجموعات القديمة بتختفي من الواجهة (كل الاستعلامات بتفلتر status='active')
-- وسجلها بيفضل محفوظ.
--
-- begin;
-- update public.groups
--    set status = 'archived', archived_at = now(), wa_target_id = null, updated_at = now()
--  where status = 'active'
--    and lower(name) not in (
--      'media team — general','design team','photography','media management',
--      'video & motion','on-camera team','creative & ideas','content team');
-- commit;
--
-- ثم نفّذ §3 عادي.
--
-- ملاحظة: §2 بيصفّر wa_target_id ضمن الحذف، و§5 بيصفّره صراحةً — في الحالتين
-- مفيش مجموعة قديمة هتفضل مرتبطة بجروب واتساب، فمستحيل رسالة تروح لها.
-- والبوابة كمان عندها LEGACY_BLOCKED_JIDS بترفض الـ JIDs الخمسة القديمة بـ 403.
-- ============================================================
