// Plays the game thousands of balloons at a time with pretend players of different speeds,
// to check the difficulty after changing src/config.ts.   npm run balance [games]
// Each kind of player runs in its own process, side by side.
import { spawn } from 'node:child_process';
import { createServer } from 'vite';

const names = ['small child', 'beginner', 'average', 'good', 'expert'];
const only = process.argv[3];
if (!only) {
  const out = await Promise.all(
    names.map(
      (n) =>
        new Promise((done) => {
          let text = '';
          const p = spawn(process.execPath, [process.argv[1], process.argv[2] ?? '8', n], { stdio: ['ignore', 'pipe', 'inherit'] });
          p.stdout.on('data', (d) => (text += d));
          p.on('close', () => done(text));
        }),
    ),
  );
  process.stdout.write(out.join(''));
  process.exit(0);
}

const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
const { Party } = await vite.ssrLoadModule('/src/game/party.ts');
const { allGroups, walk } = await vite.ssrLoadModule('/src/game/groups.ts');
const { Rng } = await vite.ssrLoadModule('/src/game/rng.ts');

// Try other numbers without editing the config: TRY='{"rate":1.5}' npm run balance
const { CONFIG } = await vite.ssrLoadModule('/src/config.ts');
const { startColors, extraColorsAt, ...tweaks } = JSON.parse(process.env.TRY ?? '{}');
Object.assign(CONFIG.spawn, tweaks);
if (startColors) CONFIG.levels.startColors = startColors;
if (extraColorsAt) CONFIG.levels.extraColorsAt = extraColorsAt;

const games = Number(process.argv[2]) || 8;
/**
 * gap: seconds to find the next chain. each: seconds to drag on to each balloon. most: the longest chain they'd make.
 * sight: how many groups they compare. power: chance to use a power-up when one is there.
 */
const players = {
  'small child': { gap: 1.9, each: 0.4, most: 4, sight: 1, power: 0.15 },
  beginner: { gap: 1.4, each: 0.27, most: 6, sight: 1, power: 0.25 },
  average: { gap: 1.0, each: 0.19, most: 99, sight: 2, power: 0.35 },
  good: { gap: 0.7, each: 0.14, most: 99, sight: 4, power: 0.35 },
  expert: { gap: 0.45, each: 0.1, most: 99, sight: 12, power: 0.3 },
};
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

for (const [name, who] of Object.entries(players).filter(([n]) => n === only)) {
  const runs = [];
  let maxPpb = 0;
  let maxBps = 0;
  let noMove = 0;
  let looks = 0;
  const bombs = [];
  for (let g = 0; g < games; g++) {
    const party = new Party(1000 + g);
    const rng = new Rng(77 + g);
    let next = 2.5;
    let path = [];
    let used = 0;
    while (!party.over && party.time < 900) {
      party.update(1 / 60);
      used += party.events.splice(0).filter((e) => e.type === 'power' && e.power === 'bomb').length;
      if (party.time < next) continue;
      if (party.finger) {
        const to = path.shift();
        if (to) party.drag(to.x, to.y);
        else party.release();
        next = party.time + (to ? who.each : who.gap) * rng.range(0.7, 1.4);
        continue;
      }
      next = party.time + who.gap * rng.range(0.7, 1.4);
      const visible = party.live.filter((i) => i.y > 0);
      const powers = visible.filter((i) => i.power && i.power !== 'rainbow');
      const groups = allGroups(visible);
      looks++;
      if (!groups.length) noMove++;
      if (powers.length && (rng.next() < who.power || !groups.length)) {
        const p = rng.pick(powers);
        party.press(p.x, p.y);
        party.cancel();
      } else if (groups.length) {
        const seen = Array.from({ length: who.sight }, () => rng.pick(groups)).sort((a, b) => b.length - a.length)[0];
        path = walk(seen).slice(0, who.most);
        const from = path.shift();
        party.press(from.x, from.y);
        next = party.time + who.each;
      }
    }
    const s = party.stats;
    runs.push(s);
    bombs.push(used);
    maxPpb = Math.max(maxPpb, s.score / s.popped);
    maxBps = Math.max(maxBps, s.popped / s.seconds);
  }
  const m = (k) => median(runs.map((r) => r[k]));
  const secs = runs.map((r) => r.seconds).sort((a, b) => a - b);
  console.log(
    `${name.padEnd(12)} time ${Math.round(m('seconds'))}s (${Math.round(secs[0])}-${Math.round(secs.at(-1))})  level ${m('level')}  score ${m('score')}  popped ${m('popped')}  best group ${m('bestGroup')}  streak ${m('bestStreak')}  bombs ${median(bombs)}  no match ${((100 * noMove) / looks).toFixed(1)}%  max pts/balloon ${maxPpb.toFixed(1)}  max balloons/s ${maxBps.toFixed(2)}`,
  );
}
await vite.close();
