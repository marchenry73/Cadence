-- Must FAIL: a signed-in user cannot call the admin helpers directly.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c3","role":"authenticated"}', false);
select public.caya_admin_bootstrap('00000000-0000-4000-8000-0000000000c3', 'x@test.invalid', 'Hijack');
