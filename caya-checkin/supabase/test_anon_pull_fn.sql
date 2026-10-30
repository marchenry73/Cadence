-- Must FAIL: signed-in role but no identity (auth.uid() is null) is refused, not given everyone's rows.
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated"}', false);
select count(*) from public.caya_pull(0);
