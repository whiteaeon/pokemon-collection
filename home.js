// The Home tab: the dashboard I land on. My rank, what the collection is worth, the sets and
// badges closest to done, price drops on the wishlist, and the biggest price moves.

let homeHtml = '';   // what the tab shows now, so a redraw that changes nothing leaves the page alone
let homeDraws = 0;   // redraws can overlap; only the newest one draws
let homeMovers = []; // the entries behind the Movers rows, for opening the big card view

async function showHome() {
  const my = enter();
  view.innerHTML = '<section id="home"><p class="status">Loading…</p></section>';
  homeHtml = '';
  view.firstChild.addEventListener('click', e => {
    const m = homeMovers[e.target.closest('[data-m]')?.dataset.m];
    if (m) openCard(m.setId, m.card);
    else if (e.target.closest('[data-pack]')) openPack();
  });
  try {
    await loadSets();
  } catch (err) {
    return fail(err);
  }
  if (my !== viewId) return;
  redraw = homeRender;
  await homeRender();
  if (my !== viewId) return;
  scrollTo(0, 0);
  ensureOwnedSets();
}

// Fill the tab; runs again whenever the collection or its prices change.
async function homeRender() {
  const my = ++homeDraws;
  const stats = await trainerStats();
  const wishes = await wishCards();
  const wanted = wishes.length + await wishWaiting(wishes);
  const box = view.querySelector('#home');
  if (!box || my !== homeDraws) return;
  const html = homePage(stats, wishes, wanted);
  if (html === homeHtml) return;
  box.classList.toggle('in', !homeHtml); // the entrance animation plays on the first draw only
  box.innerHTML = homeHtml = html;
}

function homePage(t, wishes, wanted) {
  const { pf } = t;
  const num = n => n.toLocaleString('en-US');
  const pic = card => (card.image ? `<img src="${esc(card.image)}" alt="" loading="lazy">` : '');
  const delta = n => `<span class="${n < 0 ? 'down' : 'up'}">${n < 0 ? '▼' : '▲'} ${money(Math.abs(n))}</span>`;

  const trainer = `<a class="panel trainer" href="#/trainer">
    <span class="band" aria-hidden="true"><span class="level">${t.rank + 1}</span></span>
    <div class="grow">
      <div class="split"><span class="meta">Rank ${t.rank + 1} of ${RANKS.length}</span>
        <span class="chip">${t.badges.filter(b => b.done).length} / ${t.badges.length} badges</span></div>
      <b class="rankname">${t.rankName}</b>
      <div class="meter"><i style="width: ${t.next == null ? 100 : 100 * (t.xp - t.floor) / (t.next - t.floor)}%"></i></div>
      <div class="split"><b>${num(t.xp)} XP</b>
        <span class="meta">${t.next == null ? 'Top rank reached' : `${num(t.next - t.xp)} XP to ${t.nextName}`}</span></div>
    </div>
  </a>`;

  if (!pf.cards) {
    return `${trainer}
      <div class="empty">
        <div class="fan" aria-hidden="true"><i></i><i></i><i></i></div>
        <h1>Start your collection</h1>
        <p>Tick the cards you own. Your collection's value, trainer ranks and badges follow from there.</p>
        <div class="start"><a class="btn" href="#/sets">Browse sets</a><button class="btn red" data-pack>Open a pack</button></div>
        <p class="meta moved">Collecting in another browser or on another device already? Export a backup there (Trainer tab), then <a href="#/trainer">import it here</a>.</p>
      </div>`;
  }

  const moved = movers(pf);
  const change = moved.reduce((sum, m) => sum + m.change, 0); // moves that cancel out read as no change
  const since = moved.map(m => m.since).sort()[0]; // the oldest "before" price among them
  const log = valueLog.slice(-30).map(([, value]) => value);
  const low = Math.min(...log), range = Math.max(...log) - low;
  // (A value that never changed draws its flat line through the middle, not along the bottom.)
  const points = log.map((v, i) => `${(100 * i / (log.length - 1)).toFixed(1)},${(38 - 36 * (range ? (v - low) / range : .5)).toFixed(1)}`);
  const value = `<a class="panel" href="#/portfolio">
    <div class="split"><span class="meta">Collection value</span>
      <span class="chip">${pf.cards} ${plural(pf.cards, 'card')} owned</span></div>
    <b class="big">${money(pf.value)}</b>
    ${moved.length ? `<div><span class="meta">Price moves</span> ${Math.round(100 * change) ? delta(change) : money(0)} <span class="meta">since ${fmtDay(since)}</span></div>` : ''}
    ${log.length > 1 ? `<svg class="spark" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><polyline points="${points.join(' ')}"/></svg>` : ''}
  </a>`;

  const started = Object.entries(pf.sets)
    .map(([id, st]) => ({ info: setInfo(id), have: st.have, total: st.total || setInfo(id)?.total }))
    .filter(s => s.info && s.have < s.total)
    .sort((a, b) => b.have / b.total - a.have / a.total).slice(0, 3);
  const sets = `<div class="sect"><h2>Keep collecting</h2>
    ${started.map(({ info, have, total }) => `<a class="row" href="#/set/${encodeURIComponent(info.id)}">
      <span class="logo" style="--h: ${hue(info.serie)}">${info.logo ? logoImg(info, 'loading="lazy"') : ''}</span>
      <div class="grow"><b>${esc(info.name)}</b>
        <div class="meter"><i style="width: ${100 * have / total}%"></i></div>
        <span class="meta">${have} / ${total} · ${total - have} to go</span></div>
    </a>`).join('') || '<p class="meta">Every set you have started is complete.</p>'}
    <a class="btn" href="#/sets">Browse all sets</a>
  </div>`;

  const next = t.badges.filter(b => !b.done).sort((a, b) => b.have / b.goal - a.have / a.goal).slice(0, 3);
  const badges = `<div class="sect"><h2>Next badges <a href="#/trainer">All badges</a></h2>
    ${next.map(b => `<div class="row">${badgeIcon(b)}
      <div class="grow"><div class="split"><b>${esc(b.name)}</b><b>${esc(b.label)}</b></div>
        <span class="meta">${esc(b.what)}</span>
        <div class="meter thin"><i style="width: ${100 * b.have / b.goal}%"></i></div></div>
    </div>`).join('') || '<p class="meta">Every badge earned.</p>'}
  </div>`;

  // Price drops first; with none, one line on what the whole list would cost.
  const drops = wishes.filter(w => w.drop).sort((a, b) => a.now / a.then - b.now / b.then).slice(0, 3);
  const priced = wishes.filter(w => w.now != null);
  const cost = money(priced.reduce((sum, w) => sum + w.now, 0));
  const toBuy = priced.length < wanted ? `the ${priced.length} with a price` : wanted === 1 ? 'it' : 'them all';
  const wishlist = wanted ? `<div class="sect"><h2>Wishlist</h2>
    ${drops.map(w => `<a class="row" href="#/wishlist">${pic(w.card)}
      <span class="grow"><b>${esc(w.card.name)}</b><span class="meta">now ${money(w.now)}, was ${money(w.then)}</span></span>
      <span class="chip hot">Price drop</span>
    </a>`).join('') || `<a class="row" href="#/wishlist"><span class="wishmark">★</span>
      <span class="grow"><span><b>${wanted} ${plural(wanted, 'card')}</b>${priced.length ? ` · ${cost} to buy ${toBuy}` : ''}</span></span>
    </a>`}
  </div>` : '';

  homeMovers = [moved.find(m => m.change > 0), moved.find(m => m.change < 0)].filter(Boolean);
  const moves = homeMovers.length ? `<div class="sect"><h2>Movers</h2>
    ${homeMovers.map((m, i) => `<button class="row" data-m="${i}">${pic(m.card)}
      <span class="grow"><b>${esc(m.card.name)}</b>
        <span class="meta">${esc(variantLabel(m.variant))}${m.count > 1 ? ` ×${m.count}` : ''} · ${money(m.was)} → ${money(m.price)}</span></span>
      ${delta(m.change)}
    </button>`).join('')}
  </div>` : '';

  return `<div class="cols heroes">${trainer}${value}</div>
    ${pf.pending ? `<p class="meta">Loading prices for ${pf.pending} ${plural(pf.pending, 'set')}…</p>` : ''}
    <div class="cols">${sets}${badges}${wishlist}${moves}</div>`;
}
