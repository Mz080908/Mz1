import { useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Pencil, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { compareSort, fetchTaxonomy, flattenTopics, useLoad, type Taxonomy } from '../lib/data';
import { supabase, errorCode } from '../lib/supabase';
import { errorMessage, useI18n } from '../lib/i18n';
import { subjectAccentById } from '../lib/accents';
import type { LearningPath, Subject, Topic } from '../lib/types';
import { Badge, Button, Card, EmptyState, ErrorBox, LoadingSkeleton, Field, Input, Modal, PageHeader, Select, Textarea, cx, useToast } from '../components/ui';

const SWATCHES = [
  'var(--c-chart-1)',
  'var(--c-chart-2)',
  'var(--c-chart-3)',
  'var(--c-chart-4)',
  'var(--c-chart-5)',
  'var(--c-chart-6)',
  'var(--c-chart-7)',
];

type Editor =
  | { kind: 'path'; id?: string; name: string; description: string; color: string }
  | { kind: 'subject'; id?: string; name: string; description: string; color: string; pathId: string }
  | { kind: 'topic'; id?: string; name: string; description: string; estimated: string; parentId: string };

function Swatches({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {SWATCHES.map((color) => (
        <button
          key={color}
          type="button"
          aria-label={color}
          onClick={() => onChange(color)}
          className={cx(
            'h-7 w-7 rounded-full border-2 transition-transform',
            value === color ? 'scale-110 border-ink' : 'border-transparent hover:scale-105',
          )}
          style={{ backgroundColor: color }}
        />
      ))}
    </div>
  );
}

function TopicNode({
  topic,
  depth,
  topics,
  siblings,
  onAddChild,
  onEdit,
  onDelete,
  onMove,
}: {
  topic: Topic;
  depth: number;
  topics: Topic[];
  siblings: Topic[];
  onAddChild: (parentId: string) => void;
  onEdit: (topic: Topic) => void;
  onDelete: (topic: Topic) => void;
  onMove: (orderedIds: string[]) => void;
}) {
  const { t, dir } = useI18n();
  const [open, setOpen] = useState(true);
  const children = topics.filter((item) => item.parent_topic_id === topic.id).sort(compareSort);
  const index = siblings.findIndex((item) => item.id === topic.id);
  const move = (delta: -1 | 1) => {
    const other = index + delta;
    if (other < 0 || other >= siblings.length) return;
    const ids = siblings.map((item) => item.id);
    [ids[index], ids[other]] = [ids[other], ids[index]];
    onMove(ids);
  };
  const hasChildren = children.length > 0;

  return (
    <li>
      <div
        className="group flex items-center gap-1.5 rounded-lg px-1.5 py-1.5 hover:bg-surface/30"
        style={{ paddingInlineStart: `${depth * 16 + 6}px` }}
      >
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={cx('rounded p-1 text-soft hover:text-ink', !hasChildren && 'invisible')}
          aria-label={open ? t('learning.collapse') : t('learning.expand')}
          tabIndex={hasChildren ? 0 : -1}
        >
          <ChevronDown className={cx('h-3.5 w-3.5 transition-transform', !open && (dir === 'rtl' ? 'rotate-90' : '-rotate-90'))} />
        </button>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-ink">{topic.name}</span>
          {topic.estimated_minutes ? (
            <span className="block text-xs text-soft">{topic.estimated_minutes}′</span>
          ) : null}
        </span>
        <div className="flex shrink-0 items-center gap-0.5 opacity-100 sm:opacity-60 sm:group-hover:opacity-100">
          <button
            type="button"
            onClick={() => onAddChild(topic.id)}
            className="rounded p-1.5 text-soft hover:bg-surface/60 hover:text-ink"
            title={t('learning.addSubtopic')}
            aria-label={t('learning.addSubtopic')}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => move(-1)}
            disabled={index <= 0}
            className="rounded p-1.5 text-soft hover:bg-surface/60 hover:text-ink disabled:opacity-30"
            title={t('learning.moveUp')}
            aria-label={t('learning.moveUp')}
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => move(1)}
            disabled={index >= siblings.length - 1}
            className="rounded p-1.5 text-soft hover:bg-surface/60 hover:text-ink disabled:opacity-30"
            title={t('learning.moveDown')}
            aria-label={t('learning.moveDown')}
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onEdit(topic)}
            className="rounded p-1.5 text-soft hover:bg-surface/60 hover:text-ink"
            title={t('common.edit')}
            aria-label={t('common.edit')}
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(topic)}
            className="rounded p-1.5 text-soft hover:bg-danger/20 hover:text-danger"
            title={t('common.delete')}
            aria-label={t('common.delete')}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      {hasChildren && open ? (
        <ul>
          {children.map((child) => (
            <TopicNode
              key={child.id}
              topic={child}
              depth={depth + 1}
              topics={topics}
              siblings={children}
              onAddChild={onAddChild}
              onEdit={onEdit}
              onDelete={onDelete}
              onMove={onMove}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export default function LearningPage() {
  const { profile } = useAuth();
  const { t } = useI18n();
  const { toast } = useToast();
  const uid = profile?.id ?? '';
  const { data, loading, error, reload } = useLoad(() => fetchTaxonomy(uid), [uid]);

  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(false);

  if (loading && !data) {
    return <LoadingSkeleton />;
  }
  if (error || !data) {
    return <ErrorBox message={t('common.error')} onRetry={reload} retryLabel={t('common.retry')} />;
  }

  const tax: Taxonomy = data;
  const selectedSubject =
    tax.subjects.find((subject) => subject.id === selectedSubjectId) ?? tax.subjects[0] ?? null;
  const subjectTopics = selectedSubject
    ? tax.topics.filter((topic) => topic.subject_id === selectedSubject.id)
    : [];
  const rootTopics = subjectTopics.filter((topic) => !topic.parent_topic_id).sort(compareSort);
  const pathName = (id: string | null) => tax.paths.find((path) => path.id === id)?.name ?? t('learning.ungrouped');

  const fail = (err: unknown) => toast(errorMessage(t, errorCode(err)), 'error');

  const openPath = (path?: LearningPath) =>
    setEditor(
      path
        ? { kind: 'path', id: path.id, name: path.name, description: path.description ?? '', color: path.color ?? SWATCHES[0] }
        : { kind: 'path', name: '', description: '', color: SWATCHES[0] },
    );
  const openSubject = (subject?: Subject) =>
    setEditor(
      subject
        ? {
            kind: 'subject',
            id: subject.id,
            name: subject.name,
            description: subject.description ?? '',
            color: subject.color ?? SWATCHES[0],
            pathId: subject.learning_path_id ?? '',
          }
        : { kind: 'subject', name: '', description: '', color: SWATCHES[0], pathId: selectedSubject?.learning_path_id ?? '' },
    );
  const openTopic = (topic?: Topic, parentId?: string | null) =>
    setEditor(
      topic
        ? {
            kind: 'topic',
            id: topic.id,
            name: topic.name,
            description: topic.description ?? '',
            estimated: topic.estimated_minutes != null ? String(topic.estimated_minutes) : '',
            parentId: topic.parent_topic_id ?? '',
          }
        : { kind: 'topic', name: '', description: '', estimated: '', parentId: parentId ?? '' },
    );

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!editor || busy) return;
    if (!editor.name.trim()) {
      toast(t('common.required'), 'error');
      return;
    }
    setBusy(true);
    try {
      if (editor.kind === 'path') {
        const payload = {
          name: editor.name.trim(),
          description: editor.description.trim() || null,
          color: editor.color || null,
        };
        const res = editor.id
          ? await supabase.from('learning_paths').update(payload).eq('id', editor.id).eq('user_id', uid)
          : await supabase.from('learning_paths').insert({ ...payload, user_id: uid });
        if (res.error) throw res.error;
      } else if (editor.kind === 'subject') {
        const name = editor.name.trim();
        const payload = {
          name,
          description: editor.description.trim() || null,
          color: editor.color || null,
          learning_path_id: editor.pathId || null,
        };
        const res = editor.id
          ? await supabase.from('subjects').update(payload).eq('id', editor.id).eq('user_id', uid)
          : await supabase
              .from('subjects')
              .insert({ ...payload, user_id: uid, sort_order: tax.subjects.length, priority: 3 });
        if (res.error) throw res.error;
      } else {
        if (!selectedSubject) return;
        const parentId = editor.parentId || null;
        const estimated = editor.estimated.trim() === '' ? null : Math.max(0, Math.round(Number(editor.estimated)));
        const payload = {
          name: editor.name.trim(),
          description: editor.description.trim() || null,
          estimated_minutes: Number.isFinite(estimated as number) ? estimated : null,
          parent_topic_id: parentId,
        };
        const res = editor.id
          ? await supabase.from('topics').update(payload).eq('id', editor.id).eq('user_id', uid)
          : await supabase.from('topics').insert({
              ...payload,
              user_id: uid,
              subject_id: selectedSubject.id,
              sort_order: subjectTopics.filter((topic) => topic.parent_topic_id === parentId).length,
            });
        if (res.error) throw res.error;
      }
      setEditor(null);
      toast(t('learning.saved'));
      reload();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const removePath = async (path: LearningPath) => {
    if (!window.confirm(t('learning.deletePathConfirm'))) return;
    const { error: removeError } = await supabase.from('learning_paths').delete().eq('id', path.id).eq('user_id', uid);
    if (removeError) return fail(removeError);
    toast(t('learning.deleted'));
    reload();
  };

  const removeSubject = async (subject: Subject) => {
    if (!window.confirm(t('learning.deleteSubjectConfirm'))) return;
    const { error: removeError } = await supabase.from('subjects').delete().eq('id', subject.id).eq('user_id', uid);
    if (removeError) return fail(removeError);
    if (selectedSubjectId === subject.id) setSelectedSubjectId(null);
    toast(t('learning.deleted'));
    reload();
  };

  const removeTopic = async (topic: Topic) => {
    if (!window.confirm(t('learning.deleteTopicConfirm'))) return;
    const { error: removeError } = await supabase.from('topics').delete().eq('id', topic.id).eq('user_id', uid);
    if (removeError) return fail(removeError);
    toast(t('learning.deleted'));
    reload();
  };

  const reorder = async (table: 'subjects' | 'topics', orderedIds: string[]) => {
    try {
      for (let i = 0; i < orderedIds.length; i++) {
        const { error: updateError } = await supabase
          .from(table)
          .update({ sort_order: i })
          .eq('id', orderedIds[i])
          .eq('user_id', uid);
        if (updateError) throw updateError;
      }
      reload();
    } catch (err) {
      fail(err);
    }
  };

  const moveSubject = (subject: Subject, delta: -1 | 1) => {
    const group = tax.subjects
      .filter((item) => (item.learning_path_id ?? null) === (subject.learning_path_id ?? null))
      .sort(compareSort);
    const index = group.findIndex((item) => item.id === subject.id);
    const other = index + delta;
    if (other < 0 || other >= group.length) return;
    const ids = group.map((item) => item.id);
    [ids[index], ids[other]] = [ids[other], ids[index]];
    void reorder('subjects', ids);
  };

  const groups: { key: string | null; label: string; items: Subject[] }[] = [
    ...tax.paths.map((path) => ({
      key: path.id,
      label: path.name,
      items: tax.subjects.filter((subject) => subject.learning_path_id === path.id).sort(compareSort),
    })),
    {
      key: null,
      label: t('learning.ungrouped'),
      items: tax.subjects
        .filter((subject) => !subject.learning_path_id || !tax.paths.some((path) => path.id === subject.learning_path_id))
        .sort(compareSort),
    },
  ];

  return (
    <div>
      <PageHeader title={t('learning.title')} subtitle={t('learning.subtitle')} />

      <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold">{t('learning.paths')}</h2>
              <Button size="sm" variant="secondary" onClick={() => openPath()}>
                <Plus className="h-3.5 w-3.5" /> {t('learning.addPath')}
              </Button>
            </div>
            {tax.paths.length === 0 ? (
              <p className="text-xs text-soft">{t('learning.noPaths')}</p>
            ) : (
              <ul className="space-y-1">
                {tax.paths.map((path) => (
                  <li key={path.id} className="group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface/30">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: path.color ?? 'var(--c-chart-1)' }} />
                    <span className="min-w-0 flex-1 truncate text-sm" title={path.description ?? ''}>
                      {path.name}
                    </span>
                    <span className="text-xs text-soft">
                      {tax.subjects.filter((subject) => subject.learning_path_id === path.id).length}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        openSubject();
                        setEditor({
                          kind: 'subject',
                          name: '',
                          description: '',
                          color: SWATCHES[0],
                          pathId: path.id,
                        });
                      }}
                      className="rounded p-1 text-soft hover:bg-surface/60 hover:text-ink"
                      title={t('learning.addSubject')}
                      aria-label={t('learning.addSubject')}
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openPath(path)}
                      className="rounded p-1 text-soft hover:bg-surface/60 hover:text-ink"
                      title={t('common.edit')}
                      aria-label={t('common.edit')}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void removePath(path)}
                      className="rounded p-1 text-soft hover:bg-danger/20 hover:text-danger"
                      title={t('common.delete')}
                      aria-label={t('common.delete')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold">{t('learning.subjects')}</h2>
              <Button size="sm" variant="secondary" onClick={() => openSubject()}>
                <Plus className="h-3.5 w-3.5" /> {t('learning.addSubject')}
              </Button>
            </div>
            {tax.subjects.length === 0 ? (
              <EmptyState title={t('learning.noSubjects')} />
            ) : (
              <div className="space-y-3">
                {groups
                  .filter((group) => group.items.length > 0)
                  .map((group) => (
                    <div key={group.key ?? 'none'}>
                      <p className="mb-1 px-1 text-xs font-medium uppercase tracking-wide text-soft/80">{group.label}</p>
                      <ul className="space-y-0.5">
                        {group.items.map((subject) => (
                          <li key={subject.id} className="group flex items-center gap-1 rounded-lg hover:bg-surface/30">
                            <button
                              type="button"
                              onClick={() => setSelectedSubjectId(subject.id)}
                              className={cx(
                                'flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-2 text-start text-sm',
                                selectedSubject?.id === subject.id ? 'lens text-ink' : 'text-soft hover:text-ink',
                              )}
                            >
                              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: subjectAccentById(tax.subjects, subject.id) }} />
                              <span className="truncate">{subject.name}</span>
                              <span className="ms-auto text-xs text-soft">
                                {tax.topics.filter((topic) => topic.subject_id === subject.id).length}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => moveSubject(subject, -1)}
                              className="rounded p-1 text-soft opacity-60 hover:bg-surface/60 hover:text-ink group-hover:opacity-100"
                              title={t('learning.moveUp')}
                              aria-label={t('learning.moveUp')}
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveSubject(subject, 1)}
                              className="rounded p-1 text-soft opacity-60 hover:bg-surface/60 hover:text-ink group-hover:opacity-100"
                              title={t('learning.moveDown')}
                              aria-label={t('learning.moveDown')}
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
              </div>
            )}
          </Card>
        </div>

        <Card>
          {!selectedSubject ? (
            <EmptyState title={t('learning.selectSubject')} />
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-surface/50 pb-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-3 rounded-full" style={{ backgroundColor: subjectAccentById(tax.subjects, selectedSubject.id) }} />
                    <h2 className="truncate text-base font-semibold">{selectedSubject.name}</h2>
                  </div>
                  <p className="mt-0.5 text-xs text-soft">
                    {pathName(selectedSubject.learning_path_id)}
                    {selectedSubject.description ? ` · ${selectedSubject.description}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="secondary" onClick={() => openTopic()}>
                    <Plus className="h-3.5 w-3.5" /> {t('learning.addTopic')}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => openSubject(selectedSubject)}>
                    <Pencil className="h-3.5 w-3.5" /> {t('common.edit')}
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => void removeSubject(selectedSubject)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
              <p className="mb-3 flex items-center gap-2 text-xs text-soft">
                <Badge>{t('learning.parentTopic')}</Badge>
                {t('learning.hierarchyHint')}
              </p>
              {rootTopics.length === 0 ? (
                <EmptyState
                  title={t('learning.noTopics')}
                  action={
                    <Button size="sm" onClick={() => openTopic()}>
                      <Plus className="h-3.5 w-3.5" /> {t('learning.addTopic')}
                    </Button>
                  }
                />
              ) : (
                <ul>
                  {rootTopics.map((topic) => (
                    <TopicNode
                      key={topic.id}
                      topic={topic}
                      depth={0}
                      topics={subjectTopics}
                      siblings={rootTopics}
                      onAddChild={(parentId) => openTopic(undefined, parentId)}
                      onEdit={(item) => openTopic(item)}
                      onDelete={(item) => void removeTopic(item)}
                      onMove={(ids) => void reorder('topics', ids)}
                    />
                  ))}
                </ul>
              )}
            </>
          )}
        </Card>
      </div>

      <Modal
        open={editor !== null}
        onClose={() => setEditor(null)}
        title={
          editor?.kind === 'path'
            ? t('learning.pathForm')
            : editor?.kind === 'subject'
              ? t('learning.subjectForm')
              : t('learning.topicForm')
        }
      >
        {editor ? (
          <form onSubmit={save} className="space-y-3">
            <Field label={t('learning.nameLabel')} required>
              <Input
                value={editor.name}
                onChange={(e) => setEditor({ ...editor, name: e.target.value })}
                maxLength={200}
                autoFocus
                required
                placeholder={
                  editor.kind === 'path'
                    ? t('learning.pathNamePlaceholder')
                    : editor.kind === 'subject'
                      ? t('learning.subjectNamePlaceholder')
                      : t('learning.topicNamePlaceholder')
                }
              />
            </Field>
            <Field label={t('learning.descriptionOpt')}>
              <Textarea
                value={editor.description}
                onChange={(e) => setEditor({ ...editor, description: e.target.value })}
                rows={2}
                maxLength={1000}
              />
            </Field>

            {editor.kind === 'subject' ? (
              <>
                <Field label={t('common.path')}>
                  <Select
                    value={editor.pathId}
                    onChange={(e) => setEditor({ ...editor, pathId: e.target.value })}
                  >
                    <option value="">{t('learning.ungrouped')}</option>
                    {tax.paths.map((path) => (
                      <option key={path.id} value={path.id}>
                        {path.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t('learning.color')}>
                  <Swatches value={editor.color} onChange={(color) => setEditor({ ...editor, color })} />
                </Field>
              </>
            ) : null}

            {editor.kind === 'path' ? (
              <Field label={t('learning.color')}>
                <Swatches value={editor.color} onChange={(color) => setEditor({ ...editor, color })} />
              </Field>
            ) : null}

            {editor.kind === 'topic' ? (
              <>
                <Field label={t('learning.parentTopic')}>
                  <Select value={editor.parentId} onChange={(e) => setEditor({ ...editor, parentId: e.target.value })}>
                    <option value="">{t('learning.noParent')}</option>
                    {flattenTopics(subjectTopics, selectedSubject?.id, editor.id).map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t('learning.estimatedMinutes')}>
                  <Input
                    type="number"
                    min={0}
                    max={100000}
                    value={editor.estimated}
                    onChange={(e) => setEditor({ ...editor, estimated: e.target.value })}
                  />
                </Field>
              </>
            ) : null}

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
