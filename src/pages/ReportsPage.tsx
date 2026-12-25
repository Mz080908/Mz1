import { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { fetchAllRows, fetchTaxonomy, useLoad, type Taxonomy } from '../lib/data';
import { supabase } from '../lib/supabase';
import { useI18n } from '../lib/i18n';
import {
  dateKeyInTz,
  formatDateKey,
  formatMinutes,
  formatNumber,
  formatWeekday,
  monthBounds,
  startOfWeek,
  todayKey,
} from '../lib/date';
import { buildPeriodStats, examPercent } from '../lib/stats';
import { subjectAccentById } from '../lib/accents';
import type { Exam, StudySession, Task } from '../lib/types';
import {
  Card,
  ChartTooltip,
  CountUp,
  EmptyState,
  ErrorBox,
  LoadingSkeleton,
  PageHeader,
  PillTabs,
  Progress,
  type ChartTooltipItem,
} from '../components/ui';

interface ReportsData {
  sessions: StudySession[];
  tasks: Task[];
  exams: Exam[];
  tax: Taxonomy;
}

async function loadReports(userId: string): Promise<ReportsData> {
  const [sessions, tasks, exams, tax] = await Promise.all([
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
    fetchAllRows<Exam>((from, to) =>
      supabase
        .from('exams')
        .select('*')
        .eq('user_id', userId)
        .order('exam_date', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to),
    ),
    fetchTaxonomy(userId),
  ]);
  return { sessions, tasks, exams, tax };
}

type Period = 'day' | 'week' | 'month' | 'all';

export default function ReportsPage() {
  const { profile, settings, preferences } = useAuth();
  const { t, lang } = useI18n();
  const uid = profile?.id ?? '';
  const tz = settings?.timezone ?? 'UTC';
  const calendar = settings?.calendar_type ?? 'gregorian';
  const dateOpts = { tz, calendar, lang };
  const today = todayKey(tz);
  const dailyTarget = preferences?.daily_study_target_minutes ?? 360;
  const { data, loading, error, reload } = useLoad(() => loadReports(uid), [uid]);
  const [period, setPeriod] = useState<Period>('week');

  if (loading && !data) {
    return <LoadingSkeleton />;
  }
  if (error || !data) {
    return <ErrorBox message={t('common.error')} onRetry={reload} retryLabel={t('common.retry')} />;
  }

  const { sessions, tasks, exams, tax } = data;

  let startKey = today;
  const endKey = today;
  if (period === 'week') startKey = startOfWeek(today, lang);
  if (period === 'month') startKey = monthBounds(today, calendar).start;
  if (period === 'all') {
    const candidates: string[] = [];
    for (const session of sessions) candidates.push(dateKeyInTz(new Date(session.started_at), tz));
    for (const task of tasks) candidates.push(dateKeyInTz(new Date(task.created_at), tz));
    for (const exam of exams) candidates.push(exam.exam_date);
    candidates.sort();
    startKey = candidates[0] ?? today;
    if (startKey > today) startKey = today;
  }

  const stats = buildPeriodStats(startKey, endKey, sessions, tasks, tax.subjects, tz, dailyTarget);
  const avgPerDay = stats.activeDays > 0 ? Math.round(stats.minutes / stats.activeDays) : 0;
  const targetPercent = stats.totalDays > 0 ? Math.round((stats.daysMetTarget / stats.totalDays) * 100) : 0;
  const consistencyPercent = stats.totalDays > 0 ? Math.round((stats.activeDays / stats.totalDays) * 100) : 0;
  const rangeLabel = t('reports.dateRange', {
    from: formatDateKey(startKey, dateOpts),
    to: formatDateKey(endKey, dateOpts),
  });

  const subjectData = stats.subjectDistribution.map((row) => ({
    name: tax.subjects.find((subject) => subject.id === row.subjectId)?.name ?? t('reports.noSubject'),
    minutes: row.minutes,
    fill: subjectAccentById(tax.subjects, row.subjectId),
  }));

  const chartSeries =
    stats.series.length <= 92
      ? stats.series.map((point) => ({
          label: stats.series.length <= 14 ? formatWeekday(point.dateKey, tz, lang) : formatDateKey(point.dateKey, dateOpts),
          full: formatDateKey(point.dateKey, dateOpts),
          minutes: point.minutes,
        }))
      : Array.from({ length: Math.ceil(stats.series.length / 7) }, (_, index) => {
          const slice = stats.series.slice(index * 7, index * 7 + 7);
          return {
            label: formatDateKey(slice[0].dateKey, dateOpts),
            full: formatDateKey(slice[0].dateKey, dateOpts),
            minutes: slice.reduce((sum, point) => sum + point.minutes, 0),
          };
        });

  const periodExams = exams
    .filter((exam) => exam.exam_date >= startKey && exam.exam_date <= endKey)
    .sort((a, b) => a.exam_date.localeCompare(b.exam_date));
  const examTrendData = periodExams
    .map((exam) => ({ label: formatDateKey(exam.exam_date, dateOpts), percent: examPercent(exam), title: exam.title }))
    .filter((item) => item.percent != null);
  const hasData = stats.minutes > 0 || stats.sessionsCount > 0 || stats.tasksCompleted > 0 || periodExams.length > 0;

  const periods: { key: Period; label: string }[] = [
    { key: 'day', label: t('reports.day') },
    { key: 'week', label: t('reports.week') },
    { key: 'month', label: t('reports.month') },
    { key: 'all', label: t('reports.allTime') },
  ];

  return (
    <div>
      <PageHeader
        title={t('reports.title')}
        subtitle={t('reports.subtitle')}
        actions={
          <PillTabs
            value={period}
            onChange={setPeriod}
            ariaLabel={t('reports.title')}
            options={periods.map((item) => ({ key: item.key, label: item.label }))}
          />
        }
      />

      <p className="mb-4 text-xs text-soft">{rangeLabel}</p>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: t('reports.netStudy'), raw: stats.minutes, format: (n: number) => formatMinutes(n, lang) },
          { label: t('reports.sessionsCount'), raw: stats.sessionsCount, format: (n: number) => formatNumber(n, lang) },
          { label: t('reports.tasksCompleted'), raw: stats.tasksCompleted, format: (n: number) => formatNumber(n, lang) },
          { label: t('reports.avgPerDay'), raw: avgPerDay, format: (n: number) => (n > 0 ? formatMinutes(n, lang) : '—') },
        ].map((item) => (
          <Card key={item.label} className="p-4">
            <p className="text-xs text-soft">{item.label}</p>
            <p className="tnum mt-1 text-xl font-semibold tracking-tight sm:text-2xl">
              <CountUp value={item.raw} format={item.format} />
            </p>
          </Card>
        ))}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-soft">
            <span>{t('reports.goalAchievement')}</span>
            <span>{t('reports.daysMet', { met: formatNumber(stats.daysMetTarget, lang), days: formatNumber(stats.totalDays, lang) })}</span>
          </div>
          <p className="mt-1 text-lg font-semibold">{formatNumber(targetPercent, lang)}%</p>
          <Progress value={targetPercent} className="mt-1.5" />
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-soft">
            <span>{t('reports.consistency')}</span>
            <span>{t('reports.consistencyValue', { active: formatNumber(stats.activeDays, lang), total: formatNumber(stats.totalDays, lang) })}</span>
          </div>
          <p className="mt-1 text-lg font-semibold">{formatNumber(consistencyPercent, lang)}%</p>
          <Progress value={consistencyPercent} className="mt-1.5" />
        </Card>
      </div>

      {!hasData ? (
        <div className="mt-4">
          <EmptyState title={t('reports.noData')} />
        </div>
      ) : (
        <>
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <h2 className="mb-2 text-sm font-semibold">{t('reports.studyTrend')}</h2>
              <div className="h-56 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartSeries} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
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
                      content={(props) => (
                        <ChartTooltip
                          active={props.active}
                          payload={props.payload as unknown as ChartTooltipItem[]}
                          label={props.label as string | number | undefined}
                          labelFormatter={(_label, payload) => (payload?.[0]?.payload as { full?: string } | undefined)?.full ?? ''}
                          valueFormatter={(value) => [formatMinutes(Number(value), lang), t('reports.netStudy')]}
                        />
                      )}
                    />
                    <Area
                      type="monotone"
                      dataKey="minutes"
                      stroke="var(--c-chart-line)"
                      strokeWidth={2}
                      fill="var(--c-chart-area)"
                      fillOpacity={0.35}
                      animationDuration={450}
                      animationEasing="ease-out"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card>
              <h2 className="mb-2 text-sm font-semibold">{t('reports.subjectDistribution')}</h2>
              {subjectData.length === 0 ? (
                <EmptyState title={t('reports.noData')} />
              ) : (
                <div className="w-full" style={{ height: Math.max(180, subjectData.length * 36 + 30) }} dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={subjectData} layout="vertical" margin={{ top: 4, right: 16, left: 4, bottom: 0 }}>
                      <CartesianGrid horizontal={false} stroke="var(--c-chart-grid)" strokeOpacity={0.5} />
                      <XAxis type="number" tick={{ fill: 'var(--c-chart-axis)', fontSize: 12 }} axisLine={false} tickLine={false} />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={86}
                        tick={{ fill: 'var(--c-chart-text)', fontSize: 12 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: 'var(--c-chart-cursor)', fillOpacity: 0.35 }}
                        content={(props) => (
                          <ChartTooltip
                            active={props.active}
                            payload={props.payload as unknown as ChartTooltipItem[]}
                            label={props.label as string | number | undefined}
                            labelFormatter={(label) => label ?? ''}
                            valueFormatter={(value) => [formatMinutes(Number(value), lang), t('reports.netStudy')]}
                          />
                        )}
                      />
                      <Bar
                        dataKey="minutes"
                        radius={[0, 8, 8, 0]}
                        maxBarSize={18}
                        animationDuration={450}
                        animationEasing="ease-out"
                      >
                        {subjectData.map((entry, index) => (
                          <Cell key={index} fill={entry.fill} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>
          </div>

          <Card className="mt-4">
            <h2 className="mb-2 text-sm font-semibold">{t('reports.examTrend')}</h2>
            {examTrendData.length === 0 ? (
              <p className="text-xs text-soft">{t('reports.noExamsInPeriod')}</p>
            ) : (
              <div className="h-52 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={examTrendData} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="var(--c-chart-grid)" strokeOpacity={0.5} />
                    <XAxis
                      dataKey="label"
                      reversed={lang === 'fa'}
                      tick={{ fill: 'var(--c-chart-axis)', fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis domain={[0, 100]} tick={{ fill: 'var(--c-chart-axis)', fontSize: 12 }} axisLine={false} tickLine={false} width={42} />
                    <Tooltip
                      content={(props) => (
                        <ChartTooltip
                          active={props.active}
                          payload={props.payload as unknown as ChartTooltipItem[]}
                          label={props.label as string | number | undefined}
                          labelFormatter={(_label, payload) => (payload?.[0]?.payload as { title?: string } | undefined)?.title ?? ''}
                          valueFormatter={(value) => [`${formatNumber(Number(value), lang)}%`, t('exams.scorePercent')]}
                        />
                      )}
                    />
                    <Line
                      type="monotone"
                      dataKey="percent"
                      stroke="var(--c-chart-line)"
                      strokeWidth={2}
                      dot={{ r: 3, fill: 'var(--c-chart-line)' }}
                      animationDuration={450}
                      animationEasing="ease-out"
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
