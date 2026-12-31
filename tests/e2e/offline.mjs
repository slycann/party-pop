// Checks the built game with the network cut: loads from the saved copy, plays, keeps the score,
// and sends it after reconnecting. Starts its own empty leaderboard, so it doesn't need `npm run dev`.
//   node tests/e2e/offline.mjs
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { globSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';

const PORT = '8789';
process.env.VITE_LEADERBOARD_PORT = PORT;
const outDir = mkdtempSync(join(tmpdir(), 'party-pop-'));
const scores = mkdtempSync(join(tmpdir(), 'party-pop-scores-'));
const wrangler = fileURLToPath(new URL('../../leaderboard/node_modules/.bin/wrangler', import.meta.url));
const server = { cwd: fileURLToPath(new URL('../../leaderboard', import.meta.url)), stdio: 'ignore', env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } };
spawnSync(wrangler, ['d1', 'migrations', 'apply', 'party-pop-scores', '--local', '--persist-to', scores], server);
const leaderboard = spawn(wrangler, ['dev', '--port', PORT, '--persist-to', scores], server);
for (let i = 0; i < 60 && !(await fetch(`http://localhost:${PORT}/scores`).catch(() => null))?.ok; i++) await new Promise((r) => setTimeout(r, 500));
await build({ build: { outDir, emptyOutDir: true }, logLevel: 'error' });
const site = await preview({ build: { outDir }, preview: { port: 5176, strictPort: true }, logLevel: 'error' });
const executablePath = globSync(homedir() + '/Library/Caches/ms-playwright/chromium-*/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing').at(-1);
const browser = await chromium.launch({ executablePath });
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 700 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('http://localhost:5176/');
  await page.waitForFunction(() => document.getElementById('offlineState').textContent.includes('whole game saved'), null, { timeout: 15000 });
  console.log('saved for offline after one visit');

  await ctx.setOffline(true);
  await new Promise((done) => {
    site.httpServer.close(done);
    site.httpServer.closeAllConnections?.();
  }); // and the website is really gone
  await page.reload();
  await page.waitForSelector('#playBtn:enabled', { timeout: 10000 });
  const broken = await page.evaluate(() => [...document.images].filter((i) => !i.complete || !i.naturalWidth).map((i) => i.src));
  assert.deepEqual(broken, [], 'every picture loads offline');
  assert.ok(await page.evaluate(() => document.fonts.check('700 20px Fredoka')), 'the font loads offline');
  console.log('starts with no internet and no website');

  await page.click('#playBtn');
  // Scribble over the pile until something scores, then let it overflow.
  const box = await page.evaluate(() => ['--fx', '--fy', '--fw', '--fh'].map((v) => parseFloat(document.documentElement.style.getPropertyValue(v))));
  await page.waitForTimeout(3500);
  for (let i = 0; i < 40; i++) {
    const x = box[0] + box[2] * (0.12 + 0.76 * ((i * 0.37) % 1));
    const y = box[1] + box[3] * (0.62 + 0.3 * ((i * 0.61) % 1));
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let k = 1; k < 16; k++) await page.mouse.move(x + Math.cos(k * 0.8) * k * 5, y + Math.sin(k * 0.8) * k * 5);
    await page.mouse.up();
  }
  assert.notEqual(await page.textContent('#score'), '0', 'dragging scores in the built game');
  await page.waitForSelector('#over:not(.hidden)', { timeout: 90000 });
  await page.fill('#initials', 'OFF');
  await page.click('#entrySave');
  await page.waitForSelector('#board:not(.hidden)');
  const offlineBoard = await page.innerText('#board .card');
  assert.match(offlineBoard, /OFF/);
  assert.match(offlineBoard, /waiting to send/);
  assert.match(offlineBoard, /back online/);
  console.log('score kept while offline:', offlineBoard.replace(/\n+/g, ' | '));

  await ctx.setOffline(false);
  await page.waitForFunction(() => !document.getElementById('board').innerText.includes('waiting to send'), null, { timeout: 10000 });
  assert.match(await page.innerText('#board .card'), /You're #1 in the world!/, 'the note says how it did');
  assert.doesNotMatch(await page.innerText('#board .card'), /back online/, 'and no longer says it is waiting');
  const top = await (await fetch(`http://localhost:${PORT}/scores?limit=50`)).json();
  assert.ok(top.top.some((e) => e.initials === 'OFF'), 'the server has the score');
  assert.deepEqual(errors, []);
  console.log('sent once back online');
} finally {
  await browser.close();
  leaderboard.kill();
  await site.close().catch(() => {});
  for (const d of [outDir, scores]) rmSync(d, { recursive: true, force: true });
}
