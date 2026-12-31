import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { Party } from '../../src/game/party';
import { Jelly, POINTS, type Blob } from '../../src/render/jelly';

const { w: W, h: H } = CONFIG.field;
const blob = (id: number, x: number, y: number, r = 50, vy = 0): Blob => ({ id, x, y, vx: 0, vy, r, angle: 0 });
/** Lets the wobble die down. */
function settle(blobs: Blob[], seconds = 4): Jelly {
  const j = new Jelly();
  for (let t = 0; t < seconds; t += 1 / 60) j.update(blobs, 1 / 60);
  return j;
}
const RIGHT = 0;
const DOWN = POINTS / 4;
const LEFT = POINTS / 2;
const UP = (POINTS * 3) / 4;
const volume = (out: Float32Array, r: number) => out.reduce((n, x) => n + x * x, 0) / POINTS / (r * r);

describe('water balloon shapes', () => {
  it('is flat on the floor and wider than tall', () => {
    const b = blob(1, W / 2, H - 45);
    const { out } = settle([b]).skin(b);
    expect(out[DOWN]).toBeLessThan(45);
    expect(out[LEFT] + out[RIGHT]).toBeGreaterThan(100);
    // A flat bottom: points either side of straight down sit at the same height.
    expect(out[DOWN + 2] * Math.sin(((DOWN + 2) / POINTS) * 2 * Math.PI)).toBeCloseTo(out[DOWN], -0.5);
  });

  it('two pressed together share a wall without overlapping', () => {
    const [a, b] = [blob(1, 300, 400), blob(2, 380, 400)];
    const j = settle([a, b]);
    expect(a.x + j.skin(a).out[RIGHT]).toBeLessThanOrEqual(b.x - j.skin(b).out[LEFT] + 1);
    expect(j.skin(a).out[UP]).toBeGreaterThan(50); // squeezed out the other way
  });

  it('stretches along its fall', () => {
    const b = blob(1, 300, 300, 50, 800);
    const { out } = settle([b]).skin(b);
    expect(out[DOWN]).toBeGreaterThan(out[LEFT] * 1.1);
  });

  it('jiggles when something pops beside it, then calms down', () => {
    const b = blob(1, 300, 300);
    const j = settle([b]);
    const calm = [...j.skin(b).out];
    j.knock([b], 360, 300, 200, 600);
    j.update([b], 1 / 30);
    expect(Math.max(...calm.map((r, k) => Math.abs(j.skin(b).out[k] - r)))).toBeGreaterThan(2);
    for (let t = 0; t < 3; t += 1 / 60) j.update([b], 1 / 60);
    calm.forEach((r, k) => expect(j.skin(b).out[k]).toBeCloseTo(r, 0));
  });

  it('keeps its water, even deep in a full tank', () => {
    const party = new Party(6);
    const j = new Jelly();
    for (let t = 0; t < 25 && party.items.length < 55; t += 1 / 60) {
      party.update(1 / 60);
      j.update(party.items, 1 / 60);
    }
    party.cakeLeft = 1e9;
    for (let t = 0; t < 5; t += 1 / 60) {
      party.update(1 / 60);
      j.update(party.items, 1 / 60);
    }
    const all = party.items.map((i) => volume(j.skin(i).out, i.r));
    expect(all.length).toBeGreaterThan(45);
    expect(Math.min(...all)).toBeGreaterThan(0.75);
    expect(all.reduce((a, b) => a + b) / all.length).toBeGreaterThan(0.92);
  });
});
