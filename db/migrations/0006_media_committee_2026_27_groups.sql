-- ============================================================
-- CTPM — 0006 Media Committee | 2026–27 — استبدال المجموعات + إعادة التوجيه
-- ------------------------------------------------------------
-- الهدف مش تغيير الأسماء فقط: الهدف إن أي Task يُرسل من المنصة يوصل
-- للجروب الجديد فعليًا، ولا يرجع أبدًا للجروب القديم اللي اتغيّر اسمه.
--
-- ⚠️ قبل التنفيذ: استبدل كل REPLACE_WITH_WA_GROUP_JID بالـ JID الفعلي
--    (الصيغة: 120363xxxxxxxxxxx@g.us) — تُستخرج من بوابة واتساب:
--    GET {GATEWAY_URL}/state  →  الحقل required / groups
--
-- 📌 ملاحظة معمارية مهمة (Schema Drift):
--    الـ API والواجهة بيقرأوا ويكتبوا العمود `groups.wa_target_id`
--    (api/[...path].cjs سطر 139/170 — frontend/api/[...path].mjs سطر 142/177)،
--    والعمود ده موجود في db/neon-schema.sql بس **مش موجود** في
--    db/migrations/0001_schema.sql. القسم (0) أدناه بيقفل الفجوة دي.
-- ============================================================

begin;

-- ---------- 0) توحيد الـ Schema: إضافة wa_target_id لو ناقص ----------
alter table public.groups add column if not exists wa_target_id text;

-- ---------- 1) اسم الكوميونيتي الجديد في الإعدادات ----------
insert into public.settings (key, value) values
  ('community_name',   '"Media Committee | 2026–27"'::jsonb),
  ('community_season', '"2026-27"'::jsonb)
on conflict (key) do update
  set value = excluded.value, updated_at = now();

-- ---------- 2) 🚫 تصفير أهداف جروبات الكوميونيتي القديم ----------
-- دي أهم خطوة لمنع التسريب: أي مجموعة (قديمة أو معاد تسميتها) مرتبطة
-- بـ JID من الموسم القديم يتشطّب الـ target بتاعها، فالإرسال عليها يفشل
-- بوضوح بدل ما يوصل للجروب القديم.
update public.groups
   set wa_target_id = null,
       channel_config = channel_config - 'target',
       updated_at = now()
 where wa_target_id in (
   '120363408540676681@g.us',  -- Graphic Design (قديم)
   '120363426494659715@g.us',  -- Video Editing (قديم)
   '120363424659242813@g.us',  -- Media Coverage and Photography (قديم)
   '120363424311439802@g.us',  -- Media Core Team (قديم)
   '120363405744712790@g.us'   -- Social Media Management and Content creation (قديم)
 )
    or channel_config ->> 'target' in (
   '120363408540676681@g.us',
   '120363426494659715@g.us',
   '120363424659242813@g.us',
   '120363424311439802@g.us',
   '120363405744712790@g.us'
 );

-- ---------- 3) أرشفة المجموعات القديمة ----------
-- الأعضاء والمهام والنقاط القديمة تفضل مرتبطة بيها — مفيش حذف بيانات.
-- (مؤشر groups_active_name_uidx بيمنع تكرار أسماء المجموعات النشطة،
--  فالأرشفة لازم تتم قبل الإدراج وداخل نفس المعاملة.)
update public.groups
   set status      = 'archived',
       archived_at = now(),
       updated_at  = now()
 where status = 'active'
   and lower(name) in (
     'graphic design',
     'video editing',
     'social media management',
     'social media management and content creation',
     'media coverage and photography',
     'media core',
     'media core team'
   );

-- ملاحظة: 'photography' القديمة مقصودًا **مش** في القائمة أعلاه — لأن الاسم
-- متطابق مع المجموعة الجديدة، فالاستعلام في القسم (4) هيحدّثها بدل ما يكرّرها.

-- ---------- 4) المجموعات الثمانية الجديدة + الـ JIDs ----------
-- كل مجموعة: wa_target_id هو اللي بيوجّه رسالة الـ Task فعليًا.
insert into public.groups (name, description, channel_type, channel_config, wa_target_id, status) values
  ('Media Team — General', 'القناة العامة لفريق الميديا — إعلانات وتنسيق عام',
     'whatsapp', '{}'::jsonb, 'REPLACE_WITH_WA_GROUP_JID', 'active'),
  ('Design Team',          'فريق التصميم الجرافيكي والهوية البصرية',
     'whatsapp', '{}'::jsonb, 'REPLACE_WITH_WA_GROUP_JID', 'active'),
  ('Photography',          'فريق التصوير والتغطية الفوتوغرافية',
     'whatsapp', '{}'::jsonb, 'REPLACE_WITH_WA_GROUP_JID', 'active'),
  ('Media Management',     'إدارة منصات التواصل والنشر والتقويم',
     'whatsapp', '{}'::jsonb, 'REPLACE_WITH_WA_GROUP_JID', 'active'),
  ('Video & Motion',       'فريق المونتاج والموشن جرافيك',
     'whatsapp', '{}'::jsonb, 'REPLACE_WITH_WA_GROUP_JID', 'active'),
  ('On-Camera Team',       'فريق الظهور أمام الكاميرا والتقديم',
     'whatsapp', '{}'::jsonb, 'REPLACE_WITH_WA_GROUP_JID', 'active'),
  ('Creative & Ideas',     'فريق الأفكار الإبداعية وتطوير المحتوى',
     'whatsapp', '{}'::jsonb, 'REPLACE_WITH_WA_GROUP_JID', 'active'),
  ('Content Team',         'فريق صناعة المحتوى والكتابة',
     'whatsapp', '{}'::jsonb, 'REPLACE_WITH_WA_GROUP_JID', 'active')
on conflict do nothing;

-- لو مجموعة بالاسم موجودة أصلاً (مثلاً «Photography» من الموسم القديم):
-- حدّث وصفها وهدفها بدل ما تُنشأ نسخة مكررة.
update public.groups as g
   set description  = v.description,
       wa_target_id = v.wa_target_id,
       status       = 'active',
       archived_at  = null,
       updated_at   = now()
  from (values
    ('Media Team — General', 'القناة العامة لفريق الميديا — إعلانات وتنسيق عام', 'REPLACE_WITH_WA_GROUP_JID'),
    ('Design Team',          'فريق التصميم الجرافيكي والهوية البصرية',            'REPLACE_WITH_WA_GROUP_JID'),
    ('Photography',          'فريق التصوير والتغطية الفوتوغرافية',               'REPLACE_WITH_WA_GROUP_JID'),
    ('Media Management',     'إدارة منصات التواصل والنشر والتقويم',               'REPLACE_WITH_WA_GROUP_JID'),
    ('Video & Motion',       'فريق المونتاج والموشن جرافيك',                      'REPLACE_WITH_WA_GROUP_JID'),
    ('On-Camera Team',       'فريق الظهور أمام الكاميرا والتقديم',                'REPLACE_WITH_WA_GROUP_JID'),
    ('Creative & Ideas',     'فريق الأفكار الإبداعية وتطوير المحتوى',             'REPLACE_WITH_WA_GROUP_JID'),
    ('Content Team',         'فريق صناعة المحتوى والكتابة',                       'REPLACE_WITH_WA_GROUP_JID')
  ) as v(name, description, wa_target_id)
 where lower(g.name) = lower(v.name)
   and v.wa_target_id not like 'REPLACE_WITH%'   -- لا تُنفَّذ إلا بعد ملء الـ JIDs الحقيقية
   and (g.wa_target_id is distinct from v.wa_target_id
        or g.description is distinct from v.description
        or g.status <> 'active');

commit;

-- ============================================================
-- ✅ تحقق بعد التنفيذ — لازم كل الصفوف ترجع 8 والـ NULLs ترجع 0
-- ============================================================
-- select count(*) as active_groups from public.groups where status = 'active';
-- select name, wa_target_id from public.groups where status = 'active' order by name;
--
-- -- لازم يرجع 0 صفوف: أي مجموعة نشطة من غير target = الإرسال عليها هيُرفض
-- select name from public.groups where status = 'active' and (wa_target_id is null or wa_target_id = '');
--
-- -- لازم يرجع 0 صفوف: أي target قديم لسه عايش في الداتابيز
-- select id, name, wa_target_id from public.groups
--  where wa_target_id in ('120363408540676681@g.us','120363426494659715@g.us',
--                         '120363424659242813@g.us','120363424311439802@g.us',
--                         '120363405744712790@g.us');

-- ============================================================
-- بديل اختياري — «إعادة التسمية بدل الأرشفة»
-- ------------------------------------------------------------
-- استخدمه فقط لو عايز سجل الأداء والنقاط القديم يكمل تحت الأسماء الجديدة.
-- **برضه لازم تملأ wa_target_id بالـ JIDs الجديدة** — إعادة التسمية وحدها
-- مش هتغيّر وجهة الرسالة، وده بالظبط اللي بنمنعه هنا.
-- ألغِ القسمين (3) و(4) أعلاه وفعّل هذا البلوك بدلًا منهما:
--
-- begin;
-- update public.groups set name = 'Design Team',
--        description = 'فريق التصميم الجرافيكي والهوية البصرية',
--        wa_target_id = 'REPLACE_WITH_WA_GROUP_JID', updated_at = now()
--  where lower(name) = 'graphic design' and status = 'active';
--
-- update public.groups set name = 'Video & Motion',
--        description = 'فريق المونتاج والموشن جرافيك',
--        wa_target_id = 'REPLACE_WITH_WA_GROUP_JID', updated_at = now()
--  where lower(name) = 'video editing' and status = 'active';
--
-- update public.groups set name = 'Media Management',
--        description = 'إدارة منصات التواصل والنشر والتقويم',
--        wa_target_id = 'REPLACE_WITH_WA_GROUP_JID', updated_at = now()
--  where lower(name) like 'social media management%' and status = 'active';
--
-- update public.groups set name = 'Photography',
--        description = 'فريق التصوير والتغطية الفوتوغرافية',
--        wa_target_id = 'REPLACE_WITH_WA_GROUP_JID', updated_at = now()
--  where lower(name) in ('media coverage and photography','photography') and status = 'active';
--
-- update public.groups set name = 'Media Team — General',
--        description = 'القناة العامة لفريق الميديا — إعلانات وتنسيق عام',
--        wa_target_id = 'REPLACE_WITH_WA_GROUP_JID', updated_at = now()
--  where lower(name) in ('media core','media core team') and status = 'active';
--
-- insert into public.groups (name, description, wa_target_id) values
--   ('On-Camera Team',   'فريق الظهور أمام الكاميرا والتقديم',    'REPLACE_WITH_WA_GROUP_JID'),
--   ('Creative & Ideas', 'فريق الأفكار الإبداعية وتطوير المحتوى', 'REPLACE_WITH_WA_GROUP_JID'),
--   ('Content Team',     'فريق صناعة المحتوى والكتابة',           'REPLACE_WITH_WA_GROUP_JID')
-- on conflict do nothing;
-- commit;
-- ============================================================
