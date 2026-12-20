// Pokémon collection tracker: data, storage, the app shell, and the Sets tab (set list, set page,
// card search). Sets, cards, variants and prices come from TCGdex (https://tcgdex.dev); prices are
// TCGplayer market prices in USD. Pictures TCGdex lacks are borrowed from the Pokémon TCG data project.
// The other tabs and the pop-ups live in their own files (see index.html); ranks, badges and price
// moves are worked out in game.js.

const API = 'https://api.tcgdex.net/v2';
const PTCG = 'https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master';
const SCRYDEX = 'https://images.scrydex.com/pokemon'; // the image host behind that project
const DAY = 24 * 60 * 60 * 1000;

// TCGdex set id -> Scrydex expansion id, for sets the picture data names differently or leaves out.
// Listed by hand because Scrydex answers an unknown id with a placeholder picture, not an error
// (card numbering of these sets was checked against TCGdex on 2026-12-15).
const SCRYDEX_ID = {
  '30th-c': 'me55c', mep: 'mep', mee: 'mee', '2023sv': 'mcd23', '2024sv': 'mcd24', miscp: 'miscp', 'ex5.5': 'wb1',
  'tk-dp-m': 'tk3a', 'tk-dp-l': 'tk3b', 'tk-hs-r': 'tk4a', 'tk-hs-g': 'tk4b', 'tk-bw-z': 'tk5a', 'tk-bw-e': 'tk5b',
  'tk-xy-sy': 'tk6a', 'tk-xy-n': 'tk6b', 'tk-xy-w': 'tk7a', 'tk-xy-b': 'tk7b', 'tk-xy-latio': 'tk8a', 'tk-xy-latia': 'tk8b',
  'tk-xy-su': 'tk9a', 'tk-xy-p': 'tk9b', 'tk-sm-l': 'tk10a', 'tk-sm-r': 'tk10b',
  exu: 'ex10', rc: 'bw11', // sub-collections of Unseen Forces / Legendary Treasures: borrow the parent's logo
};
// Picture-data sets (and cards) whose pictures images.pokemontcg.io lacks: it answers with a picture
// of the card back, not an error. Scrydex has them (checked 2026-12-16 across all 177 sets).
const PTCG_GAPS = new Set(['mcd14', 'mcd15', 'mcd17', 'mcd18', 'ex5-102']);

// A card's standard printings. `keys` are the TCGplayer price names TCGdex uses for each.
const VARIANTS = [
  { id: 'normal', label: 'Normal', keys: ['normal', 'unlimited'] },
  { id: 'holo', label: 'Holo', keys: ['holofoil', 'unlimited-holofoil'] },
  { id: 'reverse', label: 'Reverse Holo', keys: ['reverse-holofoil'] },
  { id: 'firstEdition', label: '1st Edition', keys: ['1st-edition-holofoil', '1st-edition'] },
];
const LABEL = Object.fromEntries(VARIANTS.map(v => [v.id, v.label]));

// Patterned reverse holos have ids like "reverse-pokeball" -> "Poké Ball Reverse".
function variantLabel(id) {
  if (LABEL[id]) return LABEL[id];
  const foil = id.replace('reverse-', '').replace(/ball$/, ' ball').replace('poke ', 'poké ');
  return foil.replace(/(^|[ -])(\w)/g, (m, sep, ch) => (sep && ' ') + ch.toUpperCase()) + ' Reverse';
}
const isFoil = v => v === 'holo' || v.startsWith('reverse'); // the shiny printings

const view = document.getElementById('view');
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const norm = s => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
const numKey = s => s.toUpperCase().replace(/\d+/g, d => +d); // card numbers: "SV001" and "SV1" are the same
const money = n => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const fmtDate = d => new Date(d + 'T00:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
const fmtDay = d => new Date(d + 'T00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const today = () => new Date().toLocaleDateString('en-CA'); // "2026-12-15", in local time
const plural = (n, word) => `${word}${n === 1 ? '' : 's'}`;
// Rounded down, so 100% only when truly complete; a started set never reads 0%.
const pct = (have, total) => (have && 100 * have < total ? '<1' : Math.floor(100 * have / total)) + '%';
// A stable colour per series, so the Sets tab isn't a wall of identical tiles.
const hue = name => [...name].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);

// ---------- Shell ----------
// Opened from its Home Screen icon: an app of its own, with no browser around it.
const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;

document.getElementById('theme').addEventListener('click', () => {
  const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('theme', theme);
});
// Until I pick one, the theme follows the device's, also when that changes (dark at sunset).
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => {
  if (!localStorage.getItem('theme')) document.documentElement.dataset.theme = e.matches ? 'dark' : 'light';
});

// The round red button in the tab bar: open a pack (of the set on screen, if one is).
document.getElementById('packbtn').addEventListener('click', () => openPack(current && setInfo(current.setId), current?.set));
// The tab I'm already on loads its page again: a home-screen app has no reload button.
document.querySelector('.tabs').addEventListener('click', e => {
  if (e.target.closest('a')?.hash === location.hash) route();
});
// iOS keeps a home-screen app asleep rather than closing it. Back on a new day, it shows that day
// (fresh prices, the day's value) as if just opened; not while a pop-up is open, though.
document.addEventListener('visibilitychange', () => {
  if (standalone && !document.hidden && routedOn !== today() && !document.querySelector('dialog[open]')) route();
});
// iPhones show the :active press of buttons and tiles only on a page that listens for touches.
document.addEventListener('touchstart', () => {}, { passive: true });

// Pop-ups close on their × button and on a tap outside them. (On each pop-up, not on the
// document: iOS sends no click for a tap on the backdrop to a listener further up.)
for (const box of document.querySelectorAll('dialog')) {
  box.addEventListener('click', e => {
    const r = box.getBoundingClientRect();
    const outside = e.target === box && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
    if (outside || e.target.closest('.close')) box.close();
  });
}

// A short message that pops up above the tab bar and goes away by itself.
function toast(text) {
  const box = document.getElementById('toasts');
  const el = document.createElement('div');
  el.textContent = text;
  while (box.children.length > 2) box.firstChild.remove(); // three at most: more would cover a pop-up
  box.append(el);
  box.hidePopover(); // shown again so that it sits above a pop-up opened since
  box.showPopover();
  setTimeout(() => {
    el.remove();
    if (!box.children.length) box.hidePopover();
  }, 3500);
}

// ---------- Storage ----------
// What I own lives in localStorage: { setId: { cardId: { normal: 1, reverse: 2 } } }, copies per variant.
const owned = JSON.parse(localStorage.getItem('owned') || '{}');
// Before the app counted copies a card was a plain list of variants: that is one copy of each.
for (const cards of Object.values(owned)) {
  for (const [id, mine] of Object.entries(cards)) {
    if (Array.isArray(mine)) cards[id] = Object.fromEntries(mine.map(v => [v, 1]));
  }
}
const mineOf = (setId, cardId) => Object.keys(owned[setId]?.[cardId] || {});
const countOf = (setId, cardId, variant) => owned[setId]?.[cardId]?.[variant] || 0;

// Add n copies of a variant (n = -1 takes one away).
function addOwned(setId, cardId, variant, n) {
  const set = (owned[setId] ??= {});
  const card = (set[cardId] ??= {});
  card[variant] = (card[variant] || 0) + n;
  if (card[variant] <= 0) delete card[variant];
  if (!Object.keys(card).length) delete set[cardId];
  if (!Object.keys(set).length) delete owned[setId];
  localStorage.setItem('owned', JSON.stringify(owned));
}

// Cards I'm chasing: { cardId: { set, price, on } }. `price` is its cheapest printing on the day I starred it.
const wish = JSON.parse(localStorage.getItem('wish') || '{}');
const saveWish = () => localStorage.setItem('wish', JSON.stringify(wish));
const cheapest = card => {
  const prices = Object.values(card.prices).filter(p => p != null);
  return prices.length ? Math.min(...prices) : null;
};

// The collection's value, one entry per day the app was opened: [['2026-12-15', 1162.61], ...]
const valueLog = JSON.parse(localStorage.getItem('valueLog') || '[]');

// Downloaded set/card data is cached in IndexedDB (too big for localStorage). iOS can cut the
// connection while the app sleeps in the background; the next request then opens a new one.
let db = openDb();
function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('pokemon-collection', 8);
    req.onupgradeneeded = () => {
      // It only holds downloads, so a format change just starts the cache over.
      if (req.result.objectStoreNames.contains('cache')) req.result.deleteObjectStore('cache');
      req.result.createObjectStore('cache');
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => req.result.close(); // let a newer version of the app in another tab upgrade
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
    // An older copy of the app open in another tab holds the old version open.
    req.onblocked = () => { view.innerHTML = '<p class="status">The app was updated: close its other tabs to finish.</p>'; };
  });
}
async function idb(mode, run) {
  let store;
  try {
    store = (await db).transaction('cache', mode).objectStore('cache');
  } catch {
    db = openDb(); // the connection is gone: one more go on a new one
    store = (await db).transaction('cache', mode).objectStore('cache');
  }
  return new Promise((resolve, reject) => {
    const req = run(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      db = openDb(); // whatever went wrong, the next request starts on a fresh connection
      reject(req.error);
    };
  });
}
// It is only a cache: one that can't be read is an empty one, and one that can't be written to
// leaves the download in memory for now. A failed read gets one more go, on the fresh connection.
const cacheRead = key => idb('readonly', s => s.get(key)).catch(() => idb('readonly', s => s.get(key)));
const cacheGet = key => cacheRead(key).catch(() => undefined);
const cachePut = (key, value) => idb('readwrite', s => s.put(value, key)).catch(() => {});

// ---------- Data ----------
async function gql(query) {
  const res = await fetch(API + '/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const json = await res.json();
  if (json.errors) throw new Error(json.errors[0].message);
  return json.data;
}

let setList = []; // every set, once loadSets has run (every page runs it first)
const setInfo = id => setList.find(s => s.id === id);

// One download at a time: every page, redraw and award check asks for the sets.
let setsLoading = null;
const loadSets = () => (setsLoading ??= fetchSets().finally(() => { setsLoading = null; }));

// A list over a day old is used as it is while a fresh one downloads: a weak signal mustn't hold
// every page up. Only with no list at all does a page wait for the download.
let setsRefresh = null;
async function fetchSets() {
  const cached = await cacheGet('sets');
  if (!cached) return (setList = await downloadSetList());
  if (Date.now() - cached.at > DAY) setsRefresh ??= downloadSetList().catch(() => {}).finally(() => { setsRefresh = null; });
  return (setList = cached.sets);
}

async function downloadSetList() {
  const [data, ptcg, series] = await Promise.all([
    gql('{ sets { id name logo releaseDate serie { id name } cardCount { total } } }'),
    fetch(PTCG + '/sets/en.json').then(r => r.json()).catch(() => []),
    fetch(API + '/en/series').then(r => r.json()).catch(() => []), // only for the series logos
  ]);
  // TCG Pocket is the digital-only game, not physical cards.
  const sets = data.sets.filter(s => s.serie.id !== 'tcgp').map(s => {
    // The same set in the picture data: by name, else by id.
    const alias = SCRYDEX_ID[s.id];
    const twin = ptcg.find(p => norm(p.name) === norm(s.name)) || ptcg.find(p => p.id === (alias || s.id));
    const logos = [s.logo && s.logo + '.webp', twin?.images.logo || (alias && `${SCRYDEX}/${alias}-logo/logo`)].filter(Boolean);
    const serieLogo = series.find(x => x.id === s.serie.id)?.logo;
    return {
      id: s.id, name: s.name, releaseDate: s.releaseDate, total: s.cardCount.total,
      serie: s.serie.name, serieLogo: serieLogo && serieLogo + '.webp',
      logo: logos[0], logo2: logos[1], // logo2 is used if the first fails to load
      // Where missing card pictures come from: matched against the picture data, or, for sets
      // it leaves out, fetched from Scrydex by card number.
      ptcg: twin?.id, scrydex: twin ? undefined : alias,
    };
  });
  // Without the picture data (it didn't download), try for it again in ten minutes, not tomorrow.
  await cachePut('sets', { at: ptcg.length ? Date.now() : Date.now() - DAY + 10 * 60e3, sets });
  return (setList = sets);
}

// Promises, so that everyone asking for a set gets the very same object.
const mem = {}; // setId -> promise of the downloaded { cards, pricedAt } (undefined if not downloaded)
// A failed read isn't remembered, and once the set reads again, the pages it left short catch up.
const failedReads = new Set();
const cachedSet = id => {
  const p = (mem[id] ??= cacheRead('set:' + id).then(
    set => { if (failedReads.delete(id)) setTimeout(pricesChanged); return set; },
    () => { failedReads.add(id); if (mem[id] === p) delete mem[id]; })); // not a download stored meanwhile
  return p;
};
const loading = {}; // setId -> download in flight
const imaging = new Set(); // setIds whose missing pictures are being fetched again
const loadSet = info => (loading[info.id] ??= downloadSet(info).finally(() => delete loading[info.id]));

// A card as TCGdex lists it in a set or a search: name, number and picture only.
// Rarity, type, variants and prices arrive per card (fetchDetails); variants: null means "not yet".
const briefCard = (info, c) => ({
  id: c.id, num: c.localId, name: c.name, rarity: '', type: '', variants: null, prices: {},
  image: c.image ? c.image + '/low.webp'
    : info.scrydex ? `${SCRYDEX}/${info.scrydex}-${numKey(c.localId)}/small` : null,
});

async function downloadSet(info) {
  let set = await cachedSet(info.id);
  if (!set) {
    const res = await fetch(`${API}/en/sets/${encodeURIComponent(info.id)}`);
    if (!res.ok) throw new Error('TCGdex ' + res.status);
    const cards = (await res.json()).cards.map(c => briefCard(info, c));
    set = { cards, pricedAt: 0 };
    if (cards.some(c => !c.image) && !(info.ptcg && await fillImages(cards, info.ptcg))) set.needImages = true;
    mem[info.id] = Promise.resolve(set);
    await cachePut('set:' + info.id, set);
  } else if (set.needImages && !imaging.has(info.id)) {
    // The picture data didn't download last time (or the set list had none). Not waited for: the
    // cards show meanwhile, and the pictures from the next drawing on.
    const ptcg = setInfo(info.id)?.ptcg;
    if (ptcg) {
      imaging.add(info.id);
      fillImages(set.cards, ptcg).then(ok => {
        if (ok) { delete set.needImages; cachePut('set:' + info.id, set); }
      }).finally(() => imaging.delete(info.id));
    }
  }
  return set;
}

// Borrow pictures for cards TCGdex has none for. Match on card number, but only when the names
// agree (the two sources number some promos differently); failing that, on a name unique in the set.
// False if the picture data couldn't be downloaded.
async function fillImages(cards, ptcgId) {
  const theirs = await fetch(`${PTCG}/cards/en/${ptcgId}.json`).then(r => (r.ok ? r.json() : null)).catch(() => null);
  if (!theirs) return false;
  const theirNames = theirs.map(t => norm(t.name));
  const myNames = cards.map(c => norm(c.name));
  const unique = (names, n) => names.indexOf(n) === names.lastIndexOf(n);
  cards.forEach((card, i) => {
    if (card.image) return;
    const name = myNames[i];
    let j = theirs.findIndex((t, k) => theirNames[k] === name && numKey(t.number) === numKey(card.num));
    if (j < 0 && unique(myNames, name) && unique(theirNames, name)) j = theirNames.indexOf(name);
    if (j >= 0) card.image = PTCG_GAPS.has(ptcgId) || PTCG_GAPS.has(theirs[j].id) ? `${SCRYDEX}/${theirs[j].id}/small` : theirs[j].images.small;
  });
  return true;
}

// Rarity, type, variants and prices only come one card at a time, so fetch a few at once.
// Returns how many failed; stops early once alive() turns false.
async function fetchDetails(cards, onEach, alive = () => true) {
  const queue = [...cards];
  let failed = 0;
  const worker = async () => {
    for (let card; alive() && (card = queue.shift());) {
      try {
        const res = await fetch(`${API}/en/cards/${encodeURIComponent(card.id)}`);
        if (!res.ok && res.status !== 404) throw new Error(res.status);
        applyDetails(card, res.ok ? await res.json() : {});
      } catch {
        failed++;
      }
      onEach(card);
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return failed;
}

// (Re)price a set (or just some of its cards) and cache the result.
const pricing = new Set(); // set ids with a refresh in flight
async function refreshCards(setId, set, cards = set.cards) {
  if (pricing.has(setId)) return;
  pricing.add(setId);
  let done = 0;
  const failed = await fetchDetails(cards, card => onPrice(setId, card, ++done, cards.length));
  // Done. (After pricing only some of its cards, the rest are left for the set page to re-price.)
  if (!failed) set.pricedAt = cards === set.cards ? Date.now() : Date.now() - DAY - 1;
  await cachePut('set:' + setId, set);
  pricing.delete(setId);
  onPricesDone(setId, failed, cards.length);
}

// The portfolio only adds up if every set I own (or want) cards in is downloaded and priced. That
// isn't a given: a card ticked from the search may be the first from its set, and the download
// cache can be reset. After that, the cards I own or want get fresh prices once a day; that is
// what the value history and the movers are made of.
let ensuring = Promise.resolve();
function ensureOwnedSets() {
  ensuring = ensuring.then(async () => {
    const sets = await loadSets();
    let changed = false;
    for (const id of new Set([...Object.keys(owned), ...Object.values(wish).map(w => w.set)])) {
      const info = sets.find(s => s.id === id);
      const set = info && await loadSet(info).catch(() => null); // offline for this one: go on with the rest
      if (!set) continue;
      if (!set.pricedAt) { // never priced, or some cards failed last time: price the ones still missing
        await refreshCards(id, set, set.cards.filter(c => !c.variants));
        continue;
      }
      const stale = set.cards.filter(c => (owned[id]?.[c.id] || wish[c.id]) && c.on !== today());
      if (!stale.length) continue;
      await fetchDetails(stale, () => {});
      await cachePut('set:' + id, set);
      changed = true;
    }
    if (changed) pricesChanged();
  }).catch(() => {}); // offline: try again next time
}

// Work out a card's rarity, type, which printings exist, and what each is worth.
function applyDetails(card, data) {
  const tcgplayer = data.pricing?.tcgplayer || {};
  const price = p => p?.marketPrice ?? p?.midPrice ?? null;
  const prices = {};
  for (const v of VARIANTS) {
    const p = v.keys.map(k => tcgplayer[k]).find(Boolean);
    if (p) prices[v.id] = price(p);
  }

  // Patterned reverse holos (Poké Ball, Master Ball, Energy...) are separate TCGplayer products
  // with their own prices. A pattern sharing the card's main product is just the regular reverse.
  const mainProducts = Object.values(tcgplayer).map(p => p?.productId).filter(Boolean);
  const reverses = (data.variants_detailed || []).filter(v => v.type === 'reverse' && !v.stamp?.length);
  const patterns = [];
  for (const v of reverses) {
    const id = 'reverse-' + v.foil;
    if (!v.foil || id in prices || mainProducts.includes(v.thirdParty?.tcgplayer)) continue;
    patterns.push(id);
    prices[id] = price(Object.values(v.pricing?.tcgplayer || {}).find(p => price(p) != null));
  }

  // If TCGplayer prices the card, the printings it lists are the ones that exist (TCGdex's own
  // flags are sometimes off). 1st Edition stays on its flag: it is real but often unpriced.
  const flag = data.variants || {};
  const priced = VARIANTS.some(v => v.id in prices);
  const plainReverse = reverses.some(v => !v.foil);
  const variants = VARIANTS.map(v => v.id).filter(id => priced
    ? id in prices || (id === 'firstEdition' && flag[id])
    : flag[id] && !(id === 'reverse' && patterns.length && !plainReverse));
  variants.push(...patterns);

  // The first pricing of a new day keeps the prices from the day before (`was`), so the
  // portfolio can show what moved.
  if (card.on !== today()) {
    if (card.on) [card.was, card.wasOn] = [card.prices, card.on];
    card.on = today();
  }
  card.rarity = data.rarity === 'None' ? '' : data.rarity || card.rarity; // TCGdex says 'None' for promos
  card.type = data.types?.[0] || card.type || '';
  card.variants = variants.length ? variants : ['normal'];
  card.prices = prices;
}

// Printings to show for a card (plus anything I own that the data no longer lists).
function variantsOf(setId, card) {
  if (!card.variants) return [];
  const extra = mineOf(setId, card.id).filter(v => !card.variants.includes(v));
  return extra.length ? [...card.variants, ...extra] : card.variants;
}

// Everything I own, added up: totals, per set, and one entry per owned variant.
// `pending` counts owned sets whose prices haven't been loaded yet.
async function portfolio() {
  const pf = { value: 0, cards: 0, copies: 0, pending: 0, sets: {}, entries: [] };
  for (const [setId, cards] of Object.entries(owned)) {
    const set = await cachedSet(setId);
    // Still to be priced; a set TCGdex no longer lists never will be, so it doesn't count.
    if (!set?.pricedAt && (!setList.length || setInfo(setId))) pf.pending++;
    let value = 0;
    for (const card of set?.cards || []) {
      for (const [variant, count] of Object.entries(cards[card.id] || {})) {
        const price = card.prices[variant] || 0;
        value += price * count;
        pf.copies += count;
        pf.entries.push({ setId, card, variant, count, price });
      }
    }
    const have = Object.keys(cards).length;
    pf.sets[setId] = { have, value, total: set?.cards.length, set };
    pf.value += value;
    pf.cards += have;
  }
  return pf;
}

// The header numbers. Also logs today's value, once every set I own is priced.
async function renderPortfolio() {
  const pf = await portfolio();
  document.getElementById('portfolio').innerHTML =
    `<b>${money(pf.value)}</b>${pf.cards} ${plural(pf.cards, 'card')} owned`;
  if (!pf.pending && (pf.cards || valueLog.length)) {
    const value = Math.round(pf.value * 100) / 100;
    if (valueLog.at(-1)?.[0] === today()) valueLog.at(-1)[1] = value; else valueLog.push([today(), value]);
    localStorage.setItem('valueLog', JSON.stringify(valueLog));
  }
  return pf;
}

// ---------- Changing the collection ----------
// Add or remove a copy of a card, then redraw everything that shows it.
function changeOwned(setId, card, variant, n) {
  moveCopy(setId, card, variant, n);
  collectionChanged();
}

// The same, but redrawing only the card itself: for adding many cards in one go (a pack).
// Call collectionChanged() after the last one.
function moveCopy(setId, card, variant, n) {
  const fresh = n > 0 && !mineOf(setId, card.id).length; // a card I didn't have at all
  addOwned(setId, card.id, variant, n);
  if (fresh && wish[card.id]) { // got it: off the wishlist
    delete wish[card.id];
    saveWish();
    toast(`Got ${card.name}! Off the wishlist.`);
  }
  drawTiles(setId, card, fresh);
}

function toggleWish(setId, card) {
  if (wish[card.id]) delete wish[card.id];
  else wish[card.id] = { set: setId, price: cheapest(card), on: today() };
  saveWish();
  drawTiles(setId, card);
  collectionChanged();
}

// Redraw a card's tiles (and the big view) after its copies or its star changed.
// `pop` plays the "new card" flip.
function drawTiles(setId, card, pop) {
  for (const el of view.querySelectorAll(`.card[data-id="${CSS.escape(card.id)}"]`)) {
    el.classList.toggle('have', mineOf(setId, card.id).length > 0);
    el.querySelector('.variants').innerHTML = variantButtons(setId, card);
    el.querySelector('.star').classList.toggle('on', !!wish[card.id]);
    if (pop) {
      el.classList.add('pop');
      setTimeout(() => el.classList.remove('pop'), 900);
    }
  }
  drawBig();
}

// Everything that hangs off what I own or want: the header, the page on screen, prices for
// sets that are new to me, and ranks, badges and finished sets.
function collectionChanged() {
  pricesChanged();
  ensureOwnedSets();
}
function pricesChanged() {
  renderPortfolio();
  redraw?.();
  checkAwards();
}

// ---------- Views ----------
let viewId = 0;      // bumps on every navigation so stale async work can bail out
let current = null;  // the open set: { setId, set, byId, els, tab, rarity, variant, sort, binder }
let listSets = null; // every set, newest first, while the list of sets is showing
let listScroll = 0;
let listQuery = '';  // what was in the list's search box when I left the page
let listShown = 0;   // how many of that search's cards were showing
let redraw = null;   // set by the page on screen: redraws it when the collection or its prices change

const logoImg = (s, attrs = '') =>
  `<img src="${esc(s.logo)}" ${s.logo2 ? `data-fallback="${esc(s.logo2)}"` : ''} alt="${esc(s.name)}" ${attrs}>`;

// A picture that fails to load tries its second source, then becomes a text placeholder.
view.addEventListener('error', e => {
  const img = e.target;
  if (img.tagName !== 'IMG') return;
  if (img.dataset.fallback) {
    img.src = img.dataset.fallback;
    delete img.dataset.fallback;
  } else if (img.closest('.sethead, summary, .row')) {
    img.remove();
  } else {
    const box = document.createElement('div');
    box.className = img.closest('.card') ? 'noimg' : 'nologo';
    box.textContent = img.alt;
    img.replaceWith(box);
  }
}, true);

// A tap on a card tile, on whichever page shows it: a variant button adds a copy (or takes one
// away if I have it), the star puts it on the wishlist, the picture opens the big view.
view.addEventListener('click', e => {
  const el = e.target.closest('.card');
  if (!el) return;
  const { setId, card } = current ? { setId: current.setId, card: current.byId.get(el.dataset.id) } : results.get(el.dataset.id);
  const v = e.target.closest('.variant')?.dataset.v;
  if (v) changeOwned(setId, card, v, countOf(setId, card.id, v) ? -1 : 1);
  else if (e.target.closest('.star')) toggleWish(setId, card);
  else if (e.target.closest('.pic')) openCard(setId, card);
});

// Series in the list of sets start collapsed; remember which ones I opened.
const openSeries = new Set(JSON.parse(localStorage.getItem('openSeries') || '[]'));
view.addEventListener('toggle', e => {
  const name = e.target.dataset.serie;
  if (!name || view.querySelector('#q')?.value.trim()) return; // opened by a search, not by a tap
  if (e.target.open) openSeries.add(name); else openSeries.delete(name);
  localStorage.setItem('openSeries', JSON.stringify([...openSeries]));
}, true);

function fail(err) {
  view.innerHTML = `<p class="status">Couldn't load card data (${esc(err.message)}). Check your connection.</p>
    <button class="btn" id="retry">Try again</button>`;
  view.querySelector('#retry').addEventListener('click', route);
}

// Return in a search box puts the keyboard away, so the results under it show (on a phone).
view.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.isComposing && e.target.id === 'q' && matchMedia('(pointer: coarse)').matches) e.target.blur();
});

// Every page starts like this: take over from the page before.
function enter() {
  if (listSets) {
    // Coming back should show the same thing: the search I ran, or the spot I had scrolled to.
    // (Not while that search is still coming back: what I had is still what to show.)
    const q = view.querySelector('#q').value.trim();
    const n = q ? view.querySelectorAll('#found:not([hidden]) .card').length : 0;
    if (!(q === listQuery && n < listShown)) { listQuery = q; listShown = n; listScroll = scrollY; }
  }
  listSets = current = redraw = null;
  searchId++; // drop any card search still running
  clearTimeout(searchTimer);
  return ++viewId;
}

// The Sets tab: every set by series, with a search box that also finds cards.
async function showSets() {
  const my = enter();
  view.innerHTML = '<p class="status">Loading sets…</p>';
  let sets;
  try {
    sets = await loadSets();
  } catch (err) {
    return fail(err);
  }
  if (my !== viewId) return;

  // Newest first; series appear in order of their newest set.
  listSets = [...sets].sort((a, b) => b.releaseDate.localeCompare(a.releaseDate));
  view.innerHTML = `
    <input class="search" id="q" type="search" placeholder="Search cards or sets" value="${esc(listQuery)}" autocorrect="off" autocapitalize="off" spellcheck="false">
    <div id="body"></div>
    <section id="found" hidden></section>`;
  view.querySelector('#q').addEventListener('input', onSetSearch);
  redraw = renderSets;
  await renderSets();
  if (my !== viewId) return;
  scrollTo(0, listScroll);
  if (listQuery) searchCards(listQuery, listShown, listScroll); // scrolls back once its cards are in
  ensureOwnedSets();
}

// Everything under the search box: my sets, all sets by series.
async function renderSets() {
  const pf = await renderPortfolio();
  const body = view.querySelector('#body');
  if (!listSets || !body) return;

  const tile = s => {
    const st = pf.sets[s.id];
    const total = st?.total || s.total; // what TCGdex actually lists, once the set is downloaded
    return `<a class="set${st && st.have >= total ? ' done' : ''}" style="--h: ${hue(s.serie)}" href="#/set/${encodeURIComponent(s.id)}" data-name="${esc(s.name.toLowerCase())}">
      ${s.logo ? logoImg(s, 'loading="lazy"') : `<div class="nologo">${esc(s.name)}</div>`}
      <div class="sname">${esc(s.name)}</div>
      <div class="meta">${fmtDate(s.releaseDate)} · ${total} cards</div>
      ${st ? `<div class="meter thin"><i style="width: ${100 * st.have / total}%"></i></div>
        <div class="mine">${esc(pct(st.have, total))} · ${st.have}/${total} · ${money(st.value)}</div>` : ''}
    </a>`;
  };
  // A series is a collapsed row (logo, name, how many sets, which years) that opens on tap.
  const group = ([name, list]) => {
    const logo = list[0].serieLogo || list.find(s => s.logo)?.logo;
    const first = list.at(-1).releaseDate.slice(0, 4), last = list[0].releaseDate.slice(0, 4);
    return `<details class="series" style="--h: ${hue(name)}" data-serie="${esc(name)}"${openSeries.has(name) ? ' open' : ''}>
      <summary>
        ${logo ? `<img src="${esc(logo)}" alt="">` : ''}
        <div><div class="sname">${esc(name)}</div>
          <div class="meta">${list.length} set${list.length === 1 ? '' : 's'} · ${first === last ? first : `${first}–${last}`}</div></div>
      </summary>
      <div class="sets">${list.map(tile).join('')}</div>
    </details>`;
  };

  const series = new Map();
  for (const s of listSets) {
    if (!series.has(s.serie)) series.set(s.serie, []);
    series.get(s.serie).push(s);
  }
  const mySets = listSets.filter(s => owned[s.id]);

  body.innerHTML = `
    ${mySets.length ? `<section><h2>My sets</h2><div class="sets">${mySets.map(tile).join('')}</div></section>`
      : '<p class="status">Search for a card above or open a set, then tap Normal / Holo / Reverse Holo to mark it as owned.</p>'}
    <section><h2>All sets</h2>${[...series].map(group).join('')}</section>`;
  filterSets();
}

// Narrow the sets to the ones whose name matches the search box.
function filterSets() {
  const q = view.querySelector('#q').value.trim().toLowerCase();
  for (const box of view.querySelectorAll('#body > *, #body details')) {
    let any = false;
    for (const el of box.querySelectorAll('.set')) {
      el.hidden = !el.dataset.name.includes(q);
      any ||= !el.hidden;
    }
    box.hidden = !!q && !any; // also hides the "how to start" hint during a search: it has no sets in it
    // A search opens every series with a match; clearing it puts them back as I left them.
    if (box.dataset.serie) box.open = q ? any : openSeries.has(box.dataset.serie);
  }
}

let searchTimer;
function onSetSearch() {
  const q = view.querySelector('#q').value.trim();
  listShown = 0; // a search I type is mine, not one still coming back (see enter)
  clearTimeout(searchTimer);
  if (!q) {
    searchCards('');
    renderSets(); // back from a search: redraw with anything I just ticked
  } else {
    filterSets();
    searchTimer = setTimeout(() => searchCards(q), 350);
  }
}

// Card search across every set. Results are ordinary card tiles, so they can be ticked right here.
let searchId = 0;
const results = new Map(); // card id -> { setId, card } for the tiles on screen (search results, wishlist)
const looseCards = {};     // card id -> card, for results whose set isn't downloaded

// `want` and `y`: coming back to the page, open as many results as were showing and scroll back.
async function searchCards(q, want = 0, y = 0) {
  const my = ++searchId;
  const found = view.querySelector('#found');
  found.hidden = q.length < 3;
  if (found.hidden) return;
  found.innerHTML = '<h2>Cards</h2><p class="status">Searching…</p>';
  let hits = [];
  try {
    for (let page = 1; ; page++) { // TCGdex hands them out 500 at a time
      const got = (await gql(`{ cards(filters: {name: ${JSON.stringify(q)}}, pagination: {page: ${page}, itemsPerPage: 500}) {
        id localId name image set { id } } }`)).cards;
      if (my !== searchId) return;
      hits.push(...got);
      if (got.length < 500) break;
    }
  } catch (err) {
    if (my === searchId) found.innerHTML = `<h2>Cards</h2><p class="status">Card search failed (${esc(err.message)}).</p>`;
    return;
  }
  if (my !== searchId || !listSets) return;

  // Newest sets first (the order listSets is in), then by card number. Sets I don't list are TCG Pocket.
  const order = new Map(listSets.map((s, i) => [s.id, i]));
  hits = hits.filter(h => order.has(h.set.id)).sort((a, b) =>
    order.get(a.set.id) - order.get(b.set.id) || a.localId.localeCompare(b.localId, undefined, { numeric: true }));
  if (!hits.length) {
    found.innerHTML = `<h2>Cards</h2><p class="meta">No cards named “${esc(q)}”.</p>`;
    return;
  }

  results.clear();
  found.innerHTML = `<h2>Cards</h2><p class="meta">Searching…</p><div class="cards"></div>
    <button class="btn ghost more" hidden></button>`;
  const more = found.querySelector('.more');
  let shown = 0, busy = false;
  // The newest 60 cards, then 60 more each time the button is tapped.
  const showMore = async () => {
    if (busy) return; // (not by disabling the button: that would throw the keyboard focus away)
    busy = true;
    const next = hits.slice(shown, shown += 60);
    // A picture TCGdex lacks is borrowed when the set is downloaded (fillImages), so get those sets first.
    const borrow = new Set(next.filter(h => !h.image).map(h => listSets[order.get(h.set.id)]).filter(s => s.ptcg));
    await Promise.all([...borrow].map(s => loadSet(s).catch(() => {})));
    if (my !== searchId) return;

    const tiles = [];
    for (const h of next) {
      const info = listSets[order.get(h.set.id)];
      // If the set is already downloaded use its card: that one has its picture and prices.
      const card = (await cachedSet(info.id))?.cards.find(c => c.id === h.id) || (looseCards[h.id] ??= briefCard(info, h));
      results.set(h.id, { setId: info.id, card });
      tiles.push(cardTile(info.id, card, setLink(info)));
    }
    if (my !== searchId) return;

    found.querySelector('.cards').insertAdjacentHTML('beforeend', tiles.join(''));
    const left = hits.length - Math.min(shown, hits.length);
    found.querySelector('.meta').textContent = left
      ? `Showing the newest ${shown} of ${hits.length} cards` : `${hits.length} ${plural(hits.length, 'card')}`;
    more.textContent = `Show ${Math.min(60, left)} older`;
    more.hidden = !left;
    busy = false;

    // Rarity and prices fill in as they come; the next 60 don't wait for them.
    const todo = next.map(h => results.get(h.id).card).filter(c => !c.variants);
    fetchDetails(todo, card => {
      const el = my === searchId && found.querySelector(`.card[data-id="${CSS.escape(card.id)}"]`);
      if (el) drawDetails(el, results.get(card.id).setId, card);
    }, () => my === searchId);
  };
  more.addEventListener('click', showMore);
  do await showMore(); while (my === searchId && shown < Math.min(want, hits.length));
  if (my === searchId && y) scrollTo(0, y);
}

const setLink = info => `<a class="meta" href="#/set/${encodeURIComponent(info.id)}">${esc(info.name)}</a>`;

async function showSet(setId) {
  const my = enter();
  view.innerHTML = '<p class="status">Loading cards…</p>';
  let info, set;
  try {
    info = (await loadSets()).find(s => s.id === setId);
    if (!info) throw new Error('unknown set');
    set = await loadSet(info);
  } catch (err) {
    return fail(err);
  }
  if (my !== viewId) return;

  view.innerHTML = `
    <a class="back" href="#/sets">← All sets</a>
    <div class="sethead">
      ${info.logo ? logoImg(info) : ''}
      <div class="grow"><h1>${esc(info.name)}</h1><div class="meta">${esc(info.serie)} · ${fmtDate(info.releaseDate)}</div></div>
      <button class="btn" id="openpack">Open a pack</button>
    </div>
    <div class="stats" id="stats"></div>
    <div class="meter" id="bar"><i></i></div>
    <div class="toolbar">
      <div class="seg" id="tabs"></div>
      <input class="search" id="q" type="search" placeholder="Search cards by name or number" autocorrect="off" autocapitalize="off" spellcheck="false">
    </div>
    <div class="toolbar">
      <select id="rarity" aria-label="Filter by rarity"></select>
      <select id="variant" aria-label="Filter by variant"></select>
      <select id="sort" aria-label="Sort cards">
        <option value="number">Sort: Number</option>
        <option value="name">Sort: Name</option>
        <option value="price-desc">Sort: Highest price</option>
        <option value="price-asc">Sort: Lowest price</option>
      </select>
      <div class="seg" id="layout"><button data-l="grid">Grid</button><button data-l="binder">Binder</button></div>
    </div>
    <div class="meta" id="pricestate"></div>
    <div class="pager" id="pager" hidden>
      <button class="btn ghost" data-d="-1" aria-label="Previous page">‹</button><span></span><button class="btn ghost" data-d="1" aria-label="Next page">›</button>
    </div>
    <div class="cards" id="cards">${set.cards.map(c => cardTile(setId, c)).join('')}</div>
    <p class="status" id="empty" hidden>No cards match these filters.</p>`;

  const grid = view.querySelector('#cards');
  current = {
    setId, set, tab: 'all', rarity: '', variant: '', sort: 'number',
    binder: localStorage.getItem('layout') === 'binder',
    byId: new Map(set.cards.map(c => [c.id, c])),
    els: new Map([...grid.children].map(el => [el.dataset.id, el])),
  };
  redraw = () => {
    renderStats();
    renderTabs();
  };

  view.querySelector('#tabs').addEventListener('click', e => {
    const tab = e.target.closest('button')?.dataset.t;
    if (!tab) return;
    current.tab = tab;
    applyFilter();
  });
  view.querySelector('#q').addEventListener('input', applyFilter);
  for (const key of ['rarity', 'variant', 'sort']) {
    view.querySelector('#' + key).addEventListener('change', e => {
      current[key] = e.target.value;
      applyFilter();
    });
  }
  view.querySelector('#layout').addEventListener('click', e => {
    const layout = e.target.closest('button')?.dataset.l;
    if (!layout) return;
    localStorage.setItem('layout', layout);
    current.binder = layout === 'binder';
    applyFilter();
  });
  view.querySelector('#pager').addEventListener('click', e => {
    const d = e.target.closest('button')?.dataset.d;
    if (d) grid.scrollBy({ left: d * grid.clientWidth, behavior: 'smooth' });
  });
  grid.addEventListener('scroll', renderPager);
  view.querySelector('#openpack').addEventListener('click', () => openPack(info, set));

  renderStats();
  renderOptions();
  applyFilter();
  renderPriceState(set.cards.length ? '' : 'TCGdex has no card list for this set yet.');
  scrollTo(0, 0);
  if (set.cards.length && Date.now() - set.pricedAt > DAY) {
    if (navigator.onLine) refreshCards(setId, set);
    else { // no signal: the prices I have stay, and the rest come once it is back
      if (!set.pricedAt) renderPriceState("You're offline: rarity and prices load once you're back online.");
      addEventListener('online', () => current?.set === set && refreshCards(setId, set), { once: true });
    }
  }
}

// `extra` goes under the name (search results and the wishlist use it to say which set a card is from).
function cardTile(setId, c, extra = '') {
  return `<div class="card${mineOf(setId, c.id).length ? ' have' : ''}" data-id="${esc(c.id)}" data-type="${esc(c.type || '')}">
    <div class="pic">
      ${c.image ? `<img src="${esc(c.image)}" alt="${esc(c.name)}" loading="lazy">` : `<div class="noimg">${esc(c.name)}</div>`}
      <button class="star${wish[c.id] ? ' on' : ''}" aria-label="Wishlist"></button>
    </div>
    <div class="cname"><span class="num">#${esc(c.num)}</span> ${esc(c.name)}</div>
    ${extra}
    <div class="meta rarity">${esc(c.rarity)}</div>
    <div class="variants">${variantButtons(setId, c)}</div>
  </div>`;
}

function variantButtons(setId, c) {
  if (!c.variants) return '<div class="meta">Loading…</div>';
  return variantsOf(setId, c).map(v => {
    const n = countOf(setId, c.id, v);
    return `<button class="variant${n ? ' on' : ''}" data-v="${esc(v)}" aria-pressed="${n > 0}">
      <span class="vname">${esc(variantLabel(v))}${n > 1 ? ` ×${n}` : ''}</span><span class="price">${c.prices[v] != null ? money(c.prices[v]) : '—'}</span>
    </button>`;
  }).join('');
}

// A card's details arrived: fill in its tile.
function drawDetails(el, setId, card) {
  el.dataset.type = card.type;
  el.querySelector('.rarity').textContent = card.rarity;
  el.querySelector('.variants').innerHTML = variantButtons(setId, card);
}

// Whole-set numbers: cards owned, variants owned, value.
function renderStats() {
  const { setId, set } = current;
  let have = 0, variants = 0, haveVariants = 0, value = 0;
  for (const c of set.cards) {
    const mine = mineOf(setId, c.id);
    if (mine.length) have++;
    variants += variantsOf(setId, c).length;
    haveVariants += mine.length;
    for (const v of mine) value += (c.prices[v] || 0) * countOf(setId, c.id, v);
  }
  view.querySelector('#stats').innerHTML = `
    <div class="stat"><b>${have} / ${set.cards.length}</b>cards owned${set.cards.length ? ` · ${esc(pct(have, set.cards.length))}` : ''}</div>
    <div class="stat"><b>${haveVariants} / ${variants}</b>incl. every variant</div>
    <div class="stat"><b>${money(value)}</b>value owned</div>`;
  view.querySelector('#bar i').style.width = `${100 * have / (set.cards.length || 1)}%`;
}

// The rarity and variant pickers list whatever this set actually contains.
function renderOptions() {
  const { setId, set } = current;
  const rarities = [...new Set(set.cards.map(c => c.rarity).filter(Boolean))].sort();
  const present = new Set(set.cards.flatMap(c => variantsOf(setId, c)));
  const variants = [...VARIANTS.map(v => v.id).filter(id => present.has(id)), ...[...present].filter(id => !LABEL[id]).sort()];
  const fill = (key, all, options) => {
    const el = view.querySelector('#' + key);
    el.innerHTML = `<option value="">${all}</option>`
      + options.map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join('');
    el.value = current[key];
  };
  fill('rarity', 'All rarities', rarities.map(r => [r, r]));
  fill('variant', 'All variants', variants.map(v => [v, variantLabel(v)]));
}

// Which cards the rarity/variant pickers leave in play, and whether a card counts as owned
// (with a variant picked, "have" means that variant).
function scope() {
  const { setId, rarity, variant } = current;
  return {
    inScope: c => (!rarity || c.rarity === rarity) && (!variant || variantsOf(setId, c).includes(variant)),
    have: c => (variant ? mineOf(setId, c.id).includes(variant) : mineOf(setId, c.id).length > 0),
  };
}

function renderTabs() {
  const { inScope, have } = scope();
  const cards = current.set.cards.filter(inScope);
  const n = cards.filter(have).length;
  view.querySelector('#tabs').innerHTML = [['all', 'All', cards.length], ['have', 'Have', n], ['missing', 'Missing', cards.length - n]]
    .map(([tab, label, count]) => `<button data-t="${tab}" class="${tab === current.tab ? 'on' : ''}">${label} ${count}</button>`).join('');
}

// Show/hide and order the cards. Runs when a filter, the sort or the search changes (not on every
// tick, so a card doesn't vanish from "Missing" while you're still ticking its variants).
function applyFilter() {
  const { setId, set, els, tab, variant, sort } = current;
  const { inScope, have } = scope();
  const q = view.querySelector('#q').value.trim().toLowerCase();

  // A card's price is the picked variant's, else its most valuable one. Unpriced cards go last.
  const price = c => Math.max(-1, ...(variant ? [variant] : variantsOf(setId, c)).map(v => c.prices[v] ?? -1));
  const byPrice = dir => (a, b) => (price(a) < 0) - (price(b) < 0) || dir * (price(a) - price(b));
  const compare = { name: (a, b) => a.name.localeCompare(b.name), 'price-desc': byPrice(-1), 'price-asc': byPrice(1) }[sort];
  const cards = compare ? [...set.cards].sort(compare) : set.cards;

  const grid = view.querySelector('#cards');
  let shown = 0;
  for (const c of cards) {
    const el = els.get(c.id);
    const matches = !q || c.name.toLowerCase().includes(q) || c.num.toLowerCase().includes(q);
    el.hidden = !(inScope(c) && matches && (tab === 'all' || (tab === 'have') === have(c)));
    if (!el.hidden) shown++;
    grid.append(el);
  }
  view.querySelector('#empty').hidden = shown > 0 || !set.cards.length;
  renderTabs();
  paginate();
}

// Binder view: deal the cards on show into pages of nine pockets (two pages side by side on a
// wide screen), swiped or paged through sideways. Tap a pocket to tick it in the big view.
function paginate() {
  const { binder } = current;
  const grid = view.querySelector('#cards');
  for (const page of grid.querySelectorAll('.page')) page.remove(); // applyFilter has moved the cards out
  grid.classList.toggle('binder', binder);
  view.querySelector('#pager').hidden = !binder;
  for (const b of view.querySelectorAll('#layout button')) b.classList.toggle('on', (b.dataset.l === 'binder') === binder);
  if (!binder) return;
  const shown = [...grid.children].filter(el => !el.hidden);
  for (let i = 0; i < shown.length; i += 9) {
    const page = document.createElement('div');
    page.className = 'page';
    page.append(...shown.slice(i, i + 9));
    grid.append(page);
  }
  grid.scrollLeft = 0;
  renderPager();
}

function renderPager() {
  const grid = view.querySelector('#cards');
  const pages = grid.querySelectorAll('.page');
  // A page's width plus the gap after it: how far apart pages are.
  const step = pages[1] ? pages[1].offsetLeft - pages[0].offsetLeft : pages[0]?.offsetWidth || 1;
  const first = Math.min(pages.length, Math.round(grid.scrollLeft / step) + 1);
  const last = Math.min(pages.length, first + Math.round(grid.clientWidth / step) - 1);
  view.querySelector('#pager span').textContent =
    pages.length ? `Page ${first}${last > first ? `–${last}` : ''} of ${pages.length}` : '';
}

const pricedDay = set => fmtDay(new Date(set.pricedAt).toLocaleDateString('en-CA'));

// The line over the cards: where the prices are from, or how loading them is going. `retry` adds
// a button that loads them again (a home-screen app has no reload).
function renderPriceState(text, retry = false) {
  const { setId, set } = current;
  const line = view.querySelector('#pricestate');
  line.textContent = text || (set.pricedAt ? `Prices: TCGplayer market (USD), updated ${pricedDay(set)}` : '');
  if (!retry) return;
  const again = document.createElement('button');
  again.className = 'btn small';
  again.textContent = 'Try again';
  again.addEventListener('click', () => refreshCards(setId, set));
  line.append(' ', again);
}

function onPrice(setId, card, done, total) {
  if (current?.setId !== setId) return;
  drawDetails(current.els.get(card.id), setId, card);
  renderPriceState(`Loading rarity and prices ${done} / ${total}…`);
}

function onPricesDone(setId, failed, total) {
  pricesChanged();
  if (current?.setId !== setId) return;
  renderOptions();
  applyFilter();
  const { set } = current;
  renderPriceState(!failed ? ''
    : failed === total && set.pricedAt ? `Couldn't update the prices, so these are from ${pricedDay(set)}.`
    : `Couldn't load ${failed} ${plural(failed, 'card')}.`, failed > 0);
}

// Called once every script has loaded (index.html), then on every navigation.
let routedOn; // the day the page on screen was drawn
function route() {
  routedOn = today();
  const hash = location.hash;
  const page = { '#/sets': showSets, '#/wishlist': showWishlist, '#/portfolio': showPortfolio, '#/trainer': showTrainer }[hash];
  const m = hash.match(/^#\/set\/(.+)$/);
  // The tab to light up: a set belongs to Sets; the portfolio is reached from Home.
  const tab = m ? '#/sets' : page && hash !== '#/portfolio' ? hash : '#/';
  for (const a of document.querySelectorAll('.tabs a')) a.classList.toggle('on', a.hash === tab);
  for (const box of document.querySelectorAll('dialog[open]')) box.close(); // a link in a pop-up leaves it
  if (m) showSet(decodeURIComponent(m[1])); else (page || showHome)();
}
