// Phones can take the graphics memory away while the game is in the background. Checks the balloons
// come back afterwards. Needs `npm run dev` running.   node tests/e2e/graphics.mjs
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { globSync } from 'node:fs';

const executablePath = globSync(homedir() + '/Library/Caches/ms-playwright/chromium-*/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing').at(-1);
const browser = await chromium.launch({ executablePath, args: ['--use-angle=metal'] });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 664 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('http://localhost:5175/');
  await page.waitForSelector('#playBtn:enabled');
  await page.click('#playBtn');
  await page.waitForTimeout(2500);
  /** Share of the balloon layer that has something painted on it, and how colorful it is. */
  const painted = () =>
    page.evaluate(() => {
      window.app.step(0);
      const c = document.createElement('canvas');
      c.width = 100;
      c.height = 170;
      const g = c.getContext('2d');
      g.drawImage(document.getElementById('balloons'), 0, 0, 100, 170);
      const d = g.getImageData(0, 0, 100, 170).data;
      let full = 0;
      let vivid = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 128) continue;
        full++;
        if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 90) vivid++;
      }
      return { full: full / (100 * 170), vivid: vivid / Math.max(1, full) };
    });
  const before = await painted();
  assert.ok(before.full > 0.15 && before.vivid > 0.6, 'balloons are drawn: ' + JSON.stringify(before));
  await page.evaluate(() => {
    window.lost = document.getElementById('balloons').getContext('webgl2').getExtension('WEBGL_lose_context');
    window.lost.loseContext();
  });
  await page.waitForTimeout(400);
  assert.ok((await painted()).full < 0.01, 'the graphics really went away');
  await page.evaluate(() => window.lost.restoreContext());
  await page.waitForTimeout(400);
  const after = await painted();
  assert.ok(after.full > 0.15 && after.vivid > 0.6, 'balloons come back: ' + JSON.stringify(after));
  assert.deepEqual(errors, []);
  console.log('balloons come back after the graphics are lost', JSON.stringify({ before, after }));
} finally {
  await browser.close();
}
