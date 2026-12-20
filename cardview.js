// The big card view: tap a card's picture and it opens full size in <dialog id="big">, on a stage
// where it tilts in 3D (after the mouse, a finger, or the phone itself) and, if I own it, shines.
// Beside it: its printings with a stepper each, and ‹ › to leaf through the cards on the page behind.

const cvBig = document.getElementById('big');
cvBig.innerHTML = `
  <button class="iconbtn close" aria-label="Close">×</button>
  <div class="stage" tabindex="-1" autofocus>
    <div class="tilt"></div>
    <button class="iconbtn nav" data-d="-1" aria-label="Previous card">‹</button>
    <button class="iconbtn nav" data-d="1" aria-label="Next card">›</button>
    <span class="chip hint">Not in your collection yet</span>
  </div>
  <div class="info"></div>`;
const cvStage = cvBig.querySelector('.stage');
const cvTilt = cvBig.querySelector('.tilt');
const cvCalm = matchMedia('(prefers-reduced-motion: reduce)').matches; // then it only moves when I move it

let cvNow = null;       // the card on show: { setId, card, own, failed: its details couldn't be fetched }
let cvList = [];        // the tiles on the page behind when the view opened, in page order: [{ setId, card }]
let cvRaf = 0;          // the animation loop; runs while the view is open
let cvX = 0, cvY = 0;   // the tilt right now, sideways and up-down, each -1..1
let cvTx = 0, cvTy = 0; // where the tilt is heading
let cvBox = null;       // the stage's place on screen, while a pointer is tilting the card
let cvZero = null;      // how the phone was held when the view opened: [up-down, sideways]
let cvMotion;           // iOS's answer to "may this page read the phone's tilt?"

const cvClamp = n => Math.max(-1, Math.min(1, n));
// The same picture at full size; each image host names it its own way.
const cvHiRes = url => url.replace('/low.webp', '/high.webp')
  .replace(/(images\.pokemontcg\.io\/.+)\.png$/, '$1_hires.png')
  .replace(/(images\.scrydex\.com\/.+)\/small$/, '$1/large');
// The card d places further along the page behind; none at either end.
const cvNear = d => {
  const i = cvList.findIndex(e => e.card.id === cvNow.card.id);
  return i < 0 ? undefined : cvList[i + d];
};

function openCard(setId, card) {
  const opening = !cvBig.open; // else ‹ › is turning to another card
  if (opening) {
    cvList = [...view.querySelectorAll('.card:not([hidden])')]
      .map(el => (current ? { setId: current.setId, card: current.byId.get(el.dataset.id) } : results.get(el.dataset.id)))
      .filter(Boolean); // while a new search is arriving, `results` no longer knows the tiles still on screen
  }
  cvNow = { setId, card, own: mineOf(setId, card.id).length > 0 };

  cvTilt.innerHTML = `${card.image ? `<img src="${esc(card.image)}" alt="${esc(card.name)}">` : ''}
    <div class="blank">${esc(card.name)}</div><i class="holo"></i><i class="glare"></i>`;
  const img = cvTilt.querySelector('img');
  if (img) {
    // The small picture is already loaded (the tile shows it); swap in the full-size one once it has arrived.
    const hi = new Image();
    hi.onload = () => {
      img.src = hi.src;
      img.hidden = false;
    };
    img.onerror = () => { img.hidden = true; }; // the name shows instead
    hi.src = cvHiRes(card.image);
  }
  for (const b of cvBig.querySelectorAll('.nav')) b.hidden = !cvNear(+b.dataset.d);
  if (!card.variants) {
    fetchDetails([card], () => {
      if (cvNow.card === card) cvNow.failed = !card.variants; // offline: say so, not "Loading…" for ever
      drawBig();
    });
  }

  if (opening) {
    cvBig.showModal();
    cvBig.scrollTop = 0; // the browser brings back where it was scrolled to when it closed
    cvRaf = requestAnimationFrame(cvFrame);
    if (!cvCalm) {
      addEventListener('deviceorientation', cvOnTilt);
      // iOS hands out the phone's tilt only when asked from inside a tap, which is where this runs.
      if (!cvMotion) window.DeviceOrientationEvent?.requestPermission?.().then(answer => { cvMotion = answer; }, () => {});
    }
  }
  drawBig();
}

// The details, and whether the card shines. Runs after every change to any card, so the picture
// and the stage are left alone: the tilt and the full-size picture carry on.
function drawBig() {
  if (!cvBig.open) return;
  const { setId, card } = cvNow;
  const mine = mineOf(setId, card.id);
  const own = mine.length > 0;
  cvBig.dataset.type = card.type;
  cvBig.classList.toggle('own', own);
  cvBig.classList.toggle('foil', mine.some(isFoil));
  if (own && !cvNow.own) { // my first copy: sparkles
    cvStage.classList.add('burst');
    setTimeout(() => cvStage.classList.remove('burst'), 900);
  }
  cvNow.own = own;

  let copies = 0, value = 0;
  const prints = variantsOf(setId, card).map(v => {
    const n = countOf(setId, card.id, v), label = esc(variantLabel(v));
    copies += n;
    value += (card.prices[v] || 0) * n;
    return `<div class="print${n ? ' on' : ''}">
      <b class="grow">${label}</b>
      ${card.prices[v] != null ? `<span>${money(card.prices[v])}</span>` : '<span class="meta" aria-label="No price">—</span>'}
      <span class="step">
        <button class="iconbtn" data-v="${esc(v)}" data-n="-1" aria-label="One ${label} fewer"${n ? '' : ' disabled'}>−</button>
        <b>${n}</b>
        <button class="iconbtn" data-v="${esc(v)}" data-n="1" aria-label="One ${label} more">+</button>
      </span>
    </div>`;
  });

  const info = cvBig.querySelector('.info');
  const set = setInfo(setId); // none for a set I own cards of that TCGdex has since dropped
  const focus = [...info.querySelectorAll('a, button')].indexOf(document.activeElement);
  info.innerHTML = `
    <h1><span class="num">#${esc(card.num)}</span> ${esc(card.name)}</h1>
    <div class="tags">
      ${set ? setLink(set) : ''}
      ${card.rarity ? `<span class="chip">${esc(card.rarity)}</span>` : ''}
      ${card.type ? `<span class="chip type">${esc(card.type)}</span>` : ''}
    </div>
    ${card.variants ? `${prints.join('')}
      <div class="total"><span>You own ${copies} ${copies === 1 ? 'copy' : 'copies'}</span><b>${money(value)}</b></div>`
      : `<p class="meta">${cvNow.failed ? 'Couldn’t load its printings. Check your connection.' : 'Loading…'}</p>`}
    ${own ? '' : `<button class="btn wish${wish[card.id] ? '' : ' ghost'}">${wish[card.id] ? '★ On your wishlist' : '☆ Add to wishlist'}</button>`}`;
  // The keyboard stays on the button it pressed; a − that has reached 0 hands over to its +.
  const again = info.querySelectorAll('a, button')[focus];
  (again?.disabled ? again.parentNode.lastElementChild : again)?.focus();
}

function cvStep(d) {
  const to = cvNear(d);
  if (to) openCard(to.setId, to.card);
}

cvBig.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (e.target.closest('a')) cvBig.close(); // a link to the very page behind doesn't navigate, so close here
  else if (!b) return;
  else if (b.dataset.d) cvStep(+b.dataset.d);
  else if (b.dataset.v) changeOwned(cvNow.setId, cvNow.card, b.dataset.v, +b.dataset.n);
  else if (b.classList.contains('wish')) toggleWish(cvNow.setId, cvNow.card);
});
// On the document: the ‹ › button that had the focus may just have been hidden.
document.addEventListener('keydown', e => {
  const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (d && cvBig.open) cvStep(d);
});

// ---------- Tilt ----------
// One loop eases the card towards wherever its driver points and hands the result to the CSS
// (--x, --y on the card: its rotation, and where the shine sits). Nothing here measures the page.
function cvFrame(t) {
  if (!cvBox && !cvZero) { // nothing is driving: a slow sway
    cvTx = cvCalm ? 0 : Math.sin(t / 1500) * .4;
    cvTy = cvCalm ? 0 : Math.cos(t / 2100) * .3;
  }
  cvX += (cvTx - cvX) * .12;
  cvY += (cvTy - cvY) * .12;
  cvTilt.style.setProperty('--x', cvX.toFixed(3));
  cvTilt.style.setProperty('--y', cvY.toFixed(3));
  cvRaf = requestAnimationFrame(cvFrame);
}

// The mouse over the stage, or a finger dragged over the card on a phone that doesn't report its own tilt.
cvStage.addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse' && cvZero) return;
  cvBox ||= cvStage.getBoundingClientRect(); // measured once per visit, not per move
  cvTx = cvClamp((e.clientX - cvBox.left) / cvBox.width * 2 - 1);
  cvTy = cvClamp((e.clientY - cvBox.top) / cvBox.height * 2 - 1);
});
cvStage.addEventListener('pointerleave', () => { cvBox = null; });

// The phone itself: how far it has turned (up to 20°) from how it was held when the view opened.
function cvOnTilt(e) {
  if (e.beta == null || cvBox) return; // a desktop sends one empty event; a pointer on the card wins
  // beta and gamma turn with the phone, not with the picture on screen: on its side they swap.
  const turned = ((screen.orientation?.angle ?? window.orientation ?? 0) + 360) % 360;
  const [side, up] = turned === 90 ? [e.beta, -e.gamma] : turned === 270 ? [-e.beta, e.gamma]
    : turned === 180 ? [-e.gamma, -e.beta] : [e.gamma, e.beta];
  cvZero ||= [up, side];
  cvBig.classList.add('gyro');
  cvTx = cvClamp((side - cvZero[1]) / 20);
  cvTy = cvClamp((up - cvZero[0]) / 20);
}
// Turned on its side (or back) while the view is open: however it is held then is the new rest.
screen.orientation?.addEventListener('change', () => { cvZero = null; });

cvBig.addEventListener('close', () => {
  cancelAnimationFrame(cvRaf);
  removeEventListener('deviceorientation', cvOnTilt);
  cvZero = cvBox = null;
});
