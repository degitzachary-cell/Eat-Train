-- Tells a coach when somebody picks them. Run after et_push.sql and after the
-- migration that creates et_coaches and et_coach_links.
--
-- It reaches every device the coach has turned reminders on for, through the
-- same et-push function the schedule uses.

create function public.et_push_coach_joined() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_coach uuid;
begin
  -- A coach is an email on a list. Only an account that has confirmed that
  -- email is the coach. Picking yourself is not news.
  select u.id into v_coach
  from public.et_coaches c join auth.users u on lower(u.email) = c.email
  where c.id = new.coach_id and u.email_confirmed_at is not null and u.id <> new.user_id;

  if v_coach is not null then
    perform net.http_post(
      url := 'https://lsrxqviwgqjpuzzcqcpu.supabase.co/functions/v1/et-push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', c.cron_secret),
      body := jsonb_build_object('joined', jsonb_build_object('coach', v_coach, 'name', left(new.name, 60))))
    from public.et_push_config c
    where exists (select 1 from public.et_push p where p.user_id = v_coach);
  end if;
  return null;
exception when others then
  -- A nudge that fails must never stop somebody choosing their coach.
  raise warning 'et_push_coach_joined: %', sqlerrm;
  return null;
end $$;
revoke all on function public.et_push_coach_joined() from public, anon, authenticated;

create trigger et_push_joined_new after insert on public.et_coach_links
  for each row execute function public.et_push_coach_joined();
-- Saving a new name is an update too, and is not somebody joining.
create trigger et_push_joined_moved after update of coach_id on public.et_coach_links
  for each row when (old.coach_id is distinct from new.coach_id)
  execute function public.et_push_coach_joined();
