import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { BookOpenCheck, Pencil, Plus, SkipForward, Timer, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { fetchAllRows, fetchTaxonomy, flattenTopics, useLoad, type Taxonomy } from '../lib/data';
import { errorCode, supabase } from '../lib/supabase';
import { errorMessage, useI18n } from '../lib/i18n';
import { formatDate, formatNumber, todayKey, zonedToUtc } from '../lib/date';
import { scheduleNextReview } from '../lib/review';
import type { Review, ReviewResult } from '../lib/types';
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
  PillTabs,
  Select,
  Textarea,
  useToast,
} from '../components/ui';

interface ReviewsData {
  reviews: Review[];
  tax: Taxonomy;
}

async function loadReviews(userId: string): Promise<ReviewsData> {
  const [reviews, tax] = await Promise.all([
    fetchAllRows<Review>((from, to) =>
      supabase
        .from('reviews')
        .select('*')
        .eq('user_id', userId)
        .order('due_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to),
    ),
    fetchTaxonomy(userId),
  ]);
  return { reviews, tax };
}

interface ReviewEditor {
  id?: string;
  title: string;
  notes: string;
  subjectId: string;
  topicId: string;
  dueDate: string;
  dueTime: string;
  intervalDays: string;
}

const RESULT_KEYS: Record<ReviewResult, 'reviews.again' | 'reviews.hard' | 'reviews.good' | 'reviews.easy'> = {
  again: 'reviews.again',
  hard: 'reviews.hard',
  good: 'reviews.good',
  easy: 'reviews.easy',
};

const RESULT_TONE: Record<ReviewResult, 'danger' | 'neutral' | 'good' | 'info'> = {
  again: 'danger',
  hard: 'neutral',
  good: 'good',
  easy: 'info',
};

export default function ReviewsPage() {
  const { profile, settings } = useAuth();
  const { t, lang } = useI18n();
  const { toast } = useToast();
  const uid = profile?.id ?? '';
  const tz = settings?.timezone ?? 'UTC';
  const calendar = settings?.calendar_type ?? 'gregorian';
  const dateOpts = { tz, calendar, lang };
  const today = todayKey(tz);
  const { data, loading, error, reload } = useLoad(() => loadReviews(uid), [uid]);
  const [now, setNow] = useState(() => Date.now());
  const [editor, setEditor] = useState<ReviewEditor | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'due' | 'upcoming' | 'history'>('due');

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  if (loading && !data) {
    return <LoadingSkeleton />;
  }
  if (error || !data) {
    return <ErrorBox message={t('common.error')} onRetry={reload} retryLabel={t('common.retry')} />;
  }

  const { reviews, tax } = data;
  const fail = (err: unknown) => toast(errorMessage(t, errorCode(err)), 'error');
  const subjectName = (id: string | null) => tax.subjects.find((item) => item.id === id)?.name;
  const topicName = (id: string | null) => tax.topics.find((item) => item.id === id)?.name;

  const due = reviews.filter((review) => review.status === 'pending' && new Date(review.due_at).getTime() <= now);
  const upcoming = reviews.filter((review) => review.status === 'pending' && new Date(review.due_at).getTime() > now);
  const history = reviews
    .filter((review) => review.status !== 'pending')
    .sort((a, b) => new Date(b.completed_at ?? b.updated_at).getTime() - new Date(a.completed_at ?? a.updated_at).getTime());

  const toDateKey = (iso: string) => {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(iso));
    return formatted;
  };
  const toTime = (iso: string) =>
    new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
      new Date(iso),
    );

  const openNew = () =>
    setEditor({
      title: '',
      notes: '',
      subjectId: '',
      topicId: '',
      dueDate: today,
      dueTime: '09:00',
      intervalDays: '1',
    });

  const openEdit = (review: Review) =>
    setEditor({
      id: review.id,
      title: review.title,
      notes: review.notes ?? '',
      subjectId: review.subject_id ?? '',
      topicId: review.topic_id ?? '',
      dueDate: toDateKey(review.due_at),
      dueTime: toTime(review.due_at),
      intervalDays: String(review.interval_days),
    });

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!editor || busy) return;
    if (!editor.title.trim()) {
      toast(t('common.required'), 'error');
      return;
    }
    const interval = Number(editor.intervalDays);
    if (!Number.isFinite(interval) || interval < 1 || interval > 365) {
      toast(t('exams.validNumbers'), 'error');
      return;
    }
    const dueAt = zonedToUtc(editor.dueDate, editor.dueTime, tz);
    const payload = {
      title: editor.title.trim(),
      notes: editor.notes.trim() || null,
      subject_id: editor.subjectId || null,
      topic_id: editor.topicId || null,
      due_at: dueAt.toISOString(),
      interval_days: Math.round(interval),
    };
    setBusy(true);
    try {
      if (editor.id) {
        const { error: updateError } = await supabase
          .from('reviews')
          .update(payload)
          .eq('id', editor.id)
          .eq('user_id', uid);
        if (updateError) throw updateError;
      } else {
        const { error: insertError } = await supabase.from('reviews').insert({ ...payload, user_id: uid, status: 'pending' });
        if (insertError) throw insertError;
      }
      setEditor(null);
      toast(t('reviews.savedToast'));
      reload();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const complete = async (review: Review, result: ReviewResult) => {
    const when = new Date();
    const next = scheduleNextReview(
      { intervalDays: review.interval_days, ease: Number(review.ease), repetitions: review.repetitions },
      result,
      when,
    );
    const { error: updateError } = await supabase
      .from('reviews')
      .update({
        status: 'completed',
        completed_at: when.toISOString(),
        last_result: result,
        interval_days: next.intervalDays,
        ease: next.ease,
        repetitions: next.repetitions,
      })
      .eq('id', review.id)
      .eq('user_id', uid);
    if (updateError) {
      fail(updateError);
      return;
    }
    const { error: insertError } = await supabase.from('reviews').insert({
      user_id: uid,
      title: review.title,
      notes: review.notes,
      subject_id: review.subject_id,
      topic_id: review.topic_id,
      due_at: next.dueAt.toISOString(),
      interval_days: next.intervalDays,
      ease: next.ease,
      repetitions: next.repetitions,
      status: 'pending',
    });
    if (insertError) {
      fail(insertError);
      return;
    }
    toast(t('reviews.reviewedToast', { days: formatNumber(next.intervalDays, lang) }));
    reload();
  };

  const skip = async (review: Review) => {
    const { error: updateError } = await supabase
      .from('reviews')
      .update({ status: 'skipped', completed_at: new Date().toISOString() })
      .eq('id', review.id)
      .eq('user_id', uid);
    if (updateError) {
      fail(updateError);
      return;
    }
    toast(t('reviews.skippedToast'), 'info');
    reload();
  };

  const remove = async (review: Review) => {
    if (!window.confirm(t('reviews.deleteConfirm'))) return;
    const { error: deleteError } = await supabase.from('reviews').delete().eq('id', review.id).eq('user_id', uid);
    if (deleteError) {
      fail(deleteError);
      return;
    }
    toast(t('reviews.deletedToast'));
    reload();
  };

  const meta = (review: Review) =>
    [subjectName(review.subject_id), topicName(review.topic_id)].filter(Boolean).join(' · ');

  const tabs: { key: 'due' | 'upcoming' | 'history'; label: string; count: number }[] = [
    { key: 'due', label: t('reviews.dueNow'), count: due.length },
    { key: 'upcoming', label: t('reviews.upcoming'), count: upcoming.length },
    { key: 'history', label: t('reviews.history'), count: history.length },
  ];

  const editorTopics = editor?.subjectId ? flattenTopics(tax.topics, editor.subjectId) : [];

  return (
    <div>
      <PageHeader
        title={t('reviews.title')}
        subtitle={t('reviews.subtitle')}
        actions={
          <Button onClick={openNew}>
            <Plus className="h-4 w-4" /> {t('reviews.addReview')}
          </Button>
        }
      />

      <div className="mb-4">
        <PillTabs
          value={tab}
          onChange={setTab}
          ariaLabel={t('reviews.title')}
          options={tabs.map((item) => ({
            key: item.key,
            label: (
              <>
                {item.label} <span className="ms-1 text-soft">{formatNumber(item.count, lang)}</span>
              </>
            ),
          }))}
        />
      </div>

      {tab === 'due' ? (
        due.length === 0 ? (
          <EmptyState
            icon={<BookOpenCheck className="h-5 w-5" />}
            title={t('reviews.emptyDue')}
            hint={t('reviews.emptyDueHint')}
            action={
              <Link to="/timer">
                <Button size="sm">
                  <Timer className="h-4 w-4" /> {t('reviews.startFocus')}
                </Button>
              </Link>
            }
          />
        ) : (
          <div className="space-y-3">
            {due.map((review) => {
              const overdue = new Date(review.due_at).getTime() < now;
              return (
                <Card key={review.id}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-ink">{review.title}</h3>
                        <Badge tone={overdue ? 'danger' : 'info'}>{overdue ? t('reviews.overdueLabel') : t('reviews.dueNow')}</Badge>
                      </div>
                      <p className="mt-1 text-xs text-soft">
                        {meta(review) ? `${meta(review)} · ` : ''}
                        {t('reviews.dueAt')}: {formatDate(review.due_at, { ...dateOpts, withTime: true })}
                      </p>
                      {review.notes ? <p className="mt-1 text-xs text-soft">{review.notes}</p> : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void skip(review)}
                        className="rounded p-1.5 text-soft hover:bg-surface/60 hover:text-ink"
                        title={t('reviews.skip')}
                        aria-label={t('reviews.skip')}
                      >
                        <SkipForward className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(review)}
                        className="rounded p-1.5 text-soft hover:bg-surface/60 hover:text-ink"
                        title={t('common.edit')}
                        aria-label={t('common.edit')}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void remove(review)}
                        className="rounded p-1.5 text-soft hover:bg-danger/20 hover:text-danger"
                        title={t('common.delete')}
                        aria-label={t('common.delete')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="text-xs text-soft">{t('reviews.completePrompt')}</span>
                    {(Object.keys(RESULT_KEYS) as ReviewResult[]).map((result) => (
                      <Button
                        key={result}
                        size="sm"
                        variant={result === 'good' ? 'primary' : result === 'again' ? 'danger' : 'secondary'}
                        onClick={() => void complete(review, result)}
                      >
                        {t(RESULT_KEYS[result])}
                      </Button>
                    ))}
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : null}

      {tab === 'upcoming' ? (
        upcoming.length === 0 ? (
          <EmptyState icon={<BookOpenCheck className="h-5 w-5" />} title={t('reviews.emptyUpcoming')} />
        ) : (
          <Card className="p-2 sm:p-3">
            <ul className="divide-y divide-surface/40">
              {upcoming.map((review) => (
                <li key={review.id} className="flex items-center gap-2 px-2 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-ink">{review.title}</p>
                    <p className="text-xs text-soft">
                      {meta(review) ? `${meta(review)} · ` : ''}
                      {t('reviews.dueIn', { date: formatDate(review.due_at, { ...dateOpts, withTime: true }) })}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openEdit(review)}
                    className="rounded p-1.5 text-soft hover:bg-surface/60 hover:text-ink"
                    aria-label={t('common.edit')}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void remove(review)}
                    className="rounded p-1.5 text-soft hover:bg-danger/20 hover:text-danger"
                    aria-label={t('common.delete')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )
      ) : null}

      {tab === 'history' ? (
        history.length === 0 ? (
          <EmptyState icon={<BookOpenCheck className="h-5 w-5" />} title={t('reviews.emptyHistory')} />
        ) : (
          <Card className="p-2 sm:p-3">
            <ul className="divide-y divide-surface/40">
              {history.slice(0, 80).map((review) => (
                <li key={review.id} className="flex flex-wrap items-center gap-2 px-2 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm text-ink">{review.title}</span>
                      {review.status === 'skipped' ? (
                        <Badge>{t('reviews.skip')}</Badge>
                      ) : review.last_result ? (
                        <Badge tone={RESULT_TONE[review.last_result]}>{t(RESULT_KEYS[review.last_result])}</Badge>
                      ) : null}
                    </div>
                    <p className="text-xs text-soft">
                      {meta(review) ? `${meta(review)} · ` : ''}
                      {review.completed_at ? formatDate(review.completed_at, { ...dateOpts, withTime: true }) : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void remove(review)}
                    className="rounded p-1.5 text-soft hover:bg-danger/20 hover:text-danger"
                    aria-label={t('common.delete')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )
      ) : null}

      <p className="mt-4 text-xs leading-5 text-soft">{t('reviews.algorithmNote')}</p>

      <Modal open={editor !== null} onClose={() => setEditor(null)} title={editor?.id ? t('reviews.editReview') : t('reviews.addReview')}>
        {editor ? (
          <form onSubmit={save} className="space-y-3">
            <Field label={t('reviews.reviewTitle')} required>
              <Input
                value={editor.title}
                onChange={(e) => setEditor({ ...editor, title: e.target.value })}
                maxLength={200}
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
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label={t('reviews.dueAt')} required>
                <Input
                  type="date"
                  value={editor.dueDate}
                  onChange={(e) => setEditor({ ...editor, dueDate: e.target.value })}
                  required
                />
              </Field>
              <Field label={t('common.time')} required>
                <Input
                  type="time"
                  value={editor.dueTime}
                  onChange={(e) => setEditor({ ...editor, dueTime: e.target.value })}
                  required
                />
              </Field>
              <Field label={t('reviews.intervalDays')}>
                <Input
                  type="number"
                  min={1}
                  max={365}
                  value={editor.intervalDays}
                  onChange={(e) => setEditor({ ...editor, intervalDays: e.target.value })}
                />
              </Field>
            </div>
            <Field label={t('reviews.notesOpt')}>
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
