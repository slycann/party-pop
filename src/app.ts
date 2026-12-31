// Runs the show: menu, playing, paused, the grand finale and the results.

import { CONFIG, type Power } from './config';
import { allGroups, walk } from './game/groups';
import { Party, type Item, type PartyEvent } from './game/party';
import { sfx } from './audio/sfx';
import { BOARD_SIZE, Leaderboard, type SendResult } from './leaderboard';
import type { Sprites } from './render/sprites';
import { View } from './render/view';
import { save, saveNow } from './save';
import { Overlay, type BoardTab, type BoardView } from './ui/overlay';

type Phase = 'demo' | 'playing' | 'paused' | 'finale' | 'over';

export class App {
  phase: Phase = 'demo';
  party = new Party();
  readonly view: View;
  readonly ui: Overlay;
  readonly board = new Leaderboard();
  private last = 0;
  private mouse: { x: number; y: number } | null = null;
  /** The finger (or mouse button) dragging a chain. */
  private finger: number | null = null;
  private demoWait = 3;
  /** Balloons left to cross in the chain the menu's party is dragging. */
  private demoPath: Item[] = [];
  private finaleWait = 0;
  private warnWait = 0;
  /** Balloons popped since the last tap, so the pops climb in pitch. */
  private popRun = 0;
  private tab: BoardTab = 'world';
  /** The score just saved, to point out on the board. */
  private mine: { ids: (string | number)[]; line: string } = { ids: [], line: '' };

  constructor(
    glCanvas: HTMLCanvasElement,
    private canvas: HTMLCanvasElement,
    sprites: Sprites,
  ) {
    this.view = new View(glCanvas, canvas, sprites);
    this.ui = new Overlay({
      play: () => this.play(),
      pause: () => this.pause(),
      resume: () => this.resume(),
      menu: () => this.toMenu(),
      toggleMute: () => this.toggleMute(),
      openBoard: (tab) => this.openBoard(tab),
      submit: (initials) => void this.submit(initials),
      skipEntry: () => this.ui.askInitials(false),
      click: () => sfx.click(),
    });
    sfx.setMuted(save.muted);
    this.ui.setMuted(save.muted);
    this.ui.setBest(save.best);
    this.ui.show('menu');
    this.board.onChange = () => {
      if (this.ui.screen === 'board') this.renderBoard();
    };
    // A score saved offline can go out while its board is still showing.
    this.board.onResult = (runId, result) => {
      if (this.mine.ids[0] === runId) this.setMine(runId, result);
    };

    this.resize();
    window.addEventListener('resize', () => this.resize());
    canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    canvas.addEventListener('pointermove', (e) => this.onMove(e));
    canvas.addEventListener('pointerup', (e) => this.onUp(e, true));
    canvas.addEventListener('pointercancel', (e) => this.onUp(e, false));
    // A drag that starts at the edge of an iPhone's screen would otherwise go back a page.
    canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    canvas.addEventListener('pointerleave', () => (this.mouse = null));
    // iPhones only allow sound after a finger lifts, other browsers after it lands.
    for (const type of ['pointerdown', 'pointerup', 'keydown']) window.addEventListener(type, () => sfx.unlock(), true);
    window.addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause();
      else void this.board.refresh();
    });
    window.addEventListener('blur', () => this.pause());
    window.addEventListener('online', () => void this.board.refresh());

    void this.board.refresh();
    requestAnimationFrame((t) => this.frame(t));
  }

  // --- each frame ---

  private frame(now: number): void {
    const dt = Math.min(0.1, (now - this.last) / 1000 || 0);
    this.last = now;
    this.step(dt);
    requestAnimationFrame((t) => this.frame(t));
  }

  /** Moves everything on by dt seconds and draws it. */
  step(dt: number): void {
    const p = this.party;
    if (this.phase === 'playing' || this.phase === 'demo') p.update(dt);
    if (this.phase === 'demo') this.demo(dt);
    if (this.phase === 'finale') this.finale(dt);
    for (const e of p.events.splice(0)) this.handle(e);
    if (this.phase === 'playing') {
      this.ui.updateHud(p);
      this.warnWait -= dt;
      if (p.danger > 0.5 && this.warnWait <= 0) {
        this.warnWait = 0.8;
        sfx.warn();
      }
    }
    if (this.mouse) {
      const at = this.view.toField(this.mouse.x, this.mouse.y);
      this.canvas.style.cursor = this.phase === 'playing' && p.itemAt(at.x, at.y) ? 'pointer' : 'default';
    }
    this.view.draw(p, this.phase === 'paused' ? 0 : dt);
  }

  private handle(e: PartyEvent): void {
    const quiet = this.phase === 'demo';
    if (!(quiet && (e.type === 'score' || e.type === 'level'))) this.view.play(e, this.party);
    if (e.type === 'over') {
      if (quiet) this.newDemo();
      else this.gameOver();
    }
    if (quiet) return;
    switch (e.type) {
      case 'pop':
        sfx.pop(this.popRun++);
        break;
      case 'pick':
        sfx.pick(e.count);
        navigator.vibrate?.(6);
        break;
      case 'nope':
        sfx.nope();
        break;
      case 'land':
        sfx.land(e.speed);
        break;
      case 'made':
        sfx.made();
        if (e.power === 'bomb' && !save.taughtBomb) this.ui.banner('Color Bomb!', 'Tap it to pop every balloon of the color it shows', 4);
        break;
      case 'power':
        sfx.power(e.power);
        this.buzz(e.power);
        if (e.power === 'bomb' && !save.taughtBomb) {
          save.taughtBomb = true;
          saveNow();
        }
        break;
      case 'level':
        sfx.level();
        this.ui.banner(`Level ${e.level}!`, e.newColor ? `${e.newColor[0].toUpperCase()}${e.newColor.slice(1)} balloons join the party` : '');
        break;
    }
  }

  private buzz(p: Power): void {
    if (p === 'bomb' || p === 'popper') navigator.vibrate?.(40);
  }

  // --- behind the menu, a party plays by itself ---

  private newDemo(): void {
    this.party = new Party();
    this.demoWait = 3.5;
    this.demoPath = [];
    this.finger = null;
    this.phase = 'demo';
  }

  private demo(dt: number): void {
    this.demoWait -= dt;
    if (this.demoWait > 0) return;
    const { party } = this;
    if (party.finger) {
      const to = this.demoPath.shift();
      if (to) party.drag(to.x, to.y);
      else party.release();
      this.demoWait = to ? 0.13 : 0.9 + Math.random() * 0.5;
      return;
    }
    const live = party.live.filter((i) => i.y > 0);
    const power = live.find((i) => i.power && i.power !== 'rainbow');
    const group = allGroups(live)[0];
    this.demoPath = power && Math.random() < 0.4 ? [power] : group ? walk(group) : [];
    const from = this.demoPath.shift();
    if (from) party.press(from.x, from.y);
    this.demoWait = 0.13;
  }

  // --- a game ---

  play(): void {
    this.party = new Party();
    this.finger = null;
    this.view.clear();
    this.mine = { ids: [], line: '' };
    this.phase = 'playing';
    sfx.newGame();
    this.ui.resetHud();
    this.ui.show(null);
    if (!save.taughtDrag) {
      this.ui.banner('Drag across 3 or more touching balloons of the same color', 'Then let go!', 5);
      this.party.hintSoon();
    }
  }

  pause(): void {
    if (this.phase !== 'playing') return;
    this.phase = 'paused';
    this.party.cancel();
    this.finger = null;
    this.ui.show('pause');
  }

  resume(): void {
    if (this.phase !== 'paused') return;
    this.phase = 'playing';
    this.ui.show(null);
  }

  toMenu(): void {
    this.newDemo();
    this.view.clear();
    this.ui.resetHud();
    this.ui.setBest(save.best);
    this.ui.show('menu');
  }

  private gameOver(): void {
    this.phase = 'finale';
    this.finger = null;
    this.finaleWait = 0.5;
    this.popRun = 0;
    this.ui.updateHud(this.party);
    this.ui.banner("Party's over!", '', 2.4);
    sfx.over();
    void this.board.refresh(); // so the results know the latest top 10
  }

  /** Everything left goes off in one last burst, then the results show. */
  private finale(dt: number): void {
    this.finaleWait -= dt;
    const items = this.party.items;
    while (this.finaleWait <= 0 && items.length) {
      this.finaleWait += 0.028;
      const i = items.splice(items.indexOf(items.reduce((a, b) => (b.y < a.y ? b : a))), 1)[0];
      this.view.fx.splash(i.x, i.y, i.r, i.color);
      if (items.length % 2) sfx.pop(Math.floor(Math.random() * 11));
      if (!items.length) this.finaleWait = 0.7;
    }
    if (items.length || this.finaleWait > 0) return;
    this.phase = 'over';
    const s = this.party.stats;
    const newBest = s.score > save.best;
    if (newBest) {
      save.best = s.score;
      saveNow();
      sfx.record();
      this.view.fx.shower(CONFIG.field.w, 140);
    }
    this.ui.showOver(s, newBest, this.board.qualifies(s.score), save.initials);
  }

  private onDown(e: PointerEvent): void {
    if (this.phase !== 'playing' || e.button > 0) return;
    e.preventDefault();
    // One finger at a time, but a resting thumb that hasn't started a chain gives way to a new finger.
    if (this.finger !== null && this.party.picked.length > 1) return;
    this.finger = e.pointerId;
    this.canvas.setPointerCapture?.(e.pointerId);
    const at = this.view.toField(e.clientX, e.clientY);
    this.party.press(at.x, at.y);
  }

  private onMove(e: PointerEvent): void {
    this.mouse = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null;
    if (e.pointerId !== this.finger || this.phase !== 'playing') return;
    // A quick swipe can cover several balloons between two frames: follow every point the screen saw.
    const points = e.getCoalescedEvents?.() ?? [];
    for (const p of points.length ? points : [e]) {
      const at = this.view.toField(p.clientX, p.clientY);
      this.party.drag(at.x, at.y);
    }
  }

  private onUp(e: PointerEvent, pop: boolean): void {
    if (e.pointerId !== this.finger) return;
    this.finger = null;
    if (this.phase !== 'playing' || !pop) return this.party.cancel();
    const at = this.view.toField(e.clientX, e.clientY);
    this.party.drag(at.x, at.y);
    this.popRun = 0;
    if (!this.party.release() || save.taughtDrag) return;
    save.taughtDrag = true;
    saveNow();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.target instanceof HTMLInputElement) return;
    const k = e.key.toLowerCase();
    if (k === 'escape' || k === 'p') {
      if (this.phase === 'paused') this.resume();
      else if (this.phase === 'playing') this.pause();
      else if (k === 'escape' && this.phase === 'demo') this.ui.show('menu');
    } else if (k === 'm') this.toggleMute();
  }

  private toggleMute(): void {
    save.muted = !save.muted;
    saveNow();
    sfx.setMuted(save.muted);
    this.ui.setMuted(save.muted);
  }

  // --- leaderboard ---

  private async submit(initials: string): Promise<void> {
    save.initials = initials;
    saveNow();
    const { runId, world } = await this.board.add(initials, this.party.stats);
    this.setMine(runId, world);
    this.ui.askInitials(false);
    if (this.phase !== 'over') return; // moved on while it was saving
    // Open the board that has the new score on it.
    this.openBoard(this.board.world()?.some((e) => this.mine.ids.includes(e.id)) ? 'world' : 'device');
  }

  /** Remembers which score is yours, and the line about how it did. */
  private setMine(runId: string, world: SendResult | null): void {
    this.mine = { ids: [runId], line: '' };
    if (world?.sent) {
      this.mine.ids.push(world.id);
      this.mine.line = world.rank <= BOARD_SIZE ? `You're #${world.rank} in the world!` : `You're #${world.rank} in the world`;
    } else if (world?.reason === 'refused') this.mine.line = `The world board didn't accept it: ${world.message}`;
    else if (world) this.mine.line = world.message || "Saved. It'll be sent when you're back online.";
  }

  private openBoard(tab?: BoardTab): void {
    if (tab) this.tab = tab;
    if (!this.board.hasWorld) this.tab = 'device';
    this.renderBoard();
    if (this.ui.screen === 'board' && !tab) return;
    if (this.tab === 'world') void this.board.refresh();
  }

  private renderBoard(): void {
    const world = this.tab === 'world';
    const entries = world ? this.board.world() : this.board.thisDevice();
    let note = '';
    if (world && !this.board.online) note = entries ? "You're offline. This is the last board we saw." : "Can't reach the world board. Check your connection.";
    else if (!entries) note = 'Loading…';
    else if (!entries.length) note = 'No scores yet. Be the first!';
    const v: BoardView = { tab: this.tab, hasWorld: this.board.hasWorld, entries, mine: this.mine.ids, you: this.mine.line, note, afterGame: this.phase === 'over' };
    this.ui.showBoard(v);
  }

  // --- layout ---

  private resize(): void {
    const { innerWidth: w, innerHeight: h } = window;
    const css = getComputedStyle(document.getElementById('safe')!);
    const safe = (side: string) => parseFloat(css.getPropertyValue(`padding-${side}`)) || 0;
    const wide = w > 900 && w > h;
    // Room for the score above the field, clear of the notch, and the home bar below.
    const f = this.view.resize(w, h, { top: safe('top') + 68, right: safe('right') + 8, bottom: Math.max(safe('bottom'), 8), left: safe('left') + 8 });
    const s = document.documentElement.style;
    s.setProperty('--fx', `${f.x}px`);
    s.setProperty('--fy', `${f.y}px`);
    s.setProperty('--fw', `${f.w}px`);
    s.setProperty('--fh', `${f.h}px`);
    document.body.classList.toggle('wide', wide);
  }
}
