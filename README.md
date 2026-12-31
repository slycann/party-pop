# Party Pop

A birthday party water balloon game. Balloons tumble into a tank, and you drag your finger across 3 or more touching balloons of the same color, then let go to burst them. Longer chains are worth a lot more. The party ends when the pile stays over the dashed line for 4 seconds.

**Play it: https://slycann.github.io/party-pop/**

Works in any modern browser, on phones, tablets and computers, and **offline** after the first visit.

## Run it

```bash
npm install && npm --prefix leaderboard install && npm --prefix leaderboard run db:migrate:local
```

```bash
npm run dev        # game on http://localhost:5175, test leaderboard on 8788
```

To try it on a phone on the same Wi-Fi, open the "Network" address it prints.

## Check it

```bash
npm test                            # unit tests: rules, physics, balloon shapes, leaderboard
npm run build                       # typecheck + production build into dist/
node tests/e2e/playthrough.mjs      # whole games in a real browser at three screen sizes (needs npm run dev)
node tests/e2e/offline.mjs          # the built game with the network cut (starts its own test leaderboard)
node tests/e2e/graphics.mjs         # balloons come back if the phone drops the graphics (needs npm run dev)
npm run balance                     # simulated players, from small child to expert, after changing the pace
```

`TRY='{"rate":1.5}' npm run balance` tries other pacing without editing the config.

## How it plays

- **Dragging:** each balloon has to match the color and touch one already picked. Brushing another color is ignored, and letting go of a chain that's too short costs nothing. If the first balloon was the wrong one, sliding onto another starts there instead.
- **Score:** a chain of n balloons is worth n × (n − 1) × 5. Popping quickly builds a streak: ×2 at 4 in a row, ×3 at 12, ×4 at 25.
- **Power-ups** come from long chains: 7 or more earns one, and 10 or more earns a Color Bomb. The tank holds two at a time. Tap one to use it; a blast sets it off too.
  - Color Bomb: its color keeps changing. Pops every balloon of the color it shows. One also falls in by itself every 20 to 35 seconds (`bombEvery`), if there isn't one in the tank already.
  - Party Popper: pops everything around it.
  - Rainbow: matches any color.
  - Birthday Cake: no new balloons fall for 7 seconds.
- **Levels** make balloons fall faster. There are five colors to start with. Aqua joins at level 5 and orange at level 9.
- If nothing matches for a few seconds, a power-up drops in to help.

Every number is in `src/config.ts`.

## Where things live

- `src/game/` is the whole game with no graphics: physics, groups, scoring and `Party`, which runs it. The same seed always gives the same game, so it can be tested and simulated.
- `src/render/` draws it. `jelly.ts` gives each balloon its water balloon shape: flat where it presses on something, bulging elsewhere, and wobbling when hit. `balloons.ts` wraps the Blender-rendered shading onto that shape with WebGL. `view.ts` and `particles.ts` do the rest.
- `src/app.ts` is the main loop, `src/ui/` the menus, and `src/audio/sfx.ts` the sounds, made in the browser with no audio files.
- `src/leaderboard.ts` keeps scores on the device, talks to the server, and holds scores made offline until there's a connection.
- `art/render.py` builds every picture in Blender. `npm run art` renders them all into `public/`, and `npm run art -- cake` renders just one.
- `vite.config.ts` writes the offline service worker at build time, listing every file.

## Publishing

`.github/workflows/deploy.yml` tests, builds and publishes to GitHub Pages on every push to `main`. In the repo's settings, Pages must be set to "GitHub Actions".

To install it: Share → Add to Home Screen on iPhone and iPad, File → Add to Dock in Safari on a Mac, or the install icon in Chrome's address bar.

## Leaderboard server

A small Cloudflare Worker (`leaderboard/src/index.ts`) with a D1 database, like Color Trail's. Its address is `LIVE_URL` in `src/leaderboard.ts`. `npm run dev` uses a local copy instead, so testing never touches the live scores.

Run these from `leaderboard/`. Wrangler needs a Cloudflare API token in `CLOUDFLARE_API_TOKEN`, or in `leaderboard/.env`, which git ignores. Never commit it.

```bash
npm run deploy               # publish changes to the server
```

```bash
npm run db:migrate:remote    # apply new SQL files in migrations/ to the live database
```

```bash
npx wrangler d1 execute party-pop-scores --remote --command "SELECT id, initials, score, level, created_at FROM scores ORDER BY score DESC LIMIT 20"
```

```bash
npx wrangler d1 execute party-pop-scores --remote --command "DELETE FROM scores WHERE id = 123"
```

Initials are three letters, with rude words refused. Scores the game couldn't produce are refused too, though a determined cheater could still fake one.
