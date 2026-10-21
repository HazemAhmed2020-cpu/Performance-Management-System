-- ============================================================
-- CTPM — 0009 رقم هاتف العضو
-- ------------------------------------------------------------
-- بإضافة رقم الهاتف بقى عندنا هوية طبيعية للشخص (أدقّ من الاسم).
-- عمود phone + unique index جزئي: نفس الرقم ماينفعش يتسجّل لعضوين
--   (شخص = رقم)، والصفوف القديمة من غير رقم (null/'') ماتتأثرش.
--
-- ملاحظة: الرقم بيتخزّن كبيانات تعريف فقط — البوابة بتمنع الإرسال لأي رقم
--   فرد (جروبات بس)، فده مش بيفتح أي مسار إرسال لأفراد.
--
-- آمن تنفيذه أكتر من مرة. للتراجع:
--   drop index if exists members_phone_uidx;
--   alter table public.members drop column if exists phone;
-- ============================================================

alter table public.members add column if not exists phone text;

create unique index if not exists members_phone_uidx
  on public.members (phone)
  where phone is not null and phone <> '';

-- ✅ تحقق:
-- insert into public.members (display_name, phone) values ('تست','01000000000');
-- insert into public.members (display_name, phone) values ('تست2','01000000000'); -- المفروض unique_violation
-- delete from public.members where phone = '01000000000';
