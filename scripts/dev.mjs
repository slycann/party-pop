// npm run dev: starts the game and a local test leaderboard together. No Cloudflare account needed;
// test scores stay in leaderboard/.wrangler on this Mac.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const server = root + 'leaderboard';
const PORT = '8788';
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false' };

if (!existsSync(server + '/node_modules')) spawnSync('npm', ['install'], { cwd: server, stdio: 'inherit' });
spawnSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'party-pop-scores', '--local'], { cwd: server, stdio: ['ignore', 'ignore', 'inherit'], env: { ...env, CI: '1' } });

const kids = [
  // 0.0.0.0 so a phone on the same Wi-Fi can reach it too.
  spawn('npx', ['wrangler', 'dev', '--ip', '0.0.0.0', '--port', PORT], { cwd: server, stdio: ['ignore', 'ignore', 'inherit'], env }),
  spawn('npx', ['vite', ...process.argv.slice(2)], { cwd: root, stdio: 'inherit', env: { ...env, VITE_LEADERBOARD_PORT: PORT } }),
];
const stop = () => {
  for (const k of kids) k.kill('SIGTERM');
};
for (const k of kids) k.on('exit', stop);
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
