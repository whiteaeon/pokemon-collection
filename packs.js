// Opening a pack: I enter the cards a booster gave me, the app plays the opening back (face-down
// cards to flip over, the cheapest first), marks the new ones and says whether the pack beat its
// price. It all happens in <dialog id="pack">, in four steps.

const pkBox = document.getElementById('pack');
// The steps in order: [title, a line of help]. (Reveal and the result both have a line, so the
// cards stay where they lie when one turns into the other.)
const pkSteps = {
  set: ['Pick the set', 'Which set is the booster from?'],
  pulls: ['Add the pulls', ''],
  reveal: ['Reveal', 'Tap a card to flip it. The best comes last.'],
  result: ['The result', 'Add the cards, or go back to fix a mistake.'],
};

// The pack I'm entering. It lives here so that closing the pop-up by accident loses nothing, and
// is cleared once its cards are in the collection.
// { step: a key of pkSteps, info, set: the set and its downloaded cards (null until one is picked),
//   want: the id of the set I tapped last in step 1, paid: what the price box holds,
//   pulls: [{ card, variant, up, failed }] }
//   variant: undefined until I pick one (it is the card's first until then); up: flipped over;
//   failed: its details couldn't be fetched
let pkDraft = null;
let pkTimer;     // "Flip all" waiting to flip the next card, or the result waiting for the last flip to land
let pkShown = 0; // the "Pack value" on screen, while it rolls up to the real total
let pkRoll;      // that roll's animation frame

const pkVariant = p => p.variant || p.card.variants?.[0] || 'normal';
const pkPrice = p => p.card.prices[pkVariant(p)] || 0; // a missing price counts as $0...
const pkPriceText = p => (p.card.prices[pkVariant(p)] == null ? '—' : money(pkPrice(p))); // ...and shows as a dash
const pkValue = pulls => pulls.reduce((sum, p) => sum + pkPrice(p), 0);
// New: a card I own no printing of, judged against the collection as it is before this pack.
const pkNew = p => !mineOf(pkDraft.info.id, p.card.id).length;
const pkNewCount = () => new Set(pkDraft.pulls.filter(pkNew).map(p => p.card)).size;
const pkThumb = card => (card.image ? `<img src="${esc(card.image)}" alt="">` : '<span class="blank"></span>');

// Open the pop-up: on the pack I was in the middle of. Asked for another set, it starts that one
// only if no cards have gone into mine yet ("Start over" switches on purpose).
function openPack(info, set) {
  if (!pkDraft || (info && info.id !== pkDraft.info?.id && !pkDraft.pulls.length)) {
    pkDraft = { step: 'set', info: null, set: null, paid: '', pulls: [] };
    if (info && set) Object.assign(pkDraft, { step: 'pulls', info, set });
  }
  if (!pkBox.open) pkBox.showModal();
  pkDraw();
  if (info && pkDraft.step === 'set') pkPick(info); // told the set but not handed its cards
}

// Draw the step the draft is at.
function pkDraw() {
  const d = pkDraft;
  clearTimeout(pkTimer);
  cancelAnimationFrame(pkRoll);
  pkBox.dataset.step = d.step;
  if (d.step === 'set') {
    pkBox.innerHTML = `<div class="main">
      <div class="head">${pkHead()}</div>
      <input class="search q" type="search" placeholder="Search sets" aria-label="Search sets" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
      <div class="list picks"></div>
      <p class="meta note" role="status"></p>
    </div>`;
    pkDrawSets();
    // Opened before the page behind had the list of sets.
    if (!setList.length) loadSets().then(() => pkDraft === d && d.step === 'set' && pkDrawSets(), () => {});
  } else if (d.step === 'pulls') {
    pkBox.innerHTML = `<div class="main">
      <div class="head">${pkHead()}</div>
      <label class="paid">What did the pack cost?
        <span>$ <input class="search" type="number" inputmode="decimal" min="0" step="0.01" placeholder="optional" value="${esc(d.paid)}"></span></label>
      <input class="search q" type="search" placeholder="Add a card: “25” or “pika”" aria-label="Add a card" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
      <div class="list hits"></div>
      <div class="pulls"></div>
    </div>
    <div class="foot"><b class="count"></b><button class="btn" data-do="reveal">Reveal</button></div>`;
    pkDrawPulls();
    pkBox.querySelector('.q').focus();
  } else {
    d.pulls.sort((a, b) => pkPrice(a) - pkPrice(b)); // the cheapest first, so the best comes last
    pkBox.innerHTML = `<div class="main">
      <div class="head">${pkHead()}</div>
      <div class="hand">${d.pulls.map((p, i) => `
        <button class="flip${p.up ? ' on' : ''}${isFoil(pkVariant(p)) ? ' foil' : ''}" data-do="flip" data-i="${i}"${p.up ? '' : ' aria-label="A face-down card"'}>
          <span class="turn">
            <span class="face rear"><i></i></span>
            <span class="face front">${p.card.image ? `<img src="${esc(p.card.image)}" alt="${esc(p.card.name)}">` : `<span class="blank">${esc(p.card.name)}</span>`}</span>
          </span>
          ${pkNew(p) && d.pulls.findIndex(x => x.card === p.card) === i ? '<span class="chip hot tag">NEW</span>' : ''}
          <span class="worth">${pkPriceText(p)}</span>
        </button>`).join('')}</div>
    </div>
    <div class="foot">${pkFoot()}</div>`;
  }
  pkBox.scrollTop = 0;
}

// The top of the pop-up: how far along I am, the step's title and, once picked, the set.
function pkHead() {
  const d = pkDraft, steps = Object.keys(pkSteps), at = steps.indexOf(d.step), [title, help] = pkSteps[d.step];
  return `<button class="iconbtn close" aria-label="Close">×</button>
    <div class="steps" role="img" aria-label="Step ${at + 1} of 4">${steps.map((s, i) => `<i class="${i < at ? 'done' : i === at ? 'on' : ''}"></i>`).join('')}</div>
    <h1>${title}</h1>
    ${d.info ? `<div class="of">${d.info.logo ? logoImg(d.info) : ''}<b class="grow">${esc(d.info.name)}</b>
      <button class="over" data-do="over">Start over</button></div>` : ''}
    ${help ? `<p class="meta">${help}</p>` : ''}`;
}

// Step 1's list: the sets whose name matches the box, newest first, a set of exactly that name
// on top (so "base set" + Enter is Base Set); with the box empty, the ones I own cards in lead
// (each says how many, which is also why it is up there).
function pkDrawSets() {
  const q = norm(pkBox.querySelector('.q').value);
  const have = s => Object.keys(owned[s.id] || {}).length;
  const sets = setList.filter(s => norm(s.name).includes(q)).sort((a, b) =>
    (q ? (norm(b.name) === q) - (norm(a.name) === q) : !!have(b) - !!have(a)) || b.releaseDate.localeCompare(a.releaseDate));
  pkBox.querySelector('.picks').innerHTML = sets.map(s => `
    <button data-do="set" data-id="${esc(s.id)}">
      ${s.logo ? logoImg(s, 'loading="lazy"') : '<span class="blank"></span>'}
      <span class="grow"><b>${esc(s.name)}</b>
        <span class="meta">${fmtDate(s.releaseDate)}${have(s) ? ` · ${have(s)} owned` : ''}</span></span>
    </button>`).join('') || `<p class="meta">${setList.length ? 'No set by that name.' : 'Loading sets…'}</p>`;
}

// Step 1 → 2: download the set's cards, then start adding pulls.
async function pkPick(info) {
  const d = pkDraft, note = pkBox.querySelector('.note');
  d.want = info.id;
  note.textContent = `Loading ${info.name}…`;
  let set;
  try {
    set = await loadSet(info);
  } catch {
    if (d.want === info.id) note.textContent = `Couldn't load ${info.name}. Check your connection and try again.`;
    return;
  }
  // Not if I started over meanwhile, or tapped another set: the last one tapped is the one I meant.
  if (pkDraft !== d || d.step !== 'set' || d.want !== info.id) return;
  Object.assign(d, { step: 'pulls', info, set });
  pkDraw();
}

// Step 2's suggestions: the cards of the set that match the box by number ("25") or by name
// ("pika"), the six best. The top one is what Enter adds, so a whole number or name beats the
// start of one ("mew" is Mew, not Mewtwo).
function pkDrawHits() {
  const text = pkBox.querySelector('.q').value.trim(), q = norm(text), num = numKey(text);
  const rank = c => {
    const n = numKey(c.num), name = norm(c.name);
    return n === num || name === q ? 0 : q && name.startsWith(q) ? 1 : n.startsWith(num) ? 2 : q && name.includes(q) ? 3 : 4;
  };
  const hits = !text ? [] : pkDraft.set.cards.map(c => [rank(c), c]).filter(([r]) => r < 4).sort((a, b) => a[0] - b[0]).slice(0, 6);
  pkBox.querySelector('.hits').innerHTML = hits.map(([, c]) => `
    <button data-do="hit" data-id="${esc(c.id)}">${pkThumb(c)}<span class="num">#${esc(c.num)}</span><b class="grow">${esc(c.name)}</b></button>`).join('')
    || (text ? '<p class="meta">No card in this set matches.</p>' : '');
}

// Step 2's list of pulls (the latest on top, next to the box it came from), the count and the Reveal button.
function pkDrawPulls() {
  const { pulls } = pkDraft;
  pkBox.querySelector('.pulls').innerHTML = pulls.map((p, i) => `
    <div class="row">
      ${pkThumb(p.card)}
      <span><span class="num">#${esc(p.card.num)}</span> <b>${esc(p.card.name)}</b></span>
      <b>${pkPriceText(p)}</b>
      <button class="iconbtn" data-do="drop" data-i="${i}" aria-label="Remove ${esc(p.card.name)}">×</button>
      <span class="prints">${p.card.variants ? p.card.variants.map(v => `
        <button class="chip${v === pkVariant(p) ? ' hot' : ''}" data-do="print" data-i="${i}" data-v="${esc(v)}" aria-pressed="${v === pkVariant(p)}">${esc(variantLabel(v))}</button>`).join('')
        : p.failed ? `<span class="meta">Couldn’t load its printings.</span><button class="over" data-do="retry" data-i="${i}">Try again</button>`
        : '<span class="meta">Loading…</span>'}</span>
    </div>`).reverse().join('');
  pkBox.querySelector('.count').textContent = `${pulls.length} ${plural(pulls.length, 'card')}`;
  // Not while a price is on its way: it would land mid-reveal and reshuffle the hand. Nor without
  // a card's printings (no signal): the one it went in as would be a guess, maybe one that doesn't exist.
  pkBox.querySelector('[data-do="reveal"]').disabled = !pulls.length || pulls.some(p => !p.card.variants);
}

// A pull's printings and prices may not be here yet: they come one card at a time.
function pkDetails(pull) {
  const d = pkDraft;
  pull.failed = false;
  fetchDetails([pull.card], () => {
    pull.failed = !pull.card.variants; // offline: say so, not "Loading…" for ever
    // (Not once revealing: a second copy's answer would redraw the hand under my finger; the
    // copies share the card, so its price is already there.)
    if (pkDraft === d && d.step === 'pulls') pkDrawPulls();
  });
}

// The bar under the face-down cards: the value so far, then, once every card is face up, the result.
function pkFoot() {
  const d = pkDraft, n = d.pulls.length;
  if (d.step === 'reveal') {
    pkShown = pkValue(d.pulls.filter(p => p.up));
    return `<div class="total"><span class="meta">Pack value</span><b>${money(pkShown)}</b></div>
      <button class="btn" data-do="all">Flip all</button>`;
  }
  const value = pkValue(d.pulls), paid = parseFloat(d.paid), cents = Math.round((value - paid) * 100);
  const fresh = pkNewCount(), best = d.pulls.at(-1);
  return `<div class="verdict">
    <div class="sum"><span>Pack value <b>${money(value)}</b>${paid >= 0 ? ` · paid ${money(paid)}` : ''}</span>${
      !(paid >= 0) ? '' : cents > 0 ? `<b class="up">▲ ${money(cents / 100)} ahead</b>`
      : cents < 0 ? `<b class="down">▼ ${money(-cents / 100)} behind</b>` : '<b>Dead even</b>'}</div>
    <div class="fresh">${fresh ? `<span class="chip hot">${fresh} new</span> for your collection` : 'Nothing new for your collection this time'}</div>
    <div class="row">${pkThumb(best.card)}
      <span class="grow"><span class="meta">Best pull</span><span><span class="num">#${esc(best.card.num)}</span> <b>${esc(best.card.name)}</b></span>
        <span class="meta">${esc(variantLabel(pkVariant(best)))}</span></span>
      <b>${pkPriceText(best)}</b></div>
    <div class="acts"><button class="btn" data-do="add">Add ${n} ${plural(n, 'card')} to my collection</button>
      <button class="btn ghost" data-do="back">Back</button></div>
  </div>`;
}

// The last card is face up: swap the title and the bar for the result, leaving the cards as they lie.
function pkDrawResult() {
  pkBox.dataset.step = 'result';
  pkBox.querySelector('.head').innerHTML = pkHead();
  pkBox.querySelector('.foot').innerHTML = pkFoot();
  pkBox.scrollTop = pkBox.scrollHeight; // the bar got taller: keep the last card (the best) clear of it
}

// Roll the "Pack value" figure up to the new total (at once if the device asks for less motion).
function pkRollTo(total) {
  cancelAnimationFrame(pkRoll);
  const el = pkBox.querySelector('.total b'), from = pkShown, start = performance.now();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const frame = now => {
    const t = still ? 1 : Math.min(1, (now - start) / 400);
    pkShown = from + (total - from) * t;
    el.textContent = money(pkShown);
    if (t < 1) pkRoll = requestAnimationFrame(frame);
  };
  frame(start);
}

// What the pop-up's buttons do, by their data-do.
const pkDo = {
  over() {
    pkDraft = null;
    openPack(current && setInfo(current.setId), current?.set); // as the tab bar's button opens it
  },
  set(el) {
    pkPick(setInfo(el.dataset.id));
  },
  hit(el) {
    const d = pkDraft, card = d.set.cards.find(c => c.id === el.dataset.id), q = pkBox.querySelector('.q'), pull = { card };
    d.pulls.push(pull);
    if (!card.variants) pkDetails(pull);
    q.value = '';
    q.focus(); // ready for the next card
    pkDrawHits();
    pkDrawPulls();
  },
  print(el) {
    pkDraft.pulls[el.dataset.i].variant = el.dataset.v;
    pkDrawPulls();
    pkBox.querySelector(`.prints [data-i="${el.dataset.i}"][aria-pressed="true"]`).focus(); // the keyboard stays on the chip it pressed
  },
  drop(el) {
    pkDraft.pulls.splice(el.dataset.i, 1);
    pkDrawPulls();
  },
  retry(el) {
    pkDetails(pkDraft.pulls[el.dataset.i]);
    pkDrawPulls();
  },
  reveal() {
    for (const p of pkDraft.pulls) p.up = false;
    pkDraft.step = 'reveal';
    pkDraw();
  },
  flip(el) {
    const d = pkDraft, p = d.pulls[el.dataset.i];
    if (p.up) return;
    p.up = true;
    el.classList.add('on');
    el.removeAttribute('aria-label'); // from here on it reads as what it shows
    pkRollTo(pkValue(d.pulls.filter(x => x.up)));
    if (d.pulls.every(x => x.up)) {
      d.step = 'result';
      pkBox.querySelector('[data-do="all"]').hidden = true;
      clearTimeout(pkTimer); // "Flip all" has nothing left to flip
      pkTimer = setTimeout(pkDrawResult, 700); // once the flip has landed
    }
  },
  all(el) {
    el.disabled = true;
    const next = () => {
      const down = pkBox.querySelectorAll('.flip:not(.on)');
      down[0].scrollIntoView({ block: 'nearest' }); // a hand taller than the screen: keep the card that turns in sight
      pkDo.flip(down[0]);
      // A longer beat before the last card: it is the best one.
      if (down.length > 1) pkTimer = setTimeout(next, down.length === 2 ? 900 : 320);
    };
    next();
  },
  back() {
    pkDraft.step = 'pulls';
    pkDraw();
  },
  add() {
    const d = pkDraft, n = d.pulls.length, fresh = pkNewCount();
    for (const p of d.pulls) moveCopy(d.info.id, p.card, pkVariant(p), 1);
    pkDraft = null;
    collectionChanged();
    pkBox.close();
    toast(`Added ${n} ${plural(n, 'card')}${fresh ? ` · ${fresh} new` : ''}`);
  },
};

pkBox.addEventListener('click', e => {
  const el = e.target.closest('[data-do]');
  if (el) pkDo[el.dataset.do](el);
});
pkBox.addEventListener('input', e => {
  if (e.target.matches('.paid input')) pkDraft.paid = e.target.value;
  else if (pkDraft.step === 'set') pkDrawSets();
  else pkDrawHits();
});
// Closed in the middle of "Flip all": the rest stay face down until I am back to watch.
pkBox.addEventListener('close', () => clearTimeout(pkTimer));
// Enter in a search box takes the top of its list.
pkBox.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.matches('.q')) pkBox.querySelector('.list button')?.click();
});
// A picture that fails to load tries its second source (set logos have one), then makes way for
// the stand-in of a card without one: a blank that keeps its place, with the name on a card to flip.
pkBox.addEventListener('error', e => {
  const img = e.target;
  if (img.dataset.fallback) {
    img.src = img.dataset.fallback;
    delete img.dataset.fallback;
  } else {
    img.outerHTML = `<span class="blank">${img.closest('.flip') ? esc(img.alt) : ''}</span>`;
  }
}, true);
