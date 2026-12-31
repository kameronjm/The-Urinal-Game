/*
 * Lets the game open with no signal, which is where it tends to get played.
 *
 * Network first: a new version on GitHub always wins, and the saved copy is
 * only used when the network fails or dawdles. "no-cache" makes the browser
 * check with GitHub every time, because Pages lets files go ten minutes stale
 * and a new page with old scripts is a broken page.
 */
const CACHE = 'urinal-game';
const PATIENCE_MS = 4000;
const FILES = [
  './', 'config.js', 'css/style.css', 'manifest.webmanifest',
  'js/engine.js', 'js/jake.js', 'js/lcd.js', 'js/jake-art.js', 'js/art.js', 'js/stage.js',
  'js/jake-lines.js', 'js/lines.js', 'js/audio.js', 'js/board.js', 'js/main.js',
  'assets/fonts/departure-mono.woff2', 'assets/fonts/tiny5.woff2', 'assets/icon.svg'
];
const HOME = new URL('./', self.location).pathname;

// True when the page being opened came from the saved copy. Its scripts then do
// too, at once: no second wait. Half a new version and half an old one takes a
// line that goes dead right after an update, and the next visit with a signal
// mends it.
let usingSaved = false;

self.addEventListener('install', (event) => {
  event.waitUntil(saveAll().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // The leaderboard lives on another origin and is never saved.
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  const opening = event.request.mode === 'navigate' && (url.pathname === HOME || url.pathname === HOME + 'index.html');
  event.respondWith(answer(event, opening));
});

// All of it or none of it.
async function saveAll() {
  const fresh = await Promise.all(FILES.map((file) => fetch(file, { cache: 'no-cache' })));
  if (!fresh.every((response) => response.ok)) throw new Error('GitHub is not all there');
  const cache = await caches.open(CACHE);
  await Promise.all(FILES.map((file, i) => cache.put(file, relabel(fresh[i]))));
}

async function answer(event, opening) {
  const key = opening ? './' : event.request;
  const network = download(event, key);
  const giveUp = wait(!opening && usingSaved ? 0 : PATIENCE_MS);
  const fresh = await Promise.race([network.catch(() => null), giveUp]);
  if (opening) usingSaved = !fresh;
  return fresh || (await caches.match(key, { ignoreSearch: true })) || network;
}

// Fetch a file and keep a copy, even if the saved one has been served by then.
function download(event, key) {
  const network = fetch(event.request, { cache: 'no-cache' }).then((response) => {
    if (response.status >= 500) throw new Error('GitHub said ' + response.status);
    return response.ok && response.type === 'basic' ? relabel(response) : response;
  });
  event.waitUntil(network.then((response) => {
    if (!response.ok) return undefined;
    const copy = response.clone();
    return caches.open(CACHE).then((cache) => cache.put(key, copy));
  }).catch(() => {}));
  return network;
}

// Without this the tab itself holds on to old scripts for ten minutes.
function relabel(response) {
  const headers = { 'content-type': response.headers.get('content-type'), 'cache-control': 'no-cache' };
  return new Response(response.body, { status: response.status, headers });
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms, null));
}
