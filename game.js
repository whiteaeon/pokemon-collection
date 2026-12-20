// The game layer on top of the collection: XP and ranks, badges, price moves, and the wishlist
// with today's prices. Only sums over what app.js stores; the screens that show them (Home,
// Trainer, Portfolio, Wishlist) are in their own files.

// Trainer ranks: [XP needed, name].
const RANKS = [[0, 'Youngster'], [200, 'Bug Catcher'], [800, 'Camper'], [2500, 'Ace Trainer'],
  [7500, 'Gym Leader'], [20000, 'Elite Four'], [50000, 'Champion']];

// XP for owning a printing of a card: the rarer the card, the more it earns. (Extra copies earn nothing.)
function xpOf(rarity) {
  const r = rarity.toLowerCase();
  if (/secret|hyper|special|black white|crown/.test(r)) return 300;
  if (/illustration|ultra|shiny|amazing|radiant|ace spec|vmax|vstar|full art|futuristic|mega|pikachu|rgb/.test(r)) return 150;
  if (/double|holo|prime|legend|lv\.x|classic/.test(r)) return 80;
  if (/rare|promo/.test(r)) return 40;
  if (/uncommon/.test(r)) return 20;
  return 10;
}

// Badges: reach `goal` to earn one. `shape`, `color` and `mark` draw its medal (badgeIcon);
// `money` marks a goal in dollars. What counts towards each is worked out in trainerStats.
const BADGES = [
  { id: 'first', name: 'First Catch', what: 'Own your first card', goal: 1, shape: 'round', color: '#e3350d', mark: '1' },
  { id: 'ten', name: 'Rookie Binder', what: 'Own 10 cards', goal: 10, shape: 'hex', color: '#2f9be8', mark: '10' },
  { id: 'hundred', name: 'Century Club', what: 'Own 100 cards', goal: 100, shape: 'stop', color: '#a455c9', mark: '100' },
  { id: 'sets5', name: 'Explorer', what: 'Own cards from 5 sets', goal: 5, shape: 'gem', color: '#2fb866', mark: '5' },
  { id: 'series5', name: 'Time Traveller', what: 'Own cards from 5 series', goal: 5, shape: 'round', color: '#c8642c', mark: '∞' },
  { id: 'complete', name: 'Completionist', what: 'Finish a set', goal: 1, shape: 'shield', color: '#1c8a49', mark: '✓' },
  { id: 'master', name: 'Master Set', what: 'Finish a set in every variant', goal: 1, shape: 'star', color: '#d99a00', mark: 'M' },
  { id: 'foils', name: 'Shine Collector', what: 'Own 25 holo or reverse holo cards', goal: 25, shape: 'gem', color: '#2a9df4', mark: '✦' },
  { id: 'types', name: 'Type Master', what: 'Own a card of all 11 energy types', goal: 11, shape: 'hex', color: '#4a5a68', mark: '11' },
  { id: 'eevee', name: 'Eevee Family', what: 'Own Eevee and its eight evolutions', goal: 9, shape: 'shield', color: '#e86aa6', mark: '9' },
  { id: 'bighit', name: 'Big Hit', what: 'Own a card worth $100', goal: 100, money: true, shape: 'stop', color: '#f4511e', mark: '$' },
  { id: 'roller', name: 'High Roller', what: 'Reach a $1,000 collection', goal: 1000, money: true, shape: 'star', color: '#7a4fd0', mark: '1K' },
];
const EEVEES = /\b(eevee|vaporeon|jolteon|flareon|espeon|umbreon|leafeon|glaceon|sylveon)\b/i;

// A badge's medal (my own shapes): coloured once earned, a dashed grey outline until then.
// Takes a badge as trainerStats returns it. Styled by .medal in style.css.
const MEDALS = {
  round: 'M24 3a21 21 0 1 0 0 42 21 21 0 0 0 0-42Z',
  hex: 'M24 3 42.2 13.5v21L24 45 5.8 34.5v-21Z',
  stop: 'M15.3 3h17.4L45 15.3v17.4L32.7 45H15.3L3 32.7V15.3Z',
  gem: 'M24 3 44 24 24 45 4 24Z',
  shield: 'M24 3 41 8.5v14.8C41 33.6 34 41 24 45 14 41 7 33.6 7 23.3V8.5Z',
  star: 'M24 2.5l6.2 13.4 14.6 1.8-10.8 10 2.9 14.4L24 35l-12.9 7.1L14 27.7 3.2 17.7l14.6-1.8Z',
};
function badgeIcon(b) {
  return `<svg class="medal${b.done ? '' : ' locked'}" viewBox="0 0 48 48" style="--c: ${b.color}" role="img" aria-label="${esc(b.name)}">
    <path d="${MEDALS[b.shape]}"/><text x="24" y="25">${b.mark}</text></svg>`;
}

// Everything the game layer knows about my collection:
// { pf, xp, rank, rankName, floor, next, nextName, badges, complete, master }
//   pf: the portfolio() it was worked out from
//   rank: index into RANKS; floor / next: the XP this rank started at and the next one needs (null at the top)
//   badges: BADGES, each with `have` (progress towards `goal`), `done` and `label` ("3 / 10")
//   complete / master: ids of the sets I've finished / finished in every variant
async function trainerStats() {
  await loadSets();
  const pf = await portfolio();
  let xp = 0, foils = 0, best = 0;
  const types = new Set(), family = new Set(), series = new Set();
  for (const e of pf.entries) {
    xp += xpOf(e.card.rarity);
    if (isFoil(e.variant)) foils++;
    if (e.card.type) types.add(e.card.type);
    const eevee = e.card.name.match(EEVEES);
    if (eevee) family.add(eevee[0].toLowerCase());
    best = Math.max(best, e.price);
  }
  const complete = [], master = [];
  for (const [id, st] of Object.entries(pf.sets)) {
    const info = setInfo(id);
    if (info) series.add(info.serie);
    const total = st.total || info?.total;
    if (!total || st.have < total) continue;
    complete.push(id);
    const everyVariant = c => c.variants && variantsOf(id, c).every(v => countOf(id, c.id, v));
    if (st.set?.pricedAt && st.set.cards.every(everyVariant)) master.push(id);
  }

  const have = {
    first: pf.cards, ten: pf.cards, hundred: pf.cards, sets5: Object.keys(pf.sets).length, series5: series.size,
    complete: complete.length, master: master.length, foils, types: types.size, eevee: family.size, bighit: best, roller: pf.value,
  };
  const show = (b, n) => (b.money ? '$' + Math.floor(n).toLocaleString('en-US') : n);
  const rank = RANKS.findLastIndex(([need]) => xp >= need);
  return {
    pf, xp, rank, rankName: RANKS[rank][1], floor: RANKS[rank][0],
    next: RANKS[rank + 1]?.[0] ?? null, nextName: RANKS[rank + 1]?.[1],
    complete, master,
    badges: BADGES.map(b => ({
      ...b, have: have[b.id], done: have[b.id] >= b.goal,
      label: `${show(b, Math.min(have[b.id], b.goal))} / ${show(b, b.goal)}`,
    })),
  };
}

// What moved: one line per printing I own that was priced today and cost something else the
// time before (`since`), biggest swing first. `change` is over every copy I hold.
function movers(pf) {
  const list = [];
  for (const e of pf.entries) {
    const was = e.card.was?.[e.variant];
    if (e.card.on !== today() || was == null || !e.price || was === e.price) continue;
    list.push({ ...e, was, since: e.card.wasOn, change: (e.price - was) * e.count });
  }
  return list.sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
}

// My wishlist with each card looked up: [{ id, setId, card, now, then, on, drop }]. `now` is the
// card's cheapest printing today and `then` what it was on the day I starred it (`on`); either is
// null while unknown. `drop` flags a price at least 5% under `then`. Cards whose set hasn't
// been downloaded yet are left out (ensureOwnedSets is fetching it).
async function wishCards() {
  const list = [];
  let fixed = false;
  for (const [id, w] of Object.entries(wish)) {
    const card = (await cachedSet(w.set))?.cards.find(c => c.id === id);
    if (!card) continue;
    const now = cheapest(card);
    if (w.price == null && now != null) { // starred before its price was known: start counting from here
      [w.price, w.on, fixed] = [now, today(), true];
    }
    list.push({ id, setId: w.set, card, now, then: w.price, on: w.on, drop: now != null && w.price != null && now <= w.price * 0.95 });
  }
  if (fixed) saveWish();
  return list;
}

// How many wished cards wishCards() left out because their set isn't downloaded yet. (A card its
// set no longer lists, or whose set TCGdex has dropped, never arrives, so it doesn't count.)
async function wishWaiting(list) {
  let n = 0;
  for (const [id, w] of Object.entries(wish)) {
    if (!list.some(l => l.id === id) && setInfo(w.set) && !(await cachedSet(w.set))) n++;
  }
  return n;
}
