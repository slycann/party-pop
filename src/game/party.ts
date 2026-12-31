// The whole game with no drawing or sound: balloons fall, a finger dragged across them pops them, the pile overflows.
// The screen reads its state each frame and plays the events it reports.

import { COLORS, CONFIG, type Color, type Power } from '../config';
import { allGroups, groupAt, touches, walk, type Piece } from './groups';
import { stepBodies, type Body } from './physics';
import { Rng } from './rng';
import { colorsAt, groupPoints, levelGoal, spawnRate, streakMultiplier, streakWindow } from './rules';

export interface Item extends Body, Piece {
  id: number;
  age: number;
  /** Seconds it has been resting on something. */
  rest: number;
  /** Game time when it will pop, or 0. Popping balloons can't be picked again. */
  popAt: number;
  /** Time left on a "no match" or hint wiggle. */
  wiggle: number;
  /** Set when a blast reaches a power-up, so it goes off in turn. */
  chained: boolean;
}

export type PartyEvent =
  | { type: 'pop'; x: number; y: number; r: number; color: Color | null; power: Power | null; order: number }
  | { type: 'score'; x: number; y: number; points: number; count: number; mult: number; streak: number }
  | { type: 'pick'; count: number; x: number; y: number }
  | { type: 'nope'; x: number; y: number }
  | { type: 'hint'; path: Item[] }
  | { type: 'power'; power: Power; x: number; y: number; color: Color | null }
  | { type: 'made'; power: Power; x: number; y: number }
  | { type: 'land'; speed: number }
  | { type: 'level'; level: number; newColor: Color | null }
  | { type: 'streakLost' }
  | { type: 'over' };

export interface Stats {
  score: number;
  level: number;
  popped: number;
  bestGroup: number;
  bestStreak: number;
  seconds: number;
}

const TICK = 1 / 60;

export class Party {
  items: Item[] = [];
  events: PartyEvent[] = [];
  time = 0;
  score = 0;
  level = 1;
  popped = 0;
  /** Pops counted toward the next level. */
  levelPops = 0;
  bestGroup = 0;
  bestStreak = 0;
  streak = 0;
  /** Seconds left to keep the streak going. */
  streakLeft = 0;
  /** Seconds left on the Birthday Cake (no new balloons). */
  cakeLeft = 0;
  /** Seconds the pile has been over the line. */
  danger = 0;
  over = false;
  /** The chain being dragged, in the order picked, and which balloon each one was reached from. */
  picked: Item[] = [];
  links: [Item, Item][] = [];
  /** Where the finger is, while it's down. */
  finger: { x: number; y: number } | null = null;
  /** Balloons still to come in the opening rush. */
  private opening = CONFIG.spawn.opening;
  private spawnDebt = 0;
  private lastX = -999;
  private nextId = 1;
  private acc = 0;
  private idle = 0;
  /** Seconds with nothing to match, and until the next look. */
  private stuck = 0;
  private lookWait = 0;
  private bombClock = 0;
  /** Seconds until a Color Bomb falls in by itself. */
  private bombIn: number;
  private bombColors = new Map<number, Color>();
  private rng: Rng;

  constructor(seed = (Math.random() * 2 ** 32) >>> 0) {
    this.rng = new Rng(seed);
    this.bombIn = this.nextBomb();
  }

  get stats(): Stats {
    const { score, level, popped, bestGroup, bestStreak } = this;
    return { score, level, popped, bestGroup, bestStreak, seconds: Math.round(this.time * 10) / 10 };
  }

  get multiplier(): number {
    return streakMultiplier(this.streak);
  }

  /** Shows the first hint early, for someone new. */
  hintSoon(): void {
    this.idle = CONFIG.hintAfter - 3;
  }

  /** Balloons that aren't already popping. */
  get live(): Item[] {
    return this.items.filter((i) => !i.popAt);
  }

  /** Moves the game on by real seconds, in fixed ticks so every device plays the same. */
  update(dt: number): void {
    this.acc += Math.min(dt, 0.1);
    while (this.acc >= TICK && !this.over) {
      this.acc -= TICK;
      this.tick(TICK);
    }
  }

  itemAt(x: number, y: number): Item | null {
    let best: Item | null = null;
    let bestD = Infinity;
    for (const i of this.items) {
      if (i.popAt) continue;
      const d = Math.hypot(i.x - x, i.y - y) - i.r;
      if (d < CONFIG.match.fingerGap && d < bestD) {
        best = i;
        bestD = d;
      }
    }
    return best;
  }

  // --- the finger ---

  /** Finger down. A power-up goes off right away; on a balloon it starts a chain. Returns true if it used a power-up. */
  press(x: number, y: number): boolean {
    this.cancel();
    if (this.over) return false;
    const hit = this.itemAt(x, y);
    if (hit?.power && hit.power !== 'rainbow') {
      this.extendStreak();
      this.usePower(hit, 0);
      return true;
    }
    this.finger = { x, y };
    this.reach();
    return false;
  }

  /** Finger moved. Picks up everything it crossed on the way, however fast it went. */
  drag(x: number, y: number): void {
    if (!this.finger || this.over) return;
    const from = this.finger;
    const steps = Math.max(1, Math.ceil(Math.hypot(x - from.x, y - from.y) / 12));
    for (let s = 1; s <= steps; s++) {
      this.finger = { x: from.x + ((x - from.x) * s) / steps, y: from.y + ((y - from.y) * s) / steps };
      this.reach();
    }
  }

  /** Finger up: the chain pops if it's long enough. Returns true if it did. */
  release(): boolean {
    const chain = this.picked;
    const n = chain.length;
    const points = this.chainPoints;
    this.cancel();
    if (this.over || !n) return false;
    const end = chain[n - 1];
    if (n < CONFIG.match.min) {
      // Too short. It costs nothing, and if there's a longer chain here, that wiggles.
      const group = groupAt(this.live, chain[0]);
      for (const i of group.length >= CONFIG.match.min ? group : chain) i.wiggle = 0.4;
      this.emit({ type: 'nope', x: end.x, y: end.y });
      return false;
    }
    this.extendStreak();
    this.bestGroup = Math.max(this.bestGroup, n);
    this.addScore(points, n, end.x, end.y);
    chain.forEach((i, k) => (i.popAt = this.time + k * CONFIG.match.chainDelay + 0.0001));
    const reward = this.rewardFor(n);
    if (reward) this.leavePower(reward === 'bomb' ? 'bomb' : this.randomPower(), end.x, end.y);
    return true;
  }

  /** Drops the chain without popping it. */
  cancel(): void {
    this.finger = null;
    this.picked = [];
    this.links = [];
  }

  /** What the chain is worth before the streak multiplier. */
  get chainPoints(): number {
    return groupPoints(this.picked.length);
  }

  /** What a chain of n leaves behind, if there's room in the tank for it. */
  rewardFor(n: number): 'bomb' | 'power' | null {
    if (n < CONFIG.powers.makeAt || !this.roomForPower) return null;
    return n >= CONFIG.powers.bombAt ? 'bomb' : 'power';
  }

  /** Power-ups the chain is about to use up don't count. */
  private get roomForPower(): boolean {
    return this.live.filter((i) => i.power && !this.picked.includes(i)).length < CONFIG.powers.maxInTank;
  }

  /** The chain's color, or null while it's only Rainbow balloons. */
  get chainColor(): Color | null {
    return this.picked.find((i) => i.color)?.color ?? null;
  }

  /** Balloons the chain could go to next. */
  get next(): Item[] {
    if (!this.picked.length) return [];
    return this.live.filter((i) => this.fits(i));
  }

  private fits(i: Item): boolean {
    if (this.picked.includes(i) || (i.power && i.power !== 'rainbow')) return false;
    const color = this.chainColor;
    return (!color || !i.color || i.color === color) && this.picked.some((p) => touches(p, i));
  }

  /** Picks whatever is under the finger, if it fits the chain. Other balloons are ignored, so a wobbly line is fine. */
  private reach(): void {
    const { finger, picked } = this;
    if (!finger) return;
    const depth = (i: Item) => i.r - Math.hypot(i.x - finger.x, i.y - finger.y);
    const under = this.live.filter((i) => (!i.power || i.power === 'rainbow') && depth(i) > -CONFIG.match.fingerGap).sort((a, b) => depth(b) - depth(a));
    if (!under.length) return;
    if (!picked.length) return this.pick(under[0], null);
    for (const i of under) {
      if (!this.fits(i)) continue;
      // Link it to the balloon before it if they touch, or else to the nearest one that does.
      const near = [...picked].reverse().filter((p) => touches(p, i));
      const last = picked[picked.length - 1];
      this.pick(i, near[0] === last ? last : near.reduce((a, b) => (Math.hypot(b.x - i.x, b.y - i.y) < Math.hypot(a.x - i.x, a.y - i.y) ? b : a)));
    }
    // Started on the wrong balloon? Moving well onto another one starts there instead.
    const top = under[0];
    if (this.picked.length === 1 && top !== this.picked[0] && depth(top) > top.r * 0.45) {
      this.picked = [];
      this.links = [];
      this.pick(top, null);
    }
  }

  private pick(i: Item, from: Item | null): void {
    this.picked.push(i);
    if (from) this.links.push([from, i]);
    this.idle = 0;
    if (this.streak) this.streakLeft = Math.max(this.streakLeft, CONFIG.match.pickGrace);
    this.emit({ type: 'pick', count: this.picked.length, x: i.x, y: i.y });
  }

  /** The pile keeps moving under a finger that's holding still, and blasts can take balloons out of the chain. */
  private holdChain(): void {
    if (!this.finger) return;
    if (this.picked.some((i) => i.popAt)) {
      this.picked = this.picked.filter((i) => !i.popAt);
      this.links = this.links.filter(([a, b]) => !a.popAt && !b.popAt);
    }
    this.reach();
  }

  // --- each tick ---

  private tick(dt: number): void {
    this.time += dt;
    this.idle += dt;
    this.cakeLeft = Math.max(0, this.cakeLeft - dt);
    if (this.streak && (this.streakLeft -= dt) <= 0) this.loseStreak();

    this.popDue();
    this.spawn(dt);
    this.cycleBombs(dt);
    stepBodies(this.items, dt);
    for (const i of this.items) this.settle(i, dt);
    this.holdChain();
    this.help(dt);
    this.checkLine(dt);
  }

  private popDue(): void {
    const due = this.items.filter((i) => i.popAt && i.popAt <= this.time);
    if (!due.length) return;
    this.items = this.items.filter((i) => !due.includes(i));
    due.forEach((i, order) => {
      this.emit({ type: 'pop', x: i.x, y: i.y, r: i.r, color: i.color, power: i.power, order });
      this.countPop();
      for (const o of this.items) {
        const dx = o.x - i.x;
        const dy = o.y - i.y;
        const d = Math.hypot(dx, dy) || 1;
        const reach = (o.r + i.r) * 1.5;
        if (d > reach) continue;
        const kick = CONFIG.physics.popKick * (1 - d / reach);
        o.vx += (dx / d) * kick;
        o.vy += (dy / d) * kick;
      }
      if (i.chained && i.power && i.power !== 'rainbow') this.firePower(i);
    });
  }

  private spawn(dt: number): void {
    let rate: number;
    if (this.opening > 0) rate = CONFIG.spawn.openingRate;
    else if (this.cakeLeft > 0) rate = 0;
    else rate = spawnRate(this.level) * (this.items.length < CONFIG.spawn.lowPile ? CONFIG.spawn.lowPileBoost : 1);
    if (this.opening <= 0 && !this.live.some((i) => i.power === 'bomb')) this.bombIn -= dt;
    this.spawnDebt += rate * dt;
    while (this.spawnDebt >= 1) {
      this.spawnDebt -= 1;
      if (this.opening > 0) this.opening--;
      // Now and then a bomb takes a balloon's place, so it doesn't make the pile any higher.
      if (this.bombIn <= 0 && this.roomForPower) {
        const bomb = this.drop('bomb');
        this.bombIn = this.nextBomb();
        this.emit({ type: 'made', power: 'bomb', x: bomb.x, y: 0 });
      } else this.drop(null);
    }
  }

  private nextBomb(): number {
    const [from, to] = CONFIG.spawn.bombEvery;
    return this.rng.range(from, to);
  }

  private drop(power: Power | null): Item {
    const r = power ? CONFIG.balloon.powerRadius : this.rng.pick(CONFIG.balloon.radii);
    // Spread them out: avoid landing right where the last one did.
    let x = 0;
    for (let tries = 0; tries < 4; tries++) {
      x = this.rng.range(r, CONFIG.field.w - r);
      if (Math.abs(x - this.lastX) > 130) break;
    }
    this.lastX = x;
    // Start above the field, clear of anything still on its way in.
    let y = -r - this.rng.range(10, 60);
    for (const i of this.items) if (i.y < r * 2 && Math.abs(i.x - x) < i.r + r) y = Math.min(y, i.y - i.r - r - 4);
    return this.add(power, x, y, r, this.rng.range(-40, 40), 260);
  }

  /** Mostly random, sometimes the color of the balloon on top of the pile right below. */
  private spawnColor(x: number): Color {
    const colors = colorsAt(this.level);
    if (this.rng.next() < CONFIG.spawn.kindness) {
      let under: Item | null = null;
      for (const i of this.items) if (i.color && i.rest > 0 && Math.abs(i.x - x) < i.r && (!under || i.y < under.y)) under = i;
      if (under?.color) return under.color;
    }
    return this.rng.pick(colors);
  }

  private add(power: Power | null, x: number, y: number, r: number, vx: number, vy: number): Item {
    const item: Item = {
      id: this.nextId++, x, y, vx, vy, r, power,
      // Only plain balloons have a color for matching; a bomb's is kept in bombColors.
      color: power ? null : this.spawnColor(x),
      angle: this.rng.range(-1, 1), spin: this.rng.range(-1.5, 1.5),
      touching: false, impact: 0, age: 0, rest: 0, popAt: 0, wiggle: 0, chained: false,
    };
    if (power === 'bomb') this.bombColors.set(item.id, this.rng.pick(colorsAt(this.level)));
    this.items.push(item);
    return item;
  }

  private settle(i: Item, dt: number): void {
    i.age += dt;
    i.wiggle = Math.max(0, i.wiggle - dt);
    const speed = Math.hypot(i.vx, i.vy);
    if (i.touching && i.rest === 0 && i.impact > 150) this.emit({ type: 'land', speed: i.impact });
    i.rest = i.touching && speed < 160 ? i.rest + dt : i.touching ? i.rest : 0;
  }

  private help(dt: number): void {
    if (this.idle > CONFIG.hintAfter) {
      const g = allGroups(this.live)[0];
      if (g && !this.picked.length) {
        for (const i of g) i.wiggle = 0.7;
        this.emit({ type: 'hint', path: walk(g).slice(0, 6) });
      }
      this.idle = CONFIG.hintAfter - 2.5; // and again a little later
    }
    // Twice a second: is there anything to do? If not for a while, send a power-up in.
    this.lookWait -= dt;
    if (this.lookWait > 0) return;
    this.lookWait = 0.5;
    const live = this.live;
    if (this.opening > 0 || live.some((i) => i.power) || allGroups(live).length) this.stuck = 0;
    else if ((this.stuck += 0.5) >= CONFIG.stuckAfter) {
      this.drop(this.rng.pick(['bomb', 'popper'] as const));
      this.stuck = 0;
    }
  }

  private checkLine(dt: number): void {
    const over = this.items.some((i) => !i.popAt && i.rest > 0.35 && i.y - i.r < CONFIG.field.line);
    this.danger = over ? this.danger + dt : Math.max(0, this.danger - dt * CONFIG.danger.recover);
    if (this.danger < CONFIG.danger.limit) return;
    this.over = true;
    this.cancel();
    this.emit({ type: 'over' });
  }

  // --- popping and scoring ---

  /** Marks a balloon to pop in a ripple outward from (x, y). Returns the delay. */
  private popLater(i: Item, x: number, y: number, after: number): number {
    const delay = after + Math.hypot(i.x - x, i.y - y) * CONFIG.match.rippleDelay;
    if (!i.popAt) i.popAt = this.time + delay + 0.0001;
    return delay;
  }

  private countPop(): void {
    this.popped++;
    this.levelPops++;
    if (this.levelPops < levelGoal(this.level)) return;
    this.levelPops -= levelGoal(this.level);
    const before = colorsAt(this.level).length;
    this.level++;
    const now = colorsAt(this.level);
    this.emit({ type: 'level', level: this.level, newColor: now.length > before ? now[now.length - 1] : null });
  }

  private addScore(base: number, count: number, x: number, y: number): void {
    const mult = this.multiplier;
    this.score += base * mult;
    this.emit({ type: 'score', x, y, points: base * mult, count, mult, streak: this.streak });
  }

  private extendStreak(): void {
    this.idle = 0;
    this.stuck = 0;
    this.streak++;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    this.streakLeft = streakWindow(this.streak);
  }

  private loseStreak(): void {
    if (streakMultiplier(this.streak) > 1) this.emit({ type: 'streakLost' });
    this.streak = 0;
    this.streakLeft = 0;
  }

  // --- power-ups ---

  /** The color a bomb is showing now. */
  bombColor(i: Item): Color {
    return this.bombColors.get(i.id) ?? 'pink';
  }

  private cycleBombs(dt: number): void {
    this.bombClock += dt;
    if (this.bombClock < CONFIG.powers.bombCycle) return;
    this.bombClock = 0;
    const present = COLORS.filter((c) => this.items.some((i) => i.color === c && !i.popAt));
    if (!present.length) return;
    for (const i of this.items) {
      if (i.power !== 'bomb' || i.popAt) continue;
      const at = COLORS.indexOf(this.bombColor(i));
      this.bombColors.set(i.id, present.find((c) => COLORS.indexOf(c) > at) ?? present[0]);
    }
  }

  private randomPower(): Power {
    return this.rng.weighted(CONFIG.powers.weights);
  }

  private leavePower(power: Power, x: number, y: number): void {
    const r = CONFIG.balloon.powerRadius;
    this.add(power, Math.max(r, Math.min(CONFIG.field.w - r, x)), y, r, 0, -120);
    this.emit({ type: 'made', power, x, y });
  }

  private usePower(item: Item, after: number): void {
    item.chained = true;
    item.popAt = this.time + after + 0.0001;
  }

  /** A power-up goes off, as it pops. Power-ups caught in a blast go off too. */
  private firePower(item: Item): void {
    const { x, y } = item;
    const power = item.power as Power;
    const p = CONFIG.powers;
    const live = this.live;
    const blast = (hit: Item[]): void => {
      if (hit.length) this.addScore(hit.length * CONFIG.score.blast, hit.length, x, y);
      for (const i of hit) {
        const delay = this.popLater(i, x, y, 0.04);
        if (i.power && i.power !== 'rainbow') this.usePower(i, delay + 0.12);
      }
    };
    let color: Color | null = null;
    switch (power) {
      case 'bomb':
        color = this.bombColor(item);
        this.bombColors.delete(item.id);
        blast(live.filter((i) => i.color === color));
        break;
      case 'popper':
        blast(live.filter((i) => Math.hypot(i.x - x, i.y - y) < p.popperRadius + i.r * 0.3));
        break;
      case 'cake':
        this.cakeLeft = p.cakeSeconds;
        break;
      case 'rainbow':
        break;
    }
    this.emit({ type: 'power', power, x, y, color });
  }

  private emit(e: PartyEvent): void {
    this.events.push(e);
  }
}
