// Draws the party: water balloons (WebGL, below) with knots, power-ups and effects on a plain canvas above.

import { CONFIG, HEX } from '../config';
import { streakMultiplier } from '../game/rules';
import type { Item, Party, PartyEvent } from '../game/party';
import { Balloons } from './balloons';
import { Jelly, POINTS, type Skin } from './jelly';
import { Particles } from './particles';
import { SPRITE_FRAME, type Sprites } from './sprites';

const { w: W, h: H, line: LINE } = CONFIG.field;
const PRAISE: [number, string][] = [
  [16, 'WOW!'],
  [12, 'Party time!'],
  [9, 'Fantastic!'],
  [7, 'Awesome!'],
  [5, 'Nice!'],
];

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export class View {
  readonly fx = new Particles();
  readonly jelly = new Jelly();
  /** The tank on screen, in CSS pixels. */
  box = { x: 0, y: 0, scale: 1 };
  /** A ghost finger showing a chain to try. */
  private hint: { path: Item[]; t: number } | null = null;
  private g: CanvasRenderingContext2D;
  private balloons: Balloons;
  private dpr = 1;
  private shake = 0;
  private t = 0;
  private calm = matchMedia('(prefers-reduced-motion: reduce)');

  constructor(
    private glCanvas: HTMLCanvasElement,
    private canvas: HTMLCanvasElement,
    private sprites: Sprites,
  ) {
    this.balloons = new Balloons(glCanvas, sprites.skins);
    this.g = canvas.getContext('2d')!;
  }

  /** Fits the tank into the window, inside the given margins. Returns its place on screen. */
  resize(width: number, height: number, inset: Insets): { x: number; y: number; w: number; h: number } {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    for (const c of [this.canvas, this.glCanvas]) {
      c.width = Math.round(width * this.dpr);
      c.height = Math.round(height * this.dpr);
    }
    const availW = width - inset.left - inset.right;
    const availH = height - inset.top - inset.bottom;
    const scale = Math.max(0.1, Math.min(availW / W, availH / H));
    this.box = { x: inset.left + (availW - W * scale) / 2, y: inset.top + (availH - H * scale) / 2, scale };
    return { x: this.box.x, y: this.box.y, w: W * scale, h: H * scale };
  }

  toField(clientX: number, clientY: number): { x: number; y: number } {
    return { x: (clientX - this.box.x) / this.box.scale, y: (clientY - this.box.y) / this.box.scale };
  }

  clear(): void {
    this.hint = null;
    this.fx.clear();
    this.jelly.clear();
  }

  /** Starts the effects for something that just happened in the game. */
  play(e: PartyEvent, party: Party): void {
    const fx = this.fx;
    fx.calm = this.calm.matches;
    switch (e.type) {
      case 'pop':
        fx.splash(e.x, e.y, e.r, e.color);
        this.jelly.knock(party.items, e.x, e.y, e.r * 3.4, 620);
        break;
      case 'score': {
        const praise = PRAISE.find(([n]) => e.count >= n)?.[1] ?? '';
        fx.label(e.x, e.y - 20, `+${e.points.toLocaleString()}`, praise, Math.min(84, 42 + e.count * 3));
        if (e.count >= 9) this.bump(7);
        break;
      }
      case 'pick':
        this.hint = null;
        this.jelly.knock(party.items, e.x, e.y, 60, 150);
        break;
      case 'hint':
        this.hint = { path: e.path, t: 0 };
        break;
      case 'nope':
        this.jelly.knock(party.items, e.x, e.y - 1, 70, 260);
        break;
      case 'made':
        fx.ring(e.x, e.y, 20, 150, '#ffe14d', 26, 0.5);
        break;
      case 'power':
        this.playPower(e, party);
        break;
      case 'level':
        fx.shower(W, 90);
        break;
      case 'over':
        this.bump(12);
        break;
    }
  }

  private playPower(e: Extract<PartyEvent, { type: 'power' }>, party: Party): void {
    const { x, y } = e;
    const fx = this.fx;
    if (e.power === 'bomb') {
      fx.ring(x, y, 30, 900, e.color ? HEX[e.color] : '#ffffff', 90, 0.7);
      fx.ring(x, y, 20, 520, '#ffffff', 50, 0.45);
      this.jelly.knock(party.items, x, y, 900, 900);
      this.bump(16);
    } else if (e.power === 'popper') {
      fx.ring(x, y, 30, CONFIG.powers.popperRadius * 1.25, '#ffe14d', 60, 0.45);
      fx.confetti(x, y, 50, 1000, 300);
      this.jelly.knock(party.items, x, y, 520, 1100);
      this.bump(11);
    } else if (e.power === 'cake') {
      fx.ring(x, y, 20, 320, '#ff9ecb', 40, 0.6);
      fx.label(x, y - 50, 'Cake break!', '', 60, '#ffd6ea');
    }
  }

  private bump(n: number): void {
    if (!this.calm.matches) this.shake = Math.max(this.shake, n);
  }

  draw(party: Party, dt: number): void {
    this.t += dt;
    this.fx.update(dt);
    this.jelly.update(party.items, dt);
    this.shake = Math.max(0, this.shake - dt * 40);
    const { g, dpr, box } = this;
    const k = box.scale * dpr;
    const ox = box.x * dpr + Math.sin(this.t * 71) * this.shake * k * 0.6;
    const oy = box.y * dpr + Math.cos(this.t * 57) * this.shake * k * 0.6;

    const picked = new Set(party.picked);
    const next = new Set(party.next);
    const pulse = 0.2 + 0.12 * Math.sin(this.t * 9);

    this.balloons.draw(party.items, this.jelly, k, ox, oy, (i) => ({
      size: Math.min(1, 0.55 + i.age * 4),
      glow: picked.has(i) ? 0.75 : next.has(i) ? pulse : 0,
      shift: this.wiggle(i),
    }));

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.setTransform(k, 0, 0, k, ox, oy);
    g.imageSmoothingQuality = 'high';
    g.save();
    g.beginPath();
    g.roundRect(0, -400, W, H + 400, 34); // open at the top, where they fall in
    g.clip();
    for (const i of party.items) this.drawExtras(i, party);
    g.restore();
    const danger = party.over ? 0 : party.danger / CONFIG.danger.limit;
    this.drawLine(danger);
    if (picked.size) this.drawChain(party);
    else this.drawHint(dt);
    this.fx.draw(g);
    if (danger > 0.12) this.drawWarning(danger);
    if (picked.size) this.drawTally(party);
    this.fx.drawLabels(g, W);
  }

  private wiggle(i: Item): number {
    return i.wiggle > 0 ? Math.sin(this.t * 38) * 5 * Math.min(1, i.wiggle * 3) : 0;
  }

  /** The knot, and whatever is floating inside. */
  private drawExtras(i: Item, party: Party): void {
    const { g, sprites } = this;
    const skin = this.jelly.skin(i);
    const size = Math.min(1, 0.55 + i.age * 4);
    const x = i.x + this.wiggle(i);
    if (i.power && i.power !== 'rainbow') {
      const glow = i.power === 'bomb' ? HEX[party.bombColor(i)] : '#fff3a0';
      const r = i.r * (0.86 + 0.06 * Math.sin(this.t * 5 + i.id));
      const light = g.createRadialGradient(x, i.y, 0, x, i.y, r);
      light.addColorStop(0, glow);
      light.addColorStop(1, 'rgba(255, 255, 255, 0)');
      g.globalAlpha = 0.55;
      g.fillStyle = light;
      g.beginPath();
      g.arc(x, i.y, r, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;
      g.save();
      g.translate(x, i.y + Math.sin(this.t * 2.2 + i.id) * i.r * 0.04);
      g.rotate(Math.sin(this.t * 1.7 + i.id * 2) * 0.1);
      const s = i.r * 0.78 * SPRITE_FRAME * size;
      g.drawImage(i.power === 'bomb' ? sprites.bomb[party.bombColor(i)] : sprites[i.power], -s, -s, s * 2, s * 2);
      g.restore();
    }
    const reach = edge(skin, i.angle - Math.PI / 2) * size;
    const name = i.color ?? (i.power === 'rainbow' ? 'rainbow' : 'clear');
    const r = i.r * size;
    g.save();
    g.translate(x + Math.sin(i.angle) * (reach - r * 0.05), i.y - Math.cos(i.angle) * (reach - r * 0.05));
    g.rotate(i.angle);
    // The picture shows 0.26 either side of the knot, from 0.12 below its base to 0.40 above.
    g.drawImage(sprites.knot[name], -0.26 * r, -0.4 * r, 0.52 * r, 0.52 * r);
    g.restore();
  }

  /** The line the pile mustn't stay above. */
  private drawLine(danger: number): void {
    const { g } = this;
    const alarm = danger > 0 ? 0.5 + 0.5 * Math.sin(this.t * 14) : 0;
    if (danger > 0) {
      const red = g.createLinearGradient(0, 0, 0, LINE * 2.6);
      red.addColorStop(0, `rgba(255, 40, 90, ${0.2 + 0.4 * danger * (0.6 + 0.4 * alarm)})`);
      red.addColorStop(1, 'rgba(255, 40, 90, 0)');
      g.fillStyle = red;
      g.beginPath();
      g.roundRect(0, 0, W, LINE * 2.6, [34, 34, 0, 0]);
      g.fill();
    }
    g.setLineDash([22, 16]);
    g.lineCap = 'round';
    g.lineWidth = danger > 0 ? 7 : 4;
    g.strokeStyle = danger > 0 ? `rgba(255, ${90 + alarm * 120}, ${120 + alarm * 60}, 1)` : 'rgba(255, 255, 255, 0.45)';
    g.beginPath();
    g.moveTo(20, LINE);
    g.lineTo(W - 20, LINE);
    g.stroke();
    g.setLineDash([]);
  }

  private drawWarning(danger: number): void {
    const { g } = this;
    const text = `Too full! ${Math.max(1, Math.ceil((1 - danger) * CONFIG.danger.limit))}`;
    g.globalAlpha = Math.min(1, danger * 4);
    g.font = '700 58px Fredoka, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = 14;
    g.strokeStyle = '#b3003f';
    g.strokeText(text, W / 2, LINE + 70);
    g.fillStyle = '#fff';
    g.fillText(text, W / 2, LINE + 70);
    g.globalAlpha = 1;
  }

  /** The picked balloons, outlined and strung together, with a line on to the finger. */
  private drawChain(party: Party): void {
    const { g } = this;
    const { picked, links, finger } = party;
    const color = party.chainColor ? HEX[party.chainColor] : '#ff9ecb';
    g.lineCap = g.lineJoin = 'round';
    g.lineWidth = 5;
    g.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    for (const i of picked) {
      const { out } = this.jelly.skin(i);
      g.beginPath();
      for (let k = 0; k < POINTS; k++) {
        const a = (k / POINTS) * Math.PI * 2;
        g.lineTo(i.x + Math.cos(a) * out[k], i.y + Math.sin(a) * out[k]);
      }
      g.closePath();
      g.stroke();
    }
    const last = picked[picked.length - 1];
    if (finger && Math.hypot(finger.x - last.x, finger.y - last.y) > last.r * 0.5) {
      g.globalAlpha = 0.45;
      g.lineWidth = 9;
      g.beginPath();
      g.moveTo(last.x, last.y);
      g.lineTo(finger.x, finger.y);
      g.stroke();
      g.globalAlpha = 1;
    }
    for (const [width, style] of [[20, '#ffffff'], [10, color]] as const) {
      g.lineWidth = width;
      g.strokeStyle = g.fillStyle = style;
      g.beginPath();
      for (const [a, b] of links) {
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
      }
      g.stroke();
      for (const i of picked) {
        g.beginPath();
        g.arc(i.x, i.y, width * 0.8, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  /** Above the finger: how far to 3, then what the chain is worth and what it will leave behind. */
  private drawTally(party: Party): void {
    const { g } = this;
    const n = party.picked.length;
    const at = party.finger ?? party.picked[n - 1];
    const enough = n >= CONFIG.match.min;
    const reward = party.rewardFor(n);
    const text = `+${(party.chainPoints * streakMultiplier(party.streak + 1)).toLocaleString()}`;
    const sub = reward === 'bomb' ? '+ Color Bomb!' : reward ? '+ power-up!' : '';
    g.font = '700 46px Fredoka, sans-serif';
    const w = enough ? Math.max(g.measureText(text).width, sub ? 190 : 0) + 52 : 148;
    const h = sub ? 104 : 68;
    const x = Math.max(w / 2 + 6, Math.min(W - w / 2 - 6, at.x));
    // Clear of the finger, and of the chain where it reaches up past the finger.
    const tops = party.picked.filter((i) => Math.abs(i.x - x) < w / 2 + i.r).map((i) => i.y - i.r);
    const y = Math.max(h / 2 + 6, Math.min(at.y - 100, ...tops) - h / 2 - 14);
    g.fillStyle = 'rgba(38, 12, 92, 0.8)';
    g.strokeStyle = reward ? '#ffe14d' : 'rgba(255, 255, 255, 0.9)';
    g.lineWidth = 5;
    g.beginPath();
    g.roundRect(x - w / 2, y - h / 2, w, h, 34);
    g.fill();
    g.stroke();
    if (!enough) {
      for (let k = 0; k < CONFIG.match.min; k++) {
        g.fillStyle = k < n ? '#ffffff' : 'rgba(255, 255, 255, 0.28)';
        g.beginPath();
        g.arc(x + (k - 1) * 38, y, 12, 0, Math.PI * 2);
        g.fill();
      }
      return;
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    g.fillText(text, x, y + (sub ? -19 : 3));
    if (!sub) return;
    g.font = '700 27px Fredoka, sans-serif';
    g.fillStyle = '#ffe14d';
    g.fillText(sub, x, y + 26);
  }

  /** A ghost finger slides along a chain nobody has spotted yet. */
  private drawHint(dt: number): void {
    const { hint, g } = this;
    if (!hint) return;
    hint.t += dt;
    const at = hint.t / 0.24;
    const end = hint.path.length - 1;
    if (at > end + 2.5 || hint.path.some((i) => i.popAt)) {
      this.hint = null;
      return;
    }
    const reached = Math.min(at, end);
    const k = Math.min(end - 1, Math.floor(reached));
    const [a, b] = [hint.path[k], hint.path[k + 1]];
    const x = a.x + (b.x - a.x) * (reached - k);
    const y = a.y + (b.y - a.y) * (reached - k);
    g.globalAlpha = Math.min(1, at * 3, (end + 2.5 - at) / 1.5);
    g.lineCap = g.lineJoin = 'round';
    g.lineWidth = 14;
    g.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    g.beginPath();
    for (const i of hint.path.slice(0, k + 1)) g.lineTo(i.x, i.y);
    g.lineTo(x, y);
    g.stroke();
    g.fillStyle = 'rgba(255, 255, 255, 0.95)';
    g.beginPath();
    g.arc(x, y, 25, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 1;
  }
}

/** How far the skin is from the center in the direction `angle`. */
function edge(s: Skin, angle: number): number {
  const at = ((((angle / (Math.PI * 2)) % 1) + 1) % 1) * POINTS;
  const k = Math.floor(at);
  const f = at - k;
  return s.out[k % POINTS] * (1 - f) + s.out[(k + 1) % POINTS] * f;
}
