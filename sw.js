// Lets the app open with no signal, like an installed app. The page itself comes from the network
// when it answers within 3 seconds (so an update shows at once), else from the copy kept here, and
// then every file it loads comes from the same place: the scripts share one scope, so an old one
// next to a new one could break (which is also why the kept copy is renewed all at once). The font
// is kept too. Card data and pictures are not this file's business: the app keeps its data in
// IndexedDB, and pictures come and go with the network.
const SHELL = 'shell', FONTS = 'fonts';
const FILES = [
  './', 'manifest.json', 'icons/icon.svg', 'icons/icon-180.png',
  'style.css', 'home.css', 'cardview.css', 'portfolio.css', 'wishlist.css', 'trainer.css', 'packs.css',
  'app.js', 'game.js', 'home.js', 'cardview.js', 'portfolio.js', 'wishlist.js', 'trainer.js', 'packs.js',
];
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Baloo+2:wght@500;700;800&display=swap'; // as in index.html
let fromKept = false; // the page on screen came from the kept copy

addEventListener('install', e => {
  skipWaiting();
  // The font gets 5 seconds: a font host that doesn't answer mustn't hold up the app working offline.
  e.waitUntil(Promise.all([keepAll(), Promise.race([keepFont(), new Promise(done => setTimeout(done, 5000))])]));
});
addEventListener('activate', e => e.waitUntil(clients.claim()));

addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin === location.origin) e.respondWith(e.request.mode === 'navigate' ? page(e) : file(e.request));
  else if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) e.respondWith(font(e.request));
});

// Every file in one go: all of them are kept, or (if one doesn't download) none.
function keepAll() {
  return caches.open(SHELL).then(cache => cache.addAll(FILES.map(f => new Request(f, { cache: 'no-cache' }))));
}

// The first launch loads the font before this worker is in charge, so it is fetched here.
function keepFont() {
  return caches.open(FONTS).then(async cache => {
    const res = await fetch(FONT_CSS);
    if (!res.ok) return;
    await cache.put(FONT_CSS, res.clone());
    await cache.addAll([...new Set((await res.text()).match(/https:\/\/fonts\.gstatic\.com[^)]+/g))]);
  }).catch(() => {}); // the system font will do
}

const download = req => fetch(req, { cache: 'no-cache' });

async function page(e) {
  const got = download(e.request);
  // Once the page has come (also after the 3 seconds are up), the kept copy is renewed for next time.
  e.waitUntil(got.then(r => r.ok && keepAll()).catch(() => {}));
  const kept = await caches.match('./', { cacheName: SHELL }); // whatever its address, it is the one page (the rest is the #hash)
  if (!kept) return got;
  const answer = got.then(r => (r.status >= 500 ? null : r), () => null); // a server in trouble is no answer either
  const res = await Promise.race([answer, new Promise(done => setTimeout(done, 3000, null))]);
  fromKept = !res;
  return res || (await caches.match('./', { cacheName: SHELL })) || kept; // read again: it may have been renewed meanwhile
}

async function file(req) {
  const kept = await caches.match(req, { cacheName: SHELL, ignoreSearch: true });
  if (fromKept && kept) return kept;
  return download(req).then(r => (r.status >= 500 && kept) || r, err => kept || Promise.reject(err));
}

async function font(req) {
  const cache = await caches.open(FONTS);
  const kept = await cache.match(req);
  if (kept) return kept;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
  return res;
}
