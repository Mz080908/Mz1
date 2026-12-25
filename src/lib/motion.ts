/** Shared motion tokens. Keep in sync with the CSS variables in index.css. */
export const MOTION = {
  fast: 0.15,
  normal: 0.25,
  slow: 0.45,
  enter: 0.5,
  pillLead: 0.36,
  pillTrail: 0.55,
} as const;

export const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
export const SPRING_EASE: [number, number, number, number] = [0.34, 1.56, 0.64, 1];

export const TRANSITION = {
  fast: { duration: MOTION.fast, ease: EASE },
  normal: { duration: MOTION.normal, ease: EASE },
  slow: { duration: MOTION.slow, ease: EASE },
  enter: { duration: MOTION.enter, ease: EASE },
} as const;
