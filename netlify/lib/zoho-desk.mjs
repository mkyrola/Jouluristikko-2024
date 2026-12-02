// Zoho Desk: one ticket per entry, in the same department and under the same
// contact as earlier years, so support finds them where they always have.

const DESK = 'https://desk.zoho.com/api/v1';
const DEPARTMENT_ID = '35204000077348035';
const CONTACT_ID = '35204000107100168';

let cached = { token: null, expiresAt: 0 };

async function accessToken(force = false) {
  if (!force && cached.token && Date.now() < cached.expiresAt) return cached.token;
  const res = await fetch('https://accounts.zoho.com/oauth/v2/token', {
    method: 'POST',
    body: new URLSearchParams({
      refresh_token: process.env.ZOHO_REFRESH_TOKEN ?? '',
      client_id: process.env.ZOHO_CLIENT_ID ?? '',
      client_secret: process.env.ZOHO_CLIENT_SECRET ?? '',
      grant_type: 'refresh_token',
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(`Zoho token refresh failed (${res.status} ${data.error ?? ''})`);
  }
  cached = { token: data.access_token, expiresAt: Date.now() + (data.expires_in - 300) * 1000 };
  return cached.token;
}

async function deskPost(path, body) {
  for (const force of [false, true]) {
    const res = await fetch(`${DESK}/${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Zoho-oauthtoken ${await accessToken(force)}`,
        orgId: process.env.ZOHO_ORG_ID || '22905616',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 401 && !force) continue;
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  }
  throw new Error('unreachable');
}

export const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export async function createEntryTicket({ year, entry, result }) {
  const row = (label, value) => `<p><strong>${label}:</strong> ${escapeHtml(value)}</p>`;
  const description = [
    `<h3>Jouluristikko ${year} – vastaus</h3>`,
    row('Nimi', entry.name),
    row('Sähköposti', entry.email),
    row('Puhelin', entry.phone),
    entry.organization ? row('Apteekki / organisaatio', entry.organization) : '',
    row('Ratkaisusana', result.hiddenWordCorrect ? 'oikein' : 'väärin'),
    row('Ristikko oikein', `${result.percent} % (${result.correct}/${result.total} ruutua)`),
    row('Lähetetty', new Date().toLocaleString('fi-FI', { timeZone: 'Europe/Helsinki' })),
    '<hr><p>Ratkaisija osallistuu arvontaan. Vastaukset tarkistettiin palvelimella.</p>',
  ].join('\n');

  const ticket = {
    subject: `Jouluristikko ${year} - ${entry.name}`,
    departmentId: DEPARTMENT_ID,
    contactId: CONTACT_ID,
    description,
    status: 'Open',
    channel: 'Web',
    language: 'fi-FI',
    category: `Jouluristikko ${year}`,
    subCategory: 'Arvonta',
  };

  let res = await deskPost('tickets', ticket);
  // Category and sub-category are picklists in Desk. If this year's value has
  // not been added there yet, file the ticket without them rather than lose it.
  if (!res.ok && res.status === 422) {
    console.warn('Desk refused the ticket (422), retrying without category', JSON.stringify(res.data).slice(0, 300));
    const { category, subCategory, ...rest } = ticket;
    res = await deskPost('tickets', rest);
  }
  if (!res.ok) {
    throw new Error(`Desk ticket failed (${res.status}): ${JSON.stringify(res.data).slice(0, 300)}`);
  }
  return res.data.id;
}
