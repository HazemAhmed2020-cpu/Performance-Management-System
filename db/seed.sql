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
--    (الاكتشاف التلقائي بالاسم أو POST /bind) — راجع wa-tools/DEPLOY.md.
--    placeholder هنا في channel_config للتوافق مع الـ schema القديم فقط.
-- 🛡️ للانتقال من Media Community القديم: نفّذ db/migrations/0006 أولًا
--    (يؤرشف المجموعات القديمة ويصفّر كل wa_target_id قديم).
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
