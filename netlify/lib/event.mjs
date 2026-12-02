import layout from '../../site/data/puzzle2026.json' with { type: 'json' };
import event from '../../site/data/event2026.json' with { type: 'json' };
import { parseSolution } from './puzzle.mjs';

export { layout, event };

let solution;
export function getSolution() {
  solution ??= parseSolution(process.env.PUZZLE_SOLUTION, layout);
  return solution;
}

export const isClosed = (now = Date.now()) => now > Date.parse(event.closesAt);

export const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

// Answers for a 16x22 grid are a few kilobytes; refuse anything much bigger.
export async function readJson(req, maxBytes = 16_384) {
  const text = await req.text();
  if (text.length > maxBytes) return null;
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}
