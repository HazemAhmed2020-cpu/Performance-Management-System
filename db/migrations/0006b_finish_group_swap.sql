-- ============================================================
-- CTPM — 0006b إتمام تبديل المجموعات بأمان (Media Committee | 2026–27)
-- ------------------------------------------------------------
-- ليه الملف ده موجود؟ التنفيذ الأول لـ 0006 وقف عند خطوة do $$ (تنظيف
-- member_score_events / bonus_adjustments) لأن شكل الجدولين في Neon مختلف
-- عن الافتراض (عمود group_id مش موجود أو اسمه مختلف) — فالـ DO رمى ERROR
-- والترانزاكشن فضل مفتوح.
--
-- الملف ده:
--   • idempotent — آمن تنفذه أكتر من مرة
--   • كل خطوة تنظيف خطِرة جوّه درع EXCEPTION مستقل: لو خطوة فشلت بتطبّع
--     NOTICE وتكمّل، مش بوقف السكربت كله
--   • بيضمن وجود الـ 8 مجموعات جديدة بالـ JIDs الحقيقية (INSERT لو ناقصة
--     + UPDATE لو موجودة من غير JID)
--
-- ⚠️ قبل التنفيذ: لو الـ SQL Editor كاتب «Failed transaction: ROLLBACK
--    required» اضغط زر ROLLBACK الأول.
-- ============================================================

-- ============================================================
-- §1) حذف القديمة (درع لكل خطوة)
-- ============================================================
begin;

create temp table if not exists _old_groups on commit drop as
select id, name from public.groups
 where status = 'active'
   and lower(name) not in (
     'media team — general', 'design team', 'photography', 'media management',
     'video & motion', 'on-camera team', 'creative & ideas', 'content team'
   );

insert into _old_groups (id, name)
select id, name from public.groups
 where status = 'archived'
   and lower(name) in (
     'graphic design', 'video editing', 'social media management',
     'social media management and content creation',
     'media coverage and photography', 'media core', 'media core team'
   )
on conflict do nothing;

create temp table if not exists _old_tasks on commit drop as
select distinct tg.task_id as id
  from public.task_groups tg
  join _old_groups og on og.id = tg.group_id;

delete from public.member_groups where group_id in (select id from _old_groups);

-- كل جدول «مش مؤكد الشكل» في درع مستقل: لو العمود مش موجود أو أي حاجة،
-- بيطبع NOTICE ويكمّل من غير ما يفجّر السكربت.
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

delete from public.assignment_history
 where assignment_id in (select id from public.task_assignments where task_id in (select id from _old_tasks));

delete from public.task_assignments
 where task_id in (select id from _old_tasks)
    or assigned_group_ids && (select array_agg(id) from _old_groups);

delete from public.task_groups
 where group_id in (select id from _old_groups)
    or task_id in (select id from _old_tasks);

delete from public.tasks where id in (select id from _old_tasks);

delete from public.task_groups where group_id in (select id from _old_groups);

delete from public.groups where id in (select id from _old_groups);

commit;

-- ============================================================
-- §2) الثمانية الجديدة + تثبيت الـ JIDs (INSERT لو ناقصة / UPDATE لو موجودة)
-- ============================================================
begin;

insert into public.groups (name, description, channel_type, wa_target_id, status) values
  ('Media Team — General', 'القناة العامة لفريق الميديا — إعلانات وتنسيق عام', 'whatsapp', '120363415591852649@g.us', 'active'),
  ('Design Team',          'فريق التصميم الجرافيكي والهوية البصرية',           'whatsapp', '120363431732086783@g.us', 'active'),
  ('Photography',          'فريق التصوير والتغطية الفوتوغرافية',              'whatsapp', '120363412236035328@g.us', 'active'),
  ('Media Management',     'إدارة منصات التواصل والنشر والتقويم',              'whatsapp', '120363431079547736@g.us', 'active'),
  ('Video & Motion',       'فريق المونتاج والموشن جرافيك',                     'whatsapp', '120363430619328963@g.us', 'active'),
  ('On-Camera Team',       'فريق الظهور أمام الكاميرا والتقديم',               'whatsapp', '120363411949423165@g.us', 'active'),
  ('Creative & Ideas',     'فريق الأفكار الإبداعية وتطوير المحتوى',            'whatsapp', '120363430577070774@g.us', 'active'),
  ('Content Team',         'فريق صناعة المحتوى والكتابة',                      'whatsapp', '120363431423561409@g.us', 'active')
on conflict do nothing;

-- لو الصفوف موجودة من تنفيذ سابق (من غير JIDs أو مؤرشفة) → ظبّطها
update public.groups g
   set wa_target_id = v.jid,
       status       = 'active',
       archived_at  = null,
       updated_at   = now()
  from (values
    ('Media Team — General', '120363415591852649@g.us'),
    ('Design Team',          '120363431732086783@g.us'),
    ('Photography',          '120363412236035328@g.us'),
    ('Media Management',     '120363431079547736@g.us'),
    ('Video & Motion',       '120363430619328963@g.us'),
    ('On-Camera Team',       '120363411949423165@g.us'),
    ('Creative & Ideas',     '120363430577070774@g.us'),
    ('Content Team',         '120363431423561409@g.us')
  ) as v(name, jid)
 where g.name = v.name
   and (g.wa_target_id is distinct from v.jid or g.status <> 'active');

commit;

-- ============================================================
-- §3) ✅ التحقق — المفروض: 8 صفوف بـ JIDs / 0 / 0
-- ============================================================
select name, wa_target_id from public.groups where status = 'active' order by name;

select count(*) as old_names_left from public.groups
 where lower(name) in ('graphic design','video editing',
   'social media management and content creation',
   'media coverage and photography','media core team');

select count(*) as old_jids_left from public.groups
 where wa_target_id in ('120363408540676681@g.us','120363426494659715@g.us',
   '120363424659242813@g.us','120363424311439802@g.us',
   '120363405744712790@g.us');
