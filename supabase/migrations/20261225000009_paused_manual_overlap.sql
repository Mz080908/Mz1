-- =====================================================================
-- 009 — Paused sessions block manual study time only up to their pause
--       moment.
--
-- 008 blocked every manual entry that ended after an open session
-- started. A paused session does not accrue time while paused, so a
-- manual entry placed after the pause moment is valid and must be
-- allowed. The pause instant is now stored in study_sessions.paused_at.
--
-- Overlap rule for log_manual_session:
--   * completed: started_at < p_ended_at and ended_at > p_started_at
--   * active:    started_at < p_ended_at (runs until it is finished)
--   * paused:    started_at < p_ended_at and paused_at > p_started_at
--
-- Double counting is still impossible:
--   * resume_study_session clears paused_at and restarts accrual at
--     now(). The paused gap is never added to accumulated_seconds.
--   * Once resumed, the session is active again and the active rule
--     blocks any manual entry that ends after the session started, so a
--     manual entry can only exist in the pause gap, whose time is not
--     part of the session total.
--   * finish_study_session sums only active windows and stores
--     started_at..ended_at; completed sessions still use the closed
--     interval rule.
-- =====================================================================

alter table public.study_sessions
  add column if not exists paused_at timestamptz;

-- Existing paused rows have no stored pause instant; updated_at was set
-- by the pause RPC (set_updated_at trigger), so use it as the best value.
update public.study_sessions s
set paused_at = s.updated_at
where s.status = 'paused' and s.paused_at is null;

-- ---------- start: no pause moment yet ----------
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
  insert into public.study_sessions
    (user_id, subject_id, topic_id, task_id, source, status, started_at, last_resumed_at, accumulated_seconds, paused_at)
  values
    (v_uid, v_subject, p_topic_id, p_task_id, 'timer', 'active', now(), now(), 0, null)
  returning * into v_row;
  return v_row;
end;
$$;
revoke all on function public.start_study_session(uuid, uuid, uuid) from public, anon;
grant execute on function public.start_study_session(uuid, uuid, uuid) to authenticated, service_role;

-- ---------- pause: store the moment accrual stopped ----------
create or replace function public.pause_study_session(p_session_id uuid)
returns public.study_sessions language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.study_sessions;
  v_elapsed integer;
  v_now timestamptz := now();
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
  v_elapsed := greatest(0, floor(extract(epoch from (v_now - v_row.last_resumed_at))))::integer;
  update public.study_sessions
    set accumulated_seconds = accumulated_seconds + v_elapsed,
        status = 'paused',
        last_resumed_at = null,
        paused_at = v_now,
        updated_at = v_now
    where id = v_row.id
    returning * into v_row;
  return v_row;
end;
$$;
revoke all on function public.pause_study_session(uuid) from public, anon;
grant execute on function public.pause_study_session(uuid) to authenticated, service_role;

-- ---------- resume: clear the pause moment and restart accrual ----------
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
    set status = 'active',
        last_resumed_at = now(),
        paused_at = null,
        updated_at = now()
    where id = v_row.id
    returning * into v_row;
  return v_row;
end;
$$;
revoke all on function public.resume_study_session(uuid) from public, anon;
grant execute on function public.resume_study_session(uuid) to authenticated, service_role;

-- ---------- finish: clear the pause moment ----------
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
        paused_at = null,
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
revoke all on function public.finish_study_session(uuid, text) from public, anon;
grant execute on function public.finish_study_session(uuid, text) to authenticated, service_role;

-- ---------- manual entry: paused sessions only cover up to paused_at ----------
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
  if exists (
    select 1 from public.study_sessions
    where user_id = v_uid and status = 'active'
      and started_at < p_ended_at
  ) then
    raise exception 'session_overlap' using errcode = '23P01';
  end if;
  -- A paused session counts only up to the moment it was paused.
  if exists (
    select 1 from public.study_sessions
    where user_id = v_uid and status = 'paused'
      and started_at < p_ended_at
      and coalesce(paused_at, updated_at) > p_started_at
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
revoke all on function public.log_manual_session(timestamptz, timestamptz, uuid, uuid, uuid, text) from public, anon;
grant execute on function public.log_manual_session(timestamptz, timestamptz, uuid, uuid, uuid, text) to authenticated, service_role;
