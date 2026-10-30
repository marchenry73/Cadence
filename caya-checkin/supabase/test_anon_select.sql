-- Must FAIL with permission denied: anonymous callers cannot read the table.
set role anon;
select count(*) from caya.records;
