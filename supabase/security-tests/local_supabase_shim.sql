-- Local stand-in for what every Supabase project already provides, so the migrations and their
-- security tests can run against plain Postgres (PGlite) in the automated test suite.
-- NEVER apply this to a real Supabase project: there, these objects already exist.
--
-- It mirrors the parts the ClearSpend migration depends on:
--  - the API roles (anon, authenticated, service_role) PostgREST switches to per request;
--  - auth.users, auth.uid() and auth.jwt(), which read the request's JWT claims the same way
--    Supabase's own functions do (from the `request.jwt.claims` setting);
--  - Supabase's default privileges, which GRANT ALL on new public tables and functions to the
--    API roles. Mirroring them matters: the migration must take away what it doesn't want.
--    Projects created since May 2026 have no such grants: src/test/pgliteSupabase.ts can remove
--    them, and src/sync/database.test.ts runs the checks both ways.

create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;

create schema auth;

create table auth.users (
  id uuid primary key,
  email text
);

create function auth.uid() returns uuid
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

create function auth.jwt() returns jsonb
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')
  )::jsonb
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
