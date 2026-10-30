-- Must FAIL: signed in, but not in any ministry.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c3","role":"authenticated"}', false);
select count(*) from public.caya_pull(0);
