import type { Transition } from "motion/react";

/**
 * Locked Material 3 Expressive spring presets (mass: 1).
 * Do not invent ad-hoc transitions outside these tokens.
 */
export const fastSpatial: Transition = {
  type: "spring",
  stiffness: 800,
  damping: 34,
  mass: 1,
};

export const defaultSpatial: Transition = {
  type: "spring",
  stiffness: 380,
  damping: 31,
  mass: 1,
};

export const slowSpatial: Transition = {
  type: "spring",
  stiffness: 200,
  damping: 23,
  mass: 1,
};

export const fastEffects: Transition = {
  type: "spring",
  stiffness: 3800,
  damping: 123,
  mass: 1,
};

export const defaultEffects: Transition = {
  type: "spring",
  stiffness: 1600,
  damping: 80,
  mass: 1,
};

export const MOTION_SPRINGS = {
  fastSpatial,
  defaultSpatial,
  slowSpatial,
  fastEffects,
  defaultEffects,
} as const;
