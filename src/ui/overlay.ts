// The HTML layer over the canvas: menus, score display, banners, initials and the leaderboard.

import { CONFIG, POWERS, POWER_INFO } from '../config';
import type { Party, Stats } from '../game/party';
import { levelGoal, streakMultiplier, streakWindow } from '../game/rules';
import { BOARD_SIZE, checkInitials, normalizeInitials, type Entry } from '../leaderboard';
import { artUrl } from '../render/sprites';

export type ScreenId = 'menu' | 'how' | 'install' | 'pause' | 'over' | 'board' | null;
export type BoardTab = 'world' | 'device';

export interface Actions {
  play(): void;
  pause(): void;
  resume(): void;
  menu(): void;
  toggleMute(): void;
  openBoard(tab?: BoardTab): void;
  submit(initials: string): void;
  skipEntry(): void;
  click(): void;
}

export interface BoardView {
  tab: BoardTab;
  /** False before the server is set up: only the "This device" list shows. */
  hasWorld: boolean;
  entries: Entry[] | null;
  /** Ids of the entry just added (its run id, and the server's id once sent). */
  mine: (string | number)[];
  you: string;
  note: string;
  afterGame: boolean;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const SOUND_ON = '<svg viewBox="0 0 24 24"><path d="M4 9.5v5h3.5L13 19V5L7.5 9.5z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" fill="none" stroke-width="2.2"/></svg>';
const SOUND_OFF = '<svg viewBox="0 0 24 24"><path d="M4 9.5v5h3.5L13 19V5L7.5 9.5z"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5" fill="none" stroke-width="2.2"/></svg>';

export class Overlay {
  screen: ScreenId = null;
  private shownScore = 0;
  private lastMult = 1;
  private infoFrom: ScreenId = 'menu';

  constructor(act: Actions) {
    const on = (id: string, fn: () => void) =>
      $(id).addEventListener('click', () => {
        act.click();
        fn();
      });
    on('playBtn', () => act.play());
    on('againBtn', () => act.play());
    on('boardPlay', () => act.play());
    on('restartBtn', () => act.play());
    on('resumeBtn', () => act.resume());
    on('pauseBtn', () => act.pause());
    on('quitBtn', () => act.menu());
    on('overMenu', () => act.menu());
    on('hudMute', () => act.toggleMute());
    on('menuMute', () => act.toggleMute());
    on('menuBoard', () => act.openBoard());
    on('overBoard', () => act.openBoard());
    on('menuHow', () => this.show('how'));
    on('menuInstall', () => this.show('install'));
    on('boardBack', () => this.show(this.infoFrom));
    for (const b of document.querySelectorAll('[data-back]')) {
      b.addEventListener('click', () => {
        act.click();
        this.show('menu');
      });
    }
    for (const b of document.querySelectorAll<HTMLElement>('#boardTabs button')) {
      b.addEventListener('click', () => {
        act.click();
        act.openBoard(b.dataset.tab as BoardTab);
      });
    }

    const input = $<HTMLInputElement>('initials');
    input.addEventListener('input', () => {
      input.value = input.value.replace(/[^a-z]/gi, '').toUpperCase().slice(0, 3);
      $('entryError').textContent = '';
    });
    $('entry').addEventListener('submit', (e) => {
      e.preventDefault();
      const bad = checkInitials(input.value);
      if (bad) {
        $('entryError').textContent = bad;
        input.focus();
        return;
      }
      input.blur();
      this.entryBusy(true);
      act.submit(normalizeInitials(input.value));
    });
    on('entrySkip', () => act.skipEntry());

    for (const p of POWERS) {
      const row = document.createElement('div');
      const img = new Image();
      img.src = artUrl(p === 'bomb' ? 'bomb-pink' : p === 'rainbow' ? 'skin-rainbow' : p);
      img.alt = '';
      const text = document.createElement('span');
      const name = document.createElement('b');
      name.textContent = POWER_INFO[p].name;
      text.append(name, POWER_INFO[p].text);
      row.append(img, text);
      $('powerList').append(row);
    }
  }

  show(id: ScreenId): void {
    if (id === 'board' && this.screen !== 'board') this.infoFrom = this.screen === 'over' ? 'over' : 'menu';
    this.screen = id;
    document.body.dataset.screen = id ?? '';
    for (const s of document.querySelectorAll('.screen')) s.classList.toggle('hidden', s.id !== id);
    if (id) $(id).scrollTop = 0;
    const playing = id === null || id === 'pause';
    $('hud').classList.toggle('hidden', !playing);
    $('chips').classList.toggle('hidden', !playing);
  }

  ready(): void {
    const b = $<HTMLButtonElement>('playBtn');
    b.disabled = false;
    b.textContent = 'Play';
  }

  setMuted(m: boolean): void {
    $('hudMute').innerHTML = m ? SOUND_OFF : SOUND_ON;
    $('hudMute').setAttribute('aria-label', m ? 'Turn sound on' : 'Turn sound off');
    $('menuMute').textContent = m ? 'Sound: off' : 'Sound: on';
  }

  setBest(best: number): void {
    $('menuBest').textContent = best > 0 ? `Your best: ${best.toLocaleString()}` : '';
  }

  setOffline(text: string): void {
    $('offlineState').textContent = text;
  }

  resetHud(): void {
    this.shownScore = 0;
    this.lastMult = 1;
    $('score').textContent = '0';
    const b = $('banner');
    b.classList.remove('show');
    b.textContent = '';
  }

  /** Called every frame while playing. */
  updateHud(p: Party): void {
    if (this.shownScore !== p.score) {
      const step = Math.max(1, Math.ceil((p.score - this.shownScore) / 8)); // count up quickly
      this.shownScore = Math.min(p.score, this.shownScore + step);
      $('score').textContent = this.shownScore.toLocaleString();
    }
    $('level').textContent = String(p.level);
    $('levelBar').style.width = `${Math.min(100, (100 * p.levelPops) / levelGoal(p.level))}%`;

    const mult = streakMultiplier(p.streak);
    const chip = $('streakChip');
    chip.classList.toggle('on', mult > 1);
    if (mult > 1) {
      $('streakMult').textContent = `×${mult}`;
      $('streakText').textContent = `${p.streak} in a row`;
      $('streakBar').style.transform = `scaleX(${p.streakLeft / streakWindow(p.streak)})`;
      if (mult > this.lastMult) {
        chip.classList.remove('pulse');
        void chip.offsetWidth; // restart the animation
        chip.classList.add('pulse');
      }
    }
    this.lastMult = mult;
    $('cakeChip').classList.toggle('on', p.cakeLeft > 0);
    if (p.cakeLeft > 0) $('cakeBar').style.transform = `scaleX(${p.cakeLeft / CONFIG.powers.cakeSeconds})`;
  }

  banner(text: string, small = '', seconds = 1.8): void {
    const b = $('banner');
    b.textContent = text;
    if (small) {
      const s = document.createElement('small');
      s.textContent = small;
      b.append(s);
    }
    b.style.setProperty('--for', `${seconds}s`);
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
  }

  showOver(s: Stats, newBest: boolean, askInitials: boolean, initials: string): void {
    $('overTitle').textContent = newBest ? 'New personal best!' : "Party's over!";
    $('finalScore').textContent = s.score.toLocaleString();
    const cells: [string, number][] = [['Level', s.level], ['Popped', s.popped], ['Biggest group', s.bestGroup], ['Best streak', s.bestStreak]];
    $('overStats').replaceChildren(
      ...cells.map(([name, n]) => {
        const d = document.createElement('div');
        const b = document.createElement('b');
        b.textContent = n.toLocaleString();
        d.append(b, name);
        return d;
      }),
    );
    this.entryBusy(false);
    $('entryError').textContent = '';
    $<HTMLInputElement>('initials').value = initials;
    this.askInitials(askInitials);
    this.show('over');
    // On a computer you can type straight away. On a phone this would hide half the screen.
    if (askInitials && matchMedia('(hover: hover)').matches) $<HTMLInputElement>('initials').select();
  }

  askInitials(ask: boolean): void {
    $('entry').classList.toggle('hidden', !ask);
    $('overActions').classList.toggle('hidden', ask);
  }

  private entryBusy(busy: boolean): void {
    $<HTMLButtonElement>('entrySave').disabled = busy;
    $('entrySave').textContent = busy ? 'Saving…' : 'Save my score';
  }

  showBoard(v: BoardView): void {
    $('boardTabs').classList.toggle('hidden', !v.hasWorld);
    for (const b of document.querySelectorAll<HTMLElement>('#boardTabs button')) b.setAttribute('aria-selected', String(b.dataset.tab === v.tab));
    $('boardYou').textContent = v.you;
    $('boardYou').classList.toggle('hidden', !v.you);
    $('boardList').replaceChildren(
      ...(v.entries ?? []).slice(0, BOARD_SIZE).map((e, i) => {
        const li = document.createElement('li');
        li.classList.toggle('me', v.mine.includes(e.id));
        const rank = document.createElement('span');
        rank.className = 'rank';
        rank.textContent = String(i + 1);
        const who = document.createElement('span');
        who.textContent = e.initials;
        const more = document.createElement('small');
        more.textContent = e.unsent ? 'waiting to send' : `Level ${e.level}`;
        who.append(more);
        const pts = document.createElement('span');
        pts.className = 'pts';
        pts.textContent = e.score.toLocaleString();
        li.append(rank, who, pts);
        return li;
      }),
    );
    $('boardMsg').textContent = v.note;
    $('boardPlay').textContent = v.afterGame ? 'Play again' : 'Play';
    if (this.screen !== 'board') this.show('board');
  }
}
