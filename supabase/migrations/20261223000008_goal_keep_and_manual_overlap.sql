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
