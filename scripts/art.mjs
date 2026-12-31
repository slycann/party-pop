// Re-renders the game's art with Blender.   npm run art            (everything, about 2 minutes)
//                                            npm run art -- cake bomb-pink (just these)
//                                            npm run art -- --draft  (quick and grainy)
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const app = '/Applications/Blender.app/Contents/MacOS/Blender';
const blender = process.env.BLENDER ?? (existsSync(app) ? app : 'blender');
const script = fileURLToPath(new URL('../art/render.py', import.meta.url));
const r = spawnSync(blender, ['-b', '--factory-startup', '--python-exit-code', '1', '-P', script, '--', ...process.argv.slice(2)], { stdio: 'inherit' });
if (r.error) console.error("Couldn't start Blender. Install it, or set BLENDER to its path.");
if (r.status !== 0) process.exit(r.status ?? 1);
const names = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!names.length || names.includes('icon')) await shrinkIcons();

/** Phones need the app icons as PNG, and Blender writes those big. 256 colors look the same at a third of the size. */
async function shrinkIcons() {
  let sharp;
  try {
    sharp = createRequire(new URL('../leaderboard/package.json', import.meta.url))('sharp'); // comes with wrangler
  } catch {
    return console.warn('Icons left full size: run npm --prefix leaderboard install to shrink them.');
  }
  for (const name of ['icon-512', 'icon-192', 'apple-touch-icon']) {
    const file = fileURLToPath(new URL(`../public/icons/${name}.png`, import.meta.url));
    const small = await sharp(readFileSync(file)).png({ palette: true, quality: 95, effort: 10, dither: 0.6 }).toBuffer();
    if (small.length < statSync(file).size) writeFileSync(file, small);
  }
}
