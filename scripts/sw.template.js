// Offline support, filled in by vite.config.ts at build time with a version and the full file list.
// The whole game is saved on the first visit. After that it always starts from the saved copy, and a
// new version is fetched in the background.
const CACHE = 'party-pop-__VERSION__';
const FILES = __FILES__;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      // Only this game's old versions: other games on the same site have their own caches.
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('party-pop-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return; // the leaderboard goes straight out
  const wanted = req.mode === 'navigate' ? './' : req;
  // ignoreVary: some hosts send "Vary: Origin", which would stop the saved script and styles from matching.
  event.respondWith(caches.open(CACHE).then((c) => c.match(wanted, { ignoreSearch: true, ignoreVary: true })).then((hit) => hit || fetch(req)));
});
