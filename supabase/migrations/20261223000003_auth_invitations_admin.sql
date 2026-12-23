-- =====================================================================
-- 003 — Invitation-only registration, secure admin bootstrap, admin RPCs
--  * app_config holds the bootstrap admin email (set by the owner via SQL;
--    no client access). The first user is NEVER auto-promoted.
--  * Registration is blocked at auth.users unless the email has a valid
--    pending invitation or is the configured bootstrap admin.
--  * Admins manage invitations and accounts through audited RPCs.
-- =====================================================================

create table if not exists public.app_config (
  key text primary key,
  value text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.app_config enable row level security;
revoke all on public.app_config from anon, authenticated;
insert into public.app_config (key, value) values ('bootstrap_admin_email', '') on conflict (key) do nothing;

create table if not exists public.invitations (
  id uuid primary key default gen_random_uuid(),
  email text not null check (position('@' in email) > 1 and email = lower(email)),
  role text not null default 'user' check (role in ('admin', 'user')),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked', 'expired')),
  invited_by uuid references public.profiles(id) on delete set null,
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists invitations_pending_email_key
  on public.invitations (lower(email)) where status = 'pending';
create index if not exists invitations_email_idx on public.invitations (lower(email));
create index if not exists invitations_invited_by_idx on public.invitations (invited_by);

alter table public.invitations enable row level security;
revoke all on public.invitations from anon, authenticated;
grant select on public.invitations to authenticated;
create policy "invitations_select_admin" on public.invitations
  for select to authenticated using ((select public.is_admin()));

drop trigger if exists set_updated_at on public.invitations;
create trigger set_updated_at before update on public.invitations for each row execute function public.set_updated_at();

-- ---------- signup gate ----------
create or replace function public.enforce_invitation_only_signup()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(coalesce(new.email, ''));
begin
  if v_email = '' then
    raise exception 'signup_not_invited' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.app_config c
    where c.key = 'bootstrap_admin_email' and c.value <> '' and lower(c.value) = v_email
  ) then
    return new;
  end if;
  if exists (
    select 1 from public.invitations i
    where lower(i.email) = v_email and i.status = 'pending' and i.expires_at > now()
  ) then
    return new;
  end if;
  raise exception 'signup_not_invited' using errcode = '42501';
end;
$$;
revoke all on function public.enforce_invitation_only_signup() from public, anon, authenticated;

drop trigger if exists enforce_invitation_only_signup on auth.users;
create trigger enforce_invitation_only_signup
  before insert on auth.users
  for each row execute function public.enforce_invitation_only_signup();

-- ---------- account creation: role from invitation / bootstrap only ----------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(coalesce(new.email, ''));
  v_role text := 'user';
  v_invitation_id uuid;
  v_invitation_role text;
begin
  if exists (
    select 1 from public.app_config c
    where c.key = 'bootstrap_admin_email' and c.value <> '' and lower(c.value) = v_email
  ) then
    v_role := 'admin';
  else
    select i.id, i.role into v_invitation_id, v_invitation_role
    from public.invitations i
    where lower(i.email) = v_email and i.status = 'pending' and i.expires_at > now()
    order by i.created_at
    limit 1;
    if v_invitation_id is not null then
      update public.invitations
        set status = 'accepted', accepted_at = now()
        where id = v_invitation_id;
      v_role := coalesce(v_invitation_role, 'user');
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
create or replace function public.admin_list_users()
returns table (
  id uuid, email text, display_name text, avatar_url text,
  role text, account_status text, created_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return query
    select p.id, u.email::text, p.display_name, p.avatar_url, p.role, p.account_status, p.created_at
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.deleted_at is null
    order by p.created_at desc;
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
  if p_user_id = auth.uid() and p_status = 'suspended' then
    raise exception 'cannot_suspend_self' using errcode = '22023';
  end if;
  select * into v_row from public.profiles where id = p_user_id and deleted_at is null for update;
  if not found then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;
  if v_row.role = 'admin' and v_row.account_status = 'active' and p_status = 'suspended' then
    if (select count(*) from public.profiles where role = 'admin' and account_status = 'active' and deleted_at is null) <= 1 then
      raise exception 'last_admin' using errcode = '22023';
    end if;
  end if;
  update public.profiles
    set account_status = p_status, updated_at = now()
    where id = p_user_id
    returning * into v_row;
  return v_row;
end;
$$;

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
  select * into v_row from public.profiles where id = p_user_id and deleted_at is null for update;
  if not found then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;
  if v_row.role = 'admin' and p_role = 'user' and v_row.account_status = 'active' then
    if (select count(*) from public.profiles where role = 'admin' and account_status = 'active' and deleted_at is null) <= 1 then
      raise exception 'last_admin' using errcode = '22023';
    end if;
  end if;
  update public.profiles
    set role = p_role, updated_at = now()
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
  insert into public.invitations (email, role, invited_by, expires_at)
  values (v_email, p_role, auth.uid(), now() + make_interval(days => p_expires_days))
  returning * into v_row;
  return v_row;
end;
$$;

create or replace function public.admin_revoke_invitation(p_invitation_id uuid)
returns public.invitations language plpgsql security definer set search_path = '' as $$
declare
  v_row public.invitations;
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  update public.invitations
    set status = 'revoked'
    where id = p_invitation_id and status = 'pending'
    returning * into v_row;
  if not found then
    raise exception 'invitation_not_found' using errcode = 'P0002';
  end if;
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
