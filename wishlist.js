// The Wishlist tab: the cards I'm chasing, what they cost today, and which got cheaper since I
// starred them. The list itself is worked out in game.js (wishCards).

const wlAsked = new Set(); // cards whose details this visit has already asked for
let wlHtml = '';           // what is on the page, so that a redraw that changes nothing leaves it alone
let wlDraws = 0;           // redraws can overlap; only the newest one draws

async function showWishlist() {
  const my = enter();
  view.innerHTML = '<section id="wishlist"><p class="status">Loading…</p></section>';
  wlAsked.clear();
  wlHtml = '';
  try {
    await loadSets();
  } catch (err) {
    return fail(err);
  }
  if (my !== viewId) return;
  redraw = wlRender;
  await wlRender();
  if (my !== viewId) return;
  scrollTo(0, 0);
  ensureOwnedSets();
}

// Fill the tab; runs again whenever the wishlist, the collection or its prices change.
async function wlRender() {
  const my = ++wlDraws;
  const list = await wishCards();
  const more = await wishWaiting(list); // wished cards whose set is still downloading
  const box = view.querySelector('#wishlist');
  if (!box || my !== wlDraws) return;

  // Price drops first, then the most expensive; cards without a price last.
  list.sort((a, b) => b.drop - a.drop || (b.now ?? -1) - (a.now ?? -1));
  results.clear();
  for (const w of list) results.set(w.id, { setId: w.setId, card: w.card });

  const wanted = list.length + more;
  // The total covers the cards with a price; it only says "them all" when that is all of them.
  const priced = list.filter(w => w.now != null);
  const cost = priced.reduce((sum, w) => sum + w.now, 0);
  const toBuy = priced.length && priced.length < wanted ? `the ${priced.length} with a price` : wanted === 1 ? 'it' : 'them all';
  const cents = Math.round(100 * list.reduce((sum, w) => sum + wlDiff(w), 0));
  const html = !wanted ? wlEmpty : `
    <div class="stats">
      <div class="stat"><b>${wanted}</b>${plural(wanted, 'card')} wanted</div>
      <div class="stat"><b>${priced.length ? money(cost) : '—'}</b>to buy ${toBuy}</div>
      <div class="stat"><b>${cents ? wlMove(cents / 100) : money(0)}</b>since starred</div>
    </div>
    ${more ? `<p class="meta">Loading ${more} more…</p>` : ''}
    <div class="cards">${list.map(wlTile).join('')}</div>`;
  if (html !== wlHtml) {
    box.classList.toggle('settled', wlHtml !== ''); // only the first draw plays the entrance
    box.innerHTML = wlHtml = html;
  }

  // Cards of a set whose prices are still on their way: fetch just these now, then draw again.
  const todo = list.map(w => w.card).filter(c => !c.variants && !wlAsked.has(c.id));
  if (!todo.length) return;
  for (const c of todo) wlAsked.add(c.id);
  fetchDetails(todo, () => {}).then(wlRender);
}

// What a card costs now, less what it cost when I starred it, in whole cents (0 while either is
// unknown), so that a move too small to show reads as no move rather than "▲ $0.00".
const wlDiff = w => (w.now != null && w.then != null ? Math.round(100 * (w.now - w.then)) / 100 : 0);

// On this page a falling price is the good news: a fall wears the gain colour, a rise the loss colour.
const wlMove = (diff, more = '') =>
  `<span class="${diff < 0 ? 'up' : 'down'}">${diff < 0 ? '▼' : '▲'} ${money(Math.abs(diff))}${more}</span>`;

// The standard tile, plus the card's set, its cheapest printing today and the move since I starred it.
function wlTile(w) {
  const info = setInfo(w.setId);
  const diff = wlDiff(w);
  return cardTile(w.setId, w.card, `
    ${info ? setLink(info) : ''}
    <div class="from">${w.now != null ? `from <b>${money(w.now)}</b>` : 'No price yet'}</div>
    ${diff ? `<div class="since">${wlMove(diff, w.then ? ` (${(100 * Math.abs(diff) / w.then).toFixed(1)}%)` : '')} <span>since ${fmtDay(w.on)}</span></div>` : ''}
    ${w.drop ? '<span class="chip hot">Price drop</span>' : ''}`);
}

const wlEmpty = `<div class="empty">
    <svg viewBox="0 0 120 120" aria-hidden="true">
      <rect x="22" y="24" width="58" height="80" rx="8" transform="rotate(-10 51 64)"/>
      <rect x="44" y="20" width="58" height="80" rx="8" transform="rotate(7 73 60)"/>
      <g><circle cx="96" cy="26" r="17"/>
        <path d="M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.3L12 17.2l-5.6 3.1 1.2-6.3L3 9.6l6.3-.8z" transform="translate(84 14)"/></g>
    </svg>
    <h1>No cards on your wishlist yet</h1>
    <p>Tap the ☆ on any card you don't own to add it here, then watch for its price to drop.</p>
    <a class="btn" href="#/sets">Browse sets</a>
  </div>`;
