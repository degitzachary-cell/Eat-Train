-- What a coach decides for a person who shares with them. Applied to Supabase
-- as the migration `et_coach_settings`, after coaches_accept.sql.
--
-- The settings are kept on the link and never written into the person's own
-- profile from here. That is one row, last write wins, so a coach writing to it
-- could replace a day's changes made on the person's phone. Their app reads
-- these at sign-in and on coming back to the front, and copies them in itself.
--
-- They go when the link goes. The person keeps the values and can change them.

alter table public.et_coach_links add column settings jsonb;

create or replace function public.et_coach_state() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'is_coach', public.et_caller_coach_id() is not null,
    'waiting', (
      select count(*) from public.et_coach_links l
       where l.coach_id = public.et_caller_coach_id() and l.accepted_at is null),
    'coaches', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.name)
        from public.et_coaches c
       where c.id is distinct from public.et_caller_coach_id()), '[]'::jsonb),
    'mine', (
      select jsonb_build_object('id', c.id, 'name', c.name, 'as', l.name, 'since', l.since,
                                'accepted', l.accepted_at is not null,
                                'set', l.settings)
        from public.et_coach_links l join public.et_coaches c on c.id = l.coach_id
       where l.user_id = auth.uid()))
$$;

create or replace function public.et_choose_coach(p_coach uuid, p_name text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_coach is null then
    delete from public.et_coach_links where user_id = auth.uid();
  else
    if p_coach = public.et_caller_coach_id() then
      raise exception 'You cannot coach yourself' using errcode = '22023';
    end if;
    insert into public.et_coach_links as l (user_id, coach_id, name)
    values (auth.uid(), p_coach, btrim(coalesce(p_name, '')))
    on conflict (user_id) do update
      set name = excluded.name,
          since = case when l.coach_id = excluded.coach_id then l.since else now() end,
          accepted_at = case when l.coach_id = excluded.coach_id then l.accepted_at end,
          settings = case when l.coach_id = excluded.coach_id then l.settings end,
          coach_id = excluded.coach_id;
  end if;
  return public.et_coach_state();
end $$;

create or replace function public.et_coach_person(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.et_coach_links l
                  where l.user_id = p_user and l.coach_id = public.et_caller_coach_id()
                    and l.accepted_at is not null) then
    raise exception 'This person is not sharing with you' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'set',     (select l.settings from public.et_coach_links l where l.user_id = p_user),
    'profile', (select p.data -> 'p' from public.et_profile p where p.user_id = p_user),
    'coach',   (select p.data -> 'coach' from public.et_profile p where p.user_id = p_user),
    'weights', coalesce((
      select jsonb_agg(jsonb_build_object('d', w.d, 'kg', w.kg, 'bf', w.bf, 'smm', w.smm,
                                          'smmUnit', w.smm_unit, 'bone', w.bone, 'water', w.water)
                       order by w.d)
        from public.et_weights w where w.user_id = p_user), '[]'::jsonb),
    'days', coalesce((
      select jsonb_object_agg(d.d, d.data) from public.et_days d
       where d.user_id = p_user and d.d >= current_date - 90), '{}'::jsonb));
end $$;

-- Seven settings, all of them every time, so there is no half-set person. Only
-- for someone the caller has accepted.
create function public.et_set_person(p_user uuid, p_goal text, p_ppk numeric, p_fpk numeric, p_periodise text,
                                     p_weekly boolean, p_formula text, p_measured boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_set jsonb;
begin
  if (p_goal in ('cut', 'lean', 'maintain', 'gain') and p_ppk between 0.8 and 3.5 and p_fpk between 0.4 and 2
      and p_periodise in ('off', 'mod', 'strong')
      and p_formula in ('auto', 'mifflin', 'katch', 'tissue')
      and p_weekly is not null and p_measured is not null) is not true then
    raise exception 'Those settings are out of range' using errcode = '22023';
  end if;
  update public.et_coach_links
     set settings = jsonb_build_object('goal', p_goal, 'ppk', p_ppk, 'fpk', p_fpk, 'periodise', p_periodise,
                                       'weekly', p_weekly, 'formula', p_formula, 'measured', p_measured)
   where user_id = p_user and coach_id = public.et_caller_coach_id() and accepted_at is not null
  returning settings into v_set;
  if not found then
    raise exception 'This person is not sharing with you' using errcode = '42501';
  end if;
  return v_set;
end $$;

revoke execute on function public.et_set_person(uuid, text, numeric, numeric, text, boolean, text, boolean)
  from public, anon, authenticated;
grant execute on function public.et_set_person(uuid, text, numeric, numeric, text, boolean, text, boolean)
  to authenticated;
