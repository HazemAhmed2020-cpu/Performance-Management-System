-- ============================================================
-- CTPM — بيئة الاختبار المحلية فقط (لا تُشغّل على Supabase!)
-- تحاكي: أدوار Supabase + auth.users + auth.uid() + الصلاحيات الافتراضية
-- ============================================================

-- أدوار Supabase
do $$ begin
  if not exists (select from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end $$;

grant anon, authenticated, service_role to postgres;

-- stub لـ auth (يوجد فعلياً على Supabase)
create schema if not exists auth;

create table if not exists auth.users (
  id         uuid primary key,
  email      text not null unique,
  created_at timestamptz not null default now()
);

create or replace function auth.uid()
returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

-- محاكاة منح Supabase الافتراضية على public
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema public
  to anon, authenticated, service_role;
alter default privileges in schema public
  grant select, insert, update, delete on tables to anon, authenticated, service_role;
grant execute on all functions in schema public
  to anon, authenticated, service_role;
alter default privileges in schema public
  grant execute on functions to anon, authenticated, service_role;

-- helper للاختبارات
create schema if not exists tests;
grant usage on schema tests to anon, authenticated, service_role;
create or replace function tests.assert(p_cond boolean, p_msg text)
returns void language plpgsql as $$
begin
  if p_cond is not true then
    raise exception 'ASSERTION FAILED: %', p_msg;
  end if;
  raise notice 'PASS: %', p_msg;
end $$;
grant execute on function tests.assert(boolean, text) to anon, authenticated, service_role;

create or replace function tests.expect_error(p_sql text, p_msg text)
returns void language plpgsql as $$
begin
  begin
    execute p_sql;
    raise exception 'ASSERTION FAILED (expected error): %', p_msg;
  exception
    when others then
      if sqlerrm like 'ASSERTION FAILED%' then
        raise exception '%', sqlerrm;  -- لا تبتلع فشل الـ assertion نفسه
      end if;
      raise notice 'PASS (blocked as expected): % — %', p_msg, sqlerrm;
  end;
end $$;
grant execute on function tests.expect_error(text, text) to anon, authenticated, service_role;
