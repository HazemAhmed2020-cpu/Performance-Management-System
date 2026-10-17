-- ============================================================
-- CTPM — 0007 مخزن جلسة بوابة واتساب في Neon
-- ------------------------------------------------------------
-- ليه؟ عشان الاستضافة تقدر تموت/tعمل restart وترجع البوابة تدخل واتساب
-- لوحدها من غير QR ولا كود اقتران جديد — الجلسة بتتنزل من الجدول ده عند الإقلاع
-- وبتترفع له كل 45 ثانية وبعد كل اتصال ناجح.
--
-- الأمان: الدور wa_creds_role ليه صلاحية على جدول wa_creds **بس** —
-- حتى لو اتسرّب الـ connection string، مفيش وصول لبيانات المنصة.
--
-- الباسورد مولّد عشوائيًا وجاهز مكانه تحت — لو حبيت غيّره، غيّره في
-- السطر بتاع create role وفي CREDS_DB_URL اللي هتحطه في الاستضافة بنفس القيمة.
-- ============================================================

create table if not exists public.wa_creds (
  id         text primary key,          -- اسم الملف جوّه .baileys_auth
  data       text not null,             -- محتويات الملف base64
  updated_at timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'wa_creds_role') then
    execute 'create role wa_creds_role login password ''a3f8c1d9e2b746509c8d1e2f3a4b5c6d''';
  end if;
end $$;

grant usage on schema public to wa_creds_role;
grant select, insert, update on public.wa_creds to wa_creds_role;

-- ✅ تحقق بعد التنفيذ:
-- select id, length(data) as bytes, updated_at from public.wa_creds order by id;
-- (قبل أول اقتران هتلاقيه فاضي — طبيعي. بعد الاقتران هتمتلئ ملفات الجلسة.)
