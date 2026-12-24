import { useState, type FormEvent } from 'react';
import { Check, Pencil, Plus, RotateCcw, Trash2, Archive } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { fetchAllRows, fetchTaxonomy, flattenTopics, useLoad, type Taxonomy } from '../lib/data';
import { errorCode, supabase } from '../lib/supabase';
import { errorMessage, useI18n, type TKey } from '../lib/i18n';
import { addDays, formatDateKey, formatNumber, monthBounds, startOfWeek, todayKey } from '../lib/date';
import { goalProgress, metricUnitKey } from '../lib/stats';
import type { Goal, GoalMetric, GoalScope, StudySession, Task } from '../lib/types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  Modal,
  PageHeader,
  Progress,
  Select,
  Spinner,
  Textarea,
  useToast,
} from '../components/ui';

interface GoalsData {
  goals: Goal[];
  sessions: StudySession[];
  tasks: Task[];
  tax: Taxonomy;
}

async function loadGoals(userId: string): Promise<GoalsData> {
  const [goals, sessions, tasks, tax] = await Promise.all([
    fetchAllRows<Goal>((from, to) =>
      supabase
        .from('goals')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to),
    ),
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
        .eq('status', 'done')
        .order('id', { ascending: true })
        .range(from, to),
    ),
    fetchTaxonomy(userId),
  ]);
  return { goals, sessions, tasks, tax };
}

interface GoalEditor {
  id?: string;
  title: string;
  description: string;
  scope: GoalScope;
  subjectId: string;
  topicId: string;
  metric: GoalMetric;
  targetValue: string;
  startDate: string;
  endDate: string;
  status: Goal['status'];
}

const SCOPE_KEYS: Record<GoalScope, TKey> = {
  general: 'goals.general',
  daily: 'goals.daily',
  weekly: 'goals.weekly',
  monthly: 'goals.monthly',
  subject: 'goals.subjectGoal',
  topic: 'goals.topicGoal',
};

const METRIC_KEYS: Record<GoalMetric, TKey> = {
  minutes: 'goals.minutesMetric',
  tasks: 'goals.tasksMetric',
  sessions: 'goals.sessionsMetric',
};

const STATUS_KEYS: Record<Goal['status'], TKey> = {
  active: 'goals.activeStatus',
  completed: 'goals.completedStatus',
  archived: 'goals.archivedStatus',
};

export default function GoalsPage() {
  const { profile, settings } = useAuth();
  const { t, lang } = useI18n();
  const { toast } = useToast();
  const uid = profile?.id ?? '';
  const tz = settings?.timezone ?? 'UTC';
  const calendar = settings?.calendar_type ?? 'gregorian';
  const dateOpts = { tz, calendar, lang };
  const today = todayKey(tz);
  const { data, loading, error, reload } = useLoad(() => loadGoals(uid), [uid]);
  const [editor, setEditor] = useState<GoalEditor | null>(null);
  const [busy, setBusy] = useState(false);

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

  const { goals, sessions, tasks, tax } = data;
  const fail = (err: unknown) => toast(errorMessage(t, errorCode(err)), 'error');

  const scopeDates = (scope: GoalScope): { startDate: string; endDate: string } => {
    if (scope === 'daily') return { startDate: today, endDate: today };
    if (scope === 'weekly') {
      const start = startOfWeek(today, lang);
      return { startDate: start, endDate: addDays(start, 6) };
    }
    if (scope === 'monthly') {
      const bounds = monthBounds(today, calendar);
      return { startDate: bounds.start, endDate: bounds.end };
    }
    return { startDate: today, endDate: '' };
  };

  const openNew = () =>
    setEditor({
      title: '',
      description: '',
      scope: 'weekly',
      subjectId: '',
      topicId: '',
      metric: 'minutes',
      targetValue: '300',
      ...scopeDates('weekly'),
      status: 'active',
    });

  const openEdit = (goal: Goal) =>
    setEditor({
      id: goal.id,
      title: goal.title,
      description: goal.description ?? '',
      scope: goal.scope,
      subjectId: goal.subject_id ?? '',
      topicId: goal.topic_id ?? '',
      metric: goal.metric,
      targetValue: String(goal.target_value),
      startDate: goal.start_date,
      endDate: goal.end_date ?? '',
      status: goal.status,
    });

  const changeScope = (scope: GoalScope) => {
    if (!editor) return;
    const dates = scopeDates(scope);
    setEditor({ ...editor, scope, ...dates });
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!editor || busy) return;
    if (!editor.title.trim()) {
      toast(t('common.required'), 'error');
      return;
    }
    const target = Number(editor.targetValue);
    if (!Number.isFinite(target) || target <= 0) {
      toast(t('exams.validNumbers'), 'error');
      return;
    }
    if (['daily', 'weekly', 'monthly'].includes(editor.scope) && !editor.endDate) {
      toast(t('goals.endRequired'), 'error');
      return;
    }
    if (editor.scope === 'subject' && !editor.subjectId) {
      toast(t('goals.scopeNeedsSubject'), 'error');
      return;
    }
    if (editor.scope === 'topic' && !editor.topicId) {
      toast(t('goals.scopeNeedsTopic'), 'error');
      return;
    }
    const payload = {
      title: editor.title.trim(),
      description: editor.description.trim() || null,
      scope: editor.scope,
      subject_id: editor.subjectId || null,
      topic_id: editor.topicId || null,
      metric: editor.metric,
      target_value: Math.round(target),
      start_date: editor.startDate,
      end_date: editor.endDate || null,
      status: editor.status,
    };
    setBusy(true);
    try {
      if (editor.id) {
        const { error: updateError } = await supabase.from('goals').update(payload).eq('id', editor.id).eq('user_id', uid);
        if (updateError) throw updateError;
      } else {
        const { error: insertError } = await supabase.from('goals').insert({ ...payload, user_id: uid });
        if (insertError) throw insertError;
      }
      setEditor(null);
      toast(t('goals.saved'));
      reload();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const setStatus = async (goal: Goal, status: Goal['status']) => {
    const { error: updateError } = await supabase.from('goals').update({ status }).eq('id', goal.id).eq('user_id', uid);
    if (updateError) return fail(updateError);
    reload();
  };

  const remove = async (goal: Goal) => {
    if (!window.confirm(t('goals.deleteConfirm'))) return;
    const { error: deleteError } = await supabase.from('goals').delete().eq('id', goal.id).eq('user_id', uid);
    if (deleteError) return fail(deleteError);
    toast(t('goals.deleted'));
    reload();
  };

  const active = goals.filter((goal) => goal.status === 'active');
  const past = goals.filter((goal) => goal.status !== 'active');

  const goalCard = (goal: Goal) => {
    const progress = goalProgress(goal, sessions, tasks, tz);
    const subject = tax.subjects.find((item) => item.id === goal.subject_id)?.name;
    const topic = tax.topics.find((item) => item.id === goal.topic_id)?.name;
    return (
      <Card key={goal.id}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-ink">{goal.title}</h3>
              <Badge tone={goal.status === 'active' ? 'info' : goal.status === 'completed' ? 'good' : 'neutral'}>
                {t(STATUS_KEYS[goal.status])}
              </Badge>
              <Badge>{t(SCOPE_KEYS[goal.scope])}</Badge>
            </div>
            <p className="mt-1 text-[11px] text-soft">
              {[subject, topic].filter(Boolean).join(' · ')}
              {subject || topic ? ' · ' : ''}
              {formatDateKey(goal.start_date, dateOpts)}
              {' – '}
              {goal.end_date ? formatDateKey(goal.end_date, dateOpts) : t('common.noDeadline')}
            </p>
            {goal.description ? <p className="mt-1 text-xs text-soft">{goal.description}</p> : null}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {goal.status === 'active' ? (
              <>
                <button
                  type="button"
                  onClick={() => void setStatus(goal, 'completed')}
                  className="rounded p-1.5 text-soft hover:bg-good/15 hover:text-good"
                  title={t('goals.markComplete')}
                  aria-label={t('goals.markComplete')}
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void setStatus(goal, 'archived')}
                  className="rounded p-1.5 text-soft hover:bg-surface/60 hover:text-ink"
                  title={t('goals.archive')}
                  aria-label={t('goals.archive')}
                >
                  <Archive className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void setStatus(goal, 'active')}
                className="rounded p-1.5 text-soft hover:bg-surface/60 hover:text-ink"
                title={t('goals.reopen')}
                aria-label={t('goals.reopen')}
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => openEdit(goal)}
              className="rounded p-1.5 text-soft hover:bg-surface/60 hover:text-ink"
              title={t('common.edit')}
              aria-label={t('common.edit')}
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void remove(goal)}
              className="rounded p-1.5 text-soft hover:bg-danger/20 hover:text-danger"
              title={t('common.delete')}
              aria-label={t('common.delete')}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between gap-3 text-xs text-soft">
          <span>
            {t('goals.progressLabel', {
              current: formatNumber(progress.current, lang),
              target: formatNumber(progress.target, lang),
              unit: t(metricUnitKey(goal.metric)),
            })}
          </span>
          <span className="font-medium text-ink">{formatNumber(progress.percent, lang)}%</span>
        </div>
        <Progress value={progress.percent} className="mt-1.5" />
      </Card>
    );
  };

  const editorTopics = editor?.subjectId ? flattenTopics(tax.topics, editor.subjectId) : [];

  return (
    <div>
      <PageHeader
        title={t('goals.title')}
        subtitle={t('goals.subtitle')}
        actions={
          <Button onClick={openNew}>
            <Plus className="h-4 w-4" /> {t('goals.addGoal')}
          </Button>
        }
      />

      {active.length === 0 ? (
        <EmptyState title={t('goals.noGoals')} />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">{active.map(goalCard)}</div>
      )}

      {past.length > 0 ? (
        <div className="mt-6">
          <h2 className="mb-2 text-sm font-semibold text-soft">{t('goals.pastGoals')}</h2>
          <div className="grid gap-3 lg:grid-cols-2">{past.map(goalCard)}</div>
        </div>
      ) : null}

      <Modal open={editor !== null} onClose={() => setEditor(null)} title={editor?.id ? t('goals.editGoal') : t('goals.addGoal')}>
        {editor ? (
          <form onSubmit={save} className="space-y-3">
            <Field label={t('goals.goalTitle')} required>
              <Input
                value={editor.title}
                onChange={(e) => setEditor({ ...editor, title: e.target.value })}
                maxLength={200}
                autoFocus
                required
              />
            </Field>
            <Field label={t('goals.descriptionOpt')}>
              <Textarea
                value={editor.description}
                onChange={(e) => setEditor({ ...editor, description: e.target.value })}
                rows={2}
                maxLength={1000}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('goals.scope')}>
                <Select value={editor.scope} onChange={(e) => changeScope(e.target.value as GoalScope)}>
                  {(Object.keys(SCOPE_KEYS) as GoalScope[]).map((scope) => (
                    <option key={scope} value={scope}>
                      {t(SCOPE_KEYS[scope])}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('goals.metric')}>
                <Select
                  value={editor.metric}
                  onChange={(e) => setEditor({ ...editor, metric: e.target.value as GoalMetric })}
                >
                  {(Object.keys(METRIC_KEYS) as GoalMetric[]).map((metric) => (
                    <option key={metric} value={metric}>
                      {t(METRIC_KEYS[metric])}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>

            {editor.scope === 'subject' || editor.scope === 'topic' || editor.scope === 'general' ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('common.subject')} required={editor.scope === 'subject'}>
                  <Select
                    value={editor.subjectId}
                    onChange={(e) => setEditor({ ...editor, subjectId: e.target.value, topicId: '' })}
                  >
                    <option value="">{t('common.optionalSubject')}</option>
                    {tax.subjects.map((subject) => (
                      <option key={subject.id} value={subject.id}>
                        {subject.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                {editor.scope === 'topic' ? (
                  <Field label={t('common.topic')} required>
                    <Select
                      value={editor.topicId}
                      onChange={(e) => setEditor({ ...editor, topicId: e.target.value })}
                      disabled={!editor.subjectId}
                    >
                      <option value="">{t('common.optionalTopic')}</option>
                      {editorTopics.map((topic) => (
                        <option key={topic.id} value={topic.id}>
                          {topic.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ) : null}
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('goals.targetValue')} required>
                <Input
                  type="number"
                  min={1}
                  value={editor.targetValue}
                  onChange={(e) => setEditor({ ...editor, targetValue: e.target.value })}
                  required
                />
              </Field>
              <Field label={t('goals.startDate')} required>
                <Input
                  type="date"
                  value={editor.startDate}
                  onChange={(e) => setEditor({ ...editor, startDate: e.target.value })}
                  required
                />
              </Field>
              <Field label={t('goals.endDate')} required={['daily', 'weekly', 'monthly'].includes(editor.scope)}>
                <Input
                  type="date"
                  value={editor.endDate}
                  min={editor.startDate}
                  onChange={(e) => setEditor({ ...editor, endDate: e.target.value })}
                  required={['daily', 'weekly', 'monthly'].includes(editor.scope)}
                />
              </Field>
              {editor.id ? (
                <Field label={t('common.all')}>
                  <Select
                    value={editor.status}
                    onChange={(e) => setEditor({ ...editor, status: e.target.value as Goal['status'] })}
                  >
                    {(Object.keys(STATUS_KEYS) as Goal['status'][]).map((status) => (
                      <option key={status} value={status}>
                        {t(STATUS_KEYS[status])}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setEditor(null)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? t('common.working') : t('common.save')}
              </Button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
