-- Proves the online copy is private and behaves. Uses two made-up accounts
-- (A and B) that exist nowhere else, and deletes everything it wrote at the
-- end. Each finding is stashed in a setting, because the query runner only
-- returns the last statement's rows.

-- Account A pushes two records.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000c0a1","role":"authenticated"}', false);
select set_config('t.push1', public.caya_push('[
  {"kind":"person","id":"t-p1","data":{"name":"Test A"},"updated_at":1000,"v":10},
  {"kind":"att","id":"2026-01-01|t-p1","data":{"t":1},"updated_at":1000,"v":10}
]')::text, false);

-- POSITIVE CONTROL: A sees its own rows. If this is 0, every "B sees 0" below is meaningless.
select set_config('t.a_sees', (select count(*) from public.caya_pull(0) where id like 't-%' or id like '2026-01-01|t-%')::text, false);

-- An OLDER edit arriving late must lose, and hand back the stored version.
select set_config('t.stale', public.caya_push('[{"kind":"person","id":"t-p1","data":{"name":"OLD"},"updated_at":500,"v":10}]')::text, false);
select set_config('t.after_stale', (select data->>'name' from public.caya_pull(0) where id = 't-p1'), false);

-- A NEWER edit wins.
select set_config('t.newer', public.caya_push('[{"kind":"person","id":"t-p1","data":{"name":"Newer A"},"updated_at":2000,"v":10}]')::text, false);
select set_config('t.after_newer', (select data->>'name' from public.caya_pull(0) where id = 't-p1'), false);

-- A deletion is a tombstone the other device can see.
select set_config('t.del', public.caya_push('[{"kind":"att","id":"2026-01-01|t-p1","deleted":true,"updated_at":3000,"v":10}]')::text, false);
select set_config('t.tomb', (select deleted::text from public.caya_pull(0) where id = '2026-01-01|t-p1'), false);

-- The pull cursor only returns what is new.
select set_config('t.cursor_all', (select count(*) from public.caya_pull(0) where id like 't-%' or id like '2026-01-01|t-%')::text, false);
select set_config('t.cursor_max', (select max(seq) from public.caya_pull(0))::text, false);
select set_config('t.cursor_after', (select count(*) from public.caya_pull(current_setting('t.cursor_max')::bigint))::text, false);

-- Account B must see NOTHING of A's.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000c0b2","role":"authenticated"}', false);
select set_config('t.b_sees', (select count(*) from public.caya_pull(0))::text, false);
select set_config('t.b_direct', (select count(*) from caya.records)::text, false);
-- B writing a row under A's id must not reach A: owner is always the caller.
select set_config('t.b_push', public.caya_push('[{"kind":"person","id":"t-p1","data":{"name":"B WAS HERE"},"updated_at":999999,"v":10}]')::text, false);

-- Back to A: its record must be untouched by B.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000c0a1","role":"authenticated"}', false);
select set_config('t.a_after_b', (select data->>'name' from public.caya_pull(0) where id = 't-p1'), false);

reset role;

with cleanup as (
  delete from caya.records
  where owner in ('00000000-0000-4000-8000-00000000c0a1', '00000000-0000-4000-8000-00000000c0b2')
  returning 1
)
select
  current_setting('t.a_sees')        as a_sees_own,
  current_setting('t.stale')         as stale_push,
  current_setting('t.after_stale')   as name_after_stale,
  current_setting('t.after_newer')   as name_after_newer,
  current_setting('t.tomb')          as tombstone,
  current_setting('t.cursor_all')    as cursor_all,
  current_setting('t.cursor_after')  as cursor_after_max,
  current_setting('t.b_sees')        as b_pull_sees,
  current_setting('t.b_direct')      as b_select_sees,
  current_setting('t.a_after_b')     as a_name_after_b,
  (select count(*) from cleanup)     as rows_cleaned;
