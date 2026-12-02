// Pure grid logic (no DOM), shared by the page and the tests.

export const key = (x, y) => `${x},${y}`;

export function createGrid(layout) {
  const cells = new Set(layout.cells.map((c) => key(c.x, c.y)));
  const words = layout.words.map((w, i) => ({ ...w, id: i }));
  const byCell = new Map(); // "x,y" -> { across, down }
  for (const w of words) {
    for (let i = 0; i < w.length; i++) {
      const x = w.startX + (w.direction === 'across' ? i : 0);
      const y = w.startY + (w.direction === 'down' ? i : 0);
      const k = key(x, y);
      const entry = byCell.get(k) ?? {};
      entry[w.direction] = w;
      byCell.set(k, entry);
    }
  }

  const has = (x, y) => cells.has(key(x, y));
  const wordAt = (x, y, direction) => byCell.get(key(x, y))?.[direction] ?? null;

  // The direction to use when a square is chosen: keep the current one if a
  // word runs that way through it, otherwise the other one.
  function directionFor(x, y, preferred) {
    if (wordAt(x, y, preferred)) return preferred;
    const other = preferred === 'across' ? 'down' : 'across';
    return wordAt(x, y, other) ? other : preferred;
  }

  function wordCells(word) {
    return Array.from({ length: word.length }, (_, i) =>
      word.direction === 'across' ? { x: word.startX + i, y: word.startY } : { x: word.startX, y: word.startY + i },
    );
  }

  // Next/previous square inside the same word (null at its end).
  function step(x, y, direction, delta) {
    const word = wordAt(x, y, direction);
    if (!word) return null;
    const nx = direction === 'across' ? x + delta : x;
    const ny = direction === 'down' ? y + delta : y;
    return wordAt(nx, ny, direction) === word ? { x: nx, y: ny } : null;
  }

  // Arrow keys: the nearest letter square in that direction, jumping over clue squares.
  function arrow(x, y, dx, dy) {
    let nx = x + dx;
    let ny = y + dy;
    while (nx >= 0 && ny >= 0 && nx < layout.cols && ny < layout.rows) {
      if (has(nx, ny)) return { x: nx, y: ny };
      nx += dx;
      ny += dy;
    }
    return null;
  }

  return { cells, words, has, wordAt, directionFor, wordCells, step, arrow };
}

export function normaliseLetter(value) {
  const ch = String(value ?? '').toUpperCase().replace(/[^A-ZÅÄÖ]/g, '');
  return ch ? ch[ch.length - 1] : '';
}
