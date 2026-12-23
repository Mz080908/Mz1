export type Role = 'admin' | 'user';
export type AccountStatus = 'active' | 'suspended';
export type Language = 'fa' | 'en';
export type CalendarType = 'jalali' | 'gregorian';
export type Theme = 'dark' | 'light';

export interface Profile {
  id: string;
  display_name: string | null;
  avatar_url: string | null;
  role: Role;
  account_status: AccountStatus;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface UserSettings {
  id: string;
  user_id: string;
  language: Language;
  theme: Theme;
  calendar_type: CalendarType;
  timezone: string;
  notifications_enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface UserPreferences {
  id: string;
  user_id: string;
  default_break_minutes: number;
  daily_study_target_minutes: number;
  weekly_study_target_minutes: number;
  planning_mode: 'manual' | 'hybrid';
  preferences_json: Record<string, unknown>;
  updated_at: string;
}

export interface LearningPath {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  color: string | null;
  icon: string | null;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface Subject {
  id: string;
  user_id: string;
  learning_path_id: string | null;
  name: string;
  description: string | null;
  color: string | null;
  icon: string | null;
  priority: number;
  target_minutes: number | null;
  sort_order: number;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface Topic {
  id: string;
  user_id: string;
  subject_id: string;
  parent_topic_id: string | null;
  name: string;
  description: string | null;
  sort_order: number;
  estimated_minutes: number | null;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export type TaskStatus = 'todo' | 'in_progress' | 'done' | 'cancelled';

export interface Task {
  id: string;
  user_id: string;
  subject_id: string | null;
  topic_id: string | null;
  title: string;
  notes: string | null;
  priority: number;
  status: TaskStatus;
  planned_minutes: number;
  actual_minutes: number;
  scheduled_date: string | null;
  due_date: string | null;
  sort_order: number;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface StudySession {
  id: string;
  user_id: string;
  subject_id: string | null;
  topic_id: string | null;
  task_id: string | null;
  source: 'timer' | 'manual';
  status: 'active' | 'paused' | 'completed';
  started_at: string;
  last_resumed_at: string | null;
  accumulated_seconds: number;
  ended_at: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export type GoalScope = 'general' | 'daily' | 'weekly' | 'monthly' | 'subject' | 'topic';
export type GoalMetric = 'minutes' | 'tasks' | 'sessions';

export interface Goal {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  scope: GoalScope;
  subject_id: string | null;
  topic_id: string | null;
  metric: GoalMetric;
  target_value: number;
  start_date: string;
  end_date: string | null;
  status: 'active' | 'completed' | 'archived';
  created_at: string;
  updated_at: string;
}

export type ReviewResult = 'again' | 'hard' | 'good' | 'easy';

export interface Review {
  id: string;
  user_id: string;
  subject_id: string | null;
  topic_id: string | null;
  title: string;
  notes: string | null;
  due_at: string;
  interval_days: number;
  ease: number;
  repetitions: number;
  status: 'pending' | 'completed' | 'skipped';
  last_result: ReviewResult | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Exam {
  id: string;
  user_id: string;
  title: string;
  exam_date: string;
  organizer: string | null;
  exam_type: 'practice' | 'institution' | 'mock' | 'other';
  subject_id: string | null;
  total_questions: number;
  correct: number;
  incorrect: number;
  unanswered: number;
  score: number | null;
  max_score: number | null;
  rank: number | null;
  standardized_score: number | null;
  scoring_config: { mode?: 'percent' | 'penalty'; penalty?: number };
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExamTopicResult {
  id: string;
  user_id: string;
  exam_id: string;
  topic_id: string | null;
  correct: number;
  incorrect: number;
  unanswered: number;
  notes: string | null;
  created_at: string;
}

export interface ExamMistake {
  id: string;
  user_id: string;
  exam_id: string;
  topic_id: string | null;
  category: string;
  reason: string | null;
  question_count: number;
  created_at: string;
}

export interface Invitation {
  id: string;
  email: string;
  role: Role;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  invited_by: string | null;
  expires_at: string;
  accepted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminUser {
  id: string;
  email: string;
  display_name: string | null;
  avatar_url: string | null;
  role: Role;
  account_status: AccountStatus;
  created_at: string;
}
