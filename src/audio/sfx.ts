// Sound effects made in the browser with Web Audio, so there are no audio files to load.

import type { Power } from '../config';

const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
/** "Happy Birthday" (public domain), one phrase per level-up: [semitones above C4, beats]. */
const BIRTHDAY: [number, number][][] = [
  [[-5, 0.75], [-5, 0.25], [-3, 1], [-5, 1], [0, 1], [-1, 2]],
  [[-5, 0.75], [-5, 0.25], [-3, 1], [-5, 1], [2, 1], [0, 2]],
  [[-5, 0.75], [-5, 0.25], [7, 1], [4, 1], [0, 1], [-1, 1], [-3, 1.5]],
  [[5, 0.75], [5, 0.25], [4, 1], [0, 1], [2, 1], [0, 2]],
];

class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private hiss: AudioBuffer | null = null;
  private lastLand = 0;
  private phrase = 0;
  muted = false;

  /** Browsers only allow audio after a tap, click or key press. */
  unlock(): void {
    if (!this.ctx) {
      if (!window.AudioContext) return;
      const ctx = (this.ctx = new AudioContext());
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      const squash = ctx.createDynamicsCompressor(); // lots of pops at once shouldn't crackle
      this.master.connect(squash).connect(ctx.destination);
      this.hiss = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
      const d = this.hiss.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state !== 'running') void this.ctx.resume();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
  }

  newGame(): void {
    this.phrase = 0;
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, delay = 0, slideTo?: number): void {
    const { ctx, master } = this;
    if (!ctx || !master || this.muted) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, vol: number, freq: number, type: BiquadFilterType = 'lowpass', delay = 0): void {
    const { ctx, master, hiss } = this;
    if (!ctx || !master || !hiss || this.muted) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = hiss;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(master);
    src.start(t, Math.random() * 0.2, dur + 0.02);
  }

  private notes(list: number[], base: number, gap: number, dur: number, type: OscillatorType, vol: number): void {
    list.forEach((s, i) => this.tone(base * 2 ** (s / 12), dur, type, vol, i * gap));
  }

  /** A water balloon bursting: a snap, a splash and a bloop. Each one in a group is a little higher. */
  pop(order: number): void {
    const step = PENTA[order % PENTA.length] + 12 * Math.floor(order / PENTA.length);
    const f = 300 * 2 ** (Math.min(step, 30) / 12);
    this.noise(0.03, 0.4, 3200, 'bandpass');
    this.noise(0.2, 0.42, 1100 + Math.random() * 500, 'lowpass', 0.01);
    this.tone(f, 0.12, 'sine', 0.4, 0.01, f * 1.9);
  }

  /** Adding a balloon to the chain: a wet little squeak, higher each time, with a sparkle once it's long enough. */
  pick(count: number): void {
    const step = PENTA[(count - 1) % PENTA.length] + 12 * Math.floor((count - 1) / PENTA.length);
    const f = 392 * 2 ** (Math.min(step, 36) / 12);
    this.tone(f, 0.07, 'sine', 0.22, 0, f * 1.12);
    if (count >= 3) this.tone(f * 2, 0.09, 'triangle', 0.07, 0.02);
  }

  nope(): void {
    this.tone(210, 0.12, 'sine', 0.25, 0, 150);
    this.tone(180, 0.14, 'sine', 0.2, 0.09, 120);
  }

  land(speed: number): void {
    const now = performance.now();
    if (now - this.lastLand < 70) return;
    this.lastLand = now;
    this.tone(130 + Math.random() * 50, 0.11, 'sine', Math.min(0.12, speed / 5000), 0, 70);
  }

  made(): void {
    this.notes([0, 4, 7, 12], 659.25, 0.05, 0.16, 'triangle', 0.25);
  }

  power(p: Power): void {
    switch (p) {
      case 'bomb':
        this.tone(140, 0.6, 'sawtooth', 0.35, 0, 38);
        this.noise(0.5, 0.7, 700);
        this.notes([0, 7, 12, 19], 523.25, 0.05, 0.25, 'square', 0.07);
        break;
      case 'popper':
        this.noise(0.18, 0.8, 1400);
        this.noise(0.45, 0.2, 5000, 'highpass', 0.05);
        this.tone(220, 0.2, 'square', 0.15, 0, 70);
        break;
      case 'cake':
        this.notes([12, 7, 4, 0], 523.25, 0.09, 0.4, 'sine', 0.25);
        break;
      case 'rainbow':
        break;
    }
  }

  /** The next line of "Happy Birthday". */
  level(): void {
    let t = 0;
    for (const [semi, beats] of BIRTHDAY[this.phrase % BIRTHDAY.length]) {
      const f = 523.25 * 2 ** (semi / 12);
      const dur = beats * 0.27;
      this.tone(f, dur + 0.12, 'triangle', 0.32, t);
      this.tone(f * 2, dur, 'sine', 0.09, t);
      t += dur;
    }
    this.phrase++;
  }

  warn(): void {
    this.tone(880, 0.1, 'square', 0.08);
    this.tone(660, 0.1, 'square', 0.08, 0.12);
  }

  click(): void {
    this.tone(700, 0.05, 'sine', 0.15, 0, 950);
  }

  over(): void {
    this.notes([12, 7, 4, 0], 392, 0.16, 0.34, 'triangle', 0.28);
  }

  record(): void {
    this.notes([0, 4, 7, 12, 16, 19, 24], 523.25, 0.08, 0.3, 'triangle', 0.22);
  }
}

export const sfx = new Sfx();
