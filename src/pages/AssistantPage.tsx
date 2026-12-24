import { useMemo } from 'react';
import { Download, FileJson, FileText, Printer, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { fetchAllRows, fetchTaxonomy, useLoad } from '../lib/data';
import { supabase } from '../lib/supabase';
import { useI18n } from '../lib/i18n';
import {
  addDays,
  dayEndUtc,
  dayStartUtc,
  formatDate,
  formatDateKey,
  formatMinutes,
  formatNumber,
  monthBounds,
  todayKey,
} from '../lib/date';
import {
  dailySeries,
  examPercent,
  sessionsBetween,
  subjectTotals,
  sumMinutes,
  tasksDoneBetween,
} from '../lib/stats';
import { downloadFile, escapeHtml, printDocument, toCsv } from '../lib/export';
import type {
  Exam,
  ExamMistake,
  ExamTopicResult,
  Goal,
  Review,
  StudySession,
  Task,
} from '../lib/types';
import { Badge, Button, Card, EmptyState, ErrorBox, PageHeader, Spinner, useToast } from '../components/ui';

interface AssistantData {
  sessions: StudySession[];
  tasks: Task[];
  exams: Exam[];
  reviews: Review[];
  goals: Goal[];
  results: ExamTopicResult[];
  mistakes: ExamMistake[];
  tax: Awaited<ReturnType<typeof fetchTaxonomy>>;
}

async function loadAssistant(userId: string): Promise<AssistantData> {
  const [sessions, tasks, exams, reviews, goals, results, mistakes, tax] = await Promise.all([
    fetchAllRows<StudySession>((from, to) =>
      supabase
        .from('study_sessions')
        .select('*')
        .eq('user_id', userId)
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
    fetchAllRows<Review>((from, to) =>
      supabase
        .from('reviews')
        .select('*')
        .eq('user_id', userId)
        .order('due_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to),
    ),
    fetchAllRows<Goal>((from, to) =>
      supabase
        .from('goals')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to),
    ),
    fetchAllRows<ExamTopicResult>((from, to) =>
      supabase
        .from('exam_topic_results')
        .select('*')
        .eq('user_id', userId)
        .order('id', { ascending: true })
        .range(from, to),
    ),
    fetchAllRows<ExamMistake>((from, to) =>
      supabase
        .from('exam_mistakes')
        .select('*')
        .eq('user_id', userId)
        .order('id', { ascending: true })
        .range(from, to),
    ),
    fetchTaxonomy(userId),
  ]);
  return { sessions, tasks, exams, reviews, goals, results, mistakes, tax };
}

interface Insight {
  id: string;
  tone: 'good' | 'info' | 'danger';
  title: string;
  body: string;
}

export default function AssistantPage() {
  const { profile, settings, preferences, session } = useAuth();
  const { t, lang, dir } = useI18n();
  const { toast } = useToast();
  const uid = profile?.id ?? '';
  const tz = settings?.timezone ?? 'UTC';
  const calendar = settings?.calendar_type ?? 'gregorian';
  const dateOpts = { tz, calendar, lang };
  const today = todayKey(tz);
  const { data, loading, error, reload } = useLoad(() => loadAssistant(uid), [uid]);

  const insights = useMemo<Insight[]>(() => {
    if (!data) return [];
    const list: Insight[] = [];
    const completedSessions = data.sessions.filter((item) => item.status === 'completed');
    const sevenKeys = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
    const sevenStart = dayStartUtc(sevenKeys[0], tz);
    const sevenEnd = dayEndUtc(today, tz);
    const sevenSessions = sessionsBetween(completedSessions, sevenStart, sevenEnd);
    const series = dailySeries(completedSessions, sevenKeys, tz);
    const activeDays = series.filter((point) => point.minutes > 0).length;
    const dailyTarget = preferences?.daily_study_target_minutes ?? 360;
    const metDays = dailyTarget > 0 ? series.filter((point) => point.minutes >= dailyTarget).length : 0;

    list.push({
      id: 'consistency',
      tone: activeDays >= 4 ? 'good' : activeDays <= 1 ? 'danger' : 'info',
      title: t('assistant.insConsistencyTitle'),
      body:
        activeDays >= 3
          ? t('assistant.insConsistencyGood', { active: activeDays, days: 7 })
          : t('assistant.insConsistencyLow', { active: activeDays, days: 7 }),
    });

    list.push({
      id: 'target',
      tone: metDays >= 4 ? 'good' : metDays === 0 ? 'danger' : 'info',
      title: t('assistant.insTargetTitle'),
      body:
        metDays >= 3
          ? t('assistant.insTargetMet', { met: metDays, days: 7 })
          : t('assistant.insTargetMissed', { met: metDays, days: 7 }),
    });

    const monthStartKey = monthBounds(today, calendar).start;
    const monthSessions = sessionsBetween(completedSessions, dayStartUtc(monthStartKey, tz), sevenEnd);
    const totals = subjectTotals(monthSessions, data.tax.subjects);
    const totalSeconds = totals.reduce((sum, row) => sum + row.seconds, 0);
    if (totalSeconds > 0 && data.tax.subjects.length >= 2) {
      const ranked = data.tax.subjects.map((subject) => ({
        name: subject.name,
        seconds: totals.find((row) => row.subjectId === subject.id)?.seconds ?? 0,
      }));
      ranked.sort((a, b) => a.seconds - b.seconds);
      const weakest = ranked[0];
      list.push({
        id: 'weak',
        tone: 'info',
        title: t('assistant.insWeakTitle'),
        body: t('assistant.insWeakBody', { subject: weakest.name, share: Math.round((weakest.seconds / totalSeconds) * 100) }),
      });
    } else if (totalSeconds > 0 && data.tax.subjects.length === 0) {
      list.push({ id: 'weak', tone: 'info', title: t('assistant.insWeakTitle'), body: t('assistant.insNoSubjectData') });
    }

    const todaysTasks = data.tasks.filter(
      (task) =>
        task.status !== 'cancelled' &&
        (task.scheduled_date === today || (!task.scheduled_date && task.due_date === today)),
    );
    if (todaysTasks.length > 0) {
      const done = todaysTasks.filter((task) => task.status === 'done').length;
      list.push({
        id: 'tasks',
        tone: done === todaysTasks.length ? 'good' : 'info',
        title: t('assistant.insTasksTitle'),
        body: t('assistant.insTasksBody', { done, total: todaysTasks.length, remaining: todaysTasks.length - done }),
      });
    }

    const dueReviews = data.reviews.filter(
      (review) => review.status === 'pending' && new Date(review.due_at).getTime() <= sevenEnd.getTime(),
    );
    const overdue = dueReviews.filter((review) => new Date(review.due_at).getTime() < dayStartUtc(today, tz).getTime()).length;
    list.push({
      id: 'reviews',
      tone: dueReviews.length === 0 ? 'good' : overdue > 0 ? 'danger' : 'info',
      title: t('assistant.insReviewsTitle'),
      body: dueReviews.length === 0 ? t('assistant.insReviewsClear') : t('assistant.insReviewsDue', { count: dueReviews.length, overdue }),
    });

    const examPoints = data.exams
      .map((exam) => ({ exam, percent: examPercent(exam) }))
      .filter((item): item is { exam: Exam; percent: number } => item.percent != null);
    if (examPoints.length === 0) {
      list.push({ id: 'exam', tone: 'info', title: t('assistant.insExamTitle'), body: t('assistant.insExamNone') });
    } else if (examPoints.length === 1) {
      list.push({
        id: 'exam',
        tone: 'info',
        title: t('assistant.insExamTitle'),
        body: t('assistant.insExamOnly', { last: formatNumber(examPoints[0].percent, lang) }),
      });
    } else {
      const latest = examPoints[examPoints.length - 1];
      const previous = examPoints.slice(0, -1).slice(-3);
      const prevAvg = previous.reduce((sum, item) => sum + item.percent, 0) / previous.length;
      const up = latest.percent >= prevAvg;
      list.push({
        id: 'exam',
        tone: up ? 'good' : 'danger',
        title: t('assistant.insExamTitle'),
        body: t(up ? 'assistant.insExamUp' : 'assistant.insExamDown', {
          last: formatNumber(latest.percent, lang),
          prev: formatNumber(Math.round(prevAvg * 10) / 10, lang),
        }),
      });
    }

    void sevenSessions;
    void sumMinutes;
    return list;
  }, [data, today, tz, calendar, preferences, t, lang]);

  if (loading && !data) {
    return (
      <div className="flex items-center gap-2 py-16 text-sm text-soft">
        <Spinner /> {t('common.loading')}
      </div>
    );
  }
  if (error || !data) {
    return <ErrorBox message={t('common.error')} onRetry={reload} retryLabel={t('common.retry')} />;
  }

  const completedSessions = data.sessions.filter((item) => item.status === 'completed');
  const hasData = completedSessions.length > 0 || data.tasks.length > 0 || data.exams.length > 0;
  const subjectName = (id: string | null) => data.tax.subjects.find((item) => item.id === id)?.name ?? '';
  const topicName = (id: string | null) => data.tax.topics.find((item) => item.id === id)?.name ?? '';
  const taskTitle = (id: string | null) => data.tasks.find((item) => item.id === id)?.title ?? '';
  const todayStart = dayStartUtc(today, tz);
  const weekStart = dayStartUtc(addDays(today, -6), tz);
  const todayEnd = dayEndUtc(today, tz);

  const exportJson = () => {
    const backup = {
      app: 'MZ Planner',
      version: 1,
      exported_at: new Date().toISOString(),
      user: { id: uid, email: session?.user.email ?? null, display_name: profile?.display_name ?? null },
      settings,
      preferences,
      data: {
        learning_paths: data.tax.paths,
        subjects: data.tax.subjects,
        topics: data.tax.topics,
        tasks: data.tasks,
        study_sessions: data.sessions,
        goals: data.goals,
        reviews: data.reviews,
        exams: data.exams,
        exam_topic_results: data.results,
        exam_mistakes: data.mistakes,
      },
    };
    downloadFile(`mz-planner-backup-${today}.json`, JSON.stringify(backup, null, 2), 'application/json');
    toast(t('assistant.exported'));
  };

  const exportSessionsCsv = () => {
    if (completedSessions.length === 0) return toast(t('assistant.exportEmpty'), 'info');
    const rows = completedSessions.map((item) => ({
      id: item.id,
      started_at: item.started_at,
      ended_at: item.ended_at,
      source: item.source,
      minutes: Math.round(item.accumulated_seconds / 60),
      subject: subjectName(item.subject_id),
      topic: topicName(item.topic_id),
      task: taskTitle(item.task_id),
      note: item.note ?? '',
    }));
    downloadFile(`mz-planner-sessions-${today}.csv`, toCsv(rows), 'text/csv');
    toast(t('assistant.exported'));
  };

  const exportTasksCsv = () => {
    if (data.tasks.length === 0) return toast(t('assistant.exportEmpty'), 'info');
    const rows = data.tasks.map((task) => ({
      id: task.id,
      title: task.title,
      status: task.status,
      priority: task.priority,
      planned_minutes: task.planned_minutes,
      actual_minutes: task.actual_minutes,
      scheduled_date: task.scheduled_date ?? '',
      due_date: task.due_date ?? '',
      completed_at: task.completed_at ?? '',
      subject: subjectName(task.subject_id),
      topic: topicName(task.topic_id),
      notes: task.notes ?? '',
    }));
    downloadFile(`mz-planner-tasks-${today}.csv`, toCsv(rows), 'text/csv');
    toast(t('assistant.exported'));
  };

  const exportExamsCsv = () => {
    if (data.exams.length === 0) return toast(t('assistant.exportEmpty'), 'info');
    const rows = data.exams.map((exam) => ({
      id: exam.id,
      title: exam.title,
      exam_date: exam.exam_date,
      type: exam.exam_type,
      organizer: exam.organizer ?? '',
      subject: subjectName(exam.subject_id),
      total_questions: exam.total_questions,
      correct: exam.correct,
      incorrect: exam.incorrect,
      unanswered: exam.unanswered,
      score: exam.score ?? '',
      max_score: exam.max_score ?? '',
      percent: examPercent(exam) ?? '',
      rank: exam.rank ?? '',
      standardized_score: exam.standardized_score ?? '',
      notes: exam.notes ?? '',
    }));
    downloadFile(`mz-planner-exams-${today}.csv`, toCsv(rows), 'text/csv');
    toast(t('assistant.exported'));
  };

  const summaryLines = (): string[] => {
    const weekSessions = sessionsBetween(completedSessions, weekStart, todayEnd);
    const weekKeys = Array.from({ length: 7 }, (_, i) => addDays(today, i - 7 + 1));
    const weekSeries = dailySeries(completedSessions, weekKeys, tz);
    const totals = subjectTotals(weekSessions, data.tax.subjects);
    const todayTasks = data.tasks.filter(
      (task) => task.scheduled_date === today || (!task.scheduled_date && task.due_date === today),
    );
    const lines: string[] = [];
    lines.push(`${t('assistant.printTitle')} — ${t('assistant.generatedAt', { date: formatDate(new Date(), { ...dateOpts, withTime: true }) })}`);
    lines.push('');
    lines.push(`## ${t('assistant.insights')}`);
    for (const insight of insights) lines.push(`- ${insight.title}: ${insight.body}`);
    lines.push('');
    lines.push(`## ${t('reports.week')} (${formatDateKey(weekKeys[0], dateOpts)} – ${formatDateKey(today, dateOpts)})`);
    lines.push(`${t('reports.netStudy')}: ${formatMinutes(sumMinutes(weekSessions), lang)}`);
    lines.push(`${t('reports.sessionsCount')}: ${formatNumber(weekSessions.length, lang)}`);
    lines.push(`${t('reports.tasksCompleted')}: ${formatNumber(tasksDoneBetween(data.tasks, weekStart, todayEnd).length, lang)}`);
    lines.push(`${t('reports.goalAchievement')}: ${formatNumber(weekSeries.filter((p) => (preferences?.daily_study_target_minutes ?? 0) > 0 && p.minutes >= (preferences?.daily_study_target_minutes ?? 0)).length, lang)} / 7`);
    lines.push('');
    lines.push(`## ${t('reports.subjectDistribution')}`);
    if (totals.length === 0) lines.push(`- ${t('reports.noData')}`);
    for (const row of totals) {
      lines.push(`- ${subjectName(row.subjectId) || t('reports.noSubject')}: ${formatMinutes(Math.round(row.seconds / 60), lang)}`);
    }
    lines.push('');
    lines.push(`## ${t('dash.todaysTasks')} (${formatDateKey(today, dateOpts)})`);
    if (todayTasks.length === 0) lines.push(`- ${t('dash.noTasksToday')}`);
    for (const task of todayTasks) lines.push(`- [${task.status}] ${task.title}${task.planned_minutes ? ` — ${task.planned_minutes}′` : ''}`);
    lines.push('');
    lines.push(`## ${t('nav.exams')}`);
    if (data.exams.length === 0) lines.push(`- ${t('exams.noExams')}`);
    for (const exam of data.exams) {
      const percent = examPercent(exam);
      lines.push(`- ${exam.exam_date} — ${exam.title}${percent != null ? `: ${formatNumber(percent, lang)}%` : ''}`);
    }
    return lines;
  };

  const exportText = () => {
    if (!hasData) return toast(t('assistant.exportEmpty'), 'info');
    downloadFile(`mz-planner-summary-${today}.txt`, summaryLines().join('\n'), 'text/plain');
    toast(t('assistant.exported'));
  };

  const exportPdf = () => {
    if (!hasData) return toast(t('assistant.exportEmpty'), 'info');
    const weekSessions = sessionsBetween(completedSessions, weekStart, todayEnd);
    const totals = subjectTotals(weekSessions, data.tax.subjects);
    const todayTasks = data.tasks.filter(
      (task) => task.scheduled_date === today || (!task.scheduled_date && task.due_date === today),
    );
    const html = `
      <h1>${escapeHtml(t('assistant.printTitle'))}</h1>
      <p class="muted">${escapeHtml(t('assistant.generatedAt', { date: formatDate(new Date(), { ...dateOpts, withTime: true }) }))}</p>
      <h2>${escapeHtml(t('assistant.insights'))}</h2>
      ${insights.map((item) => `<div class="card"><strong>${escapeHtml(item.title)}</strong><br/>${escapeHtml(item.body)}</div>`).join('')}
      <h2>${escapeHtml(t('reports.week'))}</h2>
      <table><tbody>
        <tr><th>${escapeHtml(t('reports.netStudy'))}</th><td>${escapeHtml(formatMinutes(sumMinutes(weekSessions), lang))}</td></tr>
        <tr><th>${escapeHtml(t('reports.sessionsCount'))}</th><td>${escapeHtml(formatNumber(weekSessions.length, lang))}</td></tr>
        <tr><th>${escapeHtml(t('reports.tasksCompleted'))}</th><td>${escapeHtml(formatNumber(tasksDoneBetween(data.tasks, weekStart, todayEnd).length, lang))}</td></tr>
      </tbody></table>
      <h2>${escapeHtml(t('reports.subjectDistribution'))}</h2>
      ${
        totals.length === 0
          ? `<p>${escapeHtml(t('reports.noData'))}</p>`
          : `<table><thead><tr><th>${escapeHtml(t('common.subject'))}</th><th>${escapeHtml(t('reports.netStudy'))}</th></tr></thead><tbody>${totals
              .map(
                (row) =>
                  `<tr><td>${escapeHtml(subjectName(row.subjectId) || t('reports.noSubject'))}</td><td>${escapeHtml(formatMinutes(Math.round(row.seconds / 60), lang))}</td></tr>`,
              )
              .join('')}</tbody></table>`
      }
      <h2>${escapeHtml(t('dash.todaysTasks'))}</h2>
      ${todayTasks.length === 0 ? `<p>${escapeHtml(t('dash.noTasksToday'))}</p>` : `<ul>${todayTasks.map((task) => `<li>${escapeHtml(task.title)} — ${escapeHtml(task.status)}</li>`).join('')}</ul>`}
      <h2>${escapeHtml(t('nav.exams'))}</h2>
      ${
        data.exams.length === 0
          ? `<p>${escapeHtml(t('exams.noExams'))}</p>`
          : `<table><thead><tr><th>${escapeHtml(t('exams.examDate'))}</th><th>${escapeHtml(t('exams.examTitle'))}</th><th>${escapeHtml(t('exams.scorePercent'))}</th></tr></thead><tbody>${data.exams
              .map((exam) => {
                const percent = examPercent(exam);
                return `<tr><td>${escapeHtml(exam.exam_date)}</td><td>${escapeHtml(exam.title)}</td><td>${percent != null ? `${escapeHtml(formatNumber(percent, lang))}%` : '—'}</td></tr>`;
              })
              .join('')}</tbody></table>`
      }
    `;
    printDocument(t('assistant.printTitle'), html, dir);
    toast(t('assistant.exported'));
  };

  void todayStart;

  return (
    <div>
      <PageHeader title={t('assistant.title')} subtitle={t('assistant.subtitle')} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div>
          {insights.length === 0 ? (
            <EmptyState title={t('assistant.noInsights')} />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {insights.map((item) => (
                <Card key={item.id} className="p-4">
                  <div className="mb-1.5 flex items-center gap-2">
                    <Sparkles className="h-3.5 w-3.5 text-soft" />
                    <h2 className="text-sm font-semibold">{item.title}</h2>
                    <Badge tone={item.tone === 'good' ? 'good' : item.tone === 'danger' ? 'danger' : 'info'}>
                      {item.tone === 'good' ? '✓' : item.tone === 'danger' ? '!' : 'i'}
                    </Badge>
                  </div>
                  <p className="text-xs leading-6 text-soft">{item.body}</p>
                </Card>
              ))}
            </div>
          )}
          <p className="mt-3 text-[11px] leading-5 text-soft">{t('assistant.notAi')}</p>
        </div>

        <Card>
          <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold">
            <Download className="h-4 w-4" /> {t('assistant.exportTitle')}
          </h2>
          <p className="mb-3 text-xs text-soft">{t('assistant.exportDesc')}</p>
          <div className="flex flex-col gap-2">
            <Button variant="secondary" onClick={exportJson}>
              <FileJson className="h-4 w-4" /> {t('assistant.exportJson')}
            </Button>
            <Button variant="secondary" onClick={exportText}>
              <FileText className="h-4 w-4" /> {t('assistant.exportText')}
            </Button>
            <Button variant="secondary" onClick={exportPdf}>
              <Printer className="h-4 w-4" /> {t('assistant.exportPdf')}
            </Button>
            <Button variant="ghost" onClick={exportSessionsCsv}>
              <Download className="h-4 w-4" /> {t('assistant.exportSessionsCsv')}
            </Button>
            <Button variant="ghost" onClick={exportTasksCsv}>
              <Download className="h-4 w-4" /> {t('assistant.exportTasksCsv')}
            </Button>
            <Button variant="ghost" onClick={exportExamsCsv}>
              <Download className="h-4 w-4" /> {t('assistant.exportExamsCsv')}
            </Button>
          </div>
          <p className="mt-3 text-[11px] leading-5 text-soft">{t('assistant.backupNote')}</p>
        </Card>
      </div>
    </div>
  );
}
