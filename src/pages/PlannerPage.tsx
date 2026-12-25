import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CalendarClock, CalendarDays, ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { EASE } from '../lib/motion';
import { subjectAccentById } from '../lib/accents';
import { useAuth } from '../context/AuthContext';
import { fetchAllRows, fetchTaxonomy, flattenTopics, useLoad, type Taxonomy } from '../lib/data';
import { supabase, errorCode } from '../lib/supabase';
import { errorMessage, useI18n } from '../lib/i18n';
import {
  addDays,
  formatDateKey,
  formatMinutes,
  formatNumber,
  formatWeekday,
  startOfWeek,
  todayKey,
  zonedToUtc,
} from '../lib/date';
import type { Task, TaskStatus } from '../lib/types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  Modal,
  LoadingSkeleton,
  PageHeader,
  Select,
  TaskCheck,
  Textarea,
  cx,
  useToast,
} from '../components/ui';

interface PlannerData {
  tasks: Task[];
  tax: Taxonomy;
}

async function loadPlanner(userId: string): Promise<PlannerData> {
  const [tasks, tax] = await Promise.all([
    fetchAllRows<Task>((from, to) =>
      supabase
        .from('tasks')
        .select('*')
        .eq('user_id', userId)
        .order('scheduled_date', { ascending: true, nullsFirst: false })
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to),
    ),
    fetchTaxonomy(userId),
  ]);
  return { tasks, tax };
}

interface TaskEditor {
  id?: string;
  title: string;
  notes: string;
  subjectId: string;
  topicId: string;
  plannedMinutes: string;
  actualMinutes: string;
  priority: number;
  status: TaskStatus;
  scheduledDate: string;
  dueDate: string;
}

const PRIORITY_LABEL_KEYS = {
  1: 'planner.priorityHigh',
  2: 'planner.priorityHigh',
  3: 'planner.priorityNormal',
  4: 'planner.priorityLow',
  5: 'planner.priorityLow',
} as const;

export default function PlannerPage() {
  const { profile, settings } = useAuth();
  const { t, lang } = useI18n();
  const { toast } = useToast();
  const uid = profile?.id ?? '';
  const tz = settings?.timezone ?? 'UTC';
  const calendar = settings?.calendar_type ?? 'gregorian';
  const dateOpts = { tz, calendar, lang };
  const today = todayKey(tz);

  const [dateKey, setDateKey] = useState(today);
  const [editor, setEditor] = useState<TaskEditor | null>(null);
  const [busy, setBusy] = useState(false);
  const { data, loading, error, reload } = useLoad(() => loadPlanner(uid), [uid]);
  const daysRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const [weekPill, setWeekPill] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  // Sliding pill behind the selected day, measured from the selected button.
  useEffect(() => {
    const wrap = daysRef.current;
    if (!wrap) return;
    const update = () => {
      const selected = wrap.querySelector<HTMLElement>('[data-selected="true"]');
      if (!selected) return;
      setWeekPill({ x: selected.offsetLeft, y: selected.offsetTop, w: selected.offsetWidth, h: selected.offsetHeight });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(wrap);
    void document.fonts?.ready.then(update);
    return () => ro.disconnect();
  }, [dateKey, loading, lang]);

  // On phones the week strip scrolls sideways; keep the selected day centred.
  useEffect(() => {
    if (!window.matchMedia('(max-width: 639px)').matches) return;
    const wrap = daysRef.current;
    const selected = wrap?.querySelector<HTMLElement>('[data-selected="true"]');
    if (!wrap || !selected) return;
    const wr = wrap.getBoundingClientRect();
    const sr = selected.getBoundingClientRect();
    wrap.scrollLeft += sr.left + sr.width / 2 - (wr.left + wr.width / 2);
  }, [dateKey, loading]);

  if (loading && !data) {
    return <LoadingSkeleton />;
  }
  if (error || !data) {
    return <ErrorBox message={t('common.error')} onRetry={reload} retryLabel={t('common.retry')} />;
  }

  const { tasks, tax } = data;
  const subjectName = (id: string | null) => tax.subjects.find((item) => item.id === id)?.name ?? '';
  const topicName = (id: string | null) => tax.topics.find((item) => item.id === id)?.name ?? '';

  const isOpenStatus = (task: Task) => task.status === 'todo' || task.status === 'in_progress';
  const sortDayTasks = (list: Task[]) =>
    [...list].sort((a, b) => {
      const aDone = a.status === 'done' || a.status === 'cancelled' ? 1 : 0;
      const bDone = b.status === 'done' || b.status === 'cancelled' ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      if (a.priority !== b.priority) return a.priority - b.priority;
      return a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at);
    });

  const dayTasks = sortDayTasks(tasks.filter((task) => task.scheduled_date === dateKey));
  const planned = dayTasks.reduce((sum, task) => sum + task.planned_minutes, 0);
  const actual = dayTasks.reduce((sum, task) => sum + task.actual_minutes, 0);
  const doneCount = dayTasks.filter((task) => task.status === 'done').length;
  const remainingCount = dayTasks.filter(isOpenStatus).length;

  const backlog = tasks
    .filter((task) => !task.scheduled_date && isOpenStatus(task))
    .sort((a, b) => a.priority - b.priority || a.created_at.localeCompare(b.created_at));

  const upcoming = tasks
    .filter((task) => task.scheduled_date && task.scheduled_date > dateKey && task.scheduled_date <= addDays(dateKey, 7) && isOpenStatus(task))
    .sort((a, b) => (a.scheduled_date as string).localeCompare(b.scheduled_date as string) || a.priority - b.priority);

  const weekStart = startOfWeek(dateKey, lang);
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  const dayNumber = (key: string) =>
    new Intl.DateTimeFormat(lang === 'fa' ? 'fa-IR' : 'en-US', { day: 'numeric', timeZone: tz }).format(
      zonedToUtc(key, '12:00', tz),
    );

  const fail = (err: unknown) => toast(errorMessage(t, errorCode(err)), 'error');

  const openNew = (scheduledDate: string) =>
    setEditor({
      title: '',
      notes: '',
      subjectId: '',
      topicId: '',
      plannedMinutes: '30',
      actualMinutes: '0',
      priority: 3,
      status: 'todo',
      scheduledDate,
      dueDate: '',
    });

  const openEdit = (task: Task) =>
    setEditor({
      id: task.id,
      title: task.title,
      notes: task.notes ?? '',
      subjectId: task.subject_id ?? '',
      topicId: task.topic_id ?? '',
      plannedMinutes: String(task.planned_minutes),
      actualMinutes: String(task.actual_minutes),
      priority: task.priority,
      status: task.status,
      scheduledDate: task.scheduled_date ?? '',
      dueDate: task.due_date ?? '',
    });

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!editor || busy) return;
    if (!editor.title.trim()) {
      toast(t('common.required'), 'error');
      return;
    }
    const plannedMinutes = Number(editor.plannedMinutes);
    const actualMinutes = Number(editor.actualMinutes);
    if (!Number.isFinite(plannedMinutes) || plannedMinutes < 0 || plannedMinutes > 1440) {
      toast(t('exams.validNumbers'), 'error');
      return;
    }
    if (!Number.isFinite(actualMinutes) || actualMinutes < 0) {
      toast(t('exams.validNumbers'), 'error');
      return;
    }
    const payload = {
      title: editor.title.trim(),
      notes: editor.notes.trim() || null,
      subject_id: editor.subjectId || null,
      topic_id: editor.topicId || null,
      planned_minutes: Math.round(plannedMinutes),
      actual_minutes: Math.round(actualMinutes),
      priority: editor.priority,
      status: editor.status,
      scheduled_date: editor.scheduledDate || null,
      due_date: editor.dueDate || null,
    };
    setBusy(true);
    try {
      if (editor.id) {
        const { error: updateError } = await supabase
          .from('tasks')
          .update(payload)
          .eq('id', editor.id)
          .eq('user_id', uid);
        if (updateError) throw updateError;
      } else {
        const { error: insertError } = await supabase
          .from('tasks')
          .insert({ ...payload, user_id: uid, sort_order: dayTasks.length });
        if (insertError) throw insertError;
      }
      setEditor(null);
      toast(t('planner.savedToast'));
      reload();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const setTaskStatus = async (taskId: string, status: TaskStatus) => {
    const { error: updateError } = await supabase.from('tasks').update({ status }).eq('id', taskId).eq('user_id', uid);
    if (updateError) {
      fail(updateError);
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
      fail(updateError);
      return;
    }
    reload();
    toast(t('planner.completedToast'), 'success', {
      label: t('common.undo'),
      onClick: () => void setTaskStatus(task.id, 'todo'),
    });
  };

  const remove = async (task: Task) => {
    if (!window.confirm(t('planner.deleteConfirm'))) return;
    const { error: deleteError } = await supabase.from('tasks').delete().eq('id', task.id).eq('user_id', uid);
    if (deleteError) {
      fail(deleteError);
      return;
    }
    toast(t('planner.deletedToast'));
    reload();
  };

  const scheduleToday = async (task: Task) => {
    const { error: updateError } = await supabase
      .from('tasks')
      .update({ scheduled_date: dateKey })
      .eq('id', task.id)
      .eq('user_id', uid);
    if (updateError) {
      fail(updateError);
      return;
    }
    reload();
  };

  const row = (task: Task, opts?: { showDate?: boolean }) => {
    const overdue = task.due_date && task.due_date < today && isOpenStatus(task);
    return (
      <li key={task.id} className="flex items-start gap-2.5 rounded-lg px-2 py-2.5 hover:bg-surface/25">
        <TaskCheck
          done={task.status === 'done'}
          onToggle={() => void toggleTask(task)}
          label={task.status === 'done' ? t('planner.undoneToast') : t('planner.completeLabel')}
          color={subjectAccentById(tax.subjects, task.subject_id)}
          className="-ms-1 mt-0.5"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={cx('text-sm font-medium', task.status === 'done' ? 'text-soft line-through' : 'text-ink')}>
              {task.title}
            </span>
            <span
              className={cx(
                'h-1.5 w-1.5 rounded-full',
                task.priority <= 2 ? 'bg-danger' : task.priority <= 3 ? 'bg-soft' : 'bg-steel',
              )}
              title={t(PRIORITY_LABEL_KEYS[task.priority as 1 | 2 | 3 | 4 | 5] ?? 'planner.priorityNormal')}
            />
            {task.status === 'cancelled' ? <Badge>{t('planner.statusCancelled')}</Badge> : null}
            {overdue ? <Badge tone="danger">{t('planner.dueDate')}: {formatDateKey(task.due_date as string, dateOpts)}</Badge> : null}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-soft">
            {task.subject_id ? (
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: subjectAccentById(tax.subjects, task.subject_id) }}
                />
                {subjectName(task.subject_id)}
              </span>
            ) : null}
            {task.topic_id && topicName(task.topic_id) ? <span>· {topicName(task.topic_id)}</span> : null}
            {opts?.showDate && task.scheduled_date ? <span>· {formatDateKey(task.scheduled_date, dateOpts)}</span> : null}
            {task.planned_minutes > 0 ? (
              <span>
                · {t('planner.summaryPlanned')}: {formatMinutes(task.planned_minutes, lang)}
              </span>
            ) : null}
            {task.actual_minutes > 0 ? (
              <span>
                · {t('planner.summaryActual')}: {formatMinutes(task.actual_minutes, lang)}
              </span>
            ) : null}
            {task.due_date && !overdue ? (
              <span>
                · {t('planner.dueDate')}: {formatDateKey(task.due_date, dateOpts)}
              </span>
            ) : null}
            {task.notes ? <span className="truncate">· {task.notes}</span> : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {!task.scheduled_date ? (
            <button
              type="button"
              onClick={() => void scheduleToday(task)}
              className="rounded p-1.5 text-soft hover:bg-surface/60 hover:text-ink"
              title={t('planner.scheduledDate')}
              aria-label={t('planner.scheduledDate')}
            >
              <CalendarClock className="h-3.5 w-3.5" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => openEdit(task)}
            className="rounded p-1.5 text-soft hover:bg-surface/60 hover:text-ink"
            title={t('common.edit')}
            aria-label={t('common.edit')}
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void remove(task)}
            className="rounded p-1.5 text-soft hover:bg-danger/20 hover:text-danger"
            title={t('common.delete')}
            aria-label={t('common.delete')}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </li>
    );
  };

  const editorTopics = editor?.subjectId ? flattenTopics(tax.topics, editor.subjectId, undefined) : [];

  return (
    <div>
      <PageHeader
        title={t('planner.title')}
        subtitle={t('planner.subtitle')}
        actions={
          <Button onClick={() => openNew(dateKey)}>
            <Plus className="h-4 w-4" /> {t('planner.addTask')}
          </Button>
        }
      />

      <Card className="mb-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDateKey(addDays(dateKey, -1))}
              className="rounded-lg p-2 text-soft hover:bg-surface/60 hover:text-ink"
              aria-label={t('planner.prevDay')}
              title={t('planner.prevDay')}
            >
              <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
            </button>
            <span className="min-w-32 text-center text-sm font-semibold">
              {formatWeekday(dateKey, tz, lang)}، {formatDateKey(dateKey, dateOpts)}
            </span>
            <button
              type="button"
              onClick={() => setDateKey(addDays(dateKey, 1))}
              className="rounded-lg p-2 text-soft hover:bg-surface/60 hover:text-ink"
              aria-label={t('planner.nextDay')}
              title={t('planner.nextDay')}
            >
              <ChevronRight className="h-4 w-4 rtl:rotate-180" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={dateKey}
              onChange={(e) => e.target.value && setDateKey(e.target.value)}
              className="h-8 rounded-lg border border-surface/80 bg-canvas/60 px-2 text-xs text-ink"
              aria-label={t('common.date')}
            />
            <Button size="sm" variant="secondary" onClick={() => setDateKey(today)} disabled={dateKey === today}>
              <CalendarDays className="h-3.5 w-3.5" /> {t('common.today')}
            </Button>
          </div>
        </div>

        <div
          ref={daysRef}
          className="relative -mx-1 grid auto-cols-[64px] grid-flow-col gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:auto-cols-auto sm:grid-flow-row sm:grid-cols-7 sm:overflow-visible sm:px-0 sm:pb-0"
        >
          {weekPill ? (
            <motion.span
              aria-hidden="true"
              className="lens pointer-events-none absolute start-0 top-0 rounded-2xl"
              initial={false}
              animate={{ x: weekPill.x, y: weekPill.y, width: weekPill.w, height: weekPill.h }}
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : {
                      x: { duration: 0.36, ease: EASE },
                      y: { duration: 0.36, ease: EASE },
                      width: { duration: 0.55, ease: EASE },
                      height: { duration: 0.55, ease: EASE },
                    }
              }
            />
          ) : null}
          {weekDays.map((key) => {
            const dayList = tasks.filter((task) => task.scheduled_date === key);
            const mins = dayList.reduce((sum, task) => sum + task.planned_minutes, 0);
            const selected = key === dateKey;
            return (
              <button
                key={key}
                type="button"
                data-selected={selected ? 'true' : undefined}
                onClick={() => setDateKey(key)}
                className={cx(
                  'relative z-10 flex flex-col items-center rounded-2xl border px-1 py-2 text-center transition-[background-color,border-color,color] duration-[var(--motion-fast)] ease-[var(--motion-ease)]',
                  selected
                    ? 'border-transparent text-ink'
                    : 'border-hairline bg-canvas/30 text-soft hover:border-blue/40 hover:text-ink',
                )}
              >
                <span className="whitespace-nowrap text-xs">{formatWeekday(key, tz, lang)}</span>
                <span className={cx('mt-0.5 text-sm font-semibold', key === today && !selected && 'text-soft underline underline-offset-2')}>
                  {dayNumber(key)}
                </span>
                <span className="mt-0.5 h-4 text-xs text-soft">{mins > 0 ? `${formatNumber(mins, lang)}′` : ''}</span>
              </button>
            );
          })}
        </div>
      </Card>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: t('planner.summaryPlanned'), value: formatMinutes(planned, lang) },
          { label: t('planner.summaryActual'), value: formatMinutes(actual, lang) },
          { label: t('planner.summaryCompleted'), value: formatNumber(doneCount, lang) },
          { label: t('planner.summaryRemaining'), value: formatNumber(remainingCount, lang) },
        ].map((item) => (
          <Card key={item.label} className="p-3">
            <p className="text-xs text-soft">{item.label}</p>
            <p className="mt-0.5 text-base font-semibold">{item.value}</p>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold">{t('planner.summary')}</h2>
            <span className="text-xs text-soft">{formatDateKey(dateKey, dateOpts)}</span>
          </div>
          {dayTasks.length === 0 ? (
            <EmptyState
              title={t('planner.noTasks')}
              hint={t('planner.noTasksHint')}
              action={
                <Button size="sm" onClick={() => openNew(dateKey)}>
                  <Plus className="h-3.5 w-3.5" /> {t('planner.addTask')}
                </Button>
              }
            />
          ) : (
            <ul className="divide-y divide-surface/40">{dayTasks.map((task) => row(task))}</ul>
          )}
        </Card>

        <div className="space-y-4">
          <Card>
            <h2 className="mb-2 text-sm font-semibold">{t('planner.backlog')}</h2>
            {backlog.length === 0 ? (
              <p className="text-xs text-soft">{t('planner.noBacklog')}</p>
            ) : (
              <ul className="divide-y divide-surface/40">{backlog.slice(0, 12).map((task) => row(task))}</ul>
            )}
          </Card>
          <Card>
            <h2 className="mb-2 text-sm font-semibold">{t('planner.upcoming')}</h2>
            {upcoming.length === 0 ? (
              <p className="text-xs text-soft">{t('planner.noUpcoming')}</p>
            ) : (
              <ul className="divide-y divide-surface/40">{upcoming.slice(0, 12).map((task) => row(task, { showDate: true }))}</ul>
            )}
          </Card>
        </div>
      </div>

      <Modal
        open={editor !== null}
        onClose={() => setEditor(null)}
        title={editor?.id ? t('planner.editTask') : t('planner.addTask')}
        wide
      >
        {editor ? (
          <form onSubmit={save} className="space-y-3">
            <Field label={t('planner.taskTitle')} required>
              <Input
                value={editor.title}
                onChange={(e) => setEditor({ ...editor, title: e.target.value })}
                maxLength={300}
                autoFocus
                required
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('common.subject')}>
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
              <Field label={t('common.topic')}>
                <Select
                  value={editor.topicId}
                  onChange={(e) => setEditor({ ...editor, topicId: e.target.value })}
                  disabled={!editor.subjectId || editorTopics.length === 0}
                >
                  <option value="">{t('common.optionalTopic')}</option>
                  {editorTopics.map((topic) => (
                    <option key={topic.id} value={topic.id}>
                      {topic.label}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('planner.plannedMinutes')}>
                <Input
                  type="number"
                  min={0}
                  max={1440}
                  value={editor.plannedMinutes}
                  onChange={(e) => setEditor({ ...editor, plannedMinutes: e.target.value })}
                />
              </Field>
              <Field label={t('planner.actualMinutes')}>
                <Input
                  type="number"
                  min={0}
                  max={100000}
                  value={editor.actualMinutes}
                  onChange={(e) => setEditor({ ...editor, actualMinutes: e.target.value })}
                />
              </Field>
              <Field label={t('planner.scheduledDate')}>
                <Input
                  type="date"
                  value={editor.scheduledDate}
                  onChange={(e) => setEditor({ ...editor, scheduledDate: e.target.value })}
                />
              </Field>
              <Field label={t('planner.dueDate')}>
                <div className="flex gap-2">
                  <Input
                    type="date"
                    value={editor.dueDate}
                    onChange={(e) => setEditor({ ...editor, dueDate: e.target.value })}
                  />
                  {editor.dueDate ? (
                    <Button size="sm" variant="ghost" onClick={() => setEditor({ ...editor, dueDate: '' })}>
                      {t('planner.clearDate')}
                    </Button>
                  ) : null}
                </div>
              </Field>
              <Field label={t('common.priority')}>
                <Select
                  value={editor.priority}
                  onChange={(e) => setEditor({ ...editor, priority: Number(e.target.value) })}
                >
                  <option value={1}>{t('planner.priorityHigh')} (1)</option>
                  <option value={2}>{t('planner.priorityHigh')} (2)</option>
                  <option value={3}>{t('planner.priorityNormal')} (3)</option>
                  <option value={4}>{t('planner.priorityLow')} (4)</option>
                  <option value={5}>{t('planner.priorityLow')} (5)</option>
                </Select>
              </Field>
              <Field label={t('planner.statusLabel')}>
                <Select
                  value={editor.status}
                  onChange={(e) => setEditor({ ...editor, status: e.target.value as TaskStatus })}
                >
                  <option value="todo">{t('planner.statusTodo')}</option>
                  <option value="in_progress">{t('planner.statusInProgress')}</option>
                  <option value="done">{t('planner.statusDone')}</option>
                  <option value="cancelled">{t('planner.statusCancelled')}</option>
                </Select>
              </Field>
            </div>
            <Field label={t('planner.notesLabel')}>
              <Textarea
                value={editor.notes}
                onChange={(e) => setEditor({ ...editor, notes: e.target.value })}
                rows={2}
                maxLength={2000}
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setEditor(null)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={busy} status={busy ? 'loading' : 'idle'}>
                {t('common.save')}
              </Button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
