-- =====================================================================
-- 004 — Planner domain: tasks and study sessions (server-side timer)
--  * One open session per user enforced by a partial unique index.
--  * Session time is computed from server timestamps inside RPCs.
--  * Users have SELECT/DELETE on study_sessions only; every write goes
--    through the RPCs so the stored time cannot be forged.
-- =====================================================================

-- ---------- tasks ----------
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject_id uuid,
  topic_id uuid,
  title text not null check (char_length(btrim(title)) between 1 and 300),
  notes text,
  priority smallint not null default 3 check (priority between 1 and 5),
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'done', 'cancelled')),
  planned_minutes integer not null default 0 check (planned_minutes between 0 and 1440),
  actual_minutes integer not null default 0 check (actual_minutes >= 0),
  scheduled_date date,
  due_date date,
  sort_order integer not null default 0,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
alter table public.tasks drop constraint if exists tasks_id_user_key;
alter table public.tasks add constraint tasks_id_user_key unique (id, user_id);
alter table public.tasks drop constraint if exists tasks_subject_fkey;
alter table public.tasks add constraint tasks_subject_fkey
  foreign key (subject_id, user_id) references public.subjects(id, user_id)
  on delete set null (subject_id);
alter table public.tasks drop constraint if exists tasks_topic_fkey;
alter table public.tasks add constraint tasks_topic_fkey
  foreign key (topic_id, user_id) references public.topics(id, user_id)
  on delete set null (topic_id);

create index if not exists tasks_user_date_idx on public.tasks (user_id, scheduled_date) where deleted_at is null;
create index if not exists tasks_user_due_idx on public.tasks (user_id, due_date) where deleted_at is null;
create index if not exists tasks_subject_idx on public.tasks (subject_id);
create index if not exists tasks_topic_idx on public.tasks (topic_id);

create or replace function public.tasks_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'done' then
    if (tg_op = 'INSERT') or (old.status <> 'done') then
      new.completed_at := coalesce(new.completed_at, now());
    end if;
  else
    new.completed_at := null;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.tasks_before_write() from public, anon, authenticated;
drop trigger if exists tasks_before_write on public.tasks;
create trigger tasks_before_write before insert or update on public.tasks
  for each row execute function public.tasks_before_write();

alter table public.tasks enable row level security;
revoke all on public.tasks from anon, authenticated;
grant select, insert, update, delete on public.tasks to authenticated;

create policy "tasks_select_own" on public.tasks for select to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()) and deleted_at is null);
create policy "tasks_insert_own" on public.tasks for insert to authenticated
  with check ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "tasks_update_own" on public.tasks for update to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()) and deleted_at is null)
  with check ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "tasks_delete_own" on public.tasks for delete to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()) and deleted_at is null);

-- ---------- study_sessions ----------
create table if not exists public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject_id uuid,
  topic_id uuid,
  task_id uuid,
  source text not null default 'timer' check (source in ('timer', 'manual')),
  status text not null default 'active' check (status in ('active', 'paused', 'completed')),
  started_at timestamptz not null default now(),
  last_resumed_at timestamptz,
  accumulated_seconds integer not null default 0 check (accumulated_seconds >= 0),
  ended_at timestamptz,
  note text check (note is null or char_length(note) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status = 'active' or last_resumed_at is null),
  check (status <> 'completed' or (ended_at is not null and ended_at > started_at))
);
alter table public.study_sessions drop constraint if exists study_sessions_id_user_key;
alter table public.study_sessions add constraint study_sessions_id_user_key unique (id, user_id);
alter table public.study_sessions drop constraint if exists study_sessions_subject_fkey;
alter table public.study_sessions add constraint study_sessions_subject_fkey
  foreign key (subject_id, user_id) references public.subjects(id, user_id)
  on delete set null (subject_id);
alter table public.study_sessions drop constraint if exists study_sessions_topic_fkey;
alter table public.study_sessions add constraint study_sessions_topic_fkey
  foreign key (topic_id, user_id) references public.topics(id, user_id)
  on delete set null (topic_id);
alter table public.study_sessions drop constraint if exists study_sessions_task_fkey;
alter table public.study_sessions add constraint study_sessions_task_fkey
  foreign key (task_id, user_id) references public.tasks(id, user_id)
  on delete set null (task_id);

create unique index if not exists study_sessions_one_open_per_user
  on public.study_sessions (user_id) where status in ('active', 'paused');
create index if not exists study_sessions_user_started_idx on public.study_sessions (user_id, started_at desc);
create index if not exists study_sessions_subject_idx on public.study_sessions (subject_id);
create index if not exists study_sessions_topic_idx on public.study_sessions (topic_id);
create index if not exists study_sessions_task_idx on public.study_sessions (task_id);

drop trigger if exists set_updated_at on public.study_sessions;
create trigger set_updated_at before update on public.study_sessions
  for each row execute function public.set_updated_at();

alter table public.study_sessions enable row level security;
revoke all on public.study_sessions from anon, authenticated;
grant select, delete on public.study_sessions to authenticated;

create policy "study_sessions_select_own" on public.study_sessions for select to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "study_sessions_delete_own" on public.study_sessions for delete to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()) and status = 'completed');

-- ---------- shared ownership validation for sessions ----------
create or replace function public.assert_session_links(
  p_user_id uuid, p_subject_id uuid, p_topic_id uuid, p_task_id uuid
) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  v_subject uuid := p_subject_id;
  v_topic_subject uuid;
begin
  if p_task_id is not null and not exists (
    select 1 from public.tasks where id = p_task_id and user_id = p_user_id and deleted_at is null
  ) then
    raise exception 'invalid_task' using errcode = '22023';
  end if;
  if p_topic_id is not null then
    select subject_id into v_topic_subject from public.topics
      where id = p_topic_id and user_id = p_user_id and deleted_at is null;
    if v_topic_subject is null then
      raise exception 'invalid_topic' using errcode = '22023';
    end if;
    if v_subject is null then
      v_subject := v_topic_subject;
    elsif v_subject <> v_topic_subject then
      raise exception 'topic_subject_mismatch' using errcode = '22023';
    end if;
  end if;
  if v_subject is not null and not exists (
    select 1 from public.subjects where id = v_subject and user_id = p_user_id and deleted_at is null
  ) then
    raise exception 'invalid_subject' using errcode = '22023';
  end if;
  return v_subject;
end;
$$;

-- ---------- timer RPCs (server-side time) ----------
create or replace function public.start_study_session(
  p_subject_id uuid default null,
  p_topic_id uuid default null,
  p_task_id uuid default null
) returns public.study_sessions language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_subject uuid;
  v_row public.study_sessions;
begin
  if v_uid is null or not public.is_active_user() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if exists (select 1 from public.study_sessions where user_id = v_uid and status in ('active', 'paused')) then
    raise exception 'session_already_active' using errcode = '23505';
  end if;
  v_subject := public.assert_session_links(v_uid, p_subject_id, p_topic_id, p_task_id);
  insert into public.study_sessions (user_id, subject_id, topic_id, task_id, source, status, started_at, last_resumed_at, accumulated_seconds)
  values (v_uid, v_subject, p_topic_id, p_task_id, 'timer', 'active', now(), now(), 0)
  returning * into v_row;
  return v_row;
end;
$$;

create or replace function public.pause_study_session(p_session_id uuid)
returns public.study_sessions language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.study_sessions;
  v_elapsed integer;
begin
  if v_uid is null or not public.is_active_user() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  select * into v_row from public.study_sessions
    where id = p_session_id and user_id = v_uid for update;
  if not found then
    raise exception 'session_not_found' using errcode = 'P0002';
  end if;
  if v_row.status <> 'active' then
    raise exception 'session_not_active' using errcode = '22023';
  end if;
  v_elapsed := greatest(0, floor(extract(epoch from (now() - v_row.last_resumed_at))))::integer;
  update public.study_sessions
    set accumulated_seconds = accumulated_seconds + v_elapsed,
        status = 'paused',
        last_resumed_at = null,
        updated_at = now()
    where id = v_row.id
    returning * into v_row;
  return v_row;
end;
$$;

create or replace function public.resume_study_session(p_session_id uuid)
returns public.study_sessions language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.study_sessions;
begin
  if v_uid is null or not public.is_active_user() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  select * into v_row from public.study_sessions
    where id = p_session_id and user_id = v_uid for update;
  if not found then
    raise exception 'session_not_found' using errcode = 'P0002';
  end if;
  if v_row.status <> 'paused' then
    raise exception 'session_not_paused' using errcode = '22023';
  end if;
  update public.study_sessions
    set status = 'active', last_resumed_at = now(), updated_at = now()
    where id = v_row.id
    returning * into v_row;
  return v_row;
end;
$$;

create or replace function public.finish_study_session(p_session_id uuid, p_note text default null)
returns public.study_sessions language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.study_sessions;
  v_elapsed integer := 0;
  v_total integer;
  v_added_minutes integer;
begin
  if v_uid is null or not public.is_active_user() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  select * into v_row from public.study_sessions
    where id = p_session_id and user_id = v_uid for update;
  if not found then
    raise exception 'session_not_found' using errcode = 'P0002';
  end if;
  if v_row.status = 'completed' then
    raise exception 'session_already_completed' using errcode = '22023';
  end if;
  if v_row.status = 'active' then
    v_elapsed := greatest(0, floor(extract(epoch from (now() - v_row.last_resumed_at))))::integer;
  end if;
  v_total := v_row.accumulated_seconds + v_elapsed;
  if v_total < 1 then
    raise exception 'session_too_short' using errcode = '22023';
  end if;
  update public.study_sessions
    set accumulated_seconds = v_total,
        status = 'completed',
        last_resumed_at = null,
        ended_at = now(),
        note = coalesce(nullif(btrim(p_note), ''), note),
        updated_at = now()
    where id = v_row.id
    returning * into v_row;
  if v_row.task_id is not null then
    v_added_minutes := greatest(0, v_total / 60);
    update public.tasks
      set actual_minutes = actual_minutes + v_added_minutes
      where id = v_row.task_id and user_id = v_uid;
  end if;
  return v_row;
end;
$$;

create or replace function public.log_manual_session(
  p_started_at timestamptz,
  p_ended_at timestamptz,
  p_subject_id uuid default null,
  p_topic_id uuid default null,
  p_task_id uuid default null,
  p_note text default null
) returns public.study_sessions language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_subject uuid;
  v_seconds integer;
  v_row public.study_sessions;
begin
  if v_uid is null or not public.is_active_user() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if p_started_at is null or p_ended_at is null or p_ended_at <= p_started_at then
    raise exception 'invalid_time_range' using errcode = '22023';
  end if;
  v_seconds := floor(extract(epoch from (p_ended_at - p_started_at)))::integer;
  if v_seconds < 60 or v_seconds > 86400 then
    raise exception 'invalid_duration' using errcode = '22023';
  end if;
  if p_ended_at > now() + interval '5 minutes' then
    raise exception 'session_in_future' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.study_sessions
    where user_id = v_uid and status = 'completed'
      and started_at < p_ended_at and ended_at > p_started_at
  ) then
    raise exception 'session_overlap' using errcode = '23P01';
  end if;
  v_subject := public.assert_session_links(v_uid, p_subject_id, p_topic_id, p_task_id);
  insert into public.study_sessions
    (user_id, subject_id, topic_id, task_id, source, status, started_at, last_resumed_at, accumulated_seconds, ended_at, note)
  values
    (v_uid, v_subject, p_topic_id, p_task_id, 'manual', 'completed', p_started_at, null, v_seconds, p_ended_at, nullif(btrim(p_note), ''))
  returning * into v_row;
  if p_task_id is not null then
    update public.tasks
      set actual_minutes = actual_minutes + (v_seconds / 60)
      where id = p_task_id and user_id = v_uid;
  end if;
  return v_row;
end;
$$;

revoke all on function public.assert_session_links(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.start_study_session(uuid, uuid, uuid) from public, anon;
revoke all on function public.pause_study_session(uuid) from public, anon;
revoke all on function public.resume_study_session(uuid) from public, anon;
revoke all on function public.finish_study_session(uuid, text) from public, anon;
revoke all on function public.log_manual_session(timestamptz, timestamptz, uuid, uuid, uuid, text) from public, anon;

grant execute on function public.start_study_session(uuid, uuid, uuid) to authenticated, service_role;
grant execute on function public.pause_study_session(uuid) to authenticated, service_role;
grant execute on function public.resume_study_session(uuid) to authenticated, service_role;
grant execute on function public.finish_study_session(uuid, text) to authenticated, service_role;
grant execute on function public.log_manual_session(timestamptz, timestamptz, uuid, uuid, uuid, text) to authenticated, service_role;
