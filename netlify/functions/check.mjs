// "Tarkista ristikko": how much is right and whether the hidden word is right.
// Only totals come back, never which squares are wrong or what they should be.
import { event, getSolution, json, layout, readJson } from '../lib/event.mjs';
import { score } from '../lib/puzzle.mjs';

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });
  const body = await readJson(req);
  if (!body) return json(400, { error: 'Virheellinen pyyntö.' });
  const result = score(body.answers, getSolution(), layout);
  return json(200, {
    percent: result.percent,
    hiddenWordCorrect: result.hiddenWordCorrect,
    canSubmit: result.hiddenWordCorrect && result.percent >= event.minPercent,
    minPercent: event.minPercent,
  });
};

export const config = { path: '/api/check' };
