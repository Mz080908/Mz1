-- =====================================================================
-- 007 — Owner-only administration
--  * Only the owner account (bootstrap_admin_email) can be an admin.
--  * The owner is always admin, active and never deleted, so an update
--    or an accidental change cannot lock the owner out of /admin.
--  * No other account can be promoted to admin: the RPCs reject it and
--    a trigger on profiles enforces it at the database level.
--  * Admin RPCs are still guarded by is_admin(), which is now true only
--    for the owner.
-- =====================================================================

-- ---------- owner identity (self-healing on every migration run) ----------
insert into public.app_config (key, value, updated_at)
values ('bootstrap_admin_email', 'mz08rich@gmail.com', now())
on conflict (key) do update set value = excluded.value, updated_at = now();

-- Only the owner keeps the admin role; everything else becomes a regular user.
update public.profiles p
set role = 'user', updated_at = now()
where p.role = 'admin'
  and not exists (
    select 1
    from auth.users u
    join public.app_config c on c.key = 'bootstrap_admin_email'
    where u.id = p.id and c.value <> '' and lower(c.value) = lower(u.email)
  );

update public.invitations set role = 'user' where role = 'admin';

update public.profiles p
set role = 'admin', account_status = 'active', deleted_at = null, updated_at = now()
where exists (
  select 1
  from auth.users u
  join public.app_config c on c.key = 'bootstrap_admin_email'
  where u.id = p.id and c.value <> '' and lower(c.value) = lower(u.email)
);

-- ---------- owner helpers ----------
create or replace function public.is_owner_user(p_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from auth.users u
    join public.app_config c on c.key = 'bootstrap_admin_email'
    where u.id = p_user_id
      and c.value <> ''
      and lower(c.value) = lower(u.email)
  );
$$;

create or replace function public.is_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_owner_user(auth.uid());
$$;

-- Admin access = owner access. No role column value can grant admin.
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_owner();
$$;

revoke all on function public.is_owner_user(uuid) from public, anon, authenticated;
revoke all on function public.is_owner() from public, anon;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_owner() to authenticated, service_role;
grant execute on function public.is_admin() to authenticated, service_role;

-- ---------- database-level guard on profiles ----------
create or replace function public.enforce_owner_account()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.is_owner_user(new.id) then
    -- The owner can never be demoted, suspended or deleted.
    new.role := 'admin';
    new.account_status := 'active';
    new.deleted_at := null;
  elsif new.role = 'admin' then
    raise exception 'owner_only_admin' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_owner_account() from public, anon, authenticated;

drop trigger if exists enforce_owner_account on public.profiles;
create trigger enforce_owner_account
  before insert or update on public.profiles
  for each row execute function public.enforce_owner_account();

-- ---------- new accounts: owner is admin, everyone else is a user ----------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(coalesce(new.email, ''));
  v_role text := 'user';
  v_invitation_id uuid;
begin
  if exists (
    select 1 from public.app_config c
    where c.key = 'bootstrap_admin_email' and c.value <> '' and lower(c.value) = v_email
  ) then
    v_role := 'admin';
  else
    select i.id into v_invitation_id
    from public.invitations i
    where lower(i.email) = v_email and i.status = 'pending' and i.expires_at > now()
    order by i.created_at
    limit 1;
    if v_invitation_id is not null then
      update public.invitations
        set status = 'accepted', accepted_at = now()
        where id = v_invitation_id;
    end if;
  end if;

  insert into public.profiles (id, display_name, role)
  values (
    new.id,
    nullif(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'), ''),
    v_role
  )
  on conflict (id) do nothing;
  insert into public.user_settings (user_id) values (new.id) on conflict (user_id) do nothing;
  insert into public.user_preferences (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- ---------- admin RPCs ----------
create or replace function public.admin_set_user_role(p_user_id uuid, p_role text)
returns public.profiles language plpgsql security definer set search_path = '' as $$
declare
  v_row public.profiles;
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if p_role not in ('admin', 'user') then
    raise exception 'invalid_role' using errcode = '22023';
  end if;
  if public.is_owner_user(p_user_id) then
    raise exception 'owner_role_locked' using errcode = '42501';
  end if;
  if p_role = 'admin' then
    raise exception 'owner_only_admin' using errcode = '42501';
  end if;
  select * into v_row from public.profiles where id = p_user_id and deleted_at is null for update;
  if not found then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;
  -- Every non-owner account is always a regular user; nothing to change.
  return v_row;
end;
$$;

create or replace function public.admin_set_account_status(p_user_id uuid, p_status text)
returns public.profiles language plpgsql security definer set search_path = '' as $$
declare
  v_row public.profiles;
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if p_status not in ('active', 'suspended') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  if public.is_owner_user(p_user_id) and p_status = 'suspended' then
    raise exception 'cannot_suspend_owner' using errcode = '22023';
  end if;
  select * into v_row from public.profiles where id = p_user_id and deleted_at is null for update;
  if not found then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;
  update public.profiles
    set account_status = p_status, updated_at = now()
    where id = p_user_id
    returning * into v_row;
  return v_row;
end;
$$;

create or replace function public.admin_create_invitation(
  p_email text,
  p_role text default 'user',
  p_expires_days integer default 7
)
returns public.invitations language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_row public.invitations;
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  if p_role not in ('admin', 'user') then
    raise exception 'invalid_role' using errcode = '22023';
  end if;
  if p_expires_days is null or p_expires_days < 1 or p_expires_days > 30 then
    raise exception 'invalid_expiry' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.profiles p join auth.users u on u.id = p.id
    where lower(u.email) = v_email and p.deleted_at is null
  ) then
    raise exception 'user_already_exists' using errcode = '23505';
  end if;
  if exists (
    select 1 from public.invitations where lower(email) = v_email and status = 'pending'
  ) then
    raise exception 'invitation_exists' using errcode = '23505';
  end if;
  -- Invitations never grant admin; the account is always created as 'user'.
  insert into public.invitations (email, role, invited_by, expires_at)
  values (v_email, 'user', auth.uid(), now() + make_interval(days => p_expires_days))
  returning * into v_row;
  return v_row;
end;
$$;

revoke all on function public.admin_list_users() from public, anon;
revoke all on function public.admin_set_account_status(uuid, text) from public, anon;
revoke all on function public.admin_set_user_role(uuid, text) from public, anon;
revoke all on function public.admin_create_invitation(text, text, integer) from public, anon;
revoke all on function public.admin_revoke_invitation(uuid) from public, anon;

grant execute on function public.admin_list_users() to authenticated, service_role;
grant execute on function public.admin_set_account_status(uuid, text) to authenticated, service_role;
grant execute on function public.admin_set_user_role(uuid, text) to authenticated, service_role;
grant execute on function public.admin_create_invitation(text, text, integer) to authenticated, service_role;
grant execute on function public.admin_revoke_invitation(uuid) to authenticated, service_role;
