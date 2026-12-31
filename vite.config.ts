import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** Writes dist/sw.js with every built file listed, so the game works offline after one visit. */
function offline(): Plugin {
  let out = 'dist';
  return {
    name: 'party-pop-offline',
    apply: 'build',
    configResolved(c) {
      out = resolve(c.root, c.build.outDir);
    },
    closeBundle() {
      const files = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile() && f.name !== 'sw.js' && !f.name.startsWith('.'))
        .map((f) => relative(out, join(f.parentPath, f.name)).split(sep).join('/'))
        .sort();
      const hash = createHash('sha256');
      const template = readFileSync(new URL('./scripts/sw.template.js', import.meta.url), 'utf8');
      hash.update(template);
      for (const f of files) hash.update(f).update(readFileSync(join(out, f)));
      const list = ['./', ...files.filter((f) => f !== 'index.html').map((f) => './' + f)];
      writeFileSync(join(out, 'sw.js'), template.replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(list)));
    },
  };
}

// Relative base so the same build works on GitHub Pages (/party-pop/), from any folder, and inside an iOS app.
export default defineConfig({
  base: './',
  plugins: [offline()],
  // Reachable from an iPhone/iPad on the same Wi-Fi for playtesting. (5174 is Color Trail.)
  server: { host: true, port: 5175, strictPort: true, allowedHosts: ['.local', '.ts.net'] },
  build: { target: 'es2022' },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
});
