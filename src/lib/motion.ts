/** Shared motion tokens. Keep in sync with the CSS variables in index.css. */
export const MOTION = {
  fast: 0.15,
  normal: 0.25,
  slow: 0.45,
} as const;

export const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const TRANSITION = {
  fast: { duration: MOTION.fast, ease: EASE },
  normal: { duration: MOTION.normal, ease: EASE },
  slow: { duration: MOTION.slow, ease: EASE },
} as const;
