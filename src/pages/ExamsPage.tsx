import { useState, type FormEvent } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { fetchAllRows, fetchTaxonomy, flattenTopics, useLoad, type FlatTopic, type Taxonomy } from '../lib/data';
import { errorCode, supabase } from '../lib/supabase';
import { errorMessage, useI18n, type TKey } from '../lib/i18n';
import { formatDateKey, formatNumber, todayKey } from '../lib/date';
import { examAccuracy, examPercent } from '../lib/stats';
import type { Exam, ExamMistake, ExamTopicResult } from '../lib/types';
import {
  Badge,
  Button,
  Card,
  ChartTooltip,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  LoadingSkeleton,
  Modal,
  PageHeader,
  Progress,
  Select,
  Textarea,
  cx,
  useToast,
  type ChartTooltipItem,
} from '../components/ui';

interface ExamsData {
  exams: Exam[];
  results: ExamTopicResult[];
  mistakes: ExamMistake[];
  tax: Taxonomy;
}

async function loadExams(userId: string): Promise<ExamsData> {
  const [exams, results, mistakes, tax] = await Promise.all([
    fetchAllRows<Exam>((from, to) =>
      supabase
        .from('exams')
        .select('*')
        .eq('user_id', userId)
        .order('exam_date', { ascending: false })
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
  return { exams, results, mistakes, tax };
}

const TYPE_KEYS: Record<Exam['exam_type'], TKey> = {
  practice: 'exams.typePractice',
  institution: 'exams.typeInstitution',
  mock: 'exams.typeMock',
  other: 'exams.typeOther',
};

interface ExamEditor {
  id?: string;
  title: string;
  examDate: string;
  organizer: string;
  examType: Exam['exam_type'];
  subjectId: string;
  total: string;
  correct: string;
  incorrect: string;
  unanswered: string;
  score: string;
  maxScore: string;
  rank: string;
  standardized: string;
  scoringMode: 'percent' | 'penalty';
  penalty: string;
  notes: string;
}

function optNumber(value: string): number | null {
  if (value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : NaN;
}

export default function ExamsPage() {
  const { profile, settings } = useAuth();
  const { t, lang } = useI18n();
  const { toast } = useToast();
  const uid = profile?.id ?? '';
  const tz = settings?.timezone ?? 'UTC';
  const calendar = settings?.calendar_type ?? 'gregorian';
  const dateOpts = { tz, calendar, lang };
  const today = todayKey(tz);
  const { data, loading, error, reload } = useLoad(() => loadExams(uid), [uid]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editor, setEditor] = useState<ExamEditor | null>(null);
  const [busy, setBusy] = useState(false);

  const [trTopic, setTrTopic] = useState('');
  const [trCorrect, setTrCorrect] = useState('0');
  const [trIncorrect, setTrIncorrect] = useState('0');
  const [trUnanswered, setTrUnanswered] = useState('0');
  const [trNotes, setTrNotes] = useState('');

  const [mkTopic, setMkTopic] = useState('');
  const [mkCategory, setMkCategory] = useState('');
  const [mkReason, setMkReason] = useState('');
  const [mkCount, setMkCount] = useState('1');

  if (loading && !data) {
    return <LoadingSkeleton />;
  }
  if (error || !data) {
    return <ErrorBox message={t('common.error')} onRetry={reload} retryLabel={t('common.retry')} />;
  }

  const { exams, results, mistakes, tax } = data;
  const fail = (err: unknown) => toast(errorMessage(t, errorCode(err)), 'error');

  const selected = exams.find((exam) => exam.id === selectedId) ?? exams[0] ?? null;
  const subjectName = (id: string | null) => tax.subjects.find((item) => item.id === id)?.name;
  const topicName = (id: string | null) => tax.topics.find((item) => item.id === id)?.name;

  const topicOptionsFor = (subjectId: string | null): FlatTopic[] => {
    if (subjectId) return flattenTopics(tax.topics, subjectId);
    return tax.topics.map((topic) => ({
      id: topic.id,
      label: `${subjectName(topic.subject_id) ?? ''} › ${topic.name}`,
      depth: 0,
      subjectId: topic.subject_id,
      parentId: topic.parent_topic_id,
    }));
  };

  const openNew = () =>
    setEditor({
      title: '',
      examDate: today,
      organizer: '',
      examType: 'practice',
      subjectId: '',
      total: '',
      correct: '',
      incorrect: '',
      unanswered: '',
      score: '',
      maxScore: '',
      rank: '',
      standardized: '',
      scoringMode: 'percent',
      penalty: '0.33',
      notes: '',
    });

  const openEdit = (exam: Exam) =>
    setEditor({
      id: exam.id,
      title: exam.title,
      examDate: exam.exam_date,
      organizer: exam.organizer ?? '',
      examType: exam.exam_type,
      subjectId: exam.subject_id ?? '',
      total: String(exam.total_questions),
      correct: String(exam.correct),
      incorrect: String(exam.incorrect),
      unanswered: String(exam.unanswered),
      score: exam.score != null ? String(exam.score) : '',
      maxScore: exam.max_score != null ? String(exam.max_score) : '',
      rank: exam.rank != null ? String(exam.rank) : '',
      standardized: exam.standardized_score != null ? String(exam.standardized_score) : '',
      scoringMode: exam.scoring_config?.mode === 'penalty' ? 'penalty' : 'percent',
      penalty: String(exam.scoring_config?.penalty ?? 0.33),
      notes: exam.notes ?? '',
    });

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!editor || busy) return;
    if (!editor.title.trim() || !editor.examDate) {
      toast(t('common.required'), 'error');
      return;
    }
    const total = Number(editor.total || 0);
    const correct = Number(editor.correct || 0);
    const incorrect = Number(editor.incorrect || 0);
    const unanswered = Number(editor.unanswered || 0);
    if (![total, correct, incorrect, unanswered].every((n) => Number.isInteger(n) && n >= 0)) {
      toast(t('exams.validNumbers'), 'error');
      return;
    }
    if (correct + incorrect + unanswered > total) {
      toast(t('exams.totalMismatch'), 'error');
      return;
    }
    const score = optNumber(editor.score);
    const maxScore = optNumber(editor.maxScore);
    const rank = optNumber(editor.rank);
    const standardized = optNumber(editor.standardized);
    if ([score, maxScore, rank, standardized].some((n) => n !== null && (Number.isNaN(n) || n < 0))) {
      toast(t('exams.validNumbers'), 'error');
      return;
    }
    const penalty = Number(editor.penalty || 0);
    if (editor.scoringMode === 'penalty' && (!Number.isFinite(penalty) || penalty < 0 || penalty > 2)) {
      toast(t('exams.validNumbers'), 'error');
      return;
    }
    const payload = {
      title: editor.title.trim(),
      exam_date: editor.examDate,
      organizer: editor.organizer.trim() || null,
      exam_type: editor.examType,
      subject_id: editor.subjectId || null,
      total_questions: total,
      correct,
      incorrect,
      unanswered,
      score,
      max_score: maxScore,
      rank: rank === null ? null : Math.round(rank),
      standardized_score: standardized,
      scoring_config: editor.scoringMode === 'penalty' ? { mode: 'penalty', penalty } : { mode: 'percent' },
      notes: editor.notes.trim() || null,
    };
    setBusy(true);
    try {
      if (editor.id) {
        const { error: updateError } = await supabase.from('exams').update(payload).eq('id', editor.id).eq('user_id', uid);
        if (updateError) throw updateError;
      } else {
        const { error: insertError } = await supabase.from('exams').insert({ ...payload, user_id: uid });
        if (insertError) throw insertError;
      }
      setEditor(null);
      toast(t('exams.saved'));
      reload();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const removeExam = async (exam: Exam) => {
    if (!window.confirm(t('exams.deleteExamConfirm'))) return;
    const { error: deleteError } = await supabase.from('exams').delete().eq('id', exam.id).eq('user_id', uid);
    if (deleteError) return fail(deleteError);
    setSelectedId(null);
    toast(t('exams.deleted'));
    reload();
  };

  const addTopicResult = async () => {
    if (!selected || busy) return;
    const c = Number(trCorrect || 0);
    const i = Number(trIncorrect || 0);
    const u = Number(trUnanswered || 0);
    if (![c, i, u].every((n) => Number.isInteger(n) && n >= 0)) {
      toast(t('exams.validNumbers'), 'error');
      return;
    }
    setBusy(true);
    const { error: insertError } = await supabase.from('exam_topic_results').insert({
      user_id: uid,
      exam_id: selected.id,
      topic_id: trTopic || null,
      correct: c,
      incorrect: i,
      unanswered: u,
      notes: trNotes.trim() || null,
    });
    setBusy(false);
    if (insertError) return fail(insertError);
    setTrTopic('');
    setTrCorrect('0');
    setTrIncorrect('0');
    setTrUnanswered('0');
    setTrNotes('');
    reload();
  };

  const removeTopicResult = async (row: ExamTopicResult) => {
    const { error: deleteError } = await supabase.from('exam_topic_results').delete().eq('id', row.id).eq('user_id', uid);
    if (deleteError) return fail(deleteError);
    reload();
  };

  const addMistake = async () => {
    if (!selected || busy) return;
    if (!mkCategory.trim()) {
      toast(t('common.required'), 'error');
      return;
    }
    const count = Number(mkCount || 1);
    if (!Number.isInteger(count) || count < 1) {
      toast(t('exams.validNumbers'), 'error');
      return;
    }
    setBusy(true);
    const { error: insertError } = await supabase.from('exam_mistakes').insert({
      user_id: uid,
      exam_id: selected.id,
      topic_id: mkTopic || null,
      category: mkCategory.trim(),
      reason: mkReason.trim() || null,
      question_count: count,
    });
    setBusy(false);
    if (insertError) return fail(insertError);
    setMkCategory('');
    setMkReason('');
    setMkTopic('');
    setMkCount('1');
    reload();
  };

  const removeMistake = async (row: ExamMistake) => {
    const { error: deleteError } = await supabase.from('exam_mistakes').delete().eq('id', row.id).eq('user_id', uid);
    if (deleteError) return fail(deleteError);
    reload();
  };

  const trend = [...exams]
    .sort((a, b) => a.exam_date.localeCompare(b.exam_date))
    .map((exam) => ({ label: exam.exam_date, percent: examPercent(exam) ?? 0, title: exam.title }))
    .filter((item) => examPercent(exams.find((exam) => exam.exam_date === item.label && exam.title === item.title) as Exam) != null);

  const selectedResults = selected ? results.filter((row) => row.exam_id === selected.id) : [];
  const selectedMistakes = selected ? mistakes.filter((row) => row.exam_id === selected.id) : [];
  const examTopicOptions = selected ? topicOptionsFor(selected.subject_id) : [];

  const score = selected ? examPercent(selected) : null;
  const accuracy = selected ? examAccuracy(selected) : null;

  return (
    <div>
      <PageHeader
        title={t('exams.title')}
        subtitle={t('exams.subtitle')}
        actions={
          <Button onClick={openNew}>
            <Plus className="h-4 w-4" /> {t('exams.addExam')}
          </Button>
        }
      />

      {trend.length > 0 ? (
        <Card className="mb-4">
          <h2 className="mb-2 text-sm font-semibold">{t('exams.scoreTrend')}</h2>
          <div className="h-40 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trend} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--c-chart-grid)" strokeOpacity={0.5} />
                <XAxis
                  dataKey="title"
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
                      labelFormatter={(label) => label ?? ''}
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
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[290px_minmax(0,1fr)]">
        <Card className="p-2 sm:p-3">
          <h2 className="px-2 pb-2 pt-1 text-sm font-semibold">{t('exams.history')}</h2>
          {exams.length === 0 ? (
            <div className="p-2">
              <EmptyState title={t('exams.noExams')} />
            </div>
          ) : (
            <ul className="space-y-1">
              {exams.map((exam) => {
                const percent = examPercent(exam);
                return (
                  <li key={exam.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(exam.id)}
                      className={cx(
                        'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-start',
                        selected?.id === exam.id ? 'lens text-ink' : 'text-soft hover:bg-surface/30 hover:text-ink',
                      )}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm">{exam.title}</span>
                        <span className="block text-xs text-soft">{formatDateKey(exam.exam_date, dateOpts)}</span>
                      </span>
                      {percent != null ? (
                        <span className="shrink-0 text-xs font-medium">{formatNumber(percent, lang)}%</span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {!selected ? (
          <Card>
            <EmptyState title={t('exams.noExams')} hint={t('exams.selectHint')} />
          </Card>
        ) : (
          <div className="space-y-4">
            <Card>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold">{selected.title}</h2>
                  <p className="mt-0.5 text-xs text-soft">
                    {[
                      formatDateKey(selected.exam_date, dateOpts),
                      t(TYPE_KEYS[selected.exam_type]),
                      selected.organizer,
                      subjectName(selected.subject_id),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <Button size="sm" variant="ghost" onClick={() => openEdit(selected)}>
                    <Pencil className="h-3.5 w-3.5" /> {t('common.edit')}
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => void removeExam(selected)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg bg-canvas/40 p-3">
                  <p className="text-xs text-soft">{t('exams.scorePercent')}</p>
                  <p className="mt-0.5 text-lg font-semibold">{score != null ? `${formatNumber(score, lang)}%` : '—'}</p>
                </div>
                <div className="rounded-lg bg-canvas/40 p-3">
                  <p className="text-xs text-soft">{t('exams.accuracy')}</p>
                  <p className="mt-0.5 text-lg font-semibold">{accuracy != null ? `${formatNumber(accuracy, lang)}%` : '—'}</p>
                </div>
                <div className="rounded-lg bg-canvas/40 p-3">
                  <p className="text-xs text-soft">{t('exams.totalQuestions')}</p>
                  <p className="mt-0.5 text-lg font-semibold">{formatNumber(selected.total_questions, lang)}</p>
                </div>
                <div className="rounded-lg bg-canvas/40 p-3">
                  <p className="text-xs text-soft">
                    {t('exams.correct')} / {t('exams.incorrect')} / {t('exams.unanswered')}
                  </p>
                  <p className="mt-0.5 text-lg font-semibold">
                    {formatNumber(selected.correct, lang)} / {formatNumber(selected.incorrect, lang)} /{' '}
                    {formatNumber(selected.unanswered, lang)}
                  </p>
                </div>
              </div>

              {selected.rank != null || selected.standardized_score != null || selected.score != null ? (
                <div className="mt-3 flex flex-wrap gap-2 text-xs text-soft">
                  {selected.score != null ? (
                    <Badge>
                      {t('exams.score')}: {formatNumber(selected.score, lang)}
                      {selected.max_score != null ? ` / ${formatNumber(selected.max_score, lang)}` : ''}
                    </Badge>
                  ) : null}
                  {selected.rank != null ? (
                    <Badge>
                      {t('exams.rank')}: {formatNumber(selected.rank, lang)}
                    </Badge>
                  ) : null}
                  {selected.standardized_score != null ? (
                    <Badge>
                      {t('exams.standardizedOpt')}: {formatNumber(selected.standardized_score, lang)}
                    </Badge>
                  ) : null}
                </div>
              ) : null}

              {selected.total_questions > 0 ? (
                <div className="mt-4">
                  <p className="mb-1.5 text-xs text-soft">{t('exams.distribution')}</p>
                  <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface/60" dir="ltr">
                    <div className="bg-good" style={{ width: `${(selected.correct / selected.total_questions) * 100}%` }} />
                    <div className="bg-danger" style={{ width: `${(selected.incorrect / selected.total_questions) * 100}%` }} />
                    <div className="bg-steel" style={{ width: `${(selected.unanswered / selected.total_questions) * 100}%` }} />
                  </div>
                </div>
              ) : null}

              {selected.notes ? <p className="mt-3 text-xs text-soft">{selected.notes}</p> : null}
            </Card>

            <Card>
              <h3 className="mb-2 text-sm font-semibold">{t('exams.topicResults')}</h3>
              {selectedResults.length === 0 ? (
                <p className="mb-3 text-xs text-soft">{t('exams.noTopicResults')}</p>
              ) : (
                <ul className="mb-3 space-y-2.5">
                  {selectedResults.map((row) => {
                    const answered = row.correct + row.incorrect;
                    const pct = answered > 0 ? Math.round((row.correct / answered) * 100) : 0;
                    return (
                      <li key={row.id} className="rounded-lg bg-canvas/30 px-3 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm text-ink">{topicName(row.topic_id) ?? t('common.none')}</span>
                          <span className="flex shrink-0 items-center gap-2 text-xs text-soft">
                            {formatNumber(pct, lang)}%
                            <button
                              type="button"
                              onClick={() => void removeTopicResult(row)}
                              className="rounded p-1 text-soft hover:bg-danger/20 hover:text-danger"
                              aria-label={t('exams.deleteRow')}
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </span>
                        </div>
                        <Progress value={pct} className="mt-1.5" />
                        <p className="mt-1 text-xs text-soft">
                          {t('exams.correct')}: {formatNumber(row.correct, lang)} · {t('exams.incorrect')}:{' '}
                          {formatNumber(row.incorrect, lang)} · {t('exams.unanswered')}: {formatNumber(row.unanswered, lang)}
                          {row.notes ? ` · ${row.notes}` : ''}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                <Select value={trTopic} onChange={(e) => setTrTopic(e.target.value)} aria-label={t('common.topic')}>
                  <option value="">{t('common.optionalTopic')}</option>
                  {examTopicOptions.map((topic) => (
                    <option key={topic.id} value={topic.id}>
                      {topic.label}
                    </option>
                  ))}
                </Select>
                <Input type="number" min={0} value={trCorrect} onChange={(e) => setTrCorrect(e.target.value)} aria-label={t('exams.correct')} placeholder={t('exams.correct')} />
                <Input type="number" min={0} value={trIncorrect} onChange={(e) => setTrIncorrect(e.target.value)} aria-label={t('exams.incorrect')} placeholder={t('exams.incorrect')} />
                <Input type="number" min={0} value={trUnanswered} onChange={(e) => setTrUnanswered(e.target.value)} aria-label={t('exams.unanswered')} placeholder={t('exams.unanswered')} />
                <Button variant="secondary" onClick={() => void addTopicResult()} disabled={busy}>
                  <Plus className="h-3.5 w-3.5" /> {t('exams.addTopicResult')}
                </Button>
              </div>
            </Card>

            <Card>
              <h3 className="mb-2 text-sm font-semibold">{t('exams.mistakes')}</h3>
              {selectedMistakes.length === 0 ? (
                <p className="mb-3 text-xs text-soft">{t('exams.noMistakes')}</p>
              ) : (
                <ul className="mb-3 divide-y divide-surface/40">
                  {selectedMistakes.map((row) => (
                    <li key={row.id} className="flex items-center gap-2 py-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge>{row.category}</Badge>
                          <span className="text-xs text-soft">×{formatNumber(row.question_count, lang)}</span>
                          {row.topic_id ? <span className="text-xs text-soft">{topicName(row.topic_id)}</span> : null}
                        </div>
                        {row.reason ? <p className="mt-0.5 text-xs text-soft">{row.reason}</p> : null}
                      </div>
                      <button
                        type="button"
                        onClick={() => void removeMistake(row)}
                        className="rounded p-1.5 text-soft hover:bg-danger/20 hover:text-danger"
                        aria-label={t('exams.deleteRow')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                <Input value={mkCategory} onChange={(e) => setMkCategory(e.target.value)} maxLength={80} placeholder={t('exams.categoryOpt')} aria-label={t('exams.category')} />
                <Input value={mkReason} onChange={(e) => setMkReason(e.target.value)} maxLength={300} placeholder={t('exams.reasonOpt')} aria-label={t('exams.reason')} />
                <Select value={mkTopic} onChange={(e) => setMkTopic(e.target.value)} aria-label={t('common.topic')}>
                  <option value="">{t('common.optionalTopic')}</option>
                  {examTopicOptions.map((topic) => (
                    <option key={topic.id} value={topic.id}>
                      {topic.label}
                    </option>
                  ))}
                </Select>
                <Input type="number" min={1} value={mkCount} onChange={(e) => setMkCount(e.target.value)} aria-label={t('exams.questionCount')} />
                <Button variant="secondary" onClick={() => void addMistake()} disabled={busy}>
                  <Plus className="h-3.5 w-3.5" /> {t('exams.addMistake')}
                </Button>
              </div>
            </Card>
          </div>
        )}
      </div>

      <Modal open={editor !== null} onClose={() => setEditor(null)} title={editor?.id ? t('exams.editExam') : t('exams.addExam')} wide>
        {editor ? (
          <form onSubmit={save} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('exams.examTitle')} required>
                <Input value={editor.title} onChange={(e) => setEditor({ ...editor, title: e.target.value })} maxLength={200} autoFocus required />
              </Field>
              <Field label={t('exams.examDate')} required>
                <Input type="date" value={editor.examDate} onChange={(e) => setEditor({ ...editor, examDate: e.target.value })} required />
              </Field>
              <Field label={t('exams.organizerOpt')}>
                <Input value={editor.organizer} onChange={(e) => setEditor({ ...editor, organizer: e.target.value })} maxLength={200} />
              </Field>
              <Field label={t('exams.examType')}>
                <Select value={editor.examType} onChange={(e) => setEditor({ ...editor, examType: e.target.value as Exam['exam_type'] })}>
                  {(Object.keys(TYPE_KEYS) as Exam['exam_type'][]).map((type) => (
                    <option key={type} value={type}>
                      {t(TYPE_KEYS[type])}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('common.subject')}>
                <Select value={editor.subjectId} onChange={(e) => setEditor({ ...editor, subjectId: e.target.value })}>
                  <option value="">{t('common.optionalSubject')}</option>
                  {tax.subjects.map((subject) => (
                    <option key={subject.id} value={subject.id}>
                      {subject.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('exams.totalQuestions')}>
                <Input type="number" min={0} value={editor.total} onChange={(e) => setEditor({ ...editor, total: e.target.value })} />
              </Field>
              <Field label={t('exams.correct')}>
                <Input type="number" min={0} value={editor.correct} onChange={(e) => setEditor({ ...editor, correct: e.target.value })} />
              </Field>
              <Field label={t('exams.incorrect')}>
                <Input type="number" min={0} value={editor.incorrect} onChange={(e) => setEditor({ ...editor, incorrect: e.target.value })} />
              </Field>
              <Field label={t('exams.unanswered')}>
                <Input type="number" min={0} value={editor.unanswered} onChange={(e) => setEditor({ ...editor, unanswered: e.target.value })} />
              </Field>
              <Field label={t('exams.scoring')}>
                <Select value={editor.scoringMode} onChange={(e) => setEditor({ ...editor, scoringMode: e.target.value as 'percent' | 'penalty' })}>
                  <option value="percent">{t('exams.scoringPercent')}</option>
                  <option value="penalty">{t('exams.scoringPenalty')}</option>
                </Select>
              </Field>
              {editor.scoringMode === 'penalty' ? (
                <Field label={t('exams.penaltyFactor')}>
                  <Input type="number" step="0.01" min={0} max={2} value={editor.penalty} onChange={(e) => setEditor({ ...editor, penalty: e.target.value })} />
                </Field>
              ) : null}
              <Field label={t('exams.scoreOpt')}>
                <Input type="number" step="0.01" min={0} value={editor.score} onChange={(e) => setEditor({ ...editor, score: e.target.value })} />
              </Field>
              <Field label={t('exams.maxScoreOpt')}>
                <Input type="number" step="0.01" min={0} value={editor.maxScore} onChange={(e) => setEditor({ ...editor, maxScore: e.target.value })} />
              </Field>
              <Field label={t('exams.rankOpt')}>
                <Input type="number" min={1} value={editor.rank} onChange={(e) => setEditor({ ...editor, rank: e.target.value })} />
              </Field>
              <Field label={t('exams.standardizedOpt')}>
                <Input type="number" step="0.01" value={editor.standardized} onChange={(e) => setEditor({ ...editor, standardized: e.target.value })} />
              </Field>
            </div>
            {editor.scoringMode === 'penalty' ? (
              <p className="text-xs text-soft">
                {t('exams.scoringPenalty')}: (max(0, {t('exams.correct')} − {t('exams.incorrect')} × {editor.penalty || '0'}) ÷ {t('exams.totalQuestions')})
              </p>
            ) : null}
            <Field label={t('exams.notesOpt')}>
              <Textarea value={editor.notes} onChange={(e) => setEditor({ ...editor, notes: e.target.value })} rows={2} maxLength={2000} />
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
