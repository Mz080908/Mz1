import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ClipboardCheck, Plus, RefreshCw, Timer as TimerIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { fetchAllRows, useLoad } from '../lib/data';
import { supabase, errorCode } from '../lib/supabase';
import { errorMessage, useI18n } from '../lib/i18n';
import {
  addDays,
  dayEndUtc,
  dayStartUtc,
  formatDate,
  formatDateKey,
  formatMinutes,
  formatNumber,
  formatWeekday,
  todayKey,
} from '../lib/date';
import {
  dailySeries,
  examAccuracy,
  examPercent,
  goalProgress,
  metricUnitKey,
  ms,
  sessionsBetween,
  sumMinutes,
  tasksDoneBetween,
} from '../lib/stats';
import { subjectAccentById } from '../lib/accents';
import type { Exam, Goal, Review, StudySession, Subject, Task } from '../lib/types';
import StudyDesk from '../components/StudyDesk';
import {
  Badge,
  Button,
  Card,
  CountUp,
  EmptyState,
  ErrorBox,
  LoadingSkeleton,
  PageHeader,
  Progress,
  ProgressRing,
  TaskCheck,
  useToast,
} from '../components/ui';

interface DashboardData {
  sessions: StudySession[];
  tasks: Task[];
  subjects: Pick<Subject, 'id' | 'color' | 'name'>[];
  goals: Goal[];
  dueReviews: Pick<Review, 'id' | 'due_at'>[];
  latestExam: Exam | null;
  openSession: StudySession | null;
}

async function loadDashboard(userId: string): Promise<DashboardData> {
  const [sessions, tasks, subjectsRes, goals, dueReviews, latestExams, openRes] = await Promise.all([
    fetchAllRows<StudySession>((from, to) =>
      supabase
        .from('study_sessions')
        .select('*')
        .eq('user_id', userId)
        .eq('status', 'completed')
        .order('started_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to),
    ),
    fetchAllRows<Task>((from, to) =>
      supabase
        .from('tasks')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to),
    ),
    supabase
      .from('subjects')
      .select('id, color, name')
      .eq('user_id', userId)
      .is('deleted_at', null)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase
      .from('goals')
      .select('*')
      .eq('user_id', userId)
      .eq('status', 'active')
      .order('created_at', { ascending: false })
      .limit(3),
    fetchAllRows<Pick<Review, 'id' | 'due_at'>>((from, to) =>
      supabase
        .from('reviews')
        .select('id, due_at')
        .eq('user_id', userId)
        .eq('status', 'pending')
        .order('id', { ascending: true })
        .range(from, to),
    ),
    supabase.from('exams').select('*').eq('user_id', userId).order('exam_date', { ascending: false }).limit(1),
    supabase.from('study_sessions').select('*').eq('user_id', userId).in('status', ['active', 'paused']).maybeSingle(),
  ]);
  if (subjectsRes.error) throw subjectsRes.error;
  if (goals.error) throw goals.error;
  if (latestExams.error) throw latestExams.error;
  if (openRes.error) throw openRes.error;
  return {
    sessions,
    tasks,
    subjects: (subjectsRes.data ?? []) as Pick<Subject, 'id' | 'color' | 'name'>[],
    goals: (goals.data ?? []) as Goal[],
    dueReviews,
    latestExam: (latestExams.data?.[0] as Exam | undefined) ?? null,
    openSession: (openRes.data as StudySession | null) ?? null,
  };
}

export default function DashboardPage() {
  const { profile, settings, preferences } = useAuth();
  const { t, lang } = useI18n();
  const { toast } = useToast();
  const uid = profile?.id ?? '';
  const tz = settings?.timezone ?? 'UTC';
  const calendar = settings?.calendar_type ?? 'gregorian';
  const dateOpts = { tz, calendar, lang };
  const { data, loading, error, reload } = useLoad(() => loadDashboard(uid), [uid]);
  const [activeBar, setActiveBar] = useState<number | null>(null);

  if (loading && !data) {
    return <LoadingSkeleton variant="dashboard" />;
  }
  if (error) {
    return <ErrorBox message={t('common.error')} onRetry={reload} retryLabel={t('common.retry')} />;
  }
  if (!data) return null;

  const today = todayKey(tz);
  const todayStart = dayStartUtc(today, tz);
  const todayEnd = dayEndUtc(today, tz);
  const sessions = data.sessions;
  const tasks = data.tasks;

  const todayMinutes = sumMinutes(sessionsBetween(sessions, todayStart, todayEnd));
  const dailyTarget = preferences?.daily_study_target_minutes ?? 360;
  const targetPercent = dailyTarget > 0 ? Math.min(100, Math.round((todayMinutes / dailyTarget) * 100)) : 0;
  const minutesLeft = Math.max(0, dailyTarget - todayMinutes);
  const completedToday = tasksDoneBetween(tasks, todayStart, todayEnd).length;
  const todaysTasks = tasks
    .filter((task) => task.scheduled_date === today || (!task.scheduled_date && task.due_date === today))
    .sort((a, b) => a.priority - b.priority || a.sort_order - b.sort_order);
  const remainingToday = todaysTasks.filter((task) => task.status === 'todo' || task.status === 'in_progress').length;

  const weekKeys = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const series = dailySeries(sessions, weekKeys, tz).map((point) => ({
    ...point,
    label: formatWeekday(point.dateKey, tz, lang),
  }));
  const weekMinutes = series.reduce((sum, point) => sum + point.minutes, 0);
  const activeDays = series.filter((point) => point.minutes > 0).length;
  const maxDayMinutes = Math.max(1, ...series.map((point) => point.minutes));
  const todayIndex = series.length - 1;
  // RTL reads right to left, so the newest day sits on the left in Persian.
  const orderedSeries = series
    .map((point, index) => ({ ...point, isToday: index === todayIndex, sourceIndex: index }))
    .sort((a, b) => (lang === 'fa' ? b.sourceIndex - a.sourceIndex : a.sourceIndex - b.sourceIndex));

  const dueNow = data.dueReviews.filter((review) => ms(review.due_at) <= Date.now());
  const overdue = dueNow.filter((review) => ms(review.due_at) < todayStart.getTime()).length;
  const latestExam = data.latestExam;
  const latestExamPercent = latestExam ? examPercent(latestExam) : null;
  const latestExamAccuracy = latestExam ? examAccuracy(latestExam) : null;

  const recent = (
    [
      ...sessions.slice(0, 200).map((s) => ({
        id: `s-${s.id}`,
        at: s.ended_at ?? s.started_at,
        kind: 'session' as const,
        text: `${t('dash.studyToday')} — ${formatMinutes(s.accumulated_seconds, lang, 'seconds')}`,
      })),
      ...tasks
        .filter((task) => task.completed_at)
        .slice(0, 100)
        .map((task) => ({
          id: `t-${task.id}`,
          at: task.completed_at as string,
          kind: 'task' as const,
          text: `${t('planner.statusDone')} — ${task.title}`,
        })),
      ...(latestExam
        ? [
            {
              id: `e-${latestExam.id}`,
              at: `${latestExam.exam_date}T12:00:00Z`,
              kind: 'exam' as const,
              text: `${t('nav.exams')} — ${latestExam.title}`,
            },
          ]
        : []),
    ] as { id: string; at: string; kind: 'session' | 'task' | 'exam'; text: string }[]
  )
    .sort((a, b) => ms(b.at) - ms(a.at))
    .slice(0, 6);

  const setTaskStatus = async (taskId: string, status: 'todo' | 'done') => {
    const { error: updateError } = await supabase.from('tasks').update({ status }).eq('id', taskId).eq('user_id', uid);
    if (updateError) {
      toast(errorMessage(t, errorCode(updateError)), 'error');
      return;
    }
    reload();
  };

  const toggleTask = async (task: Task) => {
    if (task.status === 'done') {
      await setTaskStatus(task.id, 'todo');
      toast(t('planner.undoneToast'), 'info');
      return;
    }
    const { error: updateError } = await supabase.from('tasks').update({ status: 'done' }).eq('id', task.id).eq('user_id', uid);
    if (updateError) {
      toast(errorMessage(t, errorCode(updateError)), 'error');
      return;
    }
    reload();
    toast(t('planner.completedToast'), 'success', {
      label: t('common.undo'),
      onClick: () => void setTaskStatus(task.id, 'todo'),
    });
  };

  const heroStats: { label: string; value: ReactNode }[] = [
    {
      label: t('dash.completedTasks'),
      value: <CountUp value={completedToday} format={(n) => formatNumber(n, lang)} />,
    },
    {
      label: t('dash.remainingTasks'),
      value: <CountUp value={remainingToday} format={(n) => formatNumber(n, lang)} />,
    },
    {
      label: t('reports.consistency'),
      value: <CountUp value={activeDays} format={(n) => `${formatNumber(n, lang)} / 7`} />,
    },
  ];

  const activePoint = activeBar != null ? orderedSeries[activeBar] : null;

  return (
    <div>
      <StudyDesk subjects={data.subjects} />

      <PageHeader
        title={t('dash.title')}
        subtitle={t('dash.greeting', { name: profile?.display_name || '' })}
        actions={
          <Button variant="secondary" size="sm" onClick={reload} disabled={loading} status={loading ? 'loading' : 'idle'}>
            {loading ? null : <RefreshCw className="h-3.5 w-3.5" />}
            {t('common.refresh')}
          </Button>
        }
      />

      {data.openSession ? (
        <div className="lens mb-4 flex flex-wrap items-center justify-between gap-3 rounded-card px-4 py-3">
          <span className="flex items-center gap-2 text-sm text-ink">
            <TimerIcon className="h-4 w-4" />
            {t('dash.activeSession')}
            <Badge tone="info">{data.openSession.status === 'paused' ? t('timer.paused') : t('timer.running')}</Badge>
          </span>
          <Link to="/timer">
            <Button size="sm">{t('dash.openTimer')}</Button>
          </Link>
        </div>
      ) : null}

      {/* Hero: daily goal ring, time left and continue button */}
      <Card className="relative overflow-hidden p-5 sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -end-16 -top-20 h-56 w-56 rounded-full opacity-60"
          style={{ background: 'radial-gradient(closest-side, var(--c-ambient-1), transparent 72%)' }}
        />
        <div className="relative flex flex-col items-center gap-5 sm:flex-row sm:items-center sm:gap-7">
          <ProgressRing value={targetPercent} size={136} stroke={11} gradient glow duration={1.3} className="shrink-0">
            <span className="flex flex-col items-center leading-none">
              <span className="tnum text-3xl font-semibold tracking-tight text-ink">
                <CountUp value={todayMinutes} format={(n) => formatMinutes(n, lang)} />
              </span>
              <span className="mt-1 text-xs text-soft">{t('dash.dailyGoal')}</span>
            </span>
          </ProgressRing>

          <div className="min-w-0 flex-1 text-center sm:text-start">
            <p className="text-xs font-medium uppercase tracking-wide text-soft">{t('dash.timeLeft')}</p>
            <p className="tnum mt-1 text-2xl font-semibold leading-tight tracking-tight text-ink sm:text-3xl">
              {minutesLeft > 0 ? (
                t('dash.minutesLeft', { minutes: formatMinutes(minutesLeft, lang) })
              ) : (
                t('dash.goalReached')
              )}
            </p>
            <p className="mt-1.5 text-xs text-soft">
              {t('dash.dailyTarget', { target: formatMinutes(dailyTarget, lang) })}
              {' · '}
              {t('dash.weeklyMinutes', { minutes: formatMinutes(weekMinutes, lang) })}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
              <Link to="/timer">
                <Button>
                  <TimerIcon className="h-4 w-4" /> {t('dash.continueStudy')}
                </Button>
              </Link>
              <span className="tnum text-xs text-soft">{formatNumber(targetPercent, lang)}%</span>
            </div>
          </div>
        </div>

        <div className="relative mt-5 grid grid-cols-3 gap-2 border-t border-hairline pt-4">
          {heroStats.map((stat) => (
            <div key={stat.label} className="min-w-0 text-center sm:text-start">
              <p className="truncate text-xs text-soft">{stat.label}</p>
              <p className="tnum mt-0.5 text-lg font-semibold tracking-tight text-ink">{stat.value}</p>
            </div>
          ))}
        </div>
      </Card>

      {/* Two stat cards: reviews due (amber) and latest exam (mint) */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Card className="relative overflow-hidden p-4 sm:p-5">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-1"
            style={{ background: 'linear-gradient(90deg, var(--c-amber), transparent)' }}
          />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-soft">{t('dash.reviewsDue')}</p>
              <div className="tnum mt-2 flex items-center gap-2 text-2xl font-semibold leading-none tracking-tight text-amber sm:text-[2rem]">
                <RefreshCw className="h-5 w-5 shrink-0" style={{ color: 'var(--c-amber)' }} />
                <CountUp value={dueNow.length} format={(n) => formatNumber(n, lang)} />
              </div>
              <p className="mt-1.5 text-xs text-soft">{t('dash.dueCount', { count: formatNumber(dueNow.length, lang) })}</p>
            </div>
            {overdue > 0 ? (
              <Badge tone="danger">
                {t('reviews.overdueLabel')}: {formatNumber(overdue, lang)}
              </Badge>
            ) : null}
          </div>
          <Link to="/reviews" className="mt-3 inline-block text-xs font-medium text-soft hover:text-ink">
            {t('nav.reviews')} →
          </Link>
        </Card>

        <Card className="relative overflow-hidden p-4 sm:p-5">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-1"
            style={{ background: 'linear-gradient(90deg, var(--c-mint), transparent)' }}
          />
          {latestExam ? (
            <div>
              <p className="text-xs font-medium text-soft">{t('dash.latestExam')}</p>
              <p className="mt-2 truncate text-base font-semibold text-ink">{latestExam.title}</p>
              <p className="mt-0.5 text-xs text-soft">
                {formatDateKey(latestExam.exam_date, dateOpts)}
                {latestExam.organizer ? ` · ${latestExam.organizer}` : ''}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                {latestExamPercent != null ? (
                  <span className="tnum font-semibold text-mint">
                    {t('dash.score', { percent: formatNumber(latestExamPercent, lang) })}
                  </span>
                ) : null}
                {latestExamAccuracy != null ? (
                  <span className="text-xs text-soft">
                    {t('exams.accuracy')}: {formatNumber(latestExamAccuracy, lang)}%
                  </span>
                ) : null}
              </div>
              <Link to="/exams" className="mt-3 inline-block text-xs font-medium text-soft hover:text-ink">
                {t('nav.exams')} →
              </Link>
            </div>
          ) : (
            <>
              <p className="text-xs font-medium text-soft">{t('dash.latestExam')}</p>
              <div className="mt-2">
                <EmptyState
                  title={t('dash.noExams')}
                  action={
                    <Link to="/exams">
                      <Button size="sm" variant="secondary">
                        <Plus className="h-3.5 w-3.5" /> {t('exams.addExam')}
                      </Button>
                    </Link>
                  }
                />
              </div>
            </>
          )}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">{t('dash.weekActivity')}</h2>
            <span className="tnum text-xs text-soft">{formatMinutes(weekMinutes, lang)}</span>
          </div>
          <div className="relative">
            {activePoint ? (
              <div
                role="status"
                className="glass float pointer-events-none absolute -top-1 z-10 -translate-x-1/2 whitespace-nowrap rounded-2xl px-3.5 py-2.5 text-xs"
                style={{
                  left: `${((activeBar ?? 0) + 0.5) / orderedSeries.length * 100}%`,
                }}
              >
                <p className="mb-0.5 font-medium text-soft">{formatDateKey(activePoint.dateKey, dateOpts)}</p>
                <p className="tnum font-semibold text-ink">{formatMinutes(activePoint.minutes, lang)}</p>
              </div>
            ) : null}
            <div className="flex h-44 items-stretch gap-2" dir="ltr">
              {orderedSeries.map((point, index) => {
                const heightPct = point.minutes > 0 ? Math.max(6, Math.round((point.minutes / maxDayMinutes) * 100)) : 0;
                const isActive = activeBar === index;
                return (
                  <button
                    key={point.dateKey}
                    type="button"
                    aria-label={`${formatDateKey(point.dateKey, dateOpts)}: ${formatMinutes(point.minutes, lang)}`}
                    aria-pressed={isActive}
                    onPointerEnter={(e) => {
                      if (e.pointerType === 'mouse') setActiveBar(index);
                    }}
                    onPointerLeave={(e) => {
                      if (e.pointerType === 'mouse') setActiveBar((current) => (current === index ? null : current));
                    }}
                    onFocus={() => setActiveBar(index)}
                    onBlur={() => setActiveBar((current) => (current === index ? null : current))}
                    // Keep the bar active on click/Enter: hover already selects it on desktop,
                    // and toggling here would hide it right after the pointer or keyboard selects it.
                    onClick={() => setActiveBar(index)}
                    className="group flex min-w-0 flex-1 flex-col items-center justify-end rounded-xl focus-visible:outline-offset-4"
                  >
                    <span className="relative flex w-full flex-1 items-end justify-center">
                      <span
                        className={
                          point.minutes > 0
                            ? `bar-grow block w-full max-w-[34px] rounded-t-[10px] rounded-b-[3px] transition-[filter,opacity] duration-[var(--motion-fast)] ${
                                point.isToday ? 'opacity-100' : isActive ? 'opacity-100' : 'opacity-80 group-hover:opacity-100'
                              }`
                            : 'block w-full max-w-[34px] rounded-full'
                        }
                        style={
                          point.minutes > 0
                            ? {
                                height: `${heightPct}%`,
                                background: point.isToday
                                  ? 'linear-gradient(180deg, var(--c-violet) 0%, var(--c-blue) 55%, var(--c-mint) 100%)'
                                  : 'linear-gradient(180deg, var(--c-blue) 0%, color-mix(in srgb, var(--c-blue) 55%, transparent) 100%)',
                                boxShadow: point.isToday
                                  ? '0 0 20px color-mix(in srgb, var(--c-blue) 55%, transparent)'
                                  : undefined,
                                animationDelay: `${index * 45}ms`,
                              }
                            : { height: '3px', background: 'var(--c-surface)' }
                        }
                      />
                    </span>
                    <span
                      className={
                        point.isToday
                          ? 'mt-1.5 max-w-full truncate text-[11px] font-semibold text-ink'
                          : 'mt-1.5 max-w-full truncate text-[11px] text-soft'
                      }
                    >
                      {point.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <p className="mt-2 text-xs text-soft">{t('dash.streak', { count: activeDays, total: 7 })}</p>
        </Card>

        <Card>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">{t('dash.todaysTasks')}</h2>
            <Link to="/planner" className="text-xs text-soft hover:text-ink">
              {t('common.viewAll')}
            </Link>
          </div>
          {todaysTasks.length === 0 ? (
            <EmptyState
              title={t('dash.noTasksToday')}
              action={
                <Link to="/planner">
                  <Button size="sm" variant="secondary">
                    <Plus className="h-3.5 w-3.5" /> {t('planner.addTask')}
                  </Button>
                </Link>
              }
            />
          ) : (
            <ul className="space-y-1.5">
              {todaysTasks.slice(0, 6).map((task) => (
                <li key={task.id} className="flex items-start gap-2 rounded-2xl px-1.5 py-1.5 transition-colors duration-[var(--motion-fast)] hover:bg-surface/30">
                  <TaskCheck
                    done={task.status === 'done'}
                    onToggle={() => void toggleTask(task)}
                    label={task.status === 'done' ? t('planner.undoneToast') : t('planner.completeLabel')}
                    color={subjectAccentById(data.subjects, task.subject_id)}
                    className="-ms-1 mt-0.5"
                  />
                  <span className={task.status === 'done' ? 'text-sm text-soft line-through' : 'text-sm text-ink'}>
                    {task.title}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">{t('dash.goals')}</h2>
            <Link to="/goals" className="text-xs text-soft hover:text-ink">
              {t('common.viewAll')}
            </Link>
          </div>
          {data.goals.length === 0 ? (
            <EmptyState
              title={t('dash.noGoals')}
              action={
                <Link to="/goals">
                  <Button size="sm" variant="secondary">
                    <Plus className="h-3.5 w-3.5" /> {t('goals.addGoal')}
                  </Button>
                </Link>
              }
            />
          ) : (
            <ul className="space-y-3">
              {data.goals.map((goal) => {
                const progress = goalProgress(goal, sessions, tasks, tz);
                return (
                  <li key={goal.id}>
                    <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                      <span className="truncate text-ink">{goal.title}</span>
                      <span className="shrink-0 text-xs text-soft">
                        {t('goals.progressLabel', {
                          current: formatNumber(progress.current, lang),
                          target: formatNumber(progress.target, lang),
                          unit: t(metricUnitKey(goal.metric)),
                        })}
                      </span>
                    </div>
                    <Progress value={progress.percent} />
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <h2 className="mb-3 text-sm font-semibold text-ink">{t('dash.recentActivity')}</h2>
          {recent.length === 0 ? (
            <EmptyState title={t('dash.noActivity')} />
          ) : (
            <ul className="divide-y divide-hairline">
              {recent.map((item) => (
                <li key={item.id} className="flex items-center gap-3 py-2 text-sm">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-surface/60 text-soft">
                    {item.kind === 'session' ? (
                      <TimerIcon className="h-3.5 w-3.5" />
                    ) : item.kind === 'task' ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <ClipboardCheck className="h-3.5 w-3.5" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-ink">{item.text}</span>
                  <span className="tnum shrink-0 text-xs text-soft">
                    {formatDate(item.at, { ...dateOpts, withTime: true })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
