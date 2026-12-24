-- =====================================================================
-- 008 — Keep goals when their subject/topic is deleted, and keep manual
--       study entries away from an open timer session.
--
--  * Goals with scope 'subject' or 'topic' failed the scope check when
--    the subject/topic FK used ON DELETE SET NULL: clearing subject_id
--    violated goals_check1 and clearing topic_id violated the topic
--    check. BEFORE DELETE triggers now turn affected goals into
--    archived general goals. The goal row and its history are kept.
--  * log_manual_session rejected overlaps only with completed sessions.
--    It now also rejects a range that overlaps an active or paused
--    (open) session, so time is never counted twice.
-- =====================================================================

-- ---------- keep goals when a subject is deleted ----------
create or replace function public.goals_before_subject_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.goals g
  set scope = 'general',
      status = 'archived',
      subject_id = null,
      topic_id = case
        when g.topic_id is not null and exists (
          select 1 from public.topics t where t.id = g.topic_id and t.subject_id = old.id
        ) then null
        else g.topic_id
      end,
      updated_at = now()
  where (
      g.subject_id = old.id
      or exists (select 1 from public.topics t where t.id = g.topic_id and t.subject_id = old.id)
    );
  return old;
end;
$$;
revoke all on function public.goals_before_subject_delete() from public, anon, authenticated;
drop trigger if exists goals_before_subject_delete on public.subjects;
create trigger goals_before_subject_delete before delete on public.subjects
  for each row execute function public.goals_before_subject_delete();

-- ---------- keep goals when a topic is deleted ----------
create or replace function public.goals_before_topic_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.goals
  set scope = 'general',
      status = 'archived',
      topic_id = null,
      updated_at = now()
  where topic_id = old.id;
  return old;
end;
$$;
revoke all on function public.goals_before_topic_delete() from public, anon, authenticated;
drop trigger if exists goals_before_topic_delete on public.topics;
create trigger goals_before_topic_delete before delete on public.topics
  for each row execute function public.goals_before_topic_delete();

-- ---------- manual entry must not overlap an open session ----------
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
  -- An active or paused session runs until it is finished, so any range
  -- that ends after it started overlaps it. This blocks double counting.
  if exists (
    select 1 from public.study_sessions
    where user_id = v_uid and status in ('active', 'paused')
      and started_at < p_ended_at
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
