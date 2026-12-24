import { useCallback, useEffect, useState, type DependencyList } from 'react';
import { supabase } from './supabase';
import type { LearningPath, Subject, Topic } from './types';

export interface LoadResult<T> {
  data: T | null;
  loading: boolean;
  error: unknown;
  reload: () => void;
}

/** Small data-loading hook with loading/error states and a manual reload trigger. */
export function useLoad<T>(loader: () => Promise<T>, deps: DependencyList): LoadResult<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [tick, setTick] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(loader, deps);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    run()
      .then((result) => {
        if (alive) setData(result);
      })
      .catch((err) => {
        if (alive) setError(err);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [run, tick]);

  const reload = useCallback(() => setTick((value) => value + 1), []);
  return { data, loading, error, reload };
}

export const ROWS_PER_PAGE = 1000;

export interface PageResult<T> {
  data: T[] | null;
  error: unknown;
}

/**
 * Reads every row of a query in pages. Supabase returns at most 1000 rows per
 * request by default, so a single .limit(3000) is silently cut at 1000 rows.
 */
export async function fetchAllRows<T>(
  query: (from: number, to: number) => PromiseLike<PageResult<T>>,
  pageSize = ROWS_PER_PAGE,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await query(from, from + pageSize - 1);
    if (error) throw error;
    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  return rows;
}

export interface Taxonomy {
  paths: LearningPath[];
  subjects: Subject[];
  topics: Topic[];
}

export async function fetchTaxonomy(userId: string): Promise<Taxonomy> {
  const [pathsRes, subjectsRes, topicsRes] = await Promise.all([
    supabase.from('learning_paths').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
    supabase
      .from('subjects')
      .select('*')
      .eq('user_id', userId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase
      .from('topics')
      .select('*')
      .eq('user_id', userId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
  ]);
  if (pathsRes.error) throw pathsRes.error;
  if (subjectsRes.error) throw subjectsRes.error;
  if (topicsRes.error) throw topicsRes.error;
  return {
    paths: (pathsRes.data ?? []) as LearningPath[],
    subjects: (subjectsRes.data ?? []) as Subject[],
    topics: (topicsRes.data ?? []) as Topic[],
  };
}

export interface FlatTopic {
  id: string;
  label: string;
  depth: number;
  subjectId: string;
  parentId: string | null;
}

/** Flattens a topic tree into display order with depth markers. */
export function flattenTopics(topics: Topic[], subjectId?: string | null, excludeId?: string): FlatTopic[] {
  const pool = subjectId ? topics.filter((t) => t.subject_id === subjectId) : topics;
  const excluded = excludeId ? new Set([excludeId, ...descendantIds(topics, excludeId)]) : new Set<string>();
  const byParent = new Map<string | null, Topic[]>();
  for (const topic of pool) {
    if (excluded.has(topic.id)) continue;
    const key = topic.parent_topic_id && pool.some((p) => p.id === topic.parent_topic_id) ? topic.parent_topic_id : null;
    const list = byParent.get(key) ?? [];
    list.push(topic);
    byParent.set(key, list);
  }
  const out: FlatTopic[] = [];
  const walk = (parentId: string | null, depth: number) => {
    const children = (byParent.get(parentId) ?? []).sort(compareSort);
    for (const topic of children) {
      out.push({ id: topic.id, label: `${'— '.repeat(depth)}${topic.name}`, depth, subjectId: topic.subject_id, parentId: topic.parent_topic_id });
      walk(topic.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

export function compareSort(a: { sort_order: number; created_at: string; name: string }, b: { sort_order: number; created_at: string; name: string }): number {
  if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
  const byCreated = a.created_at.localeCompare(b.created_at);
  return byCreated !== 0 ? byCreated : a.name.localeCompare(b.name);
}

export function descendantIds(topics: Topic[], rootId: string): string[] {
  const result: string[] = [];
  const stack = [rootId];
  while (stack.length > 0) {
    const current = stack.pop() as string;
    for (const topic of topics) {
      if (topic.parent_topic_id === current && !result.includes(topic.id)) {
        result.push(topic.id);
        stack.push(topic.id);
      }
    }
  }
  return result;
}
