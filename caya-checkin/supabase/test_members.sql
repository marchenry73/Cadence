-- Membership privacy, with made-up ids that exist nowhere else. Cleans up after
-- itself in the final statement.

-- Setup as the database owner: one test ministry, two members, one outsider.
insert into caya.ministries (id, name) values ('00000000-0000-4000-8000-0000000000f1', 'TEST MINISTRY');
insert into caya.members (ministry_id, user_id, email, role) values
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000a1', 'a@test.invalid', 'admin'),
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000a2', 'b@test.invalid', 'member');

-- Member A (admin) pushes.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}', false);
select set_config('t.push', public.caya_push('[{"kind":"person","id":"tm-p1","data":{"name":"Shared"},"updated_at":1000,"v":10}]')::text, false);

-- Member B, a different person in the SAME ministry, sees it. This is the point of 002.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}', false);
select set_config('t.b_sees', (select count(*) from public.caya_pull(0) where id = 'tm-p1')::text, false);
select set_config('t.b_members', (select count(*) from caya.members)::text, false);

-- An outsider, signed in but in no ministry: the pull is refused outright.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c3","role":"authenticated"}', false);
select set_config('t.out_direct', (select count(*) from caya.records)::text, false);
select set_config('t.out_members', (select count(*) from caya.members)::text, false);
select set_config('t.out_ministries', (select count(*) from caya.ministries)::text, false);

reset role;
with r as (delete from caya.records where ministry = '00000000-0000-4000-8000-0000000000f1' returning 1),
     m as (delete from caya.ministries where id = '00000000-0000-4000-8000-0000000000f1' returning 1)
select
  current_setting('t.push')         as a_push,
  current_setting('t.b_sees')       as other_member_sees,
  current_setting('t.b_members')    as other_member_sees_members,
  current_setting('t.out_direct')   as outsider_rows,
  current_setting('t.out_members')  as outsider_members,
  current_setting('t.out_ministries') as outsider_ministries,
  (select count(*) from r)          as records_cleaned,
  (select count(*) from m)          as ministries_cleaned;
