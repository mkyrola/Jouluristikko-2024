import { createGrid, key, normaliseLetter } from './grid.js';

const YEAR = 2026;
const STORE = `jouluristikko-${YEAR}`;
// The entry input always holds this one character, so Backspace on a phone
// keyboard has something to delete and fires an event we can act on.
const FILLER = '​';

const $ = (id) => document.getElementById(id);
const els = {
  grid: $('grid'),
  entry: $('entry'),
  hiddenWord: $('hidden-word'),
  progressText: $('progress-text'),
  progressBar: $('progress-bar'),
  submit: $('submit-button'),
  dialog: $('dialog'),
  toast: $('toast'),
};

const storage = {
  read() {
    try {
      return JSON.parse(localStorage.getItem(STORE)) ?? {};
    } catch {
      return {};
    }
  },
  write(value) {
    try {
      localStorage.setItem(STORE, JSON.stringify(value));
    } catch {
      /* private mode: progress just isn't kept */
    }
  },
};

const saved = storage.read();
const state = {
  answers: saved.answers ?? {},
  submitted: saved.submitted === true,
  active: null, // {x, y}
  direction: 'across',
};
const persist = () => storage.write({ answers: state.answers, submitted: state.submitted });

let layout;
let event;
let grid;
const cells = new Map(); // "x,y" -> square element

// ---------------------------------------------------------------- setup

async function load() {
  const [layoutRes, eventRes] = await Promise.all([fetch(`data/puzzle${YEAR}.json`), fetch(`data/event${YEAR}.json`)]);
  if (!layoutRes.ok || !eventRes.ok) throw new Error('load failed');
  layout = await layoutRes.json();
  event = await eventRes.json();
  grid = createGrid(layout);
}

const pct = (n, of) => `${(n / of) * 100}%`;

function render() {
  const g = layout.grid;
  const puzzle = $('puzzle');
  puzzle.style.aspectRatio = `${layout.image.width} / ${layout.image.height}`;
  Object.assign(els.grid.style, { left: pct(g.left, 1), top: pct(g.top, 1), width: pct(g.width, 1), height: pct(g.height, 1) });
  Object.assign(els.entry.style, { width: pct(g.width / layout.cols, 1), height: pct(g.height / layout.rows, 1) });

  const fragment = document.createDocumentFragment();
  for (const { x, y } of layout.cells) {
    const cell = document.createElement('div');
    cell.className = 'cell';
    cell.setAttribute('role', 'gridcell');
    cell.dataset.x = x;
    cell.dataset.y = y;
    Object.assign(cell.style, {
      left: pct(x, layout.cols),
      top: pct(y, layout.rows),
      width: pct(1, layout.cols),
      height: pct(1, layout.rows),
    });
    cell.textContent = state.answers[key(x, y)] ?? '';
    cells.set(key(x, y), cell);
    fragment.appendChild(cell);
  }
  els.grid.appendChild(fragment);

  // Letters at ~58 % of a square at any width (or pinch zoom: it scales with the page).
  new ResizeObserver(([entry]) => {
    puzzle.style.setProperty('--square', `${entry.contentRect.width / layout.cols}px`);
  }).observe(els.grid);

  els.hiddenWord.replaceChildren(
    ...layout.solutionCells.map((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'slot';
      b.dataset.n = i + 1;
      b.setAttribute('aria-label', `Ratkaisusanan ${i + 1}. kirjain`);
      b.addEventListener('click', () => select(c.x, c.y, null, { scroll: true }));
      return b;
    }),
  );

  $('prize').textContent = event.prize ?? '';
  const closes = new Date(event.closesAt);
  $('closing').textContent = isClosed()
    ? 'Arvonta on päättynyt – ristikkoa voi silti ratkaista.'
    : `Vastausaikaa ${closes.toLocaleDateString('fi-FI', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'Europe/Helsinki' })} asti`;

  els.entry.value = FILLER;
  refreshStatus();
}

const isClosed = () => Date.now() > Date.parse(event.closesAt);

// ---------------------------------------------------------------- selection

function select(x, y, direction = null, { focus = true, scroll = false } = {}) {
  state.active = { x, y };
  state.direction = grid.directionFor(x, y, direction ?? state.direction);
  highlight();
  // Park the input on the square: the browser keeps it (and so the square) in view.
  els.entry.style.left = pct(layout.grid.left + (x / layout.cols) * layout.grid.width, 1);
  els.entry.style.top = pct(layout.grid.top + (y / layout.rows) * layout.grid.height, 1);
  const word = grid.wordAt(x, y, state.direction);
  els.entry.setAttribute(
    'aria-label',
    `Rivi ${y + 1}, sarake ${x + 1}, ${state.direction === 'across' ? 'vaakasuora' : 'pystysuora'} sana${word ? `, ${word.length} kirjainta` : ''}`,
  );
  if (focus && document.activeElement !== els.entry) els.entry.focus({ preventScroll: !scroll });
  if (scroll) cells.get(key(x, y))?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function highlight() {
  for (const el of els.grid.querySelectorAll('.in-word, .active')) el.classList.remove('in-word', 'active');
  if (!state.active) return;
  const { x, y } = state.active;
  const word = grid.wordAt(x, y, state.direction);
  if (word) for (const c of grid.wordCells(word)) cells.get(key(c.x, c.y))?.classList.add('in-word');
  cells.get(key(x, y))?.classList.add('active');
}

function toggleDirection() {
  if (!state.active) return;
  const other = state.direction === 'across' ? 'down' : 'across';
  if (grid.wordAt(state.active.x, state.active.y, other)) {
    state.direction = other;
    highlight();
  }
}

function setLetter(x, y, letter) {
  const k = key(x, y);
  const cell = cells.get(k);
  if (!cell) return;
  cell.textContent = letter;
  if (letter) state.answers[k] = letter;
  else delete state.answers[k];
  persist();
  refreshStatus();
}

function typeLetters(text) {
  if (!state.active) return;
  let at = state.active;
  for (const ch of text) {
    const letter = normaliseLetter(ch);
    if (!letter || !at) continue;
    setLetter(at.x, at.y, letter);
    const next = grid.step(at.x, at.y, state.direction, 1);
    if (next) select(next.x, next.y, state.direction);
    at = next;
  }
}

function backspace() {
  if (!state.active) return;
  const { x, y } = state.active;
  if (state.answers[key(x, y)]) {
    setLetter(x, y, '');
    return;
  }
  const prev = grid.step(x, y, state.direction, -1);
  if (prev) {
    setLetter(prev.x, prev.y, '');
    select(prev.x, prev.y, state.direction);
  }
}

// ---------------------------------------------------------------- input

function cellOf(target) {
  const cell = target.closest?.('.cell');
  return cell ? { x: Number(cell.dataset.x), y: Number(cell.dataset.y) } : null;
}

els.grid.addEventListener('click', (e) => {
  const c = cellOf(e.target);
  if (!c) return;
  if (state.active && state.active.x === c.x && state.active.y === c.y) toggleDirection();
  else select(c.x, c.y);
  els.entry.focus({ preventScroll: true });
});

els.entry.addEventListener('keydown', (e) => {
  if (!state.active || e.ctrlKey || e.metaKey || e.altKey) return;
  const { x, y } = state.active;
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (arrows[e.key]) {
    e.preventDefault();
    const [dx, dy] = arrows[e.key];
    const dir = dx ? 'across' : 'down';
    if (state.direction !== dir && grid.wordAt(x, y, dir)) {
      state.direction = dir;
      highlight();
      return;
    }
    const next = grid.arrow(x, y, dx, dy);
    if (next) select(next.x, next.y, dir);
  } else if (e.key === 'Backspace') {
    e.preventDefault();
    backspace();
  } else if (e.key === 'Delete') {
    e.preventDefault();
    setLetter(x, y, '');
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    toggleDirection();
  } else if (e.key === 'Tab') {
    // Tab / Shift+Tab: next / previous word
    e.preventDefault();
    const words = grid.words;
    const current = grid.wordAt(x, y, state.direction);
    const i = Math.max(0, words.indexOf(current));
    const w = words[(i + (e.shiftKey ? -1 : 1) + words.length) % words.length];
    select(w.startX, w.startY, w.direction, { scroll: true });
  } else if (e.key.length === 1 && normaliseLetter(e.key)) {
    e.preventDefault();
    typeLetters(e.key);
  }
});

// Phone keyboards (and paste) arrive here rather than as key presses.
els.entry.addEventListener('beforeinput', (e) => {
  if (e.inputType === 'deleteContentBackward') {
    e.preventDefault();
    backspace();
  } else if (e.data && ['insertText', 'insertReplacementText', 'insertFromPaste'].includes(e.inputType)) {
    e.preventDefault();
    typeLetters(e.data);
  }
});

// Keyboards that compose text can't be intercepted: take what landed in the field.
els.entry.addEventListener('input', () => {
  const typed = els.entry.value.replaceAll(FILLER, '');
  if (els.entry.value.length < 1) backspace();
  else if (typed) typeLetters(typed);
  els.entry.value = FILLER;
});

els.entry.addEventListener('focus', () => $('puzzle').classList.add('focused'));
els.entry.addEventListener('blur', () => $('puzzle').classList.remove('focused'));

// ---------------------------------------------------------------- status

function refreshStatus() {
  const filled = layout.cells.filter((c) => state.answers[key(c.x, c.y)]).length;
  els.progressText.textContent = `${filled} / ${layout.cells.length} ruutua täytetty`;
  els.progressBar.style.width = pct(filled, layout.cells.length);
  els.hiddenWord.querySelectorAll('.slot').forEach((slot, i) => {
    const c = layout.solutionCells[i];
    slot.textContent = state.answers[key(c.x, c.y)] ?? '';
  });
  const closed = isClosed();
  els.submit.disabled = closed;
  els.submit.textContent = state.submitted ? 'Osallistuttu ✓' : closed ? 'Arvonta päättynyt' : 'Lähetä vastaus';
}

// ---------------------------------------------------------------- dialogs

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function openDialog(html) {
  els.dialog.innerHTML = `<div class="dialog-body">${html}</div>`;
  els.dialog.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => els.dialog.close()));
  if (!els.dialog.open) els.dialog.showModal();
  return els.dialog;
}
els.dialog.addEventListener('click', (e) => {
  if (e.target === els.dialog) els.dialog.close();
});

function toast(text) {
  els.toast.textContent = text;
  els.toast.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => els.toast.classList.remove('show'), 3200);
}

async function post(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

async function check() {
  const res = await post('/api/check', { answers: state.answers });
  if (!res.ok) throw new Error(res.data.error || 'Tarkistus ei onnistunut.');
  return res.data;
}

$('check-button').addEventListener('click', async (e) => {
  const button = e.currentTarget;
  button.disabled = true;
  try {
    const r = await check();
    const word = r.hiddenWordCorrect ? '<strong class="ok">Ratkaisusana on oikein!</strong>' : 'Ratkaisusana ei ole vielä oikein.';
    const next = state.submitted
      ? '<p>Olet jo osallistunut arvontaan. Kiitos!</p>'
      : r.canSubmit && !isClosed()
        ? '<p>Voit nyt lähettää vastauksesi arvontaan.</p>'
        : `<p>Arvontaan pääsee, kun ratkaisusana on oikein ja ristikosta on vähintään ${r.minPercent} % oikein.</p>`;
    openDialog(`
      <h2>Tarkistus</h2>
      <p class="big">${r.percent} % oikein</p>
      <p>${word}</p>
      ${next}
      <div class="actions">
        ${r.canSubmit && !state.submitted && !isClosed() ? '<button type="button" class="btn accent" id="go-submit">Lähetä vastaus</button>' : ''}
        <button type="button" class="btn" data-close>Jatka ratkaisua</button>
      </div>`);
    $('go-submit')?.addEventListener('click', showEntryForm);
  } catch (err) {
    toast(err.message);
  } finally {
    button.disabled = false;
  }
});

els.submit.addEventListener('click', async () => {
  if (state.submitted) {
    openDialog('<h2>Kiitos!</h2><p>Olet jo osallistunut arvontaan tällä selaimella.</p><div class="actions"><button type="button" class="btn" data-close>Sulje</button></div>');
    return;
  }
  els.submit.disabled = true;
  try {
    const r = await check();
    if (!r.canSubmit) {
      openDialog(`
        <h2>Vielä vähän</h2>
        <p>${r.hiddenWordCorrect ? 'Ratkaisusana on oikein' : 'Ratkaisusana ei ole vielä oikein'}, ja ristikosta on ${r.percent} % oikein.</p>
        <p>Arvontaan pääsee, kun ratkaisusana on oikein ja ristikosta on vähintään ${r.minPercent} % oikein.</p>
        <div class="actions"><button type="button" class="btn" data-close>Jatka ratkaisua</button></div>`);
      return;
    }
    showEntryForm();
  } catch (err) {
    toast(err.message);
  } finally {
    refreshStatus();
  }
});

function showEntryForm() {
  const dialog = openDialog(`
    <h2>Osallistu arvontaan</h2>
    <p>${escapeHtml(event.prize ?? '')}</p>
    <form id="entry-form" novalidate>
      <label>Nimi *<input name="name" autocomplete="name" required maxlength="120" /></label>
      <label>Sähköposti *<input name="email" type="email" autocomplete="email" required maxlength="200" /></label>
      <label>Puhelin *<input name="phone" type="tel" autocomplete="tel" required maxlength="40" /></label>
      <label>Apteekki / organisaatio<input name="organization" autocomplete="organization" maxlength="160" /></label>
      <label class="hp" aria-hidden="true">Verkkosivu<input name="website" tabindex="-1" autocomplete="off" /></label>
      <label class="consent"><input type="checkbox" name="consent" required />
        <span>Tietojani saa käyttää arvonnan toteuttamiseen ja voittajalle ilmoittamiseen
        (<a href="${escapeHtml(event.privacyUrl)}" target="_blank" rel="noopener">tietosuojaseloste</a>).</span></label>
      <p class="form-error" id="form-error" role="alert"></p>
      <div class="actions">
        <button type="submit" class="btn accent">Lähetä</button>
        <button type="button" class="btn" data-close>Peruuta</button>
      </div>
    </form>`);
  const form = dialog.querySelector('#entry-form');
  form.querySelector('input[name=name]').focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const error = form.querySelector('#form-error');
    const button = form.querySelector('button[type=submit]');
    error.textContent = '';
    button.disabled = true;
    button.textContent = 'Lähetetään…';
    try {
      const res = await post('/api/submit', {
        answers: state.answers,
        name: f.get('name'),
        email: f.get('email'),
        phone: f.get('phone'),
        organization: f.get('organization'),
        website: f.get('website'),
        consent: f.get('consent') === 'on',
      });
      if (res.ok || res.status === 409) {
        state.submitted = true;
        persist();
        refreshStatus();
        openDialog(`
          <h2>${res.ok ? 'Kiitos, olet mukana arvonnassa!' : 'Olet jo mukana'}</h2>
          <p>${res.ok ? 'Vastauksesi on vastaanotettu.' : escapeHtml(res.data.error)} Hyvää joulua!</p>
          <p>Tunnetko kollegan, joka pitää ristikoista? Jaa ristikko hänellekin.</p>
          <div class="actions"><button type="button" class="btn primary" id="share-after">Jaa ristikko</button><button type="button" class="btn" data-close>Sulje</button></div>`);
        $('share-after').addEventListener('click', share);
        return;
      }
      error.textContent = res.data.error || 'Lähetys epäonnistui. Yritä uudelleen.';
    } catch {
      error.textContent = 'Yhteys katkesi. Yritä uudelleen.';
    }
    button.disabled = false;
    button.textContent = 'Lähetä';
  });
}

$('instructions-button').addEventListener('click', () =>
  openDialog(`
    <h2>Ohjeet</h2>
    <ul>
      <li>Napauta ruutua ja kirjoita. Kursori siirtyy sanan seuraavaan ruutuun.</li>
      <li>Vaihda suuntaa (vaaka/pysty) napauttamalla samaa ruutua uudelleen tai Enter-näppäimellä.</li>
      <li>Nuolinäppäimet liikkuvat ruudukossa, Tab siirtää seuraavaan sanaan ja askelpalautin pyyhkii.</li>
      <li>Punaisilla numeroilla merkityt ruudut muodostavat ratkaisusanan. Näet sen sivun yläosassa.</li>
      <li>Puhelimella voit suurentaa ristikkoa kahdella sormella.</li>
      <li>Ratkaisusi tallentuu tähän selaimeen, joten voit jatkaa myöhemmin.</li>
      <li>Kun ratkaisusana on oikein ja ristikosta on vähintään ${event.minPercent} % oikein, voit lähettää vastauksen arvontaan. Yksi osallistuminen sähköpostiosoitetta kohden.</li>
    </ul>
    <div class="actions"><button type="button" class="btn primary" data-close>Selvä</button></div>`),
);

$('clear-button').addEventListener('click', () => {
  openDialog(`
    <h2>Tyhjennetäänkö ristikko?</h2>
    <p>Kaikki kirjoittamasi kirjaimet poistetaan.</p>
    <div class="actions"><button type="button" class="btn danger" id="confirm-clear">Tyhjennä</button><button type="button" class="btn" data-close>Peruuta</button></div>`);
  $('confirm-clear').addEventListener('click', () => {
    state.answers = {};
    for (const cell of cells.values()) cell.textContent = '';
    persist();
    refreshStatus();
    els.dialog.close();
  });
});

async function share() {
  const data = {
    title: 'Seemoto Jouluristikko 2026',
    text: 'Ratkaise Seemoton jouluristikko ja osallistu arvontaan!',
    url: 'https://joulu2026.seemoto.com/',
  };
  try {
    if (navigator.share) {
      await navigator.share(data);
      return;
    }
    await navigator.clipboard.writeText(data.url);
    toast('Linkki kopioitu leikepöydälle.');
  } catch (err) {
    if (err?.name !== 'AbortError') toast(data.url);
  }
}
$('share-button').addEventListener('click', share);

// ---------------------------------------------------------------- snow

function snow() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = document.querySelector('.snow');
  const count = window.innerWidth < 640 ? 16 : 30;
  for (let i = 0; i < count; i++) {
    const f = document.createElement('span');
    f.textContent = '❄';
    f.style.left = `${Math.random() * 100}%`;
    f.style.fontSize = `${8 + Math.random() * 12}px`;
    f.style.opacity = `${0.35 + Math.random() * 0.45}`;
    f.style.animationDuration = `${10 + Math.random() * 12}s, ${3 + Math.random() * 3}s`;
    f.style.animationDelay = `${-Math.random() * 20}s, ${-Math.random() * 3}s`;
    box.appendChild(f);
  }
}

// ---------------------------------------------------------------- start

load()
  .then(() => {
    render();
    snow();
  })
  .catch(() => {
    $('load-error').hidden = false;
  });
