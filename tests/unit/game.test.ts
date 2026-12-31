import { describe, expect, it } from 'vitest';
import { COLORS, CONFIG, type Color, type Power } from '../../src/config';
import { allGroups, groupAt, walk, type Piece } from '../../src/game/groups';
import { Party, type Item } from '../../src/game/party';
import { colorsAt, groupPoints, levelGoal, spawnRate, streakMultiplier, streakWindow } from '../../src/game/rules';

const at = (x: number, y: number, color: Color | null, power: Power | null = null): Piece => ({ x, y, r: 40, color, power });

/** A party with nothing falling, and balloons placed by hand along the floor. */
function setup(row: (Color | Power)[], gap = 80): { party: Party; items: Item[] } {
  const party = new Party(1);
  const p = party as unknown as { opening: number; add(power: Power | null, x: number, y: number, r: number, vx: number, vy: number): Item };
  p.opening = 0;
  party.cakeLeft = 1e9; // cake break: nothing new falls
  const items = row.map((k, n) => {
    const isColor = (COLORS as readonly string[]).includes(k);
    const i = p.add(isColor ? null : (k as Power), 45 + n * gap, CONFIG.field.h - 40, 40, 0, 0);
    if (isColor) i.color = k as Color;
    return i;
  });
  return { party, items };
}
const run = (party: Party, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) party.update(1 / 60);
};

describe('groups', () => {
  it('links touching balloons of one color, and not ones apart or of another color', () => {
    const row = [at(0, 0, 'pink'), at(80, 0, 'pink'), at(160, 0, 'pink'), at(240, 0, 'blue'), at(320, 0, 'pink')];
    expect(groupAt(row, row[0])).toHaveLength(3);
    expect(groupAt(row, row[4])).toHaveLength(1);
    expect(groupAt([at(0, 0, 'pink'), at(100, 0, 'pink')], at(0, 0, 'pink'))).not.toHaveLength(3);
    expect(allGroups(row)).toHaveLength(1);
  });

  it('a Rainbow balloon joins any color, and and its own group is the bigger side', () => {
    const row = [at(0, 0, 'pink'), at(80, 0, null, 'rainbow'), at(160, 0, 'blue'), at(240, 0, 'blue')];
    expect(groupAt(row, row[0])).toHaveLength(2);
    expect(groupAt(row, row[1])).toHaveLength(3);
    expect(groupAt(row, row[2])).toHaveLength(3);
  });
});

describe('rules', () => {
  it('bigger groups are worth more per balloon', () => {
    expect(groupPoints(3)).toBe(30);
    expect(groupPoints(10)).toBe(450);
    for (let n = 4; n < 30; n++) expect(groupPoints(n) / n).toBeGreaterThan(groupPoints(n - 1) / (n - 1));
  });
  it('streaks raise the multiplier and shorten the wait', () => {
    expect([0, 3, 4, 12, 25, 500].map(streakMultiplier)).toEqual([1, 1, 2, 3, 4, 4]);
    expect(streakWindow(25)).toBeLessThan(streakWindow(0));
  });
  it('levels get harder, up to all seven colors', () => {
    expect(colorsAt(1)).toHaveLength(5);
    expect(colorsAt(5)).toEqual([...colorsAt(4), 'aqua']);
    expect(colorsAt(9)).toEqual([...colorsAt(8), 'orange']);
    expect(colorsAt(99)).toHaveLength(7);
    expect(levelGoal(5)).toBeGreaterThan(levelGoal(1));
    expect(spawnRate(5)).toBeGreaterThan(spawnRate(1));
    expect(spawnRate(9999)).toBe(CONFIG.spawn.max);
  });
});

/** Drags a finger through these balloons, in order, and lets go. */
const sweep = (party: Party, items: Item[]) => {
  party.press(items[0].x, items[0].y);
  for (const i of items.slice(1)) party.drag(i.x, i.y);
  return party.release();
};

describe('dragging', () => {
  it('pops 3 that touch when the finger lifts, and scores them', () => {
    const { party, items } = setup(['pink', 'pink', 'pink', 'blue']);
    party.press(items[0].x, items[0].y);
    party.drag(items[2].x, items[2].y);
    run(party, 0.3);
    expect(party.items).toHaveLength(4); // nothing pops until then
    expect(party.release()).toBe(true);
    run(party, 0.5);
    expect(party.items.map((i) => i.color)).toEqual(['blue']);
    expect(party.score).toBe(30);
    expect(party.popped).toBe(3);
  });

  it('pops only what was picked, not the whole group', () => {
    const { party, items } = setup(['pink', 'pink', 'pink', 'pink', 'pink']);
    sweep(party, items.slice(0, 3));
    run(party, 0.5);
    expect(party.items).toHaveLength(2);
  });

  it('a fast swipe picks everything it crossed', () => {
    const { party, items } = setup(Array(7).fill('green'));
    party.press(items[0].x, items[0].y);
    party.drag(items[6].x, items[6].y); // one jump, as if between two frames
    expect(party.picked).toEqual(items);
  });

  it('ignores other colors, and the same color where it does not touch the chain', () => {
    const { party, items } = setup(['pink', 'pink', 'blue', 'pink', 'pink']);
    party.press(items[0].x, items[0].y);
    party.drag(items[4].x, items[4].y);
    expect(party.picked).toEqual(items.slice(0, 2));
  });

  it('goes back over the chain without dropping anything, to reach a branch', () => {
    const { party, items } = setup(['pink', 'pink', 'pink']);
    items[2].x = items[0].x + 40;
    items[2].y = items[0].y - 70;
    items[1].x = items[0].x - 40;
    items[1].y = items[0].y - 70;
    party.press(items[0].x, items[0].y);
    for (const k of [1, 0, 2]) party.drag(items[k].x, items[k].y);
    expect(new Set(party.picked)).toEqual(new Set(items));
  });

  it('letting go of 2 pops nothing and keeps the streak', () => {
    const { party, items } = setup(['pink', 'pink', 'blue']);
    party.streak = 6;
    party.streakLeft = 5;
    expect(sweep(party, items.slice(0, 2))).toBe(false);
    run(party, 0.3);
    expect(party.items).toHaveLength(3);
    expect(party.streak).toBe(6);
    expect(party.picked).toEqual([]);
  });

  it('starting on the wrong balloon and sliding onto another starts there', () => {
    const { party, items } = setup(['blue', 'pink', 'pink', 'pink']);
    sweep(party, items);
    run(party, 0.5);
    expect(party.items.map((i) => i.color)).toEqual(['blue']);
  });

  it('a Rainbow balloon joins any color but does not mix two', () => {
    const { party, items } = setup(['pink', 'rainbow', 'blue', 'blue']);
    party.press(items[0].x, items[0].y);
    party.drag(items[3].x, items[3].y);
    expect(party.picked).toEqual(items.slice(0, 2));
    party.cancel();
    party.press(items[1].x, items[1].y); // starting on it, the next balloon decides
    party.drag(items[3].x, items[3].y);
    expect(party.picked).toEqual(items.slice(1));
  });

  it('a chain that is already popping cannot be used twice', () => {
    const { party, items } = setup(['pink', 'pink', 'pink']);
    sweep(party, items);
    sweep(party, items);
    expect(party.score).toBe(30);
  });

  it('drops balloons that a blast takes out of the chain', () => {
    const { party, items } = setup(['pink', 'pink', 'pink', 'pink']);
    party.press(items[0].x, items[0].y);
    party.drag(items[3].x, items[3].y);
    party.finger = { x: items[3].x, y: 0 };
    items[1].popAt = party.time + 0.001;
    run(party, 0.1);
    expect(party.picked).toEqual([items[0], items[2], items[3]]);
    expect(party.links.flat()).not.toContain(items[1]);
  });

  it('each balloon picked keeps a streak alive a little longer', () => {
    const { party, items } = setup(['pink', 'pink', 'pink']);
    party.streak = 5;
    party.streakLeft = 0.05;
    party.press(items[0].x, items[0].y);
    run(party, 0.5);
    party.drag(items[2].x, items[2].y);
    expect(party.release()).toBe(true);
    expect(party.streak).toBe(6);
  });

  it('7 or more leave a power-up, 10 or more a bomb', () => {
    for (const [n, check] of [[7, (p: Power | null) => p !== null], [10, (p: Power | null) => p === 'bomb']] as const) {
      const { party, items } = setup(Array(n).fill('green'), 66);
      sweep(party, items);
      run(party, 0.6);
      expect(party.items).toHaveLength(1);
      expect(check(party.items[0].power)).toBe(true);
    }
  });

  it('there is always a way to drag through a whole group', () => {
    const party = new Party(5);
    run(party, 9);
    const groups = allGroups(party.live);
    expect(groups.length).toBeGreaterThan(0);
    for (const g of groups) {
      const path = walk(g);
      expect(new Set(path)).toEqual(new Set(g));
      party.press(path[0].x, path[0].y);
      for (const i of path.slice(1)) party.drag(i.x, i.y);
      expect(party.picked.length).toBeGreaterThanOrEqual(g.length);
      party.cancel();
    }
  });
});

describe('power-ups', () => {
  it('the bomb pops every balloon of the color it shows, wherever it is', () => {
    const { party, items } = setup(['bomb', 'pink', 'blue', 'pink', 'yellow', 'blue', 'pink']);
    const color = party.bombColor(items[0]);
    items[1].color = items[3].color = items[6].color = color;
    items[2].color = items[5].color = color === 'blue' ? 'green' : 'blue';
    items[4].color = color === 'yellow' ? 'purple' : 'yellow';
    party.press(items[0].x, items[0].y);
    run(party, 1);
    expect(party.items).toHaveLength(3);
    expect(party.items.every((i) => i.color !== color)).toBe(true);
    expect(party.score).toBe(30);
  });

  it('the bomb only ever shows colors that are on the field', () => {
    const { party, items } = setup(['bomb', 'purple', 'orange', 'purple']);
    const seen = new Set<Color>();
    for (let i = 0; i < 8; i++) {
      run(party, CONFIG.powers.bombCycle + 0.02);
      seen.add(party.bombColor(items[0]));
    }
    expect([...seen].sort()).toEqual(['orange', 'purple']);
  });

  it('the popper clears what is near and leaves the rest', () => {
    const { party, items } = setup(['popper', 'pink', 'blue', 'green', 'yellow', 'pink', 'blue', 'green']);
    party.press(items[0].x, items[0].y);
    run(party, 1);
    expect(party.items.length).toBeGreaterThan(2);
    expect(party.items.length).toBeLessThan(7);
  });

  it('a power-up caught in a blast goes off too', () => {
    const { party, items } = setup(['popper', 'cake', 'pink']);
    party.press(items[0].x, items[0].y);
    run(party, 1);
    expect(party.items).toHaveLength(0);
    expect(party.cakeLeft).toBeCloseTo(CONFIG.powers.cakeSeconds, -1);
  });

  it('the cake stops new balloons', () => {
    const p = new Party(3);
    run(p, 4);
    p.cakeLeft = 5;
    const n = p.items.length;
    run(p, 4.5);
    expect(p.items.length).toBe(n);
  });
});

it('never has more than two power-ups in the tank from big pops', () => {
  const { party, items } = setup(['cake', 'cake', ...Array(8).fill('green')], 66);
  sweep(party, items.slice(2));
  run(party, 0.8);
  expect(party.items.map((i) => i.power)).toEqual(['cake', 'cake']);
});

describe('bombs that fall in by themselves', () => {
  const [from, to] = CONFIG.spawn.bombEvery;
  /** Runs a real party for a while, taking out balloons so the pile never gets high. Calls back every tick. */
  const keepGoing = (party: Party, seconds: number, each: (bombs: Item[]) => void) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      party.update(1 / 60);
      const balloons = party.items.filter((i) => !i.power);
      if (balloons.length > 40) party.items.splice(party.items.indexOf(balloons[0]), 1);
      each(party.live.filter((i) => i.power === 'bomb'));
    }
  };

  it('come every so often once the last one is used', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const party = new Party(seed);
      const waits: number[] = [];
      let since = CONFIG.spawn.opening / CONFIG.spawn.openingRate;
      keepGoing(party, 150, ([bomb]) => {
        if (!bomb || bomb.rest < 0.5) return;
        waits.push(party.time - bomb.age - since);
        party.press(bomb.x, bomb.y);
        since = party.time;
      });
      expect(waits.length).toBeGreaterThanOrEqual(3);
      for (const w of waits) {
        expect(w).toBeGreaterThan(from - 0.5);
        expect(w).toBeLessThan(to + 1.5); // it waits for the next balloon's turn to fall
      }
    }
  });

  it('never pile up: one at a time, and none when the tank has its two power-ups', () => {
    const party = new Party(6);
    let most = 0;
    keepGoing(party, 120, (bombs) => (most = Math.max(most, bombs.length)));
    expect(most).toBe(1);

    const full = new Party(6);
    const { add } = full as unknown as { add(power: Power, x: number, y: number, r: number, vx: number, vy: number): Item };
    for (const x of [200, 500]) add.call(full, 'cake', x, 900, 56, 0, 0);
    most = 0;
    keepGoing(full, 90, (bombs) => (most = Math.max(most, bombs.length)));
    expect(most).toBe(0);
  });
});

it('sends help only after a few seconds with nothing to match', () => {
  const stuck = setup(['pink', 'blue', 'green', 'yellow']);
  run(stuck.party, CONFIG.stuckAfter - 0.6);
  expect(stuck.party.items).toHaveLength(4);
  run(stuck.party, 1.2);
  expect(stuck.party.items.filter((i) => i.power)).toHaveLength(1);
  for (let seed = 1; seed <= 12; seed++) {
    const fresh = new Party(seed);
    run(fresh, 4);
    expect(fresh.items.some((i) => i.power)).toBe(false); // not while the first pile is still landing
  }
});

describe('a whole party', () => {
  it('ends when nobody plays, and not before the pile is high', () => {
    const party = new Party(8);
    run(party, 300);
    expect(party.over).toBe(true);
    expect(party.time).toBeGreaterThan(20);
    expect(party.items.length).toBeGreaterThan(45);
    expect(party.events.at(-1)).toEqual({ type: 'over' });
  });

  it('keeps every balloon inside the box, and the pile settles when left alone', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const party = new Party(seed);
      party.cakeLeft = 1e9;
      run(party, 14);
      for (const i of party.items) {
        // Pressed against the glass a little, never through it.
        expect(i.x).toBeGreaterThan(i.r * 0.7);
        expect(i.x).toBeLessThan(CONFIG.field.w - i.r * 0.7);
        expect(i.y).toBeLessThan(CONFIG.field.h - i.r * 0.6);
      }
      // Loose piles creep a little and a balloon can slip late, but nearly all are still and nothing bounces.
      const speeds = party.items.map((i) => Math.hypot(i.vx, i.vy)).sort((x, y) => x - y);
      expect(speeds[speeds.length >> 1]).toBeLessThan(6);
      expect(speeds[speeds.length - 1]).toBeLessThan(80);
    }
  });

  it('is the same every time for the same seed', () => {
    const [a, b] = [new Party(42), new Party(42)];
    run(a, 12);
    run(b, 12);
    expect(a.items.map((i) => [i.x, i.y, i.color])).toEqual(b.items.map((i) => [i.x, i.y, i.color]));
  });
});
