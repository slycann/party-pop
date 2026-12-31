// Scoring, streaks and levels. Pure functions.

import { COLORS, CONFIG, type Color } from '../config';

export function groupPoints(n: number): number {
  return n * (n - 1) * CONFIG.score.group;
}

function tier(streak: number) {
  return CONFIG.score.streakTiers.findLast((t) => streak >= t.at) ?? CONFIG.score.streakTiers[0];
}

export function streakMultiplier(streak: number): number {
  return tier(streak).mult;
}

/** Seconds to make the next pop before the streak runs out. Shorter as the multiplier grows. */
export function streakWindow(streak: number): number {
  return tier(streak).window;
}

/** Balloons to pop to finish this level. */
export function levelGoal(level: number): number {
  return CONFIG.levels.first + CONFIG.levels.more * (level - 1);
}

export function colorsAt(level: number): readonly Color[] {
  return COLORS.slice(0, CONFIG.levels.startColors + CONFIG.levels.extraColorsAt.filter((l) => level >= l).length);
}

/** Balloons per second. */
export function spawnRate(level: number): number {
  return Math.min(CONFIG.spawn.max, CONFIG.spawn.rate + CONFIG.spawn.perLevel * (level - 1));
}
