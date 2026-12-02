import { createGrid, key, normaliseLetter } from './grid.js';

const YEAR = 2026;
const STORE = `jouluristikko-${YEAR}`;
const ZOOMS = [100, 125, 150, 175, 200, 250, 300];

const $ = (id) => document.getElementById(id);
const els = {
  grid: $('grid'),
  puzzle: $('puzzle'),
  scroller: $('scroller'),
  hiddenWord: $('hidden-word'),
  progressText: $('progress-text'),
  progressBar: $('progress-bar'),
  submit: $('submit-button'),
  dialog: $('dialog'),
  toast: $('toast'),
  zoomLevel: $('zoom-level'),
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
  zoom: ZOOMS.includes(saved.zoom) ? saved.zoom : 100,
  active: null, // {x, y}
  direction: 'across',
};
const persist = () =>
  storage.write({ answers: state.answers, submitted: state.submitted, zoom: state.zoom });

let layout;
let event;
let grid;
const inputs = new Map(); // "x,y" -> input

// ---------------------------------------------------------------- setup

async function load() {
  const [layoutRes, eventRes] = await Promise.all([
    fetch(`data/puzzle${YEAR}.json`),
    fetch(`data/event${YEAR}.json`),
  ]);
  if (!layoutRes.ok || !eventRes.ok) throw new Error('load failed');
  layout = await layoutRes.json();
  event = await eventRes.json();
  grid = createGrid(layout);
}

function render() {
  const g = layout.grid;
  Object.assign(els.grid.style, {
    left: `${g.left * 100}%`,
    top: `${g.top * 100}%`,
    width: `${g.width * 100}%`,
    height: `${g.height * 100}%`,
  });
  els.puzzle.style.aspectRatio = `${layout.image.width} / ${layout.image.height}`;
  els.puzzle.style.setProperty('--cols', layout.cols);

  const solutionKeys = new Set(layout.solutionCells.map((c) => key(c.x, c.y)));
  const fragment = document.createDocumentFragment();
  for (const { x, y } of layout.cells) {
    const k = key(x, y);
    const input = document.createElement('input');
    input.className = 'cell';
    if (solutionKeys.has(k)) input.classList.add('solution');
    input.type = 'text';
    input.maxLength = 2; // room for the replacement character on mobile keyboards
    input.autocomplete = 'off';
    input.autocapitalize = 'characters';
    input.spellcheck = false;
    input.setAttribute('autocorrect', 'off');
    input.setAttribute('aria-label', `Ruutu, rivi ${y + 1}, sarake ${x + 1}`);
    input.dataset.x = x;
    input.dataset.y = y;
    input.style.left = `${(x / layout.cols) * 100}%`;
    input.style.top = `${(y / layout.rows) * 100}%`;
    input.style.width = `${100 / layout.cols}%`;
    input.style.height = `${100 / layout.rows}%`;
    input.value = state.answers[k] ?? '';
    inputs.set(k, input);
    fragment.appendChild(input);
  }
  els.grid.appendChild(fragment);

  // Letters at ~55 % of a square, whatever the zoom or screen width.
  new ResizeObserver(([entry]) => {
    const square = entry.contentRect.width / layout.cols;
    els.grid.style.setProperty('--cell-font', (square * 0.55).toFixed(1));
  }).observe(els.grid);

  els.hiddenWord.replaceChildren(
    ...layout.solutionCells.map((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'slot';
      b.dataset.n = i + 1;
      b.setAttribute('aria-label', `Ratkaisusanan ${i + 1}. kirjain`);
      b.addEventListener('click', () => select(c.x, c.y, null, true));
      return b;
    }),
  );

  $('prize').textContent = event.prize ?? '';
  const closes = new Date(event.closesAt);
  $('closing').textContent = isClosed()
    ? 'Arvonta on päättynyt – ristikkoa voi silti ratkaista.'
    : `Vastausaikaa on ${closes.toLocaleDateString('fi-FI', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'Europe/Helsinki' })} asti.`;

  applyZoom(state.zoom, false);
  refreshStatus();
}

const isClosed = () => Date.now() > Date.parse(event.closesAt);

// ---------------------------------------------------------------- selection

function select(x, y, direction = null, focus = true) {
  const dir = grid.directionFor(x, y, direction ?? state.direction);
  state.active = { x, y };
  state.direction = dir;
  highlight();
  const input = inputs.get(key(x, y));
  if (focus && input && document.activeElement !== input) input.focus({ preventScroll: false });
}

function highlight() {
  for (const el of els.grid.querySelectorAll('.in-word, .active')) el.classList.remove('in-word', 'active');
  if (!state.active) return;
  const { x, y } = state.active;
  const word = grid.wordAt(x, y, state.direction);
  if (word) for (const c of grid.wordCells(word)) inputs.get(key(c.x, c.y))?.classList.add('in-word');
  inputs.get(key(x, y))?.classList.add('active');
}

function setLetter(x, y, letter) {
  const k = key(x, y);
  const input = inputs.get(k);
  if (!input) return;
  input.value = letter;
  if (letter) state.answers[k] = letter;
  else delete state.answers[k];
  persist();
  refreshStatus();
}

function advance(delta) {
  if (!state.active) return;
  const next = grid.step(state.active.x, state.active.y, state.direction, delta);
  if (next) select(next.x, next.y, state.direction);
}

// ---------------------------------------------------------------- input

function cellOf(target) {
  if (!(target instanceof HTMLInputElement) || !target.classList.contains('cell')) return null;
  return { x: Number(target.dataset.x), y: Number(target.dataset.y) };
}

els.grid.addEventListener('pointerdown', (e) => {
  const c = cellOf(e.target);
  if (!c) return;
  const same = state.active && state.active.x === c.x && state.active.y === c.y;
  if (same) {
    const other = state.direction === 'across' ? 'down' : 'across';
    if (grid.wordAt(c.x, c.y, other)) {
      state.direction = other;
      highlight();
    }
  } else {
    select(c.x, c.y, null, false);
  }
});

els.grid.addEventListener('focusin', (e) => {
  const c = cellOf(e.target);
  if (c && !(state.active && state.active.x === c.x && state.active.y === c.y)) select(c.x, c.y, null, false);
});

// Typed or pasted text: each letter goes into the next square of the word.
// (Keyboards that compose text can't be intercepted here; the input handler
// below catches those.)
els.grid.addEventListener('beforeinput', (e) => {
  const c = cellOf(e.target);
  if (!c || !e.data || !['insertText', 'insertReplacementText', 'insertFromPaste'].includes(e.inputType)) return;
  e.preventDefault();
  const letters = [...e.data.toUpperCase()].filter((ch) => /[A-ZÅÄÖ]/.test(ch));
  let at = c;
  for (const letter of letters) {
    if (!at) break; // the word ended
    setLetter(at.x, at.y, letter);
    const next = grid.step(at.x, at.y, state.direction, 1);
    if (next) select(next.x, next.y, state.direction);
    at = next;
  }
});

els.grid.addEventListener('input', (e) => {
  const c = cellOf(e.target);
  if (!c) return;
  const letter = normaliseLetter(e.target.value);
  setLetter(c.x, c.y, letter);
  if (letter) advance(1);
});

els.grid.addEventListener('keydown', (e) => {
  const c = cellOf(e.target);
  if (!c || e.ctrlKey || e.metaKey || e.altKey) return;
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (arrows[e.key]) {
    e.preventDefault();
    const [dx, dy] = arrows[e.key];
    const dir = dx ? 'across' : 'down';
    if (state.direction !== dir && grid.wordAt(c.x, c.y, dir)) {
      state.direction = dir;
      highlight();
      return;
    }
    const next = grid.arrow(c.x, c.y, dx, dy);
    if (next) select(next.x, next.y, dir);
  } else if (e.key === 'Backspace') {
    e.preventDefault();
    if (e.target.value) setLetter(c.x, c.y, '');
    else {
      const prev = grid.step(c.x, c.y, state.direction, -1);
      if (prev) {
        setLetter(prev.x, prev.y, '');
        select(prev.x, prev.y, state.direction);
      }
    }
  } else if (e.key === 'Delete') {
    e.preventDefault();
    setLetter(c.x, c.y, '');
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    const other = state.direction === 'across' ? 'down' : 'across';
    if (grid.wordAt(c.x, c.y, other)) {
      state.direction = other;
      highlight();
    }
  } else if (e.key.length === 1 && normaliseLetter(e.key)) {
    // Typing over a filled square replaces it and moves on (desktop keyboards).
    e.preventDefault();
    setLetter(c.x, c.y, normaliseLetter(e.key));
    advance(1);
  }
});

// ---------------------------------------------------------------- status

function refreshStatus() {
  const filled = layout.cells.filter((c) => state.answers[key(c.x, c.y)]).length;
  els.progressText.textContent = `${filled} / ${layout.cells.length} ruutua`;
  els.progressBar.style.width = `${(filled / layout.cells.length) * 100}%`;
  els.hiddenWord.querySelectorAll('.slot').forEach((slot, i) => {
    const c = layout.solutionCells[i];
    slot.textContent = state.answers[key(c.x, c.y)] ?? '';
  });
  const closed = isClosed();
  els.submit.disabled = closed;
  els.submit.textContent = state.submitted ? 'Osallistuttu ✓' : closed ? 'Arvonta päättynyt' : 'Lähetä vastaus';
}

// ---------------------------------------------------------------- zoom

function applyZoom(level, keepCentre = true) {
  const before = els.scroller.scrollWidth;
  const centre = els.scroller.scrollLeft + els.scroller.clientWidth / 2;
  state.zoom = level;
  els.puzzle.style.width = `${level}%`;
  els.zoomLevel.textContent = `${level} %`;
  $('zoom-out-button').disabled = level === ZOOMS[0];
  $('zoom-in-button').disabled = level === ZOOMS.at(-1);
  if (keepCentre) {
    const ratio = els.scroller.scrollWidth / before;
    els.scroller.scrollLeft = centre * ratio - els.scroller.clientWidth / 2;
  }
  persist();
}

$('zoom-in-button').addEventListener('click', () => {
  const i = ZOOMS.indexOf(state.zoom);
  if (i < ZOOMS.length - 1) applyZoom(ZOOMS[i + 1]);
});
$('zoom-out-button').addEventListener('click', () => {
  const i = ZOOMS.indexOf(state.zoom);
  if (i > 0) applyZoom(ZOOMS[i - 1]);
});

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
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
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
        ${r.canSubmit && !state.submitted && !isClosed() ? '<button type="button" class="accent" id="go-submit">Lähetä vastaus</button>' : ''}
        <button type="button" data-close>Jatka ratkaisua</button>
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
    openDialog('<h2>Kiitos!</h2><p>Olet jo osallistunut arvontaan tällä selaimella.</p><div class="actions"><button type="button" data-close>Sulje</button></div>');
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
        <div class="actions"><button type="button" data-close>Jatka ratkaisua</button></div>`);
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
        <button type="submit" class="accent">Lähetä</button>
        <button type="button" data-close>Peruuta</button>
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
          <div class="actions"><button type="button" class="primary" id="share-after">Jaa ristikko</button><button type="button" data-close>Sulje</button></div>`);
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
      <li>Valitse ruutu ja kirjoita. Kursori siirtyy sanan seuraavaan ruutuun.</li>
      <li>Vaihda suuntaa (vaaka/pysty) napauttamalla samaa ruutua uudelleen tai Enter-näppäimellä.</li>
      <li>Nuolinäppäimet liikkuvat ruudukossa, askelpalautin pyyhkii.</li>
      <li>Punaisilla numeroilla merkityt ruudut muodostavat ratkaisusanan. Näet sen ruudukon yläpuolella.</li>
      <li>Puhelimella ruudukkoa kannattaa suurentaa +-painikkeella.</li>
      <li>Ratkaisusi tallentuu tähän selaimeen, joten voit jatkaa myöhemmin.</li>
      <li>Kun ratkaisusana on oikein ja ristikosta on vähintään ${event.minPercent} % oikein, voit lähettää vastauksen arvontaan. Yksi osallistuminen sähköpostiosoitetta kohden.</li>
    </ul>
    <div class="actions"><button type="button" data-close>Selvä</button></div>`),
);

$('clear-button').addEventListener('click', () => {
  openDialog(`
    <h2>Tyhjennetäänkö ristikko?</h2>
    <p>Kaikki kirjoittamasi kirjaimet poistetaan.</p>
    <div class="actions"><button type="button" class="danger" id="confirm-clear">Tyhjennä</button><button type="button" data-close>Peruuta</button></div>`);
  $('confirm-clear').addEventListener('click', () => {
    state.answers = {};
    for (const input of inputs.values()) input.value = '';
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
  const count = window.innerWidth < 640 ? 18 : 36;
  for (let i = 0; i < count; i++) {
    const f = document.createElement('span');
    f.textContent = '❄';
    f.style.left = `${Math.random() * 100}%`;
    f.style.fontSize = `${8 + Math.random() * 12}px`;
    f.style.opacity = `${0.35 + Math.random() * 0.5}`;
    f.style.animationDuration = `${9 + Math.random() * 12}s, ${3 + Math.random() * 3}s`;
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
