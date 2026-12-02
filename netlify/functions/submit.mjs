// "Lähetä vastaus": checks the answers again here (the page's word is not
// trusted), allows one entry per email address for the whole competition
// (kept in Netlify Blobs, so it holds across function instances and deploys)
// and files the entry as a Zoho Desk ticket.
import { createHash } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { event, getSolution, isClosed, json, layout, readJson } from '../lib/event.mjs';
import { score } from '../lib/puzzle.mjs';
import { createEntryTicket } from '../lib/zoho-desk.mjs';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const field = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function validateEntry(body) {
  const entry = {
    name: field(body.name, 120),
    email: field(body.email, 200).toLowerCase(),
    phone: field(body.phone, 40),
    organization: field(body.organization, 160),
  };
  if (!entry.name || !entry.email || !entry.phone) return { error: 'Täytä nimi, sähköposti ja puhelinnumero.' };
  if (!EMAIL.test(entry.email)) return { error: 'Tarkista sähköpostiosoite.' };
  if (!/^[+\d][\d\s()-]{5,}$/.test(entry.phone)) return { error: 'Tarkista puhelinnumero.' };
  if (body.consent !== true) return { error: 'Hyväksy tietojen käyttö arvontaan.' };
  return { entry };
}

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });
  if (isClosed()) return json(410, { error: 'Kilpailu on päättynyt. Kiitos kiinnostuksestasi!' });

  const body = await readJson(req);
  if (!body) return json(400, { error: 'Virheellinen pyyntö.' });
  // Honeypot: a field people never see.
  if (body.website) return json(200, { ok: true });

  const { entry, error } = validateEntry(body);
  if (error) return json(400, { error });

  const result = score(body.answers, getSolution(), layout);
  if (!result.hiddenWordCorrect) return json(422, { error: 'Ratkaisusana ei ole vielä oikein.' });
  if (result.percent < event.minPercent) {
    return json(422, { error: `Ristikosta on oltava vähintään ${event.minPercent} % oikein.` });
  }

  const store = getStore({ name: `entries-${event.year}`, consistency: 'strong' });
  const key = createHash('sha256').update(entry.email).digest('hex');
  const claim = await store.setJSON(key, { at: new Date().toISOString(), state: 'pending' }, { onlyIfNew: true });
  if (!claim.modified) {
    return json(409, { error: 'Tällä sähköpostiosoitteella on jo osallistuttu. Kiitos!' });
  }

  try {
    const ticketId = await createEntryTicket({ year: event.year, entry, result });
    await store.setJSON(key, { at: new Date().toISOString(), state: 'filed', ticketId });
    return json(200, { ok: true });
  } catch (err) {
    console.error('submit failed', err);
    // Let the person try again later instead of being told they already entered.
    await store.delete(key).catch(() => {});
    return json(502, { error: 'Vastauksen tallennus epäonnistui. Yritä hetken päästä uudelleen.' });
  }
};

export const config = { path: '/api/submit' };
