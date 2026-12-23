-- =====================================================================
-- 005 — Goals, reviews, exams, push subscriptions
--  All tables are user-owned and protected by the same RLS pattern:
--  auth.uid() = user_id AND active account. Cross-user references are
--  enforced with composite (id, user_id) foreign keys.
-- =====================================================================

-- ---------- goals ----------
create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  description text,
  scope text not null default 'general' check (scope in ('general', 'daily', 'weekly', 'monthly', 'subject', 'topic')),
  subject_id uuid,
  topic_id uuid,
  metric text not null default 'minutes' check (metric in ('minutes', 'tasks', 'sessions')),
  target_value integer not null check (target_value > 0 and target_value <= 1000000),
  start_date date not null default current_date,
  end_date date,
  status text not null default 'active' check (status in ('active', 'completed', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date),
  check (scope <> 'subject' or subject_id is not null),
  check (scope <> 'topic' or topic_id is not null),
  check (scope not in ('daily', 'weekly', 'monthly') or end_date is not null)
);
alter table public.goals drop constraint if exists goals_id_user_key;
alter table public.goals add constraint goals_id_user_key unique (id, user_id);
alter table public.goals drop constraint if exists goals_subject_fkey;
alter table public.goals add constraint goals_subject_fkey
  foreign key (subject_id, user_id) references public.subjects(id, user_id) on delete set null (subject_id);
alter table public.goals drop constraint if exists goals_topic_fkey;
alter table public.goals add constraint goals_topic_fkey
  foreign key (topic_id, user_id) references public.topics(id, user_id) on delete set null (topic_id);

create index if not exists goals_user_idx on public.goals (user_id, status);
drop trigger if exists set_updated_at on public.goals;
create trigger set_updated_at before update on public.goals for each row execute function public.set_updated_at();
alter table public.goals enable row level security;
revoke all on public.goals from anon, authenticated;
grant select, insert, update, delete on public.goals to authenticated;
create policy "goals_select_own" on public.goals for select to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "goals_insert_own" on public.goals for insert to authenticated
  with check ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "goals_update_own" on public.goals for update to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()))
  with check ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "goals_delete_own" on public.goals for delete to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()));

-- ---------- reviews ----------
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject_id uuid,
  topic_id uuid,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  notes text,
  due_at timestamptz not null default now(),
  interval_days integer not null default 1 check (interval_days between 1 and 365),
  ease numeric(4, 2) not null default 2.50 check (ease between 1.30 and 3.50),
  repetitions integer not null default 0 check (repetitions >= 0),
  status text not null default 'pending' check (status in ('pending', 'completed', 'skipped')),
  last_result text check (last_result in ('again', 'hard', 'good', 'easy')),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.reviews drop constraint if exists reviews_id_user_key;
alter table public.reviews add constraint reviews_id_user_key unique (id, user_id);
alter table public.reviews drop constraint if exists reviews_subject_fkey;
alter table public.reviews add constraint reviews_subject_fkey
  foreign key (subject_id, user_id) references public.subjects(id, user_id) on delete set null (subject_id);
alter table public.reviews drop constraint if exists reviews_topic_fkey;
alter table public.reviews add constraint reviews_topic_fkey
  foreign key (topic_id, user_id) references public.topics(id, user_id) on delete set null (topic_id);

create index if not exists reviews_user_due_idx on public.reviews (user_id, due_at);
drop trigger if exists set_updated_at on public.reviews;
create trigger set_updated_at before update on public.reviews for each row execute function public.set_updated_at();
alter table public.reviews enable row level security;
revoke all on public.reviews from anon, authenticated;
grant select, insert, update, delete on public.reviews to authenticated;
create policy "reviews_select_own" on public.reviews for select to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "reviews_insert_own" on public.reviews for insert to authenticated
  with check ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "reviews_update_own" on public.reviews for update to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()))
  with check ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "reviews_delete_own" on public.reviews for delete to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()));

-- ---------- exams ----------
create table if not exists public.exams (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  exam_date date not null default current_date,
  organizer text,
  exam_type text not null default 'practice' check (exam_type in ('practice', 'institution', 'mock', 'other')),
  subject_id uuid,
  total_questions integer not null default 0 check (total_questions between 0 and 100000),
  correct integer not null default 0 check (correct >= 0),
  incorrect integer not null default 0 check (incorrect >= 0),
  unanswered integer not null default 0 check (unanswered >= 0),
  score numeric(8, 2) check (score is null or score >= 0),
  max_score numeric(8, 2) check (max_score is null or max_score > 0),
  rank integer check (rank is null or rank > 0),
  standardized_score numeric(8, 2),
  scoring_config jsonb not null default '{}'::jsonb,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (correct + incorrect + unanswered <= total_questions)
);
alter table public.exams drop constraint if exists exams_id_user_key;
alter table public.exams add constraint exams_id_user_key unique (id, user_id);
alter table public.exams drop constraint if exists exams_subject_fkey;
alter table public.exams add constraint exams_subject_fkey
  foreign key (subject_id, user_id) references public.subjects(id, user_id) on delete set null (subject_id);

create index if not exists exams_user_date_idx on public.exams (user_id, exam_date desc);
drop trigger if exists set_updated_at on public.exams;
create trigger set_updated_at before update on public.exams for each row execute function public.set_updated_at();
alter table public.exams enable row level security;
revoke all on public.exams from anon, authenticated;
grant select, insert, update, delete on public.exams to authenticated;
create policy "exams_select_own" on public.exams for select to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "exams_insert_own" on public.exams for insert to authenticated
  with check ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "exams_update_own" on public.exams for update to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()))
  with check ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "exams_delete_own" on public.exams for delete to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()));

-- ---------- per-topic exam breakdown ----------
create table if not exists public.exam_topic_results (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  exam_id uuid not null,
  topic_id uuid,
  correct integer not null default 0 check (correct >= 0),
  incorrect integer not null default 0 check (incorrect >= 0),
  unanswered integer not null default 0 check (unanswered >= 0),
  notes text,
  created_at timestamptz not null default now()
);
alter table public.exam_topic_results drop constraint if exists exam_topic_results_exam_fkey;
alter table public.exam_topic_results add constraint exam_topic_results_exam_fkey
  foreign key (exam_id, user_id) references public.exams(id, user_id) on delete cascade;
alter table public.exam_topic_results drop constraint if exists exam_topic_results_topic_fkey;
alter table public.exam_topic_results add constraint exam_topic_results_topic_fkey
  foreign key (topic_id, user_id) references public.topics(id, user_id) on delete set null (topic_id);
create index if not exists exam_topic_results_exam_idx on public.exam_topic_results (exam_id);
alter table public.exam_topic_results enable row level security;
revoke all on public.exam_topic_results from anon, authenticated;
grant select, insert, update, delete on public.exam_topic_results to authenticated;
create policy "exam_topic_results_all_own" on public.exam_topic_results for all to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()))
  with check ((select auth.uid()) = user_id and (select public.is_active_user()));

-- ---------- exam mistakes (user-defined categories/reasons) ----------
create table if not exists public.exam_mistakes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  exam_id uuid not null,
  topic_id uuid,
  category text not null check (char_length(btrim(category)) between 1 and 80),
  reason text,
  question_count integer not null default 1 check (question_count between 1 and 10000),
  created_at timestamptz not null default now()
);
alter table public.exam_mistakes drop constraint if exists exam_mistakes_exam_fkey;
alter table public.exam_mistakes add constraint exam_mistakes_exam_fkey
  foreign key (exam_id, user_id) references public.exams(id, user_id) on delete cascade;
alter table public.exam_mistakes drop constraint if exists exam_mistakes_topic_fkey;
alter table public.exam_mistakes add constraint exam_mistakes_topic_fkey
  foreign key (topic_id, user_id) references public.topics(id, user_id) on delete set null (topic_id);
create index if not exists exam_mistakes_exam_idx on public.exam_mistakes (exam_id);
alter table public.exam_mistakes enable row level security;
revoke all on public.exam_mistakes from anon, authenticated;
grant select, insert, update, delete on public.exam_mistakes to authenticated;
create policy "exam_mistakes_all_own" on public.exam_mistakes for all to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()))
  with check ((select auth.uid()) = user_id and (select public.is_active_user()));

-- ---------- push subscriptions (delivery service not configured yet) ----------
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, insert, delete on public.push_subscriptions to authenticated;
create policy "push_subscriptions_select_own" on public.push_subscriptions for select to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "push_subscriptions_insert_own" on public.push_subscriptions for insert to authenticated
  with check ((select auth.uid()) = user_id and (select public.is_active_user()));
create policy "push_subscriptions_delete_own" on public.push_subscriptions for delete to authenticated
  using ((select auth.uid()) = user_id and (select public.is_active_user()));
