-- ============================================================
-- CTPM — اختبار منع تكرار إضافة العضو (migration 0008)
-- ------------------------------------------------------------
-- بيتأكد إن:
--   (أ) نفس المحاولة بنفس idempotency_key متقدرش تتسجّل مرتين (دابل-كليك/retry)
--   (ب) شخصين مختلفين بنفس الاسم لسه مسموح بيهم عن قصد (مفاتيح مختلفة / null)
--
-- التشغيل (بعد 00_test_env + migrations + 10_seed):
--   psql -v ON_ERROR_STOP=1 -d ctpm_test -f local_tests/21_member_idempotency_test.sql
-- ============================================================
reset role;

-- دفاعي: التست يشتغل حتى لو 0008 لسه ماتطبّقتش (بيطبّق نفس تغييرها)
alter table public.members add column if not exists idempotency_key text;
create unique index if not exists members_idem_uidx
  on public.members (idempotency_key) where idempotency_key is not null;

-- تنظيف أي بقايا من تشغيل سابق
delete from public.members where display_name in ('تست-تكرار', 'تست-شبيه');

-- ---------- (أ) نفس المفتاح = سجل واحد بس ----------
insert into public.members (display_name, idempotency_key) values ('تست-تكرار', 'idem-k1');
-- محاكاة الطلب التاني من الدابل-كليك (نفس كود السيرفر بالظبط):
insert into public.members (display_name, idempotency_key) values ('تست-تكرار', 'idem-k1')
  on conflict (idempotency_key) where idempotency_key is not null do nothing;
insert into public.members (display_name, idempotency_key) values ('تست-تكرار', 'idem-k1')
  on conflict (idempotency_key) where idempotency_key is not null do nothing;

select tests.assert(
  (select count(*) = 1 from public.members where idempotency_key = 'idem-k1'),
  'Idempotency: 3 طلبات بنفس المفتاح = عضو واحد بس (الدابل-كليك اتمنع)');

-- ---------- (ب) نفس الاسم بمفاتيح مختلفة = مسموح عن قصد ----------
insert into public.members (display_name, idempotency_key) values ('تست-شبيه', 'idem-a');
insert into public.members (display_name, idempotency_key) values ('تست-شبيه', 'idem-b');
-- وكمان بدون مفتاح (عميل قديم) — الـ null مابيتعارضش
insert into public.members (display_name, idempotency_key) values ('تست-شبيه', null);
insert into public.members (display_name, idempotency_key) values ('تست-شبيه', null);

select tests.assert(
  (select count(*) = 4 from public.members where display_name = 'تست-شبيه'),
  'نفس الاسم بمفاتيح مختلفة أو بدون مفتاح لسه مسموح (مش قيد على الاسم)');

-- ---------- تأكيد إن الـ unique بيرمي عند الإدراج المباشر لنفس المفتاح ----------
do $$
begin
  begin
    insert into public.members (display_name, idempotency_key) values ('تست-تكرار', 'idem-k1');
    raise exception 'ASSERTION FAILED: مفتاح مكرر اتقبل من غير ON CONFLICT!';
  exception
    when unique_violation then
      raise notice 'PASS (blocked as expected): unique index رفض مفتاح مكرر';
  end;
end $$;

-- تنظيف
delete from public.members where display_name in ('تست-تكرار', 'تست-شبيه');

\echo '✅ 21_member_idempotency_test: تم'
