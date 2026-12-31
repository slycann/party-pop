// The living shape of each water balloon. The game treats balloons as circles; here each one gets a
// skin of points around it that is pressed flat where it meets a neighbor, the floor or the glass,
// bulges out where there is room (the water has to go somewhere), and jiggles on springs. No drawing.

import { CONFIG } from '../config';

export const POINTS = 40;
const COS = Float32Array.from({ length: POINTS }, (_, k) => Math.cos((k / POINTS) * Math.PI * 2));
const SIN = Float32Array.from({ length: POINTS }, (_, k) => Math.sin((k / POINTS) * Math.PI * 2));

const SPRING = 520; // how quickly it takes shape
const CALM = 11; // how quickly the jiggle dies down
const SKIN = 1500; // how tightly neighboring points hold together, so wobbles travel around
const STEP = 1 / 120;

export interface Blob {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  angle: number;
}

export interface Skin {
  /** Distance from the center to the skin in each direction, clockwise on screen from the right. */
  out: Float32Array;
  speed: Float32Array;
  goal: Float32Array;
  seen: number;
}

export class Jelly {
  private skins = new Map<number, Skin>();
  private frame = 0;
  private owed = 0;
  // Flat surfaces pressing on the balloon being worked on: direction and distance.
  private nx = new Float32Array(32);
  private ny = new Float32Array(32);
  private nd = new Float32Array(32);

  clear(): void {
    this.skins.clear();
  }

  skin(b: Blob): Skin {
    let s = this.skins.get(b.id);
    if (!s) {
      s = { out: new Float32Array(POINTS).fill(b.r), speed: new Float32Array(POINTS), goal: new Float32Array(POINTS), seen: 0 };
      // New ones are already sloshing: a different wobble for each.
      const a = b.id * 2.4;
      for (let k = 0; k < POINTS; k++) {
        const t = (k / POINTS) * Math.PI * 2;
        s.speed[k] = b.r * (2.6 * Math.sin(2 * t + a) + 1.5 * Math.sin(3 * t - a * 1.7));
      }
      this.skins.set(b.id, s);
    }
    return s;
  }

  /** Shoves the skin of nearby balloons, for a pop at (x, y). */
  knock(blobs: readonly Blob[], x: number, y: number, reach: number, force: number): void {
    for (const b of blobs) {
      const dx = x - b.x;
      const dy = y - b.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d > reach) continue;
      const s = this.skin(b);
      const f = force * (1 - d / reach);
      for (let k = 0; k < POINTS; k++) {
        // Dented on the side facing the pop, bulging on the far side.
        const facing = (COS[k] * dx + SIN[k] * dy) / d;
        s.speed[k] -= f * facing * Math.abs(facing);
      }
    }
  }

  update(blobs: readonly Blob[], dt: number): void {
    this.frame++;
    this.owed = Math.min(this.owed + dt, 0.05);
    const steps = Math.floor(this.owed / STEP);
    this.owed -= steps * STEP;
    for (const b of blobs) {
      const s = this.skin(b);
      s.seen = this.frame;
      if (!steps) continue;
      this.findGoal(b, blobs, s.goal);
      const { out, speed, goal } = s;
      for (let n = 0; n < steps; n++) {
        for (let k = 0; k < POINTS; k++) {
          const next = out[k + 1 === POINTS ? 0 : k + 1];
          const prev = out[k === 0 ? POINTS - 1 : k - 1];
          speed[k] += ((goal[k] - out[k]) * SPRING - speed[k] * CALM + (prev + next - 2 * out[k]) * SKIN * 0.5) * STEP;
        }
        for (let k = 0; k < POINTS; k++) {
          out[k] += speed[k] * STEP;
          // It can wobble, but not through what it's pressed against.
          const most = goal[k] * 1.16;
          const least = goal[k] * 0.72;
          if (out[k] > most) {
            out[k] = most;
            speed[k] *= -0.2;
          } else if (out[k] < least) {
            out[k] = least;
            speed[k] *= -0.2;
          }
        }
      }
    }
    for (const [id, s] of this.skins) if (s.seen !== this.frame) this.skins.delete(id);
  }

  /** The shape it would settle into right now. */
  private findGoal(b: Blob, blobs: readonly Blob[], goal: Float32Array): void {
    const { w, h } = CONFIG.field;
    const { nx, ny, nd } = this;
    let planes = 0;
    const press = (x: number, y: number, d: number) => {
      if (planes === nd.length) return;
      nx[planes] = x;
      ny[planes] = y;
      nd[planes++] = d;
    };
    for (const o of blobs) {
      if (o === b) continue;
      const dx = o.x - b.x;
      const dy = o.y - b.y;
      const near = (b.r + o.r) * 1.24;
      const d2 = dx * dx + dy * dy;
      if (d2 > near * near || d2 < 1) continue;
      const d = Math.sqrt(d2);
      // Two pressed-together balloons share a flat wall between them; the bigger one keeps more room.
      press(dx / d, dy / d, Math.max(b.r * 0.45, (d2 + b.r * b.r - o.r * o.r) / (2 * d) - 0.6));
    }
    const near = b.r * 1.3;
    if (b.x < near) press(-1, 0, Math.max(b.r * 0.5, b.x - 3));
    if (w - b.x < near) press(1, 0, Math.max(b.r * 0.5, w - b.x - 3));
    if (h - b.y < near) press(0, 1, Math.max(b.r * 0.5, h - b.y - 3));

    // On its own: plump at the bottom, narrowing to the knot, and stretched along its fall.
    const speed = Math.hypot(b.vx, b.vy);
    const stretch = Math.min(0.12, speed / 7000);
    const sx = speed > 1 ? b.vx / speed : 0;
    const sy = speed > 1 ? b.vy / speed : 0;
    const kx = Math.sin(b.angle);
    const ky = -Math.cos(b.angle);
    const full = Math.PI * b.r * b.r;
    const soft = b.r * 0.34; // how rounded the corners between flat sides are
    let size = 1;
    for (let pass = 0; ; pass++) {
      let area = 0;
      for (let k = 0; k < POINTS; k++) {
        const c = COS[k];
        const s = SIN[k];
        const toKnot = c * kx + s * ky;
        const along = c * sx + s * sy;
        const neck = toKnot > 0.8 ? ((toKnot - 0.8) / 0.2) ** 2 * 0.13 : 0;
        let r = b.r * size * (1 - 0.045 * toKnot + neck + stretch * (2 * along * along - 1));
        for (let p = 0; p < planes; p++) {
          const face = c * nx[p] + s * ny[p];
          if (face < 0.12) continue;
          const wall = nd[p] / face;
          // Smooth minimum, so flat sides blend into round ones.
          const blend = Math.max(0, soft - Math.abs(r - wall)) / soft;
          r = Math.min(r, wall) - blend * blend * soft * 0.25;
        }
        goal[k] = r;
        area += r * r;
      }
      if (pass === 2) return;
      // Water doesn't squash: whatever is pushed in has to come out somewhere else.
      area *= Math.PI / POINTS;
      size = Math.max(0.9, Math.min(1.3, size * Math.sqrt(full / area)));
    }
  }
}
