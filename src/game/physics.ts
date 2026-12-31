// Water balloons as soft, heavy circles in a tank. Pure math, no drawing.
// They sink into whatever they press on; src/render/balloons.ts turns that into flattened, bulging shapes.

import { CONFIG } from '../config';

export interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  /** Which way the knot points: 0 is up. */
  angle: number;
  spin: number;
  /** Touched the floor, a wall or another balloon during the last step. */
  touching: boolean;
  /** Hardest knock during the last step, for landing sounds. */
  impact: number;
}

export function stepBodies(bodies: Body[], dt: number): void {
  const { substeps, gravity, drag, give, giveTank, contactDamping, friction, maxSpeed } = CONFIG.physics;
  const { w, h } = CONFIG.field;
  const dtS = dt / substeps;
  const slow = Math.max(0, 1 - drag * dtS);
  const damp = Math.min(0.5, contactDamping * dtS);
  const rub = Math.min(0.5, friction * dtS);
  const n = bodies.length;
  for (const b of bodies) {
    b.touching = false;
    b.impact = 0;
  }
  /** Push-back for sinking `deep` into something, as a change of speed over one substep. */
  const spring = (deep: number, r: number, soft: number) => gravity * (deep / (soft * r)) ** 2 * dtS;

  for (let s = 0; s < substeps; s++) {
    for (const b of bodies) {
      b.vy += gravity * dtS;
      b.vx *= slow;
      b.vy *= slow;
    }
    for (let i = 0; i < n; i++) {
      const a = bodies[i];
      for (let j = i + 1; j < n; j++) {
        const b = bodies[j];
        const reach = a.r + b.r;
        const dx = b.x - a.x;
        if (dx > reach || dx < -reach) continue;
        const dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= reach * reach) continue;
        const d = Math.sqrt(d2);
        // Two balloons in exactly the same spot: push them apart sideways.
        const nx = d > 1e-6 ? dx / d : i % 2 ? 1 : -1;
        const ny = d > 1e-6 ? dy / d : 0;
        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const vn = rvx * nx + rvy * ny;
        if (-vn > a.impact) a.impact = -vn;
        if (-vn > b.impact) b.impact = -vn;
        // Heavier balloons move less.
        const ma = a.r * a.r;
        const mb = b.r * b.r;
        const fa = (2 * mb) / (ma + mb);
        const fb = (2 * ma) / (ma + mb);
        const push = spring((reach - d) / 2, reach / 2, give) / 2 - (vn * damp) / 2;
        const tx = ((rvx - vn * nx) * rub) / 2;
        const ty = ((rvy - vn * ny) * rub) / 2;
        a.vx += (tx - nx * push) * fa;
        a.vy += (ty - ny * push) * fa;
        b.vx += (nx * push - tx) * fb;
        b.vy += (ny * push - ty) * fb;
        a.touching = b.touching = true;
      }
    }
    for (const b of bodies) {
      if (b.x < b.r) {
        if (-b.vx > b.impact) b.impact = -b.vx;
        b.vx += spring(b.r - b.x, b.r, giveTank) - b.vx * damp;
      } else if (b.x > w - b.r) {
        if (b.vx > b.impact) b.impact = b.vx;
        b.vx -= spring(b.x - (w - b.r), b.r, giveTank) + b.vx * damp;
      }
      if (b.y > h - b.r) {
        if (b.vy > b.impact) b.impact = b.vy;
        b.vy -= spring(b.y - (h - b.r), b.r, giveTank) + b.vy * damp;
        b.vx *= 1 - rub;
        b.touching = true;
      }
      const sp = Math.hypot(b.vx, b.vy);
      if (sp > maxSpeed) {
        b.vx *= maxSpeed / sp;
        b.vy *= maxSpeed / sp;
      }
      b.x += b.vx * dtS;
      b.y += b.vy * dtS;
    }
  }

  for (const b of bodies) {
    // Roll along when pushed; in the air, the heavy end swings down and the knot comes up.
    if (b.touching) b.spin += (b.vx / b.r - b.spin) * Math.min(1, 9 * dt);
    else b.spin += (-Math.sin(b.angle) * 14 - b.spin * 1.5) * dt;
    b.angle += b.spin * dt;
  }
}
