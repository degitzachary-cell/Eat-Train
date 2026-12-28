-- Reminders by push notification. TrueCount only: nothing here touches the
-- other app's push_subscriptions, push-send or its keys.
--
-- et_push         one row per phone or browser that turned reminders on
-- et_push_config  the signing keys and the schedule's password, server only
-- et_push_due()   works out what to send now, and marks it as sent
-- cron job        calls the et-push function every five minutes

create table public.et_push (
  endpoint   text primary key,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  tz         text not null,
  -- Local times. Null is off.
  breakfast  time,
  lunch      time,
  dinner     time,
  weigh      time,
  weigh_dow  smallint check (weigh_dow between 0 and 6),   -- 0 is Sunday, null is every day
  sent       jsonb not null default '{}',                  -- kind -> local date and time last sent
  updated_at timestamptz not null default now(),
  -- The server posts to this address, so it has to be a real push service and
  -- not whatever a signed-in caller felt like typing.
  constraint et_push_endpoint_host check (length(endpoint) < 2000 and endpoint ~
    '^https://(fcm\.googleapis\.com|web\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)/'),
  -- An unknown zone raises here, on the way in. Left until et_push_due() it
  -- would raise there and stop everyone's reminders.
  constraint et_push_tz_known check ((timestamptz '2026-01-01 00:00+00' at time zone tz) is not null)
);
create index et_push_user on public.et_push (user_id);

alter table public.et_push enable row level security;
revoke all on public.et_push from anon, authenticated;
grant select, insert, update, delete on public.et_push to authenticated;
grant all on public.et_push to service_role;
create policy et_push_own on public.et_push for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- One row. The function makes its own signing keys the first time it runs and
-- keeps them here, so they are never typed, copied or committed. Losing them
-- means every phone has to turn reminders on again.
create table public.et_push_config (
  id          boolean primary key default true check (id),
  public_key  text,
  private_key text,
  cron_secret text not null default encode(extensions.gen_random_bytes(32), 'hex')
);
alter table public.et_push_config enable row level security;   -- and no policy: nobody but the server
revoke all on public.et_push_config from anon, authenticated;
grant select, update on public.et_push_config to service_role;
insert into public.et_push_config default values;

-- What is due now. A reminder is due for thirty minutes from its time, once a
-- day, and not at all if the thing is already logged. It is marked as sent in
-- the same statement that picks it, so two overlapping runs cannot both send.
-- The mark holds the time as well as the day: moving a reminder later re-arms it.
create function public.et_push_due(p_now timestamptz default now())
returns table (endpoint text, p256dh text, auth text, kind text)
language sql volatile set search_path = '' as $$
  with due as (
    select p.endpoint, r.kind, (l.day + r.at)::text as mark
    from public.et_push p
    cross join lateral (select (p_now at time zone p.tz) as ts, (p_now at time zone p.tz)::date as day) l
    cross join lateral (values
      ('breakfast', p.breakfast), ('lunch', p.lunch), ('dinner', p.dinner), ('weigh', p.weigh)
    ) r(kind, at)
    where r.at is not null
      and l.ts >= l.day + r.at and l.ts < l.day + r.at + interval '30 minutes'
      and p.sent ->> r.kind is distinct from (l.day + r.at)::text
      and (r.kind <> 'weigh' or p.weigh_dow is null or p.weigh_dow = extract(dow from l.day))
      and case when r.kind = 'weigh' then
        not exists (select 1 from public.et_weights w where w.user_id = p.user_id and w.d = l.day)
      else
        not exists (select 1 from public.et_days d where d.user_id = p.user_id and d.d = l.day
          and jsonb_typeof(d.data #> array['meals', r.kind]) = 'array'
          and d.data #> array['meals', r.kind] <> '[]'::jsonb)
      end
  ), marks as (
    select due.endpoint, jsonb_object_agg(due.kind, due.mark) as sent from due group by 1
  ), marked as (
    update public.et_push p set sent = p.sent || m.sent
    from marks m where p.endpoint = m.endpoint and not p.sent @> m.sent
    returning p.endpoint, p.p256dh, p.auth
  )
  select marked.endpoint, marked.p256dh, marked.auth, due.kind
  from marked join due on due.endpoint = marked.endpoint
$$;
revoke all on function public.et_push_due(timestamptz) from public, anon, authenticated;
grant execute on function public.et_push_due(timestamptz) to service_role;

-- Nothing is called until somebody has turned a reminder on.
select cron.schedule('et-push', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://lsrxqviwgqjpuzzcqcpu.supabase.co/functions/v1/et-push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', c.cron_secret),
    body := '{}'::jsonb)
  from public.et_push_config c
  where exists (select 1 from public.et_push)
$$);
