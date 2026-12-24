-- =====================================================================
-- 002 — Security hardening of the six existing tables
--  * Suspended / soft-deleted accounts lose data access
--  * Role and account_status can no longer be changed by the user
--  * Admins can read profiles (needed for administration) without
--    access to private learning data
--  * anon loses all table privileges; trigger functions lose public EXECUTE
--  * Fixes data-loss rules: removing a learning path keeps its subjects
--  * Topic parent must belong to the same subject; cycles are blocked
--  * Adds updated_at triggers and lookup indexes
-- Transactions: apply this file as a single transaction.
-- =====================================================================

-- ---------- generic helpers ----------
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.is_active_user()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.account_status = 'active' and p.deleted_at is null
  );
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin' and p.account_status = 'active' and p.deleted_at is null
  );
$$;

revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.is_active_user() from public, anon;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_active_user() to authenticated, service_role;
grant execute on function public.is_admin() to authenticated, service_role;

-- ---------- privileges ----------
revoke all on all tables in schema public from anon;
revoke all on all tables in schema public from authenticated;

grant select, insert, update, delete on public.user_settings to authenticated;
grant select, insert, update, delete on public.user_preferences to authenticated;
grant select, insert, update, delete on public.learning_paths to authenticated;
grant select, insert, update, delete on public.subjects to authenticated;
grant select, insert, update, delete on public.topics to authenticated;

-- profiles: users may read their row and edit only safe columns.
-- role / account_status are changed only through admin RPCs (migration 003).
grant select on public.profiles to authenticated;
grant update (display_name, avatar_url, updated_at) on public.profiles to authenticated;

alter default privileges in schema public revoke all on tables from anon;

-- ---------- profiles policies ----------
drop policy if exists "Users can update own profile" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id and (select public.is_active_user()))
  with check ((select auth.uid()) = id and (select public.is_active_user()));

drop policy if exists "profiles_select_admin" on public.profiles;
create policy "profiles_select_admin" on public.profiles
  for select to authenticated
  using ((select public.is_admin()));

-- ---------- user_settings ----------
drop policy if exists "Own settings access" on public.user_settings;
create policy "user_settings_select_own" on public.user_settings for select to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "user_settings_insert_own" on public.user_settings for insert to authenticated
  with check ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "user_settings_update_own" on public.user_settings for update to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()))
  with check ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "user_settings_delete_own" on public.user_settings for delete to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()));

-- ---------- user_preferences ----------
drop policy if exists "Own preferences access" on public.user_preferences;
create policy "user_preferences_select_own" on public.user_preferences for select to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "user_preferences_insert_own" on public.user_preferences for insert to authenticated
  with check ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "user_preferences_update_own" on public.user_preferences for update to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()))
  with check ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "user_preferences_delete_own" on public.user_preferences for delete to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()));

-- ---------- learning_paths ----------
drop policy if exists "Own learning paths" on public.learning_paths;
create policy "learning_paths_select_own" on public.learning_paths for select to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()) and deleted_at is null);
create policy "learning_paths_insert_own" on public.learning_paths for insert to authenticated
  with check ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "learning_paths_update_own" on public.learning_paths for update to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()) and deleted_at is null)
  with check ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "learning_paths_delete_own" on public.learning_paths for delete to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()) and deleted_at is null);

-- ---------- subjects ----------
drop policy if exists "Own subjects" on public.subjects;
create policy "subjects_select_own" on public.subjects for select to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()) and deleted_at is null);
create policy "subjects_insert_own" on public.subjects for insert to authenticated
  with check ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "subjects_update_own" on public.subjects for update to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()) and deleted_at is null)
  with check ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "subjects_delete_own" on public.subjects for delete to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()) and deleted_at is null);

-- ---------- topics ----------
drop policy if exists "Own topics" on public.topics;
create policy "topics_select_own" on public.topics for select to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()) and deleted_at is null);
create policy "topics_insert_own" on public.topics for insert to authenticated
  with check ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "topics_update_own" on public.topics for update to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()) and deleted_at is null)
  with check ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "topics_delete_own" on public.topics for delete to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()) and deleted_at is null);

-- ---------- trigger functions are not RPCs ----------
revoke all on function public.handle_new_user() from public, anon, authenticated;
-- rls_auto_enable exists only on hosted Supabase projects, not on a fresh database.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke all on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end
$$;

-- ---------- fix delete rules ----------
-- Deleting a learning path must not delete its subjects.
alter table public.subjects drop constraint if exists subjects_learning_path_id_user_id_fkey;
alter table public.subjects add constraint subjects_learning_path_id_user_id_fkey
  foreign key (learning_path_id, user_id) references public.learning_paths(id, user_id)
  on delete set null (learning_path_id);

-- A parent topic must belong to the SAME subject and user.
-- Deleting a parent topic keeps its subtopics (they become roots).
alter table public.topics drop constraint if exists topics_parent_topic_id_user_id_fkey;
alter table public.topics add constraint topics_id_subject_user_key unique (id, subject_id, user_id);
alter table public.topics add constraint topics_parent_fkey
  foreign key (parent_topic_id, subject_id, user_id) references public.topics(id, subject_id, user_id)
  on delete set null (parent_topic_id);

-- ---------- topic hierarchy cycle guard ----------
create or replace function public.enforce_topic_hierarchy()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_parent uuid := new.parent_topic_id;
  v_depth integer := 0;
begin
  if new.parent_topic_id is null then
    return new;
  end if;
  if new.parent_topic_id = new.id then
    raise exception 'topic_cycle' using errcode = '23514';
  end if;
  while v_parent is not null loop
    if v_parent = new.id then
      raise exception 'topic_cycle' using errcode = '23514';
    end if;
    v_depth := v_depth + 1;
    if v_depth > 1000 then
      raise exception 'topic_cycle' using errcode = '23514';
    end if;
    select t.parent_topic_id into v_parent from public.topics t where t.id = v_parent;
  end loop;
  return new;
end;
$$;
revoke all on function public.enforce_topic_hierarchy() from public, anon, authenticated;

drop trigger if exists topics_enforce_hierarchy on public.topics;
create trigger topics_enforce_hierarchy
  before insert or update of parent_topic_id, subject_id on public.topics
  for each row execute function public.enforce_topic_hierarchy();

-- ---------- updated_at triggers ----------
drop trigger if exists set_updated_at on public.profiles;
create trigger set_updated_at before update on public.profiles for each row execute function public.set_updated_at();
drop trigger if exists set_updated_at on public.user_settings;
create trigger set_updated_at before update on public.user_settings for each row execute function public.set_updated_at();
drop trigger if exists set_updated_at on public.user_preferences;
create trigger set_updated_at before update on public.user_preferences for each row execute function public.set_updated_at();
drop trigger if exists set_updated_at on public.learning_paths;
create trigger set_updated_at before update on public.learning_paths for each row execute function public.set_updated_at();
drop trigger if exists set_updated_at on public.subjects;
create trigger set_updated_at before update on public.subjects for each row execute function public.set_updated_at();
drop trigger if exists set_updated_at on public.topics;
create trigger set_updated_at before update on public.topics for each row execute function public.set_updated_at();

-- ---------- lookup indexes ----------
create index if not exists learning_paths_user_idx on public.learning_paths (user_id) where deleted_at is null;
create index if not exists subjects_user_idx on public.subjects (user_id) where deleted_at is null;
create index if not exists subjects_learning_path_idx on public.subjects (learning_path_id);
create index if not exists topics_user_idx on public.topics (user_id) where deleted_at is null;
create index if not exists topics_subject_idx on public.topics (subject_id);
create index if not exists topics_parent_idx on public.topics (parent_topic_id);
