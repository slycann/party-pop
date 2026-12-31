// Splashes, confetti, rings and floating score text. All positions are in field units.

import { COLORS, HEX, type Color } from '../config';

interface Bit {
  kind: 'shred' | 'confetti' | 'drop';
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number;
  angle: number;
  size: number;
  color: string;
  life: number;
  max: number;
}
interface Ring {
  x: number;
  y: number;
  r0: number;
  r1: number;
  color: string;
  width: number;
  life: number;
  max: number;
  fill: boolean;
}
interface Label {
  x: number;
  y: number;
  text: string;
  sub: string;
  size: number;
  color: string;
  life: number;
  max: number;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const anyColor = () => HEX[COLORS[Math.floor(Math.random() * COLORS.length)]];
const MAX_BITS = 700;

export class Particles {
  private bits: Bit[] = [];
  private rings: Ring[] = [];
  private labels: Label[] = [];
  /** Fewer pieces for people who ask for less motion. */
  calm = false;

  clear(): void {
    this.bits = [];
    this.rings = [];
    this.labels = [];
  }

  /** A water balloon bursting: a flash, a spray of drops and a few scraps of rubber. */
  splash(x: number, y: number, r: number, color: Color | null): void {
    const hex = color ? HEX[color] : '#bfeaff';
    this.rings.push({ x, y, r0: r * 0.8, r1: r * 1.25, color: '#ffffff', width: 0, life: 0, max: 0.1, fill: true });
    this.ring(x, y, r * 0.7, r * 1.8, '#d8f4ff', r * 0.28, 0.3);
    const drops = this.calm ? 5 : 15;
    for (let i = 0; i < drops; i++) {
      const a = (i / drops) * Math.PI * 2 + rand(-0.25, 0.25);
      const v = rand(140, 620);
      // Half is plain water, half is tinted by the balloon.
      this.bit('drop', x + Math.cos(a) * r * rand(0.2, 0.8), y + Math.sin(a) * r * rand(0.2, 0.8), Math.cos(a) * v, Math.sin(a) * v - 170, r * rand(0.07, 0.2), i % 2 ? hex : '#c9f1ff', rand(0.4, 0.85));
    }
    const shreds = this.calm ? 1 : 4;
    for (let i = 0; i < shreds; i++) {
      const a = rand(0, Math.PI * 2);
      const v = rand(260, 560);
      this.bit('shred', x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, Math.cos(a) * v, Math.sin(a) * v - 80, r * rand(0.2, 0.36), hex, rand(0.35, 0.6));
    }
  }

  confetti(x: number, y: number, n: number, speed: number, up = 140): void {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2);
      const v = rand(0.3, 1) * speed;
      this.bit('confetti', x, y, Math.cos(a) * v, Math.sin(a) * v - up, rand(8, 14), anyColor(), rand(0.8, 1.6));
    }
  }

  /** Confetti raining from the top. */
  shower(w: number, n: number): void {
    for (let i = 0; i < (this.calm ? n / 4 : n); i++) this.bit('confetti', rand(0, w), rand(-260, -10), rand(-60, 60), rand(120, 360), rand(9, 16), anyColor(), rand(1.6, 2.8));
  }

  private bit(kind: Bit['kind'], x: number, y: number, vx: number, vy: number, size: number, color: string, max: number): void {
    if (this.bits.length >= MAX_BITS) this.bits.shift();
    this.bits.push({ kind, x, y, vx, vy, size, color, max, life: 0, angle: rand(0, 6.28), spin: rand(-12, 12) });
  }

  ring(x: number, y: number, r0: number, r1: number, color: string, width: number, max: number): void {
    this.rings.push({ x, y, r0, r1, color, width, max, life: 0, fill: false });
  }

  label(x: number, y: number, text: string, sub: string, size: number, color = '#ffffff'): void {
    this.labels.push({ x, y, text, sub, size, color, life: 0, max: sub ? 1.25 : 0.95 });
  }

  update(dt: number): void {
    for (const b of this.bits) {
      b.life += dt;
      const heavy = b.kind !== 'confetti';
      b.vy += (heavy ? 1500 : 520) * dt;
      const drag = Math.max(0, 1 - (heavy ? 1.5 : 2.6) * dt);
      b.vx *= drag;
      b.vy *= drag;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.angle += b.spin * dt;
    }
    for (const list of [this.rings, this.labels]) for (const e of list) e.life += dt;
    const alive = (e: { life: number; max: number }) => e.life < e.max;
    this.bits = this.bits.filter(alive);
    this.rings = this.rings.filter(alive);
    this.labels = this.labels.filter(alive);
  }

  draw(g: CanvasRenderingContext2D): void {
    for (const r of this.rings) {
      const t = r.life / r.max;
      const ease = 1 - (1 - t) ** 3;
      g.globalAlpha = (1 - t) * (r.fill ? 0.95 : 0.85);
      g.beginPath();
      g.arc(r.x, r.y, r.r0 + (r.r1 - r.r0) * ease, 0, Math.PI * 2);
      if (r.fill) {
        g.fillStyle = r.color;
        g.fill();
      } else {
        g.strokeStyle = r.color;
        g.lineWidth = Math.max(0.5, r.width * (1 - ease));
        g.stroke();
      }
    }
    for (const b of this.bits) {
      const t = b.life / b.max;
      g.globalAlpha = t > 0.7 ? (1 - t) / 0.3 : 1;
      g.fillStyle = b.color;
      g.save();
      g.translate(b.x, b.y);
      g.rotate(b.angle);
      if (b.kind === 'confetti') {
        g.scale(1, Math.cos(b.life * 11 + b.angle)); // flutter
        g.fillRect(-b.size / 2, -b.size / 3, b.size, b.size * 0.66);
      } else if (b.kind === 'drop') {
        // Longer the faster it flies, with a glint.
        g.rotate(Math.atan2(b.vy, b.vx) - b.angle);
        const long = 1 + Math.min(1.1, Math.hypot(b.vx, b.vy) / 700);
        const s = b.size * (1 - t * 0.5);
        g.globalAlpha *= 0.85;
        g.beginPath();
        g.ellipse(0, 0, s * long, s / Math.sqrt(long), 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = 'rgba(255, 255, 255, 0.85)';
        g.beginPath();
        g.arc(s * 0.3, -s * 0.25, s * 0.26, 0, Math.PI * 2);
        g.fill();
      } else {
        // A curled scrap of rubber.
        const s = b.size;
        g.beginPath();
        g.moveTo(-s, 0);
        g.quadraticCurveTo(0, -s * 0.9, s, -s * 0.1);
        g.quadraticCurveTo(0, s * 0.1, -s, 0);
        g.fill();
      }
      g.restore();
    }
    g.globalAlpha = 1;
  }

  /** Drawn on top of everything else. */
  drawLabels(g: CanvasRenderingContext2D, w: number): void {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    for (const l of this.labels) {
      const t = l.life / l.max;
      const grow = t < 0.12 ? 0.5 + (t / 0.12) * 0.65 : t < 0.2 ? 1.15 - ((t - 0.12) / 0.08) * 0.15 : 1;
      g.globalAlpha = t > 0.7 ? (1 - t) / 0.3 : 1;
      g.font = `700 ${l.size}px Fredoka, sans-serif`;
      const half = Math.max(g.measureText(l.text).width, l.sub ? g.measureText(l.sub).width * 0.6 : 0) / 2 + 12;
      const x = Math.max(half, Math.min(w - half, l.x));
      g.save();
      g.translate(x, Math.max(l.size, l.y - 70 * (1 - (1 - t) ** 2)));
      g.scale(grow, grow);
      const write = (text: string, size: number, y: number, color: string) => {
        g.font = `700 ${size}px Fredoka, sans-serif`;
        g.strokeStyle = 'rgba(43, 14, 92, 0.85)';
        g.lineWidth = size * 0.2;
        g.strokeText(text, 0, y);
        g.fillStyle = color;
        g.fillText(text, 0, y);
      };
      if (l.sub) write(l.sub, l.size * 0.6, -l.size * 0.82, '#ffe14d');
      write(l.text, l.size, 0, l.color);
      g.restore();
    }
    g.globalAlpha = 1;
  }
}
