-- A coach accepts each person before seeing anything of theirs. Applied to
-- Supabase as the migration `et_coach_accept`, after coaches.sql.
--
-- Until now a row in et_coach_links was the permission. It is now a request,
-- and becomes the permission when accepted_at is set. Only the coach it names
-- can set it. Choosing a different coach clears it, so nobody inherits an
-- acceptance.

alter table public.et_coach_links add column accepted_at timestamptz;

-- As before, with whether the caller's coach has accepted, and, for a coach,
-- how many people are waiting on them.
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
                                'accepted', l.accepted_at is not null)
        from public.et_coach_links l join public.et_coaches c on c.id = l.coach_id
       where l.user_id = auth.uid()))
$$;

-- Ask a coach, change coach, or, with null, take it back.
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
          coach_id = excluded.coach_id;
  end if;
  return public.et_coach_state();
end $$;

-- Someone who is waiting is a name and an address to recognise them by, and
-- nothing out of their diary.
create or replace function public.et_coach_people() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', l.user_id, 'name', l.name, 'email', u.email, 'since', l.since,
      'accepted', l.accepted_at is not null,
      'kg', case when l.accepted_at is not null then (
        select w.kg from public.et_weights w
         where w.user_id = l.user_id order by w.d desc limit 1) end,
      'logged', case when l.accepted_at is not null then coalesce((
        select jsonb_agg(d.d order by d.d) from public.et_days d
         where d.user_id = l.user_id and d.d >= current_date - 90
           and jsonb_path_exists(d.data, '$.meals.*[*]')), '[]'::jsonb) else '[]'::jsonb end
    ) order by lower(l.name)), '[]'::jsonb)
    from public.et_coach_links l
    join auth.users u on u.id = l.user_id
   where l.coach_id = public.et_caller_coach_id()
$$;

create or replace function public.et_coach_person(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.et_coach_links l
                  where l.user_id = p_user and l.coach_id = public.et_caller_coach_id()
                    and l.accepted_at is not null) then
    raise exception 'This person is not sharing with you' using errcode = '42501';
  end if;
  return jsonb_build_object(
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

-- The coach's answer to a request, and only to one that is still waiting on
-- them. Declining removes it, so the person is free to choose again. Returns
-- the list as it now stands.
create function public.et_answer_person(p_user uuid, p_accept boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_coach uuid := public.et_caller_coach_id();
begin
  if p_accept then
    update public.et_coach_links set accepted_at = now()
     where user_id = p_user and coach_id = v_coach and accepted_at is null;
  elsif not p_accept then
    delete from public.et_coach_links
     where user_id = p_user and coach_id = v_coach and accepted_at is null;
  end if;
  if not found then
    raise exception 'That request is no longer there' using errcode = 'P0002';
  end if;
  return public.et_coach_people();
end $$;

-- Replacing a function keeps its grants. The new one starts open to everyone.
revoke execute on function public.et_answer_person(uuid, boolean) from public, anon, authenticated;
grant execute on function public.et_answer_person(uuid, boolean) to authenticated;
