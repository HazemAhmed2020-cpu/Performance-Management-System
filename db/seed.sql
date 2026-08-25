-- ============================================================
-- CTPM — Seed (بيانات أولية فقط — لا مستخدمين ولا أعضاء)
-- شغّلها مرة واحدة بعد الـ Migrations على مشروع Supabase الجديد
-- ============================================================

-- الإعدادات السلوكية الافتراضية
insert into public.settings (key, value) values
  ('week_start_day', '"sat"'::jsonb),               -- D-07: الأسبوع يبدأ السبت
  ('default_points_presets', '[1, 3, 5]'::jsonb)    -- نقاط مقترحة في نموذج الإرسال
on conflict (key) do nothing;

-- المجموعات الخمس للـ Media Community
-- ⚠️ channel_config.placeholder: يستبدل بمعرف جروب الواتساب الفعلي (JID)
--    عند تجهيز Evolution API — راجع docs/02 §9.3
insert into public.groups (name, description, channel_type, channel_config) values
  ('Graphic Design',          'فريق التصميم الجرافيكي',        'whatsapp',
     '{"target": "REPLACE_WITH_WA_GROUP_JID"}'::jsonb),
  ('Video Editing',           'فريق المونتاج والموشن',         'whatsapp',
     '{"target": "REPLACE_WITH_WA_GROUP_JID"}'::jsonb),
  ('Social Media Management', 'إدارة منصات التواصل الاجتماعي', 'whatsapp',
     '{"target": "REPLACE_WITH_WA_GROUP_JID"}'::jsonb),
  ('Photography',             'فريق التصوير',                  'whatsapp',
     '{"target": "REPLACE_WITH_WA_GROUP_JID"}'::jsonb),
  ('Media Core',              'القيادة والتنسيق الإعلامي',     'whatsapp',
     '{"target": "REPLACE_WITH_WA_GROUP_JID"}'::jsonb)
on conflict do nothing;
