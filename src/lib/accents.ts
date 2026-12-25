/** Stable accent per subject, chosen from its id unless the subject has its own color. */
const SUBJECT_ACCENTS = [
  'var(--c-chart-1)',
  'var(--c-chart-2)',
  'var(--c-chart-3)',
  'var(--c-chart-4)',
  'var(--c-chart-5)',
  'var(--c-chart-6)',
  'var(--c-chart-7)',
];

/** Small deterministic string hash (FNV-1a style). */
function hashId(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

export function subjectAccent(subject: { id: string; color?: string | null } | null | undefined, fallbackId = ''): string {
  if (!subject) return SUBJECT_ACCENTS[hashId(fallbackId) % SUBJECT_ACCENTS.length];
  if (subject.color) return subject.color;
  return SUBJECT_ACCENTS[hashId(subject.id) % SUBJECT_ACCENTS.length];
}

export function subjectAccentById(
  subjects: { id: string; color?: string | null }[],
  id: string | null | undefined,
): string {
  if (!id) return SUBJECT_ACCENTS[hashId('') % SUBJECT_ACCENTS.length];
  return subjectAccent(subjects.find((subject) => subject.id === id) ?? null, id);
}
