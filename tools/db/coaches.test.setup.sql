-- The parts of Supabase that coaches.sql leans on, and the diary tables with
-- the policies they have on the live project.
create role anon; create role authenticated;
create schema auth;
create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;

create table et_profile (user_id uuid primary key, data jsonb, updated_at timestamptz);
create table et_days (user_id uuid, d date, data jsonb, updated_at timestamptz, primary key (user_id, d));
create table et_weights (user_id uuid, d date, kg numeric, bf numeric, smm numeric, smm_unit text,
  bone numeric, water numeric, updated_at timestamptz, src text, primary key (user_id, d));
do $$ declare t text; begin
  foreach t in array array['et_profile','et_days','et_weights'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy own on %I to authenticated using (user_id = (select auth.uid()))
                    with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;
