-- CAYA Check-In: the online copy that lets a second device share the data.
--
-- Lives in the Cadence project under its own schema, because the organisation
-- stays at two projects (see CLAUDE.md). Nothing here is visible to Cadence,
-- and nothing of Cadence's is visible here: every row belongs to exactly one
-- signed-in account, and row-level security refuses everything else.
--
-- What is stored is deliberately dumb: one row per record the app already
-- has, as JSON, with two clocks.
--
--   updated_at  the DEVICE's edit time, in ms. Decides which of two conflicting
--               edits wins (last writer wins).
--   seq         the SERVER's order of arrival. The only thing a device uses to
--               ask "what is new since I last looked". Never a device clock:
--               a tablet whose clock is ten minutes slow would otherwise miss
--               every change made during those ten minutes, forever.
--
-- Prayer requests and leader notes arrive already encrypted on the device
-- (enc.v1). This database only ever holds the ciphertext.

create schema if not exists caya;

create sequence if not exists caya.record_seq;

create table if not exists caya.records (
  owner      uuid    not null default auth.uid(),
  kind       text    not null check (kind in
               ('person', 'att', 'session', 'prayer', 'leader', 'setting', 'keys')),
  id         text    not null check (length(id) between 1 and 200),
  data       jsonb,
  deleted    boolean not null default false,
  updated_at bigint  not null,
  seq        bigint  not null default nextval('caya.record_seq'),
  v          integer not null default 0,
  primary key (owner, kind, id),
  -- A single record is a person or a check-in, not a novel. Anything this big
  -- is a bug or an abuse, and refusing it keeps one bad push from filling the
  -- project that Cadence also lives in.
  constraint record_size check (data is null or pg_column_size(data) < 65536)
);

create index if not exists records_owner_seq on caya.records (owner, seq);

alter table caya.records enable row level security;

drop policy if exists records_select on caya.records;
drop policy if exists records_insert on caya.records;
drop policy if exists records_update on caya.records;

create policy records_select on caya.records for select to authenticated
  using (owner = auth.uid());
create policy records_insert on caya.records for insert to authenticated
  with check (owner = auth.uid());
create policy records_update on caya.records for update to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());
-- No delete policy: a deletion is a tombstone (deleted = true), so the other
-- device learns about it. A row that vanished could not tell anybody anything.

revoke all on schema caya from public, anon;
revoke all on caya.records from public, anon;
revoke all on sequence caya.record_seq from public, anon;
grant usage on schema caya to authenticated;
grant select, insert, update on caya.records to authenticated;
grant usage on sequence caya.record_seq to authenticated;

-- ---------------------------------------------------------------------------
-- caya_push(rows): send this device's changes.
--
-- Each row wins only if its updated_at is at least the stored one, so an old
-- offline edit arriving late cannot overwrite a newer one. The answer says,
-- per row, whether it was accepted; for a rejected row it carries the stored
-- version back so the device can adopt it straight away.
-- ---------------------------------------------------------------------------
create or replace function public.caya_push(rows jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  r jsonb;
  stored caya.records%rowtype;
  answer jsonb := '[]'::jsonb;
begin
  -- auth.uid() is null for anonymous callers too. Refuse explicitly rather
  -- than trusting that the null owner would fail somewhere further down.
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if jsonb_typeof(rows) <> 'array' or jsonb_array_length(rows) > 500 then
    raise exception 'push takes an array of at most 500 rows' using errcode = '22023';
  end if;

  /**
   * One push at a time per account. Without this, two pushes could take
   * sequence numbers 10 and 11 and commit in the order 11, 10 — and a device
   * that had already read up to 11 would never see 10. Serialising per owner
   * makes arrival order and commit order the same thing.
   */
  perform pg_advisory_xact_lock(hashtextextended(me::text, 0));

  for r in select * from jsonb_array_elements(rows) loop
    insert into caya.records as t (owner, kind, id, data, deleted, updated_at, v)
    values (
      me,
      r->>'kind',
      r->>'id',
      case when coalesce((r->>'deleted')::boolean, false) then null else r->'data' end,
      coalesce((r->>'deleted')::boolean, false),
      (r->>'updated_at')::bigint,
      coalesce((r->>'v')::integer, 0)
    )
    on conflict (owner, kind, id) do update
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
        where owner = me and kind = r->>'kind' and id = r->>'id';
      answer := answer || jsonb_build_object(
        'kind', stored.kind, 'id', stored.id, 'accepted', false,
        'data', stored.data, 'deleted', stored.deleted,
        'updated_at', stored.updated_at, 'seq', stored.seq, 'v', stored.v);
    end if;
  end loop;

  return answer;
end;
$$;

-- ---------------------------------------------------------------------------
-- caya_pull(since, max): everything that changed after `since`, in order.
-- ---------------------------------------------------------------------------
create or replace function public.caya_pull(since bigint, max_rows integer default 1000)
returns table (kind text, id text, data jsonb, deleted boolean, updated_at bigint, seq bigint, v integer)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  return query
    select r.kind, r.id, r.data, r.deleted, r.updated_at, r.seq, r.v
    from caya.records r
    where r.owner = auth.uid() and r.seq > since
    order by r.seq
    limit least(greatest(max_rows, 1), 1000);
end;
$$;

revoke all on function public.caya_push(jsonb) from public, anon;
revoke all on function public.caya_pull(bigint, integer) from public, anon;
grant execute on function public.caya_push(jsonb) to authenticated;
grant execute on function public.caya_pull(bigint, integer) to authenticated;
