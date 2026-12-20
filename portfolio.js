// The Portfolio page: what the collection is worth and how that is moving. Headline numbers, the
// value history chart, the cards whose price moved, my most valuable cards, value by series and
// by energy type, and the spare copies I could trade.

let portRange = 'all'; // how far back the chart goes: '1m', '3m' or 'all'
let portShown = '';    // the page as last drawn, so that a redraw that changes nothing leaves it alone
let portDraws = 0;     // redraws can overlap; only the newest one draws
let portCards = new Map(); // card id -> card for the rows on show, so a tap opens it without waiting

// The chart is drawn to the width it has: when it appears, and again whenever that width changes.
const portWatch = new ResizeObserver(portChart);

// "Dec 3", with the year when that isn't this one.
const portDay = d => fmtDay(d) + (d.startsWith(today().slice(0, 4)) ? '' : `, ${d.slice(0, 4)}`);

// A gain or a loss in dollars: never by colour alone, so always with its ▲ or ▼. Less than a
// cent either way (the movers can cancel out) is no move at all.
const portMove = (n, more = '') => (Math.round(100 * n)
  ? `<span class="${n < 0 ? 'down' : 'up'}">${n < 0 ? '▼' : '▲'} ${money(Math.abs(n))}${more}</span>`
  : money(0));

async function showPortfolio() {
  const my = enter();
  view.innerHTML = '<section id="pf" class="fresh"><p class="status">Loading…</p></section>';
  try {
    await loadSets();
  } catch (err) {
    return fail(err);
  }
  if (my !== viewId) return;
  const box = view.querySelector('#pf');
  box.addEventListener('click', portClick);
  portShown = '';
  redraw = portRender;
  await portRender();
  if (my !== viewId) return;
  setTimeout(() => box.classList.remove('fresh'), 900); // the bars and the line grow in on arrival, not on every redraw
  scrollTo(0, 0);
  ensureOwnedSets();
}

// Fill the page; runs again whenever the collection or its prices change.
async function portRender() {
  const my = ++portDraws;
  const pf = await renderPortfolio(); // also logs today's value, the point the chart ends on
  const box = view.querySelector('#pf');
  if (!box || my !== portDraws) return;
  portCards = new Map(pf.entries.map(e => [e.card.id, e.card]));
  const html = `<a class="back" href="#/">← Home</a><h1 class="title">Portfolio</h1>` + (pf.cards ? portPage(pf) : `<div class="empty">
    <svg viewBox="0 0 120 60" aria-hidden="true"><path d="M6 50 30 38 52 44 78 20 96 26 112 8"/><circle cx="112" cy="8" r="5"/></svg>
    <h1>Nothing to add up yet</h1>
    <p>Tick the cards you own and this page shows what they are worth, and how that moves day by day.</p>
    <a class="btn" href="#/sets">Find your cards</a>
  </div>`);
  if (html === portShown) return;
  box.innerHTML = portShown = html;
  box.querySelector(`.seg [data-r="${portRange}"]`)?.classList.add('on'); // not part of the html: picking a range is no reason to redraw
  portWatch.disconnect();
  const chart = box.querySelector('.chart');
  if (chart) portWatch.observe(chart); // draws it, too: a new observation always reports once
}

// A card as a list row: picture, name, a line about it, something on the right. A tap opens the card.
// The picture sits in a card-shaped slot that stays when there is none (or it fails to load), so
// the names in a list line up.
function portRow(e, about, side) {
  return `<button class="row" data-set="${esc(e.setId)}" data-id="${esc(e.card.id)}">
    <span class="thumb">${e.card.image ? `<img src="${esc(e.card.image)}" alt="" loading="lazy">` : ''}</span>
    <span class="grow"><b>${esc(e.card.name)}</b><span class="meta">${about}</span></span>
    <span class="side">${side}</span>
  </button>`;
}

// Ranked bars, largest first, each with its value at the tip. Rows are [label, value, energy type];
// a row with a type is tinted with that type's colour. Rows worth nothing are left out.
function portBars(rows) {
  rows = rows.filter(r => r[1] > 0).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return '<p class="meta">No priced cards yet.</p>';
  return `<div class="bars">${rows.map(([label, value, type]) => `
    <div${type ? ` data-type="${esc(type)}"` : ''}>
      <div>${esc(label)}</div>
      <div class="track"><span style="width: calc((100% - 6.5em) * ${value / rows[0][1]})"></span><b>${money(value)}</b></div>
    </div>`).join('')}</div>`;
}

function portPage(pf) {
  const ids = Object.keys(pf.sets);
  const complete = ids.filter(id => pf.sets[id].have >= (pf.sets[id].total || setInfo(id)?.total)).length;
  // The latest of the best days, so that matching the record today reads "today".
  const high = valueLog.reduce((best, day) => (best && best[1] > day[1] ? best : day), null);
  const ranges = valueLog.length > 1 && Date.parse(valueLog.at(-1)[0]) - Date.parse(valueLog[0][0]) > 35 * DAY;
  const about = e => `${esc(setInfo(e.setId)?.name || '')} · #${esc(e.card.num)} · ${esc(variantLabel(e.variant))}`;

  const moved = movers(pf);
  const since = moved.map(m => m.since).sort()[0]; // the earliest, should the cards differ
  const moverList = (title, list) => (list.length ? `<div><h3>${title}</h3>${list.slice(0, 5).map(m => portRow(m,
    `${esc(variantLabel(m.variant))} · ×${m.count}`,
    `${portMove(m.change, m.was ? ` · ${(100 * Math.abs(m.price - m.was) / m.was).toFixed(1)}%` : '')}
      <span class="meta">${money(m.was)} → ${money(m.price)}</span>`)).join('')}</div>` : '');

  const top = pf.entries.filter(e => e.price).sort((a, b) => b.price - a.price).slice(0, 5);

  const bySerie = new Map(), byType = new Map();
  for (const id of ids) {
    const serie = setInfo(id)?.serie;
    if (serie) bySerie.set(serie, (bySerie.get(serie) || 0) + pf.sets[id].value);
  }
  for (const e of pf.entries) byType.set(e.card.type, (byType.get(e.card.type) || 0) + e.price * e.count);

  // Spare copies: every copy of a printing past the first.
  const spares = pf.entries.filter(e => e.count > 1)
    .map(e => ({ ...e, spare: e.count - 1, worth: (e.count - 1) * e.price }))
    .sort((a, b) => b.worth - a.worth);
  const spare = spares.reduce((n, e) => n + e.spare, 0);
  const worth = spares.reduce((n, e) => n + e.worth, 0);
  const tradeText = [
    'Trade list',
    ...spares.map(e => `${e.spare}× ${e.card.name} · ${setInfo(e.setId)?.name || ''} #${e.card.num} · ${variantLabel(e.variant)}${e.price ? ` · ${money(e.price)} each` : ''}`),
    `Total: ${spare} ${plural(spare, 'card')} · ${money(worth)}`,
  ].join('\n');

  return `
    <div class="stats">
      <div class="stat"><b>${money(pf.value)}</b>total value</div>
      <div class="stat"><b>${pf.cards} ${plural(pf.cards, 'card')}</b>owned${pf.copies > pf.cards ? ` · ${pf.copies} copies` : ''}</div>
      <div class="stat"><b>${high ? money(high[1]) : '—'}</b>all-time high${high ? ` · ${high[0] === today() ? 'today' : portDay(high[0])}` : ''}</div>
      <div class="stat"><b>${ids.length - complete} ${plural(ids.length - complete, 'set')}</b>in progress${complete ? ` · ${complete} complete` : ''}</div>
    </div>
    ${pf.pending ? `<p class="meta">Loading prices for ${pf.pending} ${plural(pf.pending, 'set')}…</p>` : ''}

    <div class="head">
      <h2>Value history</h2>
      ${ranges ? '<div class="seg"><button data-r="1m">1M</button><button data-r="3m">3M</button><button data-r="all">All</button></div>' : ''}
    </div>
    <div class="panel">${valueLog.length > 1 ? '<div class="chart"></div>'
      : '<p class="meta">The chart fills in as you open the app day by day.</p>'}</div>

    ${moved.length ? `<div class="head">
      <h2>Movers</h2>
      <span>${portMove(moved.reduce((sum, m) => sum + m.change, 0))} <span class="meta">since ${fmtDay(since)}</span></span>
    </div>
    <div class="cols">
      ${moverList('Gainers', moved.filter(m => m.change > 0))}
      ${moverList('Losers', moved.filter(m => m.change < 0))}
    </div>` : ''}

    <div class="cols">
      <div>
        <h2>Most valuable cards</h2>
        ${top.map(e => portRow(e, about(e), `<b>${money(e.price)}</b>`)).join('') || '<p class="meta">No priced cards yet.</p>'}
      </div>
      <div>
        <h2>Value by series</h2>
        ${portBars([...bySerie])}
      </div>
    </div>
    <div class="cols">
      <div>
        <h2>Value by type</h2>
        ${portBars([...byType].map(([type, value]) => [type || 'Trainer & Energy', value, type]))}
      </div>
      ${spares.length ? `<div>
        <h2>Trade list</h2>
        ${spares.map(e => portRow(e, about(e), `<b>${money(e.worth)}</b><span class="meta">×${e.spare} spare</span>`)).join('')}
        <div class="total">
          <span>${spare} spare ${spare === 1 ? 'copy' : 'copies'} · ${money(worth)}</span>
          <button class="btn small copy" data-list="${esc(tradeText)}">Copy list</button>
        </div>
      </div>` : ''}
    </div>`;
}

// The value history as an SVG line chart, drawn to the size its box has right now.
function portChart() {
  const box = view.querySelector('#pf .chart');
  if (!box) return;
  // A range counts back from the last day logged; if that leaves a single day, show the last two.
  const days = { '1m': 30, '3m': 90 }[portRange]; // none for "all"
  const from = days ? Date.parse(valueLog.at(-1)[0]) - days * DAY : 0;
  let log = valueLog.filter(([day]) => Date.parse(day) >= from);
  if (log.length < 2) log = valueLog.slice(-2);
  const pts = log.map(([day, value]) => ({ day, value, t: Date.parse(day) }));
  const last = pts.at(-1);
  let lo = Math.min(...pts.map(p => p.value)), hi = Math.max(...pts.map(p => p.value));
  if (hi - lo < 0.03) [lo, hi] = [Math.max(0, lo - 1), hi + 1]; // flat: a dollar of room either side

  // Gridlines on round values, the lowest one being the bottom of the chart: the smallest step
  // of 1, 2, 2.5 or 5 (times ten to some power) that needs no more than four lines, which
  // always leaves three or four.
  const pow = 10 ** Math.floor(Math.log10((hi - lo) / 3));
  let step, ticks;
  for (const m of [1, 2, 2.5, 5, 10]) {
    step = m * pow;
    ticks = [];
    for (let v = Math.floor(lo / step) * step; v <= hi; v += step) ticks.push(v);
    if (ticks.length <= 4) break;
  }
  const y0 = ticks[0];
  const label = v => (Number.isInteger(step) ? money(v).slice(0, -3) : money(v)); // whole dollars: no cents

  // Room on the left for the $ labels, at the top for the latest value, at the bottom for the dates.
  const W = box.clientWidth, H = box.clientHeight;
  const left = 10 + 6 * label(hi).length, right = W - 8, top = 28, bottom = H - 22;
  const x = t => left + (right - left) * (t - pts[0].t) / (last.t - pts[0].t);
  const y = v => top + (bottom - top) * (hi - v) / (hi - y0);
  const gy = v => Math.round(y(v)) + 0.5; // on the pixel grid, so that a hairline stays sharp
  const path = 'M' + pts.map(p => `${x(p.t).toFixed(1)} ${y(p.value).toFixed(1)}`).join('L');

  box.classList.remove('on');
  box.innerHTML = `
    <svg width="${W}" height="${H}" role="img" aria-label="Collection value from ${portDay(pts[0].day)} to ${portDay(last.day)}: ${money(pts[0].value)} to ${money(last.value)}">
      ${ticks.map(v => `<line class="grid" x1="${left}" x2="${right}" y1="${gy(v)}" y2="${gy(v)}"/>
        <text class="tick" x="${left - 6}" y="${gy(v)}">${label(v)}</text>`).join('')}
      <path class="area" d="${path}V${bottom}H${left}Z"/>
      <path class="line" d="${path}" pathLength="1"/>
      <text x="${left}" y="${H - 4}">${portDay(pts[0].day)}</text>
      <text class="end" x="${right}" y="${H - 4}">${portDay(last.day)}</text>
      <g class="cross"><line y1="${top}" y2="${bottom}"/><circle r="4.5"/></g>
      <circle cx="${right}" cy="${y(last.value)}" r="4.5"/>
      <text class="now" x="${right + 5}" y="${y(last.value) - 10}">${money(last.value)}</text>
    </svg>
    <div class="chip tip"></div>`;

  // A mouse over the chart, or a finger dragged along it, reads off the nearest day: a crosshair,
  // a dot on the line, and that day's value. (Set as properties: each drawing replaces the last one's.)
  const cross = box.querySelector('.cross'), tip = box.querySelector('.tip');
  box.onpointerdown = box.onpointermove = e => {
    const at = e.clientX - box.getBoundingClientRect().left;
    const p = pts.reduce((a, b) => (Math.abs(x(b.t) - at) < Math.abs(x(a.t) - at) ? b : a));
    cross.setAttribute('transform', `translate(${x(p.t)})`);
    cross.lastElementChild.setAttribute('cy', y(p.value));
    tip.innerHTML = `<b>${money(p.value)}</b> <span class="meta">${portDay(p.day)}</span>`;
    box.classList.add('on');
    tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, x(p.t) - tip.offsetWidth / 2)) + 'px';
  };
  box.onpointerleave = box.onpointercancel = () => box.classList.remove('on');
}

// Taps on the page: a card row opens that card, the range switch redraws the chart, "Copy list".
async function portClick(e) {
  const row = e.target.closest('.row');
  const range = e.target.closest('.seg button');
  const copy = e.target.closest('.copy');
  if (row) {
    openCard(row.dataset.set, portCards.get(row.dataset.id)); // inside the tap: iOS only grants motion access there
  } else if (range) {
    portRange = range.dataset.r;
    for (const b of range.parentNode.children) b.classList.toggle('on', b === range);
    portChart();
  } else if (copy) {
    try {
      await navigator.clipboard.writeText(copy.dataset.list);
      toast('Trade list copied');
    } catch {
      toast('Couldn’t copy the list');
    }
  }
}
