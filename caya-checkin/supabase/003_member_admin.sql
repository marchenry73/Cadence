-- Helpers for the caya-users edge function. Callable ONLY with the service role:
-- the app cannot reach them, so nobody can add themselves to a ministry. The
-- edge function checks who is calling before it uses any of these.

create or replace function public.caya_admin_ministry_count()
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from caya.ministries
$$;

/** The ministry this person administers, or null. */
create or replace function public.caya_admin_ministry_of(admin_id uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select m.ministry_id from caya.members m where m.user_id = admin_id and m.role = 'admin'
$$;

/**
 * The very first ministry. Refuses once any ministry exists, so this can never
 * be used to start a second, rival one on the same project.
 */
create or replace function public.caya_admin_bootstrap(new_user uuid, new_email text, ministry_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  created uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('caya-bootstrap', 0));
  if exists (select 1 from caya.ministries) then
    raise exception 'a ministry is already set up' using errcode = '42501';
  end if;
  insert into caya.ministries (name) values (ministry_name) returning id into created;
  insert into caya.members (ministry_id, user_id, email, role) values (created, new_user, lower(new_email), 'admin');
  return created;
end;
$$;

create or replace function public.caya_admin_add(admin_id uuid, new_user uuid, new_email text, new_role text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  mine uuid := public.caya_admin_ministry_of(admin_id);
begin
  if mine is null then
    raise exception 'only a ministry admin can add people' using errcode = '42501';
  end if;
  insert into caya.members (ministry_id, user_id, email, role)
    values (mine, new_user, lower(new_email), case when new_role = 'admin' then 'admin' else 'member' end);
end;
$$;

create or replace function public.caya_admin_members(admin_id uuid)
returns table (user_id uuid, email text, role text, added_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.user_id, m.email, m.role, m.added_at
  from caya.members m
  where m.ministry_id = public.caya_admin_ministry_of(admin_id)
  order by m.added_at
$$;

/** True only if the target belongs to the admin's own ministry. */
create or replace function public.caya_admin_owns(admin_id uuid, target uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from caya.members m
    where m.user_id = target and m.ministry_id = public.caya_admin_ministry_of(admin_id)
  )
$$;

create or replace function public.caya_admin_remove(admin_id uuid, target uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  mine uuid := public.caya_admin_ministry_of(admin_id);
begin
  if mine is null then
    raise exception 'only a ministry admin can remove people' using errcode = '42501';
  end if;
  if target = admin_id then
    raise exception 'you cannot remove yourself' using errcode = '22023';
  end if;
  delete from caya.members where ministry_id = mine and user_id = target;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'caya_admin_ministry_count()',
    'caya_admin_ministry_of(uuid)',
    'caya_admin_bootstrap(uuid, text, text)',
    'caya_admin_add(uuid, uuid, text, text)',
    'caya_admin_members(uuid)',
    'caya_admin_owns(uuid, uuid)',
    'caya_admin_remove(uuid, uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
