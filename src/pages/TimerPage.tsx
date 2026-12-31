import { useEffect, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { CircleStop, Pause, Play } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { fetchTaxonomy, flattenTopics, useLoad, type Taxonomy } from '../lib/data';
import { errorCode, supabase } from '../lib/supabase';
import { errorMessage, useI18n } from '../lib/i18n';
import {
  formatClock,
  formatDate,
  formatMinutes,
  formatNumber,
  formatTime,
  todayKey,
  zonedToUtc,
} from '../lib/date';
import type { StudySession, Task } from '../lib/types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  Select,
  Textarea,
  cx,
  useToast,
} from '../components/ui';

interface TimerData {
  open: StudySession | null;
  sessions: StudySession[];
  tax: Taxonomy;
  tasks: Pick<Task, 'id' | 'title' | 'subject_id' | 'topic_id'>[];
}

async function loadTimer(userId: string): Promise<TimerData> {
  const [openRes, sessionsRes, tax, tasksRes] = await Promise.all([
    supabase.from('study_sessions').select('*').eq('user_id', userId).in('status', ['active', 'paused']).maybeSingle(),
    supabase
      .from('study_sessions')
      .select('*')
      .eq('user_id', userId)
      .eq('status', 'completed')
      .order('started_at', { ascending: false })
      .limit(50),
    fetchTaxonomy(userId),
    supabase
      .from('tasks')
      .select('id, title, subject_id, topic_id')
      .eq('user_id', userId)
      .in('status', ['todo', 'in_progress'])
      .order('created_at', { ascending: false })
      .limit(100),
  ]);
  for (const res of [openRes, sessionsRes, tasksRes]) {
    if (res.error) throw res.error;
  }
  return {
    open: (openRes.data as StudySession | null) ?? null,
    sessions: (sessionsRes.data ?? []) as StudySession[],
    tax,
    tasks: (tasksRes.data ?? []) as Pick<Task, 'id' | 'title' | 'subject_id' | 'topic_id'>[],
  };
}

export default function TimerPage() {
  const location = useLocation();
  const routeState = location.state as { subjectId?: string; fromDesk?: boolean } | null;
  const { profile, settings } = useAuth();
  const { t, lang } = useI18n();
  const { toast } = useToast();
  const uid = profile?.id ?? '';
  const tz = settings?.timezone ?? 'UTC';
  const calendar = settings?.calendar_type ?? 'gregorian';
  const dateOpts = { tz, calendar, lang };
  const today = todayKey(tz);

  const { data, loading, error, reload } = useLoad(() => loadTimer(uid), [uid]);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<'start' | 'pause' | 'resume' | 'finish' | 'manual' | null>(null);
  const [subjectId, setSubjectId] = useState(() => routeState?.subjectId ?? '');
  const [topicId, setTopicId] = useState('');
  const [taskId, setTaskId] = useState('');
  const [finishOpen, setFinishOpen] = useState(false);
  const [finishNote, setFinishNote] = useState('');
  const [success, setSuccess] = useState<'start' | 'finish' | 'manual' | null>(null);

  const flashSuccess = (key: 'start' | 'finish' | 'manual') => {
    setSuccess(key);
    window.setTimeout(() => setSuccess((current) => (current === key ? null : current)), 1200);
  };

  const [mDate, setMDate] = useState(today);
  const [mStart, setMStart] = useState('09:00');
  const [mEnd, setMEnd] = useState('10:00');
  const [mSubject, setMSubject] = useState('');
  const [mTopic, setMTopic] = useState('');
  const [mTask, setMTask] = useState('');
  const [mNote, setMNote] = useState('');

  // Restore the running session when the page is refreshed, focused, or changed in another tab/device.
  useEffect(() => {
    const refresh = () => {
      setNow(Date.now());
      reload();
    };
    const interval = window.setInterval(refresh, 20_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [reload]);

  const open = data?.open ?? null;
  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [open]);

  if (loading && !data) {
    return <LoadingSkeleton />;
  }
  if (error || !data) {
    return <ErrorBox message={t('common.error')} onRetry={reload} retryLabel={t('common.retry')} />;
  }

  const { tax, tasks, sessions } = data;
  const fail = (err: unknown) => {
    const code = errorCode(err);
    toast(errorMessage(t, code), 'error');
    if (code === 'session_already_active' || code === 'session_state') reload();
  };

  const subjectName = (id: string | null) => tax.subjects.find((item) => item.id === id)?.name ?? '';
  const topicName = (id: string | null) => tax.topics.find((item) => item.id === id)?.name ?? '';
  const taskTitle = (id: string | null) => tasks.find((item) => item.id === id)?.title ?? '';

  const elapsed = open
    ? open.accumulated_seconds +
      (open.status === 'active' && open.last_resumed_at
        ? Math.max(0, Math.floor((now - new Date(open.last_resumed_at).getTime()) / 1000))
        : 0)
    : 0;

  const startTopics = subjectId ? flattenTopics(tax.topics, subjectId) : [];
  const startTasks = tasks.filter((task) => !subjectId || !task.subject_id || task.subject_id === subjectId);
  const manualTopics = mSubject ? flattenTopics(tax.topics, mSubject) : [];
  const manualTasks = tasks.filter((task) => !mSubject || !task.subject_id || task.subject_id === mSubject);

  const start = async () => {
    if (busy) return;
    setBusy('start');
    const { error: rpcError } = await supabase.rpc('start_study_session', {
      p_subject_id: subjectId || null,
      p_topic_id: topicId || null,
      p_task_id: taskId || null,
    });
    setBusy(null);
    if (rpcError) {
      fail(rpcError);
      return;
    }
    setNow(Date.now());
    flashSuccess('start');
    toast(t('timer.sessionStarted'));
    reload();
  };

  const pause = async () => {
    if (!open || busy) return;
    setBusy('pause');
    const { error: rpcError } = await supabase.rpc('pause_study_session', { p_session_id: open.id });
    setBusy(null);
    if (rpcError) {
      fail(rpcError);
      return;
    }
    setNow(Date.now());
    toast(t('timer.sessionPaused'), 'info');
    reload();
  };

  const resume = async () => {
    if (!open || busy) return;
    setBusy('resume');
    const { error: rpcError } = await supabase.rpc('resume_study_session', { p_session_id: open.id });
    setBusy(null);
    if (rpcError) {
      fail(rpcError);
      return;
    }
    setNow(Date.now());
    toast(t('timer.sessionResumed'), 'info');
    reload();
  };

  const finish = async () => {
    if (!open || busy || success === 'finish') return;
    setBusy('finish');
    const { data: finished, error: rpcError } = await supabase.rpc('finish_study_session', {
      p_session_id: open.id,
      p_note: finishNote || null,
    });
    setBusy(null);
    if (rpcError) {
      fail(rpcError);
      return;
    }
    const saved = finished as StudySession | null;
    // Keep the dialog mounted long enough to show the success check.
    setSuccess('finish');
    toast(t('timer.sessionFinished', { minutes: formatMinutes(saved?.accumulated_seconds ?? elapsed, lang, 'seconds') }));
    window.setTimeout(() => {
      setSuccess((current) => (current === 'finish' ? null : current));
      setFinishOpen(false);
      setFinishNote('');
      setNow(Date.now());
      reload();
    }, 800);
  };

  const logManual = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const startAt = zonedToUtc(mDate, mStart, tz);
    const endAt = zonedToUtc(mDate, mEnd, tz);
    if (endAt.getTime() <= startAt.getTime()) {
      toast(t('err.invalid_time_range'), 'error');
      return;
    }
    setBusy('manual');
    const { error: rpcError } = await supabase.rpc('log_manual_session', {
      p_started_at: startAt.toISOString(),
      p_ended_at: endAt.toISOString(),
      p_subject_id: mSubject || null,
      p_topic_id: mTopic || null,
      p_task_id: mTask || null,
      p_note: mNote || null,
    });
    setBusy(null);
    if (rpcError) {
      fail(rpcError);
      return;
    }
    setMNote('');
    flashSuccess('manual');
    toast(t('timer.manualSaved'));
    reload();
  };

  return (
    <div className={routeState?.fromDesk ? 'desk-timer-in' : undefined}>
      <PageHeader title={t('timer.title')} subtitle={t('timer.subtitle')} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <Card className={cx('relative overflow-hidden', open?.status === 'active' && 'timer-flow')}>
            {open ? (
              <div className="flex flex-col items-center py-4 text-center">
                <Badge tone={open.status === 'active' ? 'good' : 'neutral'}>
                  {open.status === 'active' ? t('timer.running') : t('timer.paused')}
                </Badge>
                <p className="mt-4 font-mono text-5xl font-semibold tracking-tight text-ink" dir="ltr">
                  {formatClock(elapsed)}
                </p>
                <p className="mt-3 text-sm text-soft">
                  {[subjectName(open.subject_id), topicName(open.topic_id), taskTitle(open.task_id)]
                    .filter(Boolean)
                    .join(' · ') || t('common.none')}
                </p>
                <p className="mt-1 text-xs text-soft">
                  {t('timer.startedAt')}: {formatDate(open.started_at, { ...dateOpts, withTime: true })}
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                  {open.status === 'active' ? (
                    <Button
                      variant="secondary"
                      onClick={() => void pause()}
                      disabled={busy !== null}
                      status={busy === 'pause' ? 'loading' : 'idle'}
                    >
                      <Pause className="h-4 w-4" /> {t('timer.pause')}
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      onClick={() => void resume()}
                      disabled={busy !== null}
                      status={busy === 'resume' ? 'loading' : 'idle'}
                    >
                      <Play className="h-4 w-4" /> {t('timer.resume')}
                    </Button>
                  )}
                  <Button onClick={() => setFinishOpen(true)} disabled={busy !== null}>
                    <CircleStop className="h-4 w-4" /> {t('timer.finish')}
                  </Button>
                </div>
                <p className="mt-4 max-w-md text-xs text-soft">{t('timer.recoveryHint')}</p>
              </div>
            ) : (
              <>
                <div className="mb-3 flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-soft/50" />
                  <h2 className="text-sm font-semibold">{t('timer.idle')}</h2>
                </div>
                <p className="mb-4 text-xs text-soft">{t('timer.idleHint')}</p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label={t('common.subject')}>
                    <Select
                      value={subjectId}
                      onChange={(e) => {
                        setSubjectId(e.target.value);
                        setTopicId('');
                        setTaskId('');
                      }}
                    >
                      <option value="">{t('common.optionalSubject')}</option>
                      {tax.subjects.map((subject) => (
                        <option key={subject.id} value={subject.id}>
                          {subject.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t('common.topic')}>
                    <Select value={topicId} onChange={(e) => setTopicId(e.target.value)} disabled={!subjectId}>
                      <option value="">{t('common.optionalTopic')}</option>
                      {startTopics.map((topic) => (
                        <option key={topic.id} value={topic.id}>
                          {topic.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t('timer.taskLink')}>
                    <Select value={taskId} onChange={(e) => setTaskId(e.target.value)}>
                      <option value="">{t('common.optionalTask')}</option>
                      {startTasks.map((task) => (
                        <option key={task.id} value={task.id}>
                          {task.title}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <div className="mt-4">
                  <Button
                    onClick={() => void start()}
                    disabled={busy !== null}
                    status={busy === 'start' ? 'loading' : success === 'start' ? 'success' : 'idle'}
                  >
                    <Play className="h-4 w-4" /> {t('timer.startBtn')}
                  </Button>
                </div>
              </>
            )}
          </Card>

          <Card>
            <h2 className="mb-1 text-sm font-semibold">{t('timer.manualEntry')}</h2>
            <p className="mb-3 text-xs text-soft">{t('timer.manualHint')}</p>
            <form onSubmit={logManual} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label={t('timer.startDate')}>
                  <Input type="date" value={mDate} max={today} onChange={(e) => setMDate(e.target.value)} required />
                </Field>
                <Field label={t('timer.startTime')}>
                  <Input type="time" value={mStart} onChange={(e) => setMStart(e.target.value)} required />
                </Field>
                <Field label={t('timer.endTime')}>
                  <Input type="time" value={mEnd} onChange={(e) => setMEnd(e.target.value)} required />
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label={t('common.subject')}>
                  <Select
                    value={mSubject}
                    onChange={(e) => {
                      setMSubject(e.target.value);
                      setMTopic('');
                      setMTask('');
                    }}
                  >
                    <option value="">{t('common.optionalSubject')}</option>
                    {tax.subjects.map((subject) => (
                      <option key={subject.id} value={subject.id}>
                        {subject.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t('common.topic')}>
                  <Select value={mTopic} onChange={(e) => setMTopic(e.target.value)} disabled={!mSubject}>
                    <option value="">{t('common.optionalTopic')}</option>
                    {manualTopics.map((topic) => (
                      <option key={topic.id} value={topic.id}>
                        {topic.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t('timer.taskLink')}>
                  <Select value={mTask} onChange={(e) => setMTask(e.target.value)}>
                    <option value="">{t('common.optionalTask')}</option>
                    {manualTasks.map((task) => (
                      <option key={task.id} value={task.id}>
                        {task.title}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                <Field label={t('timer.manualNote')}>
                  <Input value={mNote} onChange={(e) => setMNote(e.target.value)} maxLength={2000} />
                </Field>
                <Button
                  type="submit"
                  variant="secondary"
                  disabled={busy !== null}
                  status={busy === 'manual' ? 'loading' : success === 'manual' ? 'success' : 'idle'}
                >
                  {t('timer.logManual')}
                </Button>
              </div>
            </form>
          </Card>
        </div>

        <Card>
          <h2 className="mb-1 text-sm font-semibold">{t('timer.sessionHistory')}</h2>
          <p className="mb-3 text-xs text-soft">{t('timer.timezoneNote', { tz })}</p>
          {sessions.length === 0 ? (
            <EmptyState title={t('timer.noSessions')} />
          ) : (
            <ul className="divide-y divide-surface/40">
              {sessions.slice(0, 25).map((session) => (
                <li key={session.id} className="py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm text-ink">
                      {[subjectName(session.subject_id), topicName(session.topic_id)].filter(Boolean).join(' · ') || t('common.none')}
                    </span>
                    <span className="shrink-0 text-sm font-medium text-ink">
                      {formatMinutes(session.accumulated_seconds, lang, 'seconds')}
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-soft">
                    <span>{formatDate(session.started_at, dateOpts)}</span>
                    <span>
                      {formatTime(session.started_at, tz, lang)}
                      {session.ended_at ? ` – ${formatTime(session.ended_at, tz, lang)}` : ''}
                    </span>
                    <Badge>{session.source === 'manual' ? t('timer.manualEntry') : t('nav.timer')}</Badge>
                    {session.task_id && taskTitle(session.task_id) ? <span className="truncate">{taskTitle(session.task_id)}</span> : null}
                  </div>
                  {session.note ? <p className="mt-1 truncate text-xs text-soft">{session.note}</p> : null}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Modal open={finishOpen} onClose={() => setFinishOpen(false)} title={t('timer.finish')}>
        <div className="space-y-3">
          <p className="text-sm text-soft">
            {t('common.duration')}: <span className="font-mono text-ink" dir="ltr">{formatClock(elapsed)}</span>
            {' · '}
            {formatNumber(Math.floor(elapsed / 60), lang)}′
          </p>
          <Field label={t('timer.finishNote')}>
            <Textarea value={finishNote} onChange={(e) => setFinishNote(e.target.value)} rows={2} maxLength={2000} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setFinishOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              onClick={() => void finish()}
              disabled={busy !== null || success === 'finish'}
              status={busy === 'finish' ? 'loading' : success === 'finish' ? 'success' : 'idle'}
            >
              {t('timer.confirmFinish')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
