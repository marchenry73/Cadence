-- Must FAIL: anonymous callers cannot call the push function.
set role anon;
select public.caya_push('[{"kind":"person","id":"x","data":{},"updated_at":1}]');
