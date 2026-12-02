// Scoring for the crossword. The answers live only on the server: the page gets
// the layout (which squares take a letter), never the letters.
//
// PUZZLE_SOLUTION is the grid row by row, rows separated by "/", "." for a
// square without a letter (scripts/build-puzzle.py writes it).

export const LETTER = /^[A-ZÅÄÖ]$/;

export function parseSolution(encoded, layout) {
  if (!encoded) throw new Error('PUZZLE_SOLUTION is not set');
  const rows = encoded.trim().split('/');
  if (rows.length !== layout.rows || rows.some((r) => [...r].length !== layout.cols)) {
    throw new Error('PUZZLE_SOLUTION does not match the layout size');
  }
  const letters = new Map();
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      if (ch !== '.') letters.set(`${x},${y}`, ch.toUpperCase());
    });
  });
  const expected = new Set(layout.cells.map((c) => `${c.x},${c.y}`));
  if (letters.size !== expected.size || [...letters.keys()].some((k) => !expected.has(k))) {
    throw new Error('PUZZLE_SOLUTION squares do not match the layout');
  }
  return letters;
}

// Keep only well-formed answers for squares that exist.
export function cleanAnswers(raw, solution) {
  const answers = {};
  if (!raw || typeof raw !== 'object') return answers;
  for (const [key, value] of Object.entries(raw)) {
    if (!solution.has(key) || typeof value !== 'string') continue;
    const letter = value.trim().toUpperCase();
    if (LETTER.test(letter)) answers[key] = letter;
  }
  return answers;
}

export function score(rawAnswers, solution, layout) {
  const answers = cleanAnswers(rawAnswers, solution);
  let correct = 0;
  for (const [key, letter] of solution) {
    if (answers[key] === letter) correct += 1;
  }
  const total = solution.size;
  const hiddenWord = layout.solutionCells.map((c) => answers[`${c.x},${c.y}`] || '_').join('');
  const hiddenWordCorrect = layout.solutionCells.every((c) => answers[`${c.x},${c.y}`] === solution.get(`${c.x},${c.y}`));
  return {
    correct,
    total,
    // Floor, so 49.6 % never shows as "50 %" and then gets refused.
    percent: Math.floor((correct / total) * 100),
    hiddenWord,
    hiddenWordCorrect,
  };
}
