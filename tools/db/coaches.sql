-- Coaches, and who shares with them. Applied to Supabase as the migration
-- `et_coaches`; kept here for the record.
--
-- No policy on the five diary tables changes, and none should. The app syncs
-- with `et_days?select=…` and no user filter, and relies on row-level security
-- to return one person's rows. A policy letting a coach select a client's rows
-- would make the coach's own phone pull the client's diary into its own and
-- upload it again as the coach's. So a coach reads through the functions below
-- and in no other way.
--
-- A coach is known by a confirmed email address. The address is never sent to
-- anyone, and is not in this file, because this repository is public. To add one:
--   insert into public.et_coaches (email, name) values ('<address>', '<name>');

create table public.et_coaches (
  id         uuid primary key default gen_random_uuid(),
  email      text not null unique check (email = lower(email)),
  name       text not null check (length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now()
);

-- One coach each. A row is the permission; deleting it withdraws it.
create table public.et_coach_links (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  coach_id uuid not null references public.et_coaches(id) on delete cascade,
  name     text not null check (length(btrim(name)) between 1 and 60),
  since    timestamptz not null default now()
);
create index et_coach_links_coach on public.et_coach_links (coach_id);

-- Closed to the API entirely: no policies and no grants.
alter table public.et_coaches     enable row level security;
alter table public.et_coach_links enable row level security;
revoke all on public.et_coaches, public.et_coach_links from public, anon, authenticated;

-- The coach the caller is, or null.
create function public.et_caller_coach_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select c.id
    from public.et_coaches c
    join auth.users u on lower(u.email) = c.email
   where u.id = auth.uid() and u.email_confirmed_at is not null
$$;

-- What the app needs to know at sign-in: whether the caller coaches, who they
-- can choose, and who they have chosen. Names and ids, never an address.
create function public.et_coach_state() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'is_coach', public.et_caller_coach_id() is not null,
    'coaches', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.name)
        from public.et_coaches c
       where c.id is distinct from public.et_caller_coach_id()), '[]'::jsonb),
    'mine', (
      select jsonb_build_object('id', c.id, 'name', c.name, 'as', l.name, 'since', l.since)
        from public.et_coach_links l join public.et_coaches c on c.id = l.coach_id
       where l.user_id = auth.uid()))
$$;

-- Choose a coach, change coach, or, with null, stop sharing.
create function public.et_choose_coach(p_coach uuid, p_name text default null) returns jsonb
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
          coach_id = excluded.coach_id;
  end if;
  return public.et_coach_state();
end $$;

-- The caller's people, with enough to see who has gone quiet.
create function public.et_coach_people() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', l.user_id, 'name', l.name, 'email', u.email, 'since', l.since,
      'kg', (select w.kg from public.et_weights w
              where w.user_id = l.user_id order by w.d desc limit 1),
      'logged', coalesce((
        select jsonb_agg(d.d order by d.d) from public.et_days d
         where d.user_id = l.user_id and d.d >= current_date - 90
           and jsonb_path_exists(d.data, '$.meals.*[*]')), '[]'::jsonb)
    ) order by lower(l.name)), '[]'::jsonb)
    from public.et_coach_links l
    join auth.users u on u.id = l.user_id
   where l.coach_id = public.et_caller_coach_id()
$$;

-- One person's data, if they share with the caller at this moment: body and
-- settings, weigh-ins, and ninety days of diary. Not their saved foods,
-- recipes or recent searches, which a review does not need.
create function public.et_coach_person(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.et_coach_links l
                  where l.user_id = p_user and l.coach_id = public.et_caller_coach_id()) then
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

-- Supabase grants every new function to everyone, so each is taken back first.
revoke execute on function public.et_caller_coach_id(), public.et_coach_state(),
  public.et_choose_coach(uuid, text), public.et_coach_people(), public.et_coach_person(uuid)
  from public, anon, authenticated;
grant execute on function public.et_coach_state(), public.et_choose_coach(uuid, text),
  public.et_coach_people(), public.et_coach_person(uuid) to authenticated;
