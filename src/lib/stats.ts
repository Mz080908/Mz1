import { dayEndUtc, dayStartUtc } from './date';
import type { Exam, Goal, GoalMetric, StudySession, Subject, Task } from './types';

export function ms(iso: string | null | undefined): number {
  if (!iso) return 0;
  const value = new Date(iso).getTime();
  return Number.isNaN(value) ? 0 : value;
}

export function completed(sessions: StudySession[]): StudySession[] {
  return sessions.filter((s) => s.status === 'completed');
}

export function sumSeconds(sessions: StudySession[]): number {
  return sessions.reduce((total, s) => total + (s.status === 'completed' ? s.accumulated_seconds : 0), 0);
}

export function sumMinutes(sessions: StudySession[]): number {
  return Math.round(sumSeconds(sessions) / 60);
}

export function sessionsBetween(sessions: StudySession[], start: Date, end: Date): StudySession[] {
  const a = start.getTime();
  const b = end.getTime();
  return sessions.filter((s) => s.status === 'completed' && ms(s.started_at) >= a && ms(s.started_at) < b);
}

export function tasksDoneBetween(tasks: Task[], start: Date, end: Date): Task[] {
  const a = start.getTime();
  const b = end.getTime();
  return tasks.filter((t) => t.status === 'done' && ms(t.completed_at) >= a && ms(t.completed_at) < b);
}

export interface SubjectTotal {
  subjectId: string | null;
  seconds: number;
  minutes: number;
}

export function subjectTotals(sessions: StudySession[], subjects: Subject[]): SubjectTotal[] {
  const map = new Map<string | null, number>();
  for (const s of sessions) {
    if (s.status !== 'completed') continue;
    const id = subjects.some((sub) => sub.id === s.subject_id) ? s.subject_id : null;
    map.set(id, (map.get(id) ?? 0) + s.accumulated_seconds);
  }
  return Array.from(map.entries())
    .map(([subjectId, seconds]) => ({ subjectId, seconds, minutes: Math.round(seconds / 60) }))
    .sort((a, b) => b.seconds - a.seconds);
}

export function dailySeries(
  sessions: StudySession[],
  dateKeys: string[],
  tz: string,
): { dateKey: string; minutes: number }[] {
  return dateKeys.map((dateKey) => ({
    dateKey,
    minutes: sumMinutes(sessionsBetween(sessions, dayStartUtc(dateKey, tz), dayEndUtc(dateKey, tz))),
  }));
}

export function examAccuracy(exam: Exam): number | null {
  const answered = exam.correct + exam.incorrect;
  if (answered <= 0) return null;
  return Math.round((exam.correct / answered) * 1000) / 10;
}

/** Percent score using the exam's configurable scoring formula. */
export function examPercent(exam: Exam): number | null {
  const cfg = exam.scoring_config ?? {};
  if (cfg.mode === 'penalty') {
    if (exam.total_questions <= 0) return null;
    const penalty = typeof cfg.penalty === 'number' && cfg.penalty >= 0 ? cfg.penalty : 0;
    const raw = Math.max(0, exam.correct - exam.incorrect * penalty);
    return clampPercent((raw / exam.total_questions) * 100);
  }
  if (exam.score != null && exam.max_score != null && exam.max_score > 0) {
    return clampPercent((exam.score / exam.max_score) * 100);
  }
  if (exam.total_questions > 0) {
    return clampPercent((exam.correct / exam.total_questions) * 100);
  }
  return null;
}

function clampPercent(value: number): number {
  return Math.round(Math.min(100, Math.max(0, value)) * 10) / 10;
}

export interface GoalProgress {
  current: number;
  target: number;
  percent: number;
  start: Date;
  end: Date;
}

export function goalProgress(goal: Goal, sessions: StudySession[], tasks: Task[], tz: string): GoalProgress {
  const start = dayStartUtc(goal.start_date, tz);
  const end = goal.end_date ? dayEndUtc(goal.end_date, tz) : new Date('2100-01-01T00:00:00Z');
  const a = start.getTime();
  const b = end.getTime();
  const match = (subjectId: string | null, topicId: string | null) => {
    if (goal.topic_id && topicId !== goal.topic_id) return false;
    if (goal.subject_id && subjectId !== goal.subject_id) return false;
    return true;
  };
  const matchingSessions = sessions.filter(
    (s) => s.status === 'completed' && ms(s.started_at) >= a && ms(s.started_at) < b && match(s.subject_id, s.topic_id),
  );
  let current = 0;
  if (goal.metric === 'minutes') {
    current = Math.round(sumSeconds(matchingSessions) / 60);
  } else if (goal.metric === 'sessions') {
    current = matchingSessions.length;
  } else {
    current = tasks.filter(
      (t) =>
        t.status === 'done' &&
        ms(t.completed_at) >= a &&
        ms(t.completed_at) < b &&
        match(t.subject_id, t.topic_id),
    ).length;
  }
  return {
    current,
    target: goal.target_value,
    percent: goal.target_value > 0 ? Math.min(100, Math.round((current / goal.target_value) * 100)) : 0,
    start,
    end,
  };
}

export function metricUnitKey(metric: GoalMetric): 'goalMinutesUnit' | 'goalTasksUnit' | 'goalSessionsUnit' {
  if (metric === 'tasks') return 'goalTasksUnit';
  if (metric === 'sessions') return 'goalSessionsUnit';
  return 'goalMinutesUnit';
}

export interface PeriodStats {
  minutes: number;
  sessionsCount: number;
  tasksCompleted: number;
  plannedMinutes: number;
  actualMinutes: number;
  activeDays: number;
  totalDays: number;
  dailyTargetMinutes: number;
  daysMetTarget: number;
  subjectDistribution: { subjectId: string | null; minutes: number }[];
  series: { dateKey: string; minutes: number }[];
}

export function dateKeysBetween(startKey: string, endKey: string): string[] {
  const keys: string[] = [];
  const [sy, sm, sd] = startKey.split('-').map(Number);
  const start = Date.UTC(sy, sm - 1, sd);
  const [ey, em, ed] = endKey.split('-').map(Number);
  const end = Date.UTC(ey, em - 1, ed);
  for (let t = start; t <= end; t += 86_400_000) {
    const d = new Date(t);
    keys.push(
      `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`,
    );
  }
  return keys;
}

export function buildPeriodStats(
  startKey: string,
  endKey: string,
  sessions: StudySession[],
  tasks: Task[],
  subjects: Subject[],
  tz: string,
  dailyTargetMinutes: number,
): PeriodStats {
  const start = dayStartUtc(startKey, tz);
  const end = dayEndUtc(endKey, tz);
  const rangeSessions = sessionsBetween(sessions, start, end);
  const doneTasks = tasksDoneBetween(tasks, start, end);
  const series = dailySeries(sessions, dateKeysBetween(startKey, endKey), tz);
  return {
    minutes: sumMinutes(rangeSessions),
    sessionsCount: rangeSessions.length,
    tasksCompleted: doneTasks.length,
    plannedMinutes: doneTasks.reduce((sum, t) => sum + t.planned_minutes, 0),
    actualMinutes: doneTasks.reduce((sum, t) => sum + t.actual_minutes, 0),
    activeDays: series.filter((d) => d.minutes > 0).length,
    totalDays: series.length,
    dailyTargetMinutes,
    daysMetTarget: series.filter((d) => dailyTargetMinutes > 0 && d.minutes >= dailyTargetMinutes).length,
    subjectDistribution: subjectTotals(rangeSessions, subjects).map((s) => ({
      subjectId: s.subjectId,
      minutes: s.minutes,
    })),
    series,
  };
}
