-- =====================================================================
-- MZ Planner — Baseline reference of the schema that already existed in
-- the Supabase project (created outside the repository before Mz1).
--
-- STATUS: reference only. This file was NOT applied to the existing
-- project because these six tables already exist there. It documents the
-- original structure so a fresh project can be bootstrapped before
-- applying migrations 002..005. Do NOT apply it on the live project.
-- =====================================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  role text not null default 'user' check (role in ('admin', 'user')),
  account_status text not null default 'active' check (account_status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.user_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  language text not null default 'fa' check (language in ('fa', 'en')),
  theme text not null default 'dark',
  calendar_type text not null default 'jalali' check (calendar_type in ('jalali', 'gregorian')),
  timezone text not null default 'Asia/Tehran',
  notifications_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  default_break_minutes integer not null default 10 check (default_break_minutes >= 0),
  daily_study_target_minutes integer not null default 360 check (daily_study_target_minutes >= 0),
  weekly_study_target_minutes integer not null default 1800 check (weekly_study_target_minutes >= 0),
  planning_mode text not null default 'hybrid' check (planning_mode in ('manual', 'hybrid')),
  preferences_json jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.learning_paths (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  description text,
  color text,
  icon text,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, user_id)
);

create table if not exists public.subjects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  learning_path_id uuid,
  name text not null,
  description text,
  color text,
  icon text,
  priority smallint not null default 3 check (priority between 1 and 5),
  target_minutes integer check (target_minutes is null or target_minutes >= 0),
  sort_order integer not null default 0,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, user_id),
  -- ORIGINAL (unsafe) delete rule: removing a path removed its subjects.
  -- Replaced by migration 002 with ON DELETE SET NULL (learning_path_id).
  constraint subjects_learning_path_id_user_id_fkey
    foreign key (learning_path_id, user_id) references public.learning_paths(id, user_id) on delete cascade
);

create table if not exists public.topics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject_id uuid not null,
  parent_topic_id uuid,
  name text not null,
  description text,
  sort_order integer not null default 0,
  estimated_minutes integer check (estimated_minutes is null or estimated_minutes >= 0),
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (id, user_id),
  check (parent_topic_id is null or parent_topic_id <> id),
  constraint topics_subject_id_user_id_fkey
    foreign key (subject_id, user_id) references public.subjects(id, user_id) on delete cascade,
  -- ORIGINAL (unsafe) rule: parent topics were matched only by user, not by subject.
  -- Replaced by migration 002.
  constraint topics_parent_topic_id_user_id_fkey
    foreign key (parent_topic_id, user_id) references public.topics(id, user_id) on delete cascade
);

-- Original trigger function (replaced by migration 003).
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'));
  insert into public.user_settings (user_id) values (new.id);
  insert into public.user_preferences (user_id) values (new.id);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Original policies (replaced by migration 002).
alter table public.profiles enable row level security;
alter table public.user_settings enable row level security;
alter table public.user_preferences enable row level security;
alter table public.learning_paths enable row level security;
alter table public.subjects enable row level security;
alter table public.topics enable row level security;

create policy "Users can view own profile" on public.profiles for select to authenticated using (auth.uid() = id);
create policy "Users can update own profile" on public.profiles for update to authenticated
  using (auth.uid() = id) with check (auth.uid() = id and role = 'user' and account_status = 'active');
create policy "Own settings access" on public.user_settings for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Own preferences access" on public.user_preferences for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Own learning paths" on public.learning_paths for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Own subjects" on public.subjects for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Own topics" on public.topics for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
