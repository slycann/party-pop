// Plays a whole game in a real browser and saves screenshots. Needs `npm run dev` running.
//   node tests/e2e/playthrough.mjs <folder for screenshots>
import { chromium } from '@playwright/test';
import { homedir } from 'node:os';
import { globSync } from 'node:fs';
import assert from 'node:assert/strict';

const out = process.argv[2] ?? 'test-results';
const executablePath = globSync(homedir() + '/Library/Caches/ms-playwright/chromium-*/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing').at(-1);
const browser = await chromium.launch({ executablePath, args: ['--use-angle=metal'] });

const sizes = {
  phone: { viewport: { width: 390, height: 664 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
  small: { viewport: { width: 375, height: 553 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
  desktop: { viewport: { width: 1360, height: 820 }, deviceScaleFactor: 1 },
};

async function run(name, options) {
  const ctx = await browser.newContext(options);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const shot = (n) => page.screenshot({ path: `${out}/${name}-${n}.png` });
  const press = (sel) => (options.hasTouch ? page.tap(sel) : page.click(sel));

  await page.goto('http://localhost:5175/');
  await page.waitForSelector('#playBtn:enabled');
  await page.waitForTimeout(2600);
  await shot('1-menu');
  await press('#menuHow');
  await shot('2-how');
  await press('#how [data-back]');
  await press('#playBtn');
  await page.waitForTimeout(3600);
  await shot('3-start');

  // Dragging a real finger (or the mouse) through a real group scores, and a tap doesn't.
  const spots = await page.evaluate(async () => {
    const { allGroups, walk } = await import('/src/game/groups.ts');
    const { box } = window.app.view;
    return walk(allGroups(window.app.party.live)[0]).map((i) => ({ x: box.x + i.x * box.scale, y: box.y + i.y * box.scale }));
  });
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
  const down = (at) => (options.hasTouch ? touch('touchStart', at) : page.mouse.move(at.x, at.y).then(() => page.mouse.down()));
  const move = (at) => (options.hasTouch ? touch('touchMove', at) : page.mouse.move(at.x, at.y));
  const up = () => (options.hasTouch ? touch('touchEnd') : page.mouse.up());
  await down(spots[0]);
  await up();
  assert.equal(await page.evaluate(() => window.app.party.score), 0, `${name}: a tap alone pops nothing`);
  await down(spots[0]);
  for (const at of spots.slice(1)) await move(at);
  assert.ok((await page.evaluate(() => window.app.party.picked.length)) >= 3, `${name}: a drag picks balloons`);
  await page.waitForTimeout(60);
  await shot('4-drag');
  await up();
  await page.waitForTimeout(110);
  await shot('4-pop');
  await page.waitForTimeout(500);
  assert.ok((await page.evaluate(() => window.app.party.score)) >= 30, `${name}: letting go should score`);

  // Pause and carry on.
  await press('#pauseBtn');
  const t0 = await page.evaluate(() => window.app.party.time);
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.app.party.time), t0, `${name}: paused time stands still`);
  await shot('5-pause');
  await press('#resumeBtn');

  // A Color Bomb falls in by itself, with a tip the first time. A real tap sets it off.
  await page.evaluate(() => (window.app.party.bombIn = 0));
  const bomb = () => page.evaluate(() => {
    const { party, view: { box } } = window.app;
    const i = party.live.find((x) => x.power === 'bomb');
    return i && { x: box.x + i.x * box.scale, y: box.y + i.y * box.scale, rest: i.rest, same: party.live.filter((x) => x.color === party.bombColor(i)).length };
  });
  await page.waitForFunction(() => window.app.party.live.some((i) => i.power === 'bomb' && i.y > 60), null, { timeout: 8000 });
  assert.match(await page.textContent('#banner'), /Color Bomb!/, `${name}: a tip explains the first bomb`);
  await page.waitForTimeout(250);
  await shot('5b-bomb-falls');
  await page.waitForFunction(() => window.app.party.live.some((i) => i.power === 'bomb' && i.rest > 0.4), null, { timeout: 8000 });
  await shot('5c-bomb-lands');
  const before = await page.evaluate(() => window.app.party.score);
  const target = await bomb();
  await down(target);
  await up();
  await page.waitForTimeout(160);
  await shot('5d-bomb-goes');
  await page.waitForTimeout(600);
  assert.ok(target.same > 0 && (await page.evaluate(() => window.app.party.score)) > before, `${name}: tapping the bomb pops its color`);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('party-pop.v1')).taughtBomb), true, `${name}: the tip stops once a bomb is used`);

  // New colors join at levels 5 and 9, with a banner, and not before.
  for (const [level, color, later] of [[5, 'aqua', 'orange'], [9, 'orange', null]]) {
    const seen = await page.evaluate(async ([level, color]) => {
      const { allGroups, walk } = await import('/src/game/groups.ts');
      const { levelGoal } = await import('/src/game/rules.ts');
      const { app } = window;
      const { party } = app;
      const early = party.items.some((i) => i.color === color);
      party.level = level - 1;
      party.levelPops = levelGoal(level - 1) - 1;
      const play = () => {
        const group = allGroups(party.live)[0];
        if (!group) return;
        const [from, ...rest] = walk(group);
        party.press(from.x, from.y);
        for (const i of rest) party.drag(i.x, i.y);
        party.release();
      };
      for (let n = 0; n < 300 && party.level < level; n++) {
        if (n % 20 === 0) play();
        app.step(1 / 30);
      }
      const banner = document.getElementById('banner').innerText;
      for (let n = 0; n < 900 && party.live.filter((i) => i.color === color && i.rest > 0).length < 4; n++) {
        if (n % 24 === 0) play();
        app.step(1 / 30);
      }
      return { early, level: party.level, banner, colors: [...new Set(party.live.map((i) => i.color).filter(Boolean))] };
    }, [level, color]);
    assert.equal(seen.early, false, `${name}: no ${color} balloons before level ${level}`);
    assert.match(seen.banner, new RegExp(`Level ${level}!\\s+${color} balloons join the party`, 'i'));
    assert.ok(seen.colors.includes(color) && !seen.colors.includes(later), `${name}: ${color} joins at level ${level}: ${seen.colors}`);
    await page.waitForTimeout(150);
    await shot(`5e-level-${level}`);
  }
  await page.evaluate(() => (window.app.party.level = 2));

  // Play fast for a while, then show a bomb and other power-ups.
  await page.evaluate(async () => {
    const { allGroups, walk } = await import('/src/game/groups.ts');
    const { app } = window;
    for (let t = 0; t < 50; t += 1 / 30) {
      app.step(1 / 30);
      if (Math.round(t * 30) % 24 === 0) {
        const [from, ...rest] = walk(allGroups(app.party.live)[0] ?? [{}]);
        if (!from.r) continue;
        app.party.press(from.x, from.y);
        for (const i of rest) app.party.drag(i.x, i.y);
        app.party.release();
      }
    }
    for (const [i, p] of ['bomb', 'rainbow'].entries()) app.party.add(p, 200 + i * 300, 420, 56, 0, 0);
  });
  await page.waitForTimeout(1300);
  await shot('6-powers');
  await page.evaluate(() => {
    const { party } = window.app;
    for (const p of ['bomb']) {
      const i = party.items.find((x) => x.power === p && !x.popAt);
      party.press(i.x, i.y);
    }
  });
  await page.waitForTimeout(190);
  await shot('7-bomb');

  // Stop playing until the pile overflows.
  await page.evaluate(() => {
    for (let t = 0; t < 400 && window.app.party.danger < 1.4 && window.app.phase === 'playing'; t += 1 / 30) window.app.step(1 / 30);
  });
  await shot('8-danger');
  await page.waitForSelector('#over:not(.hidden)', { timeout: 20000 });
  await page.waitForTimeout(500);
  await shot('9-over');

  const asked = await page.isVisible('#initials');
  if (asked) {
    await page.fill('#initials', 'ass');
    await press('#entrySave');
    assert.match(await page.textContent('#entryError'), /other initials/);
    await page.fill('#initials', name.slice(0, 3));
    await press('#entrySave');
    await page.waitForSelector('#board:not(.hidden)');
    await page.waitForTimeout(400);
    await shot('10-board');
  }
  const board = await page.innerText('#board .card').catch(() => '');
  if (asked) assert.match(board, new RegExp(name.slice(0, 3), 'i'), `${name}: the board shows the new score`);
  await press('#boardPlay');
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.app.phase), 'playing', `${name}: play again starts a game`);
  assert.deepEqual(errors, [], `${name}: no errors`);
  await ctx.close();
  return `${name}: ok${asked ? '' : ' (score did not make a board)'}\n${board.replace(/\n+/g, ' | ')}`;
}

try {
  const results = await Promise.allSettled(Object.entries(sizes).map(([n, o]) => run(n, o)));
  for (const r of results) console.log(r.status === 'fulfilled' ? r.value : `FAILED ${r.reason.stack}`);
  process.exitCode = results.some((r) => r.status === 'rejected') ? 1 : 0;
} finally {
  await browser.close();
}
