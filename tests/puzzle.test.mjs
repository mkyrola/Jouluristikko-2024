import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSolution, score, cleanAnswers } from '../netlify/lib/puzzle.mjs';
import { escapeHtml } from '../netlify/lib/zoho-desk.mjs';
import { validateEntry } from '../netlify/functions/submit.mjs';
import { createGrid, normaliseLetter } from '../site/js/grid.js';

const layout = JSON.parse(readFileSync(new URL('../site/data/puzzle2026.json', import.meta.url)));

// A made-up solution with the real layout's shape: every square is "A" except
// the hidden-word squares, which spell JOULUPUKKI. The real answers are not in
// this repository.
const HIDDEN = 'JOULUPUKKI';
function fakeSolution() {
  const rows = Array.from({ length: layout.rows }, () => Array(layout.cols).fill('.'));
  for (const c of layout.cells) rows[c.y][c.x] = 'A';
  layout.solutionCells.forEach((c, i) => (rows[c.y][c.x] = HIDDEN[i]));
  return rows.map((r) => r.join('')).join('/');
}
const solution = parseSolution(fakeSolution(), layout);
const full = Object.fromEntries(solution);

test('layout has no letters in it', () => {
  const text = readFileSync(new URL('../site/data/puzzle2026.json', import.meta.url), 'utf8');
  assert.ok(!/"letter"|"answer"/.test(text));
  assert.equal(layout.solutionCells.length, HIDDEN.length);
});

test('solution must match the layout', () => {
  assert.throws(() => parseSolution('', layout));
  assert.throws(() => parseSolution('AB/CD', layout));
  const shifted = fakeSolution().replace('.', 'A');
  assert.throws(() => parseSolution(shifted, layout), /squares do not match/);
});

test('a full correct grid scores 100 % with the hidden word', () => {
  const r = score(full, solution, layout);
  assert.equal(r.percent, 100);
  assert.equal(r.hiddenWordCorrect, true);
  assert.equal(r.hiddenWord, HIDDEN);
});

test('only the hidden word is about 4 % and still counts as the word', () => {
  const answers = Object.fromEntries(layout.solutionCells.map((c, i) => [`${c.x},${c.y}`, HIDDEN[i]]));
  const r = score(answers, solution, layout);
  assert.equal(r.hiddenWordCorrect, true);
  assert.ok(r.percent < 50);
});

test('percent is floored so 49.x % never passes 50', () => {
  const keys = [...solution.keys()];
  const answers = {};
  const need = Math.ceil(keys.length / 2) - 1; // just under half
  keys.slice(0, need).forEach((k) => (answers[k] = solution.get(k)));
  assert.ok(score(answers, solution, layout).percent < 50);
});

test('junk answers are ignored', () => {
  const cleaned = cleanAnswers({ '7,0': 'a', '0,0': 'B', '8,0': '1', '9,0': 'ÄÄ', '__proto__': 'X' }, solution);
  assert.deepEqual(cleaned, { '7,0': 'A' });
  assert.equal(score(null, solution, layout).correct, 0);
});

test('entry validation', () => {
  const ok = { name: 'Testi', email: 'Testi@Apteekki.fi ', phone: '+358 40 123 4567', consent: true };
  assert.equal(validateEntry(ok).entry.email, 'testi@apteekki.fi');
  assert.ok(validateEntry({ ...ok, consent: false }).error);
  assert.ok(validateEntry({ ...ok, email: 'nope' }).error);
  assert.ok(validateEntry({ ...ok, phone: 'abc' }).error);
  assert.ok(validateEntry({ ...ok, name: '  ' }).error);
});

test('ticket text is escaped', () => {
  assert.equal(escapeHtml('<img src=x onerror=alert(1)>&"'), '&lt;img src=x onerror=alert(1)&gt;&amp;&quot;');
});

test('grid navigation stays inside words', () => {
  const g = createGrid(layout);
  // Row 0: a nine-letter word runs across x=7..15
  assert.equal(g.wordAt(7, 0, 'across').length, 9);
  assert.deepEqual(g.step(7, 0, 'across', 1), { x: 8, y: 0 });
  assert.equal(g.step(15, 0, 'across', 1), null);
  assert.equal(g.step(7, 0, 'across', -1), null);
  // (5,5) is a clue square between two words: arrows jump over it
  assert.equal(g.has(5, 5), false);
  assert.deepEqual(g.arrow(4, 5, 1, 0), { x: 6, y: 5 });
  // A square with only a down word switches direction
  assert.equal(g.directionFor(7, 4, 'across'), 'down');
});

test('letters are normalised', () => {
  assert.equal(normaliseLetter('ä'), 'Ä');
  assert.equal(normaliseLetter('ab'), 'B');
  assert.equal(normaliseLetter('1'), '');
  assert.equal(normaliseLetter(undefined), '');
});
