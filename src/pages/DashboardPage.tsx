import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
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
import type { Exam, Goal, Review, StudySession, Task } from '../lib/types';
import {
  Badge,
  Button,
  Card,
  ChartTooltip,
  CountUp,
  EmptyState,
  ErrorBox,
  LoadingSkeleton,
  PageHeader,
  Progress,
  ProgressRing,
  Spinner,
  TaskCheck,
  useToast,
  type ChartTooltipItem,
} from '../components/ui';

interface DashboardData {
  sessions: StudySession[];
  tasks: Task[];
  goals: Goal[];
  dueReviews: Pick<Review, 'id' | 'due_at'>[];
  latestExam: Exam | null;
  openSession: StudySession | null;
}

async function loadDashboard(userId: string): Promise<DashboardData> {
  const [sessions, tasks, goals, dueReviews, latestExams, openRes] = await Promise.all([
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
  if (goals.error) throw goals.error;
  if (latestExams.error) throw latestExams.error;
  if (openRes.error) throw openRes.error;
  return {
    sessions,
    tasks,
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

  const kpis: { label: string; value: ReactNode; hint: string; ring?: number }[] = [
    {
      label: t('dash.studyToday'),
      value: <CountUp value={todayMinutes} format={(n) => formatMinutes(n, lang)} />,
      ring: targetPercent,
      hint: t('dash.dailyTarget', { target: formatMinutes(dailyTarget, lang) }),
    },
    {
      label: t('dash.completedTasks'),
      value: <CountUp value={completedToday} format={(n) => formatNumber(n, lang)} />,
      hint: t('dash.weeklyMinutes', { minutes: formatMinutes(weekMinutes, lang) }),
    },
    {
      label: t('dash.remainingTasks'),
      value: <CountUp value={remainingToday} format={(n) => formatNumber(n, lang)} />,
      hint: `${t('planner.summaryCompleted')}: ${formatNumber(todaysTasks.filter((x) => x.status === 'done').length, lang)} / ${formatNumber(todaysTasks.length, lang)}`,
    },
    {
      label: t('reports.consistency'),
      value: <CountUp value={activeDays} format={(n) => `${formatNumber(n, lang)} / 7`} />,
      hint: t('dash.streak', { count: activeDays, total: 7 }),
    },
  ];

  return (
    <div>
      <PageHeader
        title={t('dash.title')}
        subtitle={t('dash.greeting', { name: profile?.display_name || '' })}
        actions={
          <Button variant="secondary" size="sm" onClick={reload} disabled={loading}>
            {loading ? <Spinner /> : null}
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

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((kpi) => (
          <Card key={kpi.label} className="p-4 sm:p-5">
            <p className="text-xs font-medium text-soft">{kpi.label}</p>
            <p className="tnum mt-2 text-2xl font-semibold leading-none tracking-tight text-ink sm:text-[2rem]">
              {kpi.value}
            </p>
            {kpi.ring !== undefined ? (
              <div className="mt-3 flex items-center gap-2.5">
                <ProgressRing value={kpi.ring} size={44} stroke={5}>
                  <span className="tnum text-xs font-semibold text-ink">{formatNumber(kpi.ring, lang)}%</span>
                </ProgressRing>
                <p className="min-w-0 text-xs leading-snug text-soft">{kpi.hint}</p>
              </div>
            ) : (
              <p className="mt-2 text-xs text-soft">{kpi.hint}</p>
            )}
          </Card>
        ))}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold">{t('dash.weekActivity')}</h2>
            <span className="text-xs text-soft">{formatMinutes(weekMinutes, lang)}</span>
          </div>
          <div className="h-44 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={series} margin={{ top: 6, right: 6, left: -18, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--c-chart-grid)" strokeOpacity={0.5} />
                <XAxis
                  dataKey="label"
                  reversed={lang === 'fa'}
                  tick={{ fill: 'var(--c-chart-axis)', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis tick={{ fill: 'var(--c-chart-axis)', fontSize: 12 }} axisLine={false} tickLine={false} width={42} />
                <Tooltip
                  cursor={{ fill: 'var(--c-chart-cursor)', fillOpacity: 0.35 }}
                  content={(props) => (
                    <ChartTooltip
                      active={props.active}
                      payload={props.payload as unknown as ChartTooltipItem[]}
                      label={props.label as string | number | undefined}
                      labelFormatter={(label) => label ?? ''}
                      valueFormatter={(value) => [formatMinutes(Number(value), lang), t('dash.studyToday')]}
                    />
                  )}
                />
                <Bar
                  dataKey="minutes"
                  fill="var(--c-chart-bar)"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={34}
                  animationDuration={450}
                  animationEasing="ease-out"
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold">{t('dash.todaysTasks')}</h2>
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
            <h2 className="text-sm font-semibold">{t('dash.goals')}</h2>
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

        <Card>
          <h2 className="mb-3 text-sm font-semibold">{t('dash.reviewsDue')}</h2>
          <div className="tnum flex items-center gap-2 text-2xl font-semibold leading-none sm:text-[2rem]">
            <RefreshCw className="h-5 w-5 text-soft" />
            <CountUp value={dueNow.length} format={(n) => formatNumber(n, lang)} />
            {overdue > 0 ? <Badge tone="danger">{t('reviews.overdueLabel')}: {formatNumber(overdue, lang)}</Badge> : null}
          </div>
          <p className="mt-1 text-xs text-soft">{t('dash.dueCount', { count: formatNumber(dueNow.length, lang) })}</p>
          <Link to="/reviews" className="mt-3 inline-block text-xs font-medium text-soft hover:text-ink">
            {t('nav.reviews')} →
          </Link>
        </Card>

        <Card>
          <h2 className="mb-3 text-sm font-semibold">{t('dash.latestExam')}</h2>
          {latestExam ? (
            <div>
              <p className="truncate text-sm text-ink">{latestExam.title}</p>
              <p className="mt-0.5 text-xs text-soft">
                {formatDateKey(latestExam.exam_date, dateOpts)}
                {latestExam.organizer ? ` · ${latestExam.organizer}` : ''}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                {latestExamPercent != null ? <Badge tone="info">{t('dash.score', { percent: formatNumber(latestExamPercent, lang) })}</Badge> : null}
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
          )}
        </Card>
      </div>

      <Card className="mt-4">
        <h2 className="mb-3 text-sm font-semibold">{t('dash.recentActivity')}</h2>
        {recent.length === 0 ? (
          <EmptyState title={t('dash.noActivity')} />
        ) : (
          <ul className="divide-y divide-surface/40">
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
  );
}
