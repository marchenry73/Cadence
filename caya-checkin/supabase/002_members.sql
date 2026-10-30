-- CAYA: several people, one ministry.
--
-- 001 gave every signed-in account its own private rows, which meant sharing
-- only worked if everybody used the same email and password. March wanted to
-- add people from inside the app instead, each with their own sign-in, all
-- seeing the same data. So rows now belong to a MINISTRY, and a person reaches
-- them by being a member of it.
--
-- Written against an empty table (nothing had been uploaded when this was
-- written), so records are recreated rather than migrated.
--
-- Creating sign-ins is done by the caya-users edge function with the service
-- role, never by the app directly: that is what lets an admin add a person with
-- no confirmation email, while nobody else can create anything at all.

create table if not exists caya.ministries (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(name) between 1 and 120),
  created_at timestamptz not null default now()
);

create table if not exists caya.members (
  ministry_id uuid not null references caya.ministries (id) on delete cascade,
  user_id     uuid not null,
  email       text not null,
  role        text not null check (role in ('admin', 'member')),
  added_at    timestamptz not null default now(),
  primary key (ministry_id, user_id)
);

-- One ministry per person keeps "which data am I looking at" unambiguous.
create unique index if not exists members_one_ministry on caya.members (user_id);

/**
 * The caller's ministry, or null.
 *
 * SECURITY DEFINER so it can read caya.members without granting that table to
 * everyone. It returns null for an anonymous caller (auth.uid() is null), and
 * every policy compares against it, so null matches nothing.
 */
create or replace function caya.my_ministry()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.ministry_id from caya.members m where m.user_id = auth.uid()
$$;

revoke all on function caya.my_ministry() from public, anon;
grant execute on function caya.my_ministry() to authenticated;

-- Records move from owner to ministry. The table was empty.
drop table if exists caya.records;
create table caya.records (
  ministry   uuid    not null references caya.ministries (id) on delete cascade,
  kind       text    not null check (kind in
               ('person', 'att', 'session', 'prayer', 'leader', 'setting', 'keys')),
  id         text    not null check (length(id) between 1 and 200),
  data       jsonb,
  deleted    boolean not null default false,
  updated_at bigint  not null,
  seq        bigint  not null default nextval('caya.record_seq'),
  v          integer not null default 0,
  primary key (ministry, kind, id),
  constraint record_size check (data is null or pg_column_size(data) < 65536)
);
create index records_ministry_seq on caya.records (ministry, seq);

alter table caya.records enable row level security;
alter table caya.members enable row level security;
alter table caya.ministries enable row level security;

create policy records_select on caya.records for select to authenticated
  using (ministry = caya.my_ministry());
create policy records_insert on caya.records for insert to authenticated
  with check (ministry = caya.my_ministry());
create policy records_update on caya.records for update to authenticated
  using (ministry = caya.my_ministry()) with check (ministry = caya.my_ministry());

-- Members may see who else is in their own ministry, and change nothing.
drop policy if exists members_select on caya.members;
create policy members_select on caya.members for select to authenticated
  using (ministry_id = caya.my_ministry());
drop policy if exists ministries_select on caya.ministries;
create policy ministries_select on caya.ministries for select to authenticated
  using (id = caya.my_ministry());

revoke all on caya.records, caya.members, caya.ministries from public, anon;
grant select, insert, update on caya.records to authenticated;
grant select on caya.members, caya.ministries to authenticated;

create or replace function public.caya_push(rows jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  mine uuid := caya.my_ministry();
  r jsonb;
  stored caya.records%rowtype;
  answer jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if mine is null then
    raise exception 'this sign-in does not belong to a ministry' using errcode = '42501';
  end if;
  if jsonb_typeof(rows) <> 'array' or jsonb_array_length(rows) > 500 then
    raise exception 'push takes an array of at most 500 rows' using errcode = '22023';
  end if;

  -- Serialise pushes per ministry so sequence order is commit order.
  perform pg_advisory_xact_lock(hashtextextended(mine::text, 0));

  for r in select * from jsonb_array_elements(rows) loop
    insert into caya.records as t (ministry, kind, id, data, deleted, updated_at, v)
    values (
      mine,
      r->>'kind',
      r->>'id',
      case when coalesce((r->>'deleted')::boolean, false) then null else r->'data' end,
      coalesce((r->>'deleted')::boolean, false),
      (r->>'updated_at')::bigint,
      coalesce((r->>'v')::integer, 0)
    )
    on conflict (ministry, kind, id) do update
      set data       = excluded.data,
          deleted    = excluded.deleted,
          updated_at = excluded.updated_at,
          v          = excluded.v,
          seq        = nextval('caya.record_seq')
      where excluded.updated_at >= t.updated_at;

    if found then
      answer := answer || jsonb_build_object('kind', r->>'kind', 'id', r->>'id', 'accepted', true);
    else
      select * into stored from caya.records
        where ministry = mine and kind = r->>'kind' and id = r->>'id';
      answer := answer || jsonb_build_object(
        'kind', stored.kind, 'id', stored.id, 'accepted', false,
        'data', stored.data, 'deleted', stored.deleted,
        'updated_at', stored.updated_at, 'seq', stored.seq, 'v', stored.v);
    end if;
  end loop;

  return answer;
end;
$$;

create or replace function public.caya_pull(since bigint, max_rows integer default 1000)
returns table (kind text, id text, data jsonb, deleted boolean, updated_at bigint, seq bigint, v integer)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  mine uuid := caya.my_ministry();
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if mine is null then
    raise exception 'this sign-in does not belong to a ministry' using errcode = '42501';
  end if;
  return query
    select r.kind, r.id, r.data, r.deleted, r.updated_at, r.seq, r.v
    from caya.records r
    where r.ministry = mine and r.seq > since
    order by r.seq
    limit least(greatest(max_rows, 1), 1000);
end;
$$;

revoke all on function public.caya_push(jsonb) from public, anon;
revoke all on function public.caya_pull(bigint, integer) from public, anon;
grant execute on function public.caya_push(jsonb) to authenticated;
grant execute on function public.caya_pull(bigint, integer) to authenticated;
