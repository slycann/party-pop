import './ui/styles.css';
import { App } from './app';
import { loadSprites } from './render/sprites';

// iOS Safari: stop pinch and double-tap zoom from fighting the game.
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

async function start(): Promise<void> {
  const [sprites] = await Promise.all([loadSprites(), document.fonts.load('700 40px Fredoka').catch(() => [])]);
  const app = new App(document.getElementById('balloons') as HTMLCanvasElement, document.getElementById('stage') as HTMLCanvasElement, sprites);
  app.ui.ready();
  if (import.meta.env.DEV) Object.assign(window, { app }); // poke at it from the console while tuning
  offline(app);
}

/** Saves the whole game on the device after the first visit (public website only; an app has it built in). */
function offline(app: App): void {
  if (location.protocol === 'capacitor:') return app.ui.setOffline('This app works without internet.');
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return app.ui.setOffline('');
  const hadOne = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // A new version just finished downloading. Switch to it, unless someone is in the middle of a game.
    if (hadOne && app.phase === 'demo') location.reload();
  });
  navigator.serviceWorker
    .register('./sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then(() => app.ui.setOffline('✅ This device has the whole game saved, so it works without internet.'))
    .catch(() => app.ui.setOffline(''));
}

start().catch((err) => {
  console.error(err);
  document.getElementById('playBtn')!.textContent = "Couldn't load";
  document.querySelector('.tagline')!.textContent = 'Check your connection, then reload the page.';
});
