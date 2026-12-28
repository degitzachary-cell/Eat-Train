insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a', 'Coach@Example.com', now()),
  ('00000000-0000-0000-0000-00000000000b', 'other@example.com', now()),
  ('00000000-0000-0000-0000-000000000001', 'one@example.com', now()),
  ('00000000-0000-0000-0000-000000000002', 'two@example.com', now()),
  ('00000000-0000-0000-0000-00000000000f', 'unconfirmed@example.com', null);
insert into et_coaches (id, email, name) values
  ('c0000000-0000-0000-0000-00000000000a', 'coach@example.com', 'Coach A'),
  ('c0000000-0000-0000-0000-00000000000b', 'other@example.com', 'Coach B'),
  ('c0000000-0000-0000-0000-00000000000f', 'unconfirmed@example.com', 'Coach F');
insert into et_profile select id, '{"p":{"wt":70},"coach":{"on":false},"fav":["secret"]}', now() from auth.users;
insert into et_weights (user_id, d, kg) select id, current_date - n, 70 + n from auth.users, generate_series(0, 2) n;
insert into et_days select id, current_date - n,
  case when n = 1 then '{"meals":{"breakfast":[],"lunch":[]}}'::jsonb
       else '{"meals":{"breakfast":[],"lunch":[{"name":"Toast","kj":500}]}}'::jsonb end, now()
  from auth.users, unnest(array[0, 1, 2, 200]) n;

create function be(who text) returns void language sql as $$
  select set_config('request.uid', '00000000-0000-0000-0000-0000000000' || who, false) $$;
create function ok(what text, pass boolean) returns void language plpgsql as $$
begin if pass is not true then raise exception 'FAILED: %', what; end if; end $$;
create function refused(what text, q text) returns void language plpgsql as $$
declare worked boolean := false;
begin
  begin execute q; worked := true; exception when others then null; end;
  if worked then raise exception 'FAILED, was allowed: %', what; end if;
end $$;

set role authenticated;

select be('01');
select ok('a person is offered the coaches', jsonb_array_length(et_coach_state()->'coaches') = 3);
select ok('no address is sent', et_coach_state()::text not like '%@%');
select ok('a person is not a coach', (et_coach_state()->>'is_coach')::boolean = false);
select ok('nobody chosen yet', et_coach_state()->'mine' = 'null'::jsonb);
select refused('read coaches', 'select * from et_coaches');
select refused('read links', 'select * from et_coach_links');
select refused('write a link', $$insert into et_coach_links values
  ('00000000-0000-0000-0000-000000000002','c0000000-0000-0000-0000-00000000000a','x')$$);
select refused('make yourself a coach', $$insert into et_coaches (email,name) values ('one@example.com','x')$$);
select refused('the internal helper', 'select et_caller_coach_id()');
select ok('a person who is not a coach has no people', et_coach_people() = '[]'::jsonb);
select refused('a person reads another', $$select et_coach_person('00000000-0000-0000-0000-000000000002')$$);
select refused('a person reads themselves as a coach', $$select et_coach_person('00000000-0000-0000-0000-000000000001')$$);

select be('0a');
select ok('address case does not matter', (et_coach_state()->>'is_coach')::boolean);
select ok('a coach is not offered themselves', jsonb_array_length(et_coach_state()->'coaches') = 2);
select refused('coach themselves', $$select et_choose_coach('c0000000-0000-0000-0000-00000000000a','me')$$);
select ok('nobody shares yet', et_coach_people() = '[]'::jsonb);
select refused('before being chosen', $$select et_coach_person('00000000-0000-0000-0000-000000000001')$$);

select be('01');
select refused('a blank name', $$select et_choose_coach('c0000000-0000-0000-0000-00000000000a','  ')$$);
select refused('a coach who does not exist', $$select et_choose_coach('c0000000-0000-0000-0000-000000000099','One')$$);
select ok('choosing works', et_choose_coach('c0000000-0000-0000-0000-00000000000a',' One ')->'mine'->>'as' = 'One');

select ok('it is a request until accepted', et_coach_state()->'mine'->'accepted' = 'false'::jsonb);
select refused('a person accepts themselves', $$select et_answer_person('00000000-0000-0000-0000-000000000001', true)$$);

select be('0b');
select refused('another coach accepts', $$select et_answer_person('00000000-0000-0000-0000-000000000001', true)$$);
select refused('another coach declines', $$select et_answer_person('00000000-0000-0000-0000-000000000001', false)$$);
select ok('nobody is waiting on another coach', et_coach_state()->'waiting' = '0'::jsonb);

select be('0a');
select refused('setting before accepting', $$select et_set_person('00000000-0000-0000-0000-000000000001', 'lean', 2, 1, 'mod', true, 'auto', false)$$);
select ok('one waiting', et_coach_state()->'waiting' = '1'::jsonb);
select ok('a request is a name and an address', et_coach_people()->0->>'name' = 'One'
  and et_coach_people()->0->>'email' = 'one@example.com' and et_coach_people()->0->'accepted' = 'false'::jsonb);
select ok('and nothing from the diary', et_coach_people()->0->'kg' = 'null'::jsonb
  and et_coach_people()->0->'logged' = '[]'::jsonb);
select refused('reading before accepting', $$select et_coach_person('00000000-0000-0000-0000-000000000001')$$);
select refused('an answer that is neither', $$select et_answer_person('00000000-0000-0000-0000-000000000001', null)$$);
select refused('accepting someone who never asked', $$select et_answer_person('00000000-0000-0000-0000-000000000002', true)$$);
select ok('declining clears it', et_answer_person('00000000-0000-0000-0000-000000000001', false) = '[]'::jsonb);
select refused('accepting after declining', $$select et_answer_person('00000000-0000-0000-0000-000000000001', true)$$);

select be('01');
select ok('the person is free to choose again', et_coach_state()->'mine' = 'null'::jsonb);
select et_choose_coach('c0000000-0000-0000-0000-00000000000a', 'One');

select be('0a');
select ok('accepting works', et_answer_person('00000000-0000-0000-0000-000000000001', true)->0->'accepted' = 'true'::jsonb);
select ok('nobody left waiting', et_coach_state()->'waiting' = '0'::jsonb);
select ok('a coach sets seven things', (et_set_person('00000000-0000-0000-0000-000000000001', 'lean', 2, 1, 'mod', true, 'auto', false)->>'ppk')::numeric = 2);
select ok('and reads them back', et_coach_person('00000000-0000-0000-0000-000000000001')->'set'->>'periodise' = 'mod');
select refused('a goal that is not offered', $$select et_set_person('00000000-0000-0000-0000-000000000001', 'bulk', 2, 1, 'mod', true, 'auto', false)$$);
select refused('protein out of range', $$select et_set_person('00000000-0000-0000-0000-000000000001', 'lean', 9, 1, 'mod', true, 'auto', false)$$);
select refused('a value that is not offered', $$select et_set_person('00000000-0000-0000-0000-000000000001', 'lean', 2, 1, '<b>', true, 'auto', false)$$);
select refused('a missing value', $$select et_set_person('00000000-0000-0000-0000-000000000001', 'lean', 2, 1, 'mod', null, 'auto', false)$$);
select refused('setting for someone who never asked', $$select et_set_person('00000000-0000-0000-0000-000000000002', 'lean', 2, 1, 'mod', true, 'auto', false)$$);
select be('0b');
select refused('another coach setting', $$select et_set_person('00000000-0000-0000-0000-000000000001', 'lean', 2, 1, 'mod', true, 'auto', false)$$);
select be('01');
select refused('a person setting through the coach''s function', $$select et_set_person('00000000-0000-0000-0000-000000000001', 'lean', 2, 1, 'mod', true, 'auto', false)$$);
select ok('the person is told what was set', et_coach_state()->'mine'->'set'->'weekly' = 'true'::jsonb);
select be('0a');
select refused('declining someone already accepted', $$select et_answer_person('00000000-0000-0000-0000-000000000001', false)$$);
select be('01');
select ok('a new name keeps the acceptance',
  et_choose_coach('c0000000-0000-0000-0000-00000000000a', 'Uno')->'mine'->'accepted' = 'true'::jsonb);
select ok('and the settings', et_coach_state()->'mine'->'set'->'ppk' = '2'::jsonb);

select be('0a');
select ok('the coach has one person', jsonb_array_length(et_coach_people()) = 1);
select ok('days with nothing in them do not count', jsonb_array_length(et_coach_people()->0->'logged') = 2);
select ok('latest weight', (et_coach_people()->0->>'kg')::numeric = 70);
select ok('the diary, ninety days of it',
  (select count(*) from jsonb_object_keys(et_coach_person('00000000-0000-0000-0000-000000000001')->'days')) = 3);
select ok('weigh-ins', jsonb_array_length(et_coach_person('00000000-0000-0000-0000-000000000001')->'weights') = 3);
select ok('nothing beyond what is promised',
  et_coach_person('00000000-0000-0000-0000-000000000001')::text not like '%secret%');
select refused('someone who did not choose them', $$select et_coach_person('00000000-0000-0000-0000-000000000002')$$);
select ok('the coach''s own sync still sees only their own days', (select count(*) from et_days) = 4
  and (select count(distinct user_id) from et_days) = 1 and (select count(*) from et_weights) = 3
  and (select count(*) from et_profile) = 1);

select be('0b');
select refused('another coach', $$select et_coach_person('00000000-0000-0000-0000-000000000001')$$);
select ok('another coach sees nobody', et_coach_people() = '[]'::jsonb);

select be('0f');
select ok('an unconfirmed address is not a coach', (et_coach_state()->>'is_coach')::boolean = false);

select be('01');
select et_choose_coach('c0000000-0000-0000-0000-00000000000b', 'One');
select be('0a');
select refused('the old coach after a change', $$select et_coach_person('00000000-0000-0000-0000-000000000001')$$);
select ok('settings do not follow to a new coach', et_coach_state()->'mine'->'set' = 'null'::jsonb) from (select be('01')) x;
select be('0b');
select refused('the new coach before accepting', $$select et_coach_person('00000000-0000-0000-0000-000000000001')$$);
select et_answer_person('00000000-0000-0000-0000-000000000001', true);
select ok('the new coach can', et_coach_person('00000000-0000-0000-0000-000000000001') is not null);
select be('01');
select ok('stopping works', et_choose_coach(null)->'mine' = 'null'::jsonb);
select be('0b');
select refused('after sharing stops', $$select et_coach_person('00000000-0000-0000-0000-000000000001')$$);

select set_config('request.uid', '', false);
select refused('choosing with no session', $$select et_choose_coach('c0000000-0000-0000-0000-00000000000a','x')$$);
reset role; set role anon;
select refused('state, signed out', 'select et_coach_state()');
select refused('people, signed out', 'select et_coach_people()');
select refused('person, signed out', $$select et_coach_person('00000000-0000-0000-0000-000000000001')$$);
select refused('answer, signed out', $$select et_answer_person('00000000-0000-0000-0000-000000000001', true)$$);
select refused('set, signed out', $$select et_set_person('00000000-0000-0000-0000-000000000001', 'lean', 2, 1, 'mod', true, 'auto', false)$$);
select refused('choose, signed out', $$select et_choose_coach(null)$$);
