// Dev helper: node scripts/shot.mjs <url or file> <out.png> [width] [height] [scale] [ms to wait]
import { chromium } from '@playwright/test';
import { homedir } from 'node:os';
import { globSync } from 'node:fs';

const [url, out, w = '1200', h = '800', scale = '1', wait = '500'] = process.argv.slice(2);
export const executablePath = globSync(homedir() + '/Library/Caches/ms-playwright/chromium-*/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing').at(-1);
const browser = await chromium.launch({ executablePath, args: ['--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +scale });
await page.goto(url);
await page.waitForTimeout(+wait);
await page.screenshot({ path: out });
await browser.close();
