// The Trainer tab (rank, badges, finished sets, the backup file) and the celebrations: a toast for
// a new badge or rank, a party pop-up for a finished set. Every number comes from trainerStats (game.js).

// What a backup file holds: these localStorage keys ('layout' and 'theme' are plain words, the rest JSON).
const trKeys = ['owned', 'wish', 'valueLog', 'awards', 'openSeries', 'layout', 'theme'];
// What each of them must look like in a backup: app.js reads them at start-up, so one of the wrong
// shape (a file edited by hand) would stop the app from opening at all.
const trObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const trShape = {
  // A card is { variant: copies }, or in backups from before copies were counted a list of variants.
  owned: v => trObj(v) && Object.values(v).every(set => trObj(set) && Object.values(set).every(card => (trObj(card)
    ? Object.values(card).every(n => Number.isInteger(n) && n > 0)
    : Array.isArray(card) && card.every(x => typeof x === 'string')))),
  wish: v => trObj(v) && Object.values(v).every(trObj),
  valueLog: v => Array.isArray(v) && v.every(day => Array.isArray(day) && typeof day[0] === 'string' && typeof day[1] === 'number'),
  awards: v => trObj(v) && Array.isArray(v.badges) && Array.isArray(v.sets) && typeof v.rank === 'number',
  openSeries: Array.isArray,
  layout: v => typeof v === 'string',
  theme: v => typeof v === 'string',
};
const trNum = n => n.toLocaleString('en-US');
let trDrawn = ''; // the HTML trRender last drew
let trDraws = 0;  // redraws can overlap; only the newest one draws

async function showTrainer() {
  const my = enter();
  // The backup panel stays hidden until the rest is there, so the page appears in one go.
  view.innerHTML = `<section id="trainer">
    <div class="live"><p class="status">Loading…</p></div>
    <section class="backup" hidden>
      <h2>Backup</h2>
      <div class="panel">
        <p>${standalone ? 'Your collection is saved only in this app, on this device. Removing the app from your Home Screen deletes it, so keep a backup file.'
          : 'Your collection is saved only in this browser. Keep a backup file.'}</p>
        <p class="meta last"></p>
        <div class="actions">
          <button class="btn export">Export backup</button>
          <button class="btn ghost import">Import backup</button>
          <input type="file" accept=".json,application/json" hidden>
        </div>
        <div class="ask" aria-live="polite"></div>
      </div>
    </section>
  </section>`;
  try {
    await loadSets();
  } catch (err) {
    return fail(err);
  }
  if (my !== viewId) return;
  trDrawn = '';
  redraw = trRender;
  await trRender();
  if (my !== viewId) return;
  trBackup(view.querySelector('#trainer .backup'));
  scrollTo(0, 0);
  ensureOwnedSets();
}

// Rank, badges and finished sets; runs again whenever the collection or its prices change.
async function trRender() {
  const my = ++trDraws;
  const st = await trainerStats();
  const box = view.querySelector('#trainer .live');
  if (!box || my !== trDraws) return;
  const earned = st.badges.filter(b => b.done).length;
  const finished = st.complete.filter(setInfo).map(id => {
    const s = setInfo(id), mine = st.pf.sets[id];
    return `<a class="row" href="#/set/${encodeURIComponent(id)}">
      <span class="logo" style="--h: ${hue(s.serie)}">${s.logo ? logoImg(s, 'loading="lazy"') : ''}</span>
      <span class="grow"><b>${esc(s.name)}</b><span class="meta">${mine.have} ${plural(mine.have, 'card')} · ${money(mine.value)}</span></span>
      ${st.master.includes(id) ? '<span class="chip hot">Master</span>' : ''}
    </a>`;
  });
  const html = `
    <div class="panel hero">
      <div class="who">
        <div class="crest">${st.rank + 1}</div>
        <div class="grow">
          <div class="meta">Rank ${st.rank + 1} of ${RANKS.length}</div>
          <h1>${st.rankName}</h1>
          <div class="xp"><b>${trNum(st.xp)}</b> XP</div>
        </div>
      </div>
      <div class="meter"><i style="width: ${st.next == null ? 100 : 100 * (st.xp - st.floor) / (st.next - st.floor)}%"></i></div>
      <div class="tonext">${st.next == null ? 'Top rank reached' : `<b>${trNum(st.next - st.xp)} XP</b> to ${st.nextName}`}</div>
      <ol class="ladder" style="--climbed: ${st.rank / (RANKS.length - 1)}">
        ${RANKS.map(([need, name], i) => `<li class="${i < st.rank ? 'reached' : i === st.rank ? 'now' : ''}"${i === st.rank ? ' aria-current="step"' : ''}>
          <span class="node">${i < st.rank ? '✓' : i + 1}</span><b>${name}</b><span class="meta">${trNum(need)} XP</span>
        </li>`).join('')}
      </ol>
      <p class="meta">Every printing you own earns XP by its rarity, from 10 for a common to 300 for the rarest. Extra copies earn nothing.</p>
    </div>
    <h2>Badges <span class="chip">${earned} / ${st.badges.length}</span></h2>
    <div class="badges">${st.badges.map(b => `<div class="badge${b.done ? ' done' : ''}">
      ${badgeIcon(b)}
      <b>${b.name}</b>
      <div class="meta">${b.what}</div>
      ${b.done ? '<span class="chip hot">Earned</span>'
        : `<div class="meter thin"><i style="width: ${100 * b.have / b.goal}%"></i></div><div class="meta">${b.label}</div>`}
    </div>`).join('')}</div>
    ${finished.length ? `<h2>Finished sets <span class="chip">${finished.length}</span></h2>
      <div class="finished">${finished.join('')}</div>` : ''}`;
  if (html === trDrawn) return; // a redraw that changes nothing leaves the page alone
  box.classList.toggle('fresh', !trDrawn); // the meter and the medals animate in on arrival only
  box.innerHTML = trDrawn = html;
}

// The backup panel: export everything to a file, or replace everything with a file's contents.
function trBackup(box) {
  const last = box.querySelector('.last'), ask = box.querySelector('.ask'), input = box.querySelector('input');
  const count = sets => Object.values(sets).reduce((n, cards) => n + Object.keys(cards).length, 0);
  const showLast = () => {
    const day = localStorage.getItem('lastBackup');
    last.textContent = day ? `Last backup: ${fmtDay(day)}` : 'No backup yet';
  };
  let backup; // the file picked for import, until I say yes or no

  box.querySelector('.export').addEventListener('click', async () => {
    const data = {};
    for (const key of trKeys) {
      const text = localStorage.getItem(key);
      if (text != null) data[key] = key === 'layout' || key === 'theme' ? text : JSON.parse(text);
    }
    const file = { app: 'pokemon-collection', version: 1, exported: new Date().toISOString(), data };
    const out = new File([JSON.stringify(file)], `pokemon-collection-${today()}.json`, { type: 'application/json' });
    // A phone saves it from the share sheet (Save to Files, or send it on): a home-screen app on an
    // iPhone can't download. Only a backup that was saved counts as the last one.
    if (navigator.maxTouchPoints > 0 && navigator.canShare?.({ files: [out] })) {
      try {
        await navigator.share({ files: [out] });
      } catch {
        return; // cancelled
      }
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(out);
      a.download = out.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000); // Safari asks before downloading: the file must still be there
    }
    localStorage.setItem('lastBackup', today());
    showLast();
  });

  box.querySelector('.import').addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = ''; // so that picking the same file again is a change too
    try {
      const b = JSON.parse(await file.text());
      const theirs = b.data?.owned;
      if (b.app !== 'pokemon-collection' || !trShape.owned(theirs)
        || trKeys.some(key => b.data[key] != null && !trShape[key](b.data[key]))) throw new Error('not a backup');
      const here = count(owned), there = count(theirs);
      const at = new Date(b.exported); // a file edited by hand may have lost its date
      const from = isNaN(at) ? '' : ` from ${at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
      backup = b;
      ask.innerHTML = `<p>Replace the <b>${here} ${plural(here, 'card')}</b> here with the <b>${there} ${plural(there, 'card')}</b> in the backup${from}?</p>
        <div class="actions"><button class="btn red">Replace</button><button class="btn ghost">Cancel</button></div>`;
    } catch {
      ask.innerHTML = '<p class="error">That file is not a backup of this collection. Nothing was changed.</p>';
    }
    ask.scrollIntoView({ block: 'nearest' }); // on a phone it opens behind the tab bar
  });
  ask.addEventListener('click', e => {
    if (e.target.closest('.red')) {
      // Written as the page goes, not now: until then anything still running (a price refresh
      // coming in) would save its old copy of the value history or the wishlist over the backup's.
      addEventListener('pagehide', () => {
        for (const key of trKeys) {
          const value = backup.data[key];
          if (value == null) localStorage.removeItem(key);
          else localStorage.setItem(key, key === 'layout' || key === 'theme' ? value : JSON.stringify(value));
        }
      });
      sessionStorage.setItem('restored', count(backup.data.owned)); // said once the app is back
      location.reload(); // everything in memory is stale now
    } else if (e.target.closest('.btn')) {
      ask.replaceChildren(); // Cancel
    }
  });

  showLast();
  box.hidden = false;
}

// ---------- Celebrations ----------
// What has been celebrated already is kept in localStorage.awards: { badges: [ids], sets: [setIds], rank: n }.
// It only grows: losing a card un-earns nothing.
let trChecks = Promise.resolve(); // one check at a time, each seeing what the one before recorded
async function checkAwards() {
  return (trChecks = trChecks.then(trAward).catch(() => {})); // offline: try again next time
}

async function trAward() {
  const st = await trainerStats();
  if (st.pf.pending) return; // prices still loading: values and master sets aren't known yet
  const saved = localStorage.getItem('awards');
  const had = saved ? JSON.parse(saved) : { badges: [], sets: [], rank: 0 };
  const badges = st.badges.filter(b => b.done && !had.badges.includes(b.id));
  const sets = st.complete.filter(id => !had.sets.includes(id));
  if (saved) { // the very first run only takes note: an existing collection must not flood the screen
    const news = badges.map(b => 'Badge earned: ' + b.name);
    if (st.rank > had.rank) news.push(`Rank up! You're now a${/^[AEIOU]/.test(st.rankName) ? 'n' : ''} ${st.rankName}`);
    // Finishing a set can earn several at once; a stack of toasts would cover its party.
    if (news.length > 2 || (sets.length && news.length > 1)) toast(`${badges.length} badges earned${st.rank > had.rank ? ` · Rank up: ${st.rankName}` : ''}!`);
    else for (const text of news) toast(text);
    for (const id of sets) party(id);
  }
  localStorage.setItem('awards', JSON.stringify({
    badges: [...had.badges, ...badges.map(b => b.id)], sets: [...had.sets, ...sets], rank: Math.max(had.rank, st.rank),
  }));
}

// The pop-up for a finished set. One at a time: the next waits until this one closes.
let trParties = Promise.resolve();
function party(setId) {
  trParties = trParties.then(() => trParty(setId)).catch(() => {});
}

async function trParty(setId) {
  const st = await trainerStats();
  const info = setInfo(setId), mine = st.pf.sets[setId];
  const box = document.getElementById('party');
  const colors = ['#e3350d', '#ffcb05', '#2f9be8', '#2fb866', '#a455c9', '#e86aa6'];
  // Each piece of confetti flies out to its own spot (--x, --up), then falls, spinning.
  const rnd = (from, to) => Math.round(from + Math.random() * (to - from));
  const confetti = Array.from({ length: 48 }, (_, i) => `<i style="background: ${colors[i % colors.length]}; --x: ${rnd(-45, 45)}vw;`
    + ` --up: ${rnd(-35, -5)}vh; --spin: ${rnd(-720, 720)}deg; animation-delay: ${rnd(0, 250)}ms"></i>`).join('');
  box.innerHTML = `
    <h1>${st.master.includes(setId) ? 'Master set!' : 'Set complete!'}</h1>
    <div class="burst">${info.logo ? logoImg(info) : ''}</div>
    <div class="name">${esc(info.name)}</div>
    <div class="stats">
      <div class="stat"><b>${mine.have}</b>${plural(mine.have, 'card')} owned</div>
      <div class="stat"><b>${money(mine.value)}</b>value owned</div>
    </div>
    <div class="actions">
      <a class="btn ghost close" href="#/set/${encodeURIComponent(setId)}">View set</a>
      <button class="btn close" autofocus>Awesome!</button>
    </div>
    <div class="confetti" aria-hidden="true">${confetti}</div>`;
  // app.js swaps in a logo's second source only inside the page, not in a pop-up.
  box.querySelector('img')?.addEventListener('error', e => {
    if (e.target.dataset.fallback) {
      e.target.src = e.target.dataset.fallback;
      delete e.target.dataset.fallback;
    } else {
      e.target.remove();
    }
  });
  box.showModal();
  const toasts = document.getElementById('toasts');
  if (toasts.matches(':popover-open')) { // a "Badge earned" toast stays readable above the pop-up
    toasts.hidePopover();
    toasts.showPopover();
  }
  await new Promise(done => box.addEventListener('close', done, { once: true }));
}
