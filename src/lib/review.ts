import type { ReviewResult } from './types';

export interface ReviewState {
  intervalDays: number;
  ease: number;
  repetitions: number;
}

export interface ReviewSchedule extends ReviewState {
  dueAt: Date;
}

/**
 * Modular spaced-repetition scheduler (SM-2 style).
 * Kept as a pure function so the algorithm can be replaced without touching the UI or the database.
 */
export function scheduleNextReview(state: ReviewState, result: ReviewResult, now = new Date()): ReviewSchedule {
  const ease = clamp(state.ease, 1.3, 3.5);
  const interval = clamp(Math.round(state.intervalDays), 1, 365);
  let nextEase = ease;
  let nextInterval = 1;
  let repetitions = state.repetitions;

  switch (result) {
    case 'again':
      nextEase = ease - 0.2;
      nextInterval = 1;
      repetitions = 0;
      break;
    case 'hard':
      nextEase = ease - 0.15;
      nextInterval = Math.max(1, Math.round(interval * 1.2));
      repetitions = state.repetitions + 1;
      break;
    case 'good':
      nextInterval = state.repetitions === 0 ? 1 : Math.round(interval * ease);
      repetitions = state.repetitions + 1;
      break;
    case 'easy':
      nextEase = ease + 0.15;
      nextInterval = state.repetitions === 0 ? 2 : Math.round(interval * ease * 1.3);
      repetitions = state.repetitions + 1;
      break;
  }

  nextEase = clamp(round2(nextEase), 1.3, 3.5);
  nextInterval = clamp(nextInterval, 1, 365);
  return {
    intervalDays: nextInterval,
    ease: nextEase,
    repetitions,
    dueAt: new Date(now.getTime() + nextInterval * 86_400_000),
  };
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
