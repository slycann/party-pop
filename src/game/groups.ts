// Finding balloons that touch. Pure functions.

import { COLORS, CONFIG, type Color, type Power } from '../config';

export interface Piece {
  x: number;
  y: number;
  r: number;
  /** null for power-ups. */
  color: Color | null;
  power: Power | null;
}

export function touches(a: Piece, b: Piece): boolean {
  const reach = a.r + b.r + CONFIG.physics.touchGap;
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy <= reach * reach;
}

/** Everything linked to `start` by touch, through balloons of `color` and Rainbow balloons. */
export function flood<T extends Piece>(pieces: readonly T[], start: T, color: Color): T[] {
  const group = [start];
  const seen = new Set<T>(group);
  for (let i = 0; i < group.length; i++) {
    for (const p of pieces) {
      if (seen.has(p) || !(p.color === color || p.power === 'rainbow') || !touches(group[i], p)) continue;
      seen.add(p);
      group.push(p);
    }
  }
  return group;
}

/** The whole group `start` is part of. A Rainbow balloon goes with whichever color gives the biggest group. */
export function groupAt<T extends Piece>(pieces: readonly T[], start: T): T[] {
  if (start.color) return flood(pieces, start, start.color);
  if (start.power !== 'rainbow') return [start];
  let best: T[] = [start];
  for (const c of COLORS) {
    const g = flood(pieces, start, c);
    if (g.length > best.length) best = g;
  }
  return best;
}

/** An order to drag through a group: always on to the nearest balloon that touches one already picked. */
export function walk<T extends Piece>(group: readonly T[]): T[] {
  const left = new Set(group);
  // Start at the balloon with the fewest neighbors, usually an end.
  const neighbors = (p: T) => group.filter((q) => q !== p && touches(p, q)).length;
  let at = group.reduce((a, b) => (neighbors(b) < neighbors(a) ? b : a));
  const path = [at];
  left.delete(at);
  while (left.size) {
    const next = [...left].filter((p) => path.some((q) => touches(p, q)));
    if (!next.length) break;
    const from = at;
    at = next.reduce((a, b) => (Math.hypot(b.x - from.x, b.y - from.y) < Math.hypot(a.x - from.x, a.y - from.y) ? b : a));
    path.push(at);
    left.delete(at);
  }
  return path;
}

/** Every group big enough to pop, biggest first. A Rainbow balloon can be in several. */
export function allGroups<T extends Piece>(pieces: readonly T[]): T[][] {
  const out: T[][] = [];
  const seen = new Set<T>();
  for (const p of pieces) {
    if (!p.color || seen.has(p)) continue;
    const g = flood(pieces, p, p.color);
    for (const q of g) if (q.color) seen.add(q);
    if (g.length >= CONFIG.match.min) out.push(g);
  }
  return out.sort((a, b) => b.length - a.length);
}
