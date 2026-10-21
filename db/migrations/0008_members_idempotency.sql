-- ============================================================
-- CTPM — 0008 منع تكرار إضافة العضو (Idempotency)
-- ------------------------------------------------------------
-- المشكلة: POST /api/members كان بيعمل INSERT من غير أي حارس، فأي
--   دابل-كليك / retry / إعادة إرسال نفس البيانات بتعمل **سجلّين** لنفس الشخص.
--
-- الحل (غير هدّام تمامًا — إضافة عمود + index فقط، مفيش حذف ولا تعديل بيانات):
--   عمود idempotency_key اختياري + unique index جزئي عليه. الواجهة بتولّد
--   مفتاح واحد لكل محاولة إضافة (ومُعاد استخدامه مع الدابل-كليك والـ retry)،
--   والسيرفر بيعمل INSERT ... ON CONFLICT DO NOTHING — فأول طلب بس اللي
--   بيتسجّل، والباقي بيرجّع نفس العضو (idempotent) بدل ما يكرّره.
--
--   مهم: ده **مش** قيد على الاسم — شخصين مختلفين بنفس الاسم لسه مسموح بيهم
--   عن قصد (الأعضاء مفيهمش رقم/إيميل). الحارس بيمنع التكرار غير المقصود بس.
--
-- آمن تنفيذه أكتر من مرة (idempotent migration).
-- للتراجع:  drop index if exists members_idem_uidx;
--           alter table public.members drop column if exists idempotency_key;
-- ============================================================

alter table public.members
  add column if not exists idempotency_key text;

-- unique جزئي: بيطبّق التفرّد على المفاتيح الموجودة بس، وبيسيب السجلات
-- القديمة (idempotency_key = null) زي ما هي من غير أي تعارض.
create unique index if not exists members_idem_uidx
  on public.members (idempotency_key)
  where idempotency_key is not null;

-- ✅ تحقق بعد التنفيذ:
-- insert into public.members (display_name, idempotency_key) values ('اختبار','k-dup');
-- insert into public.members (display_name, idempotency_key) values ('اختبار','k-dup')
--   on conflict (idempotency_key) where idempotency_key is not null do nothing;
-- select count(*) from public.members where idempotency_key = 'k-dup';  -- المفروض = 1
-- delete from public.members where idempotency_key = 'k-dup';           -- تنظيف
