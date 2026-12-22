import { randomBytes } from 'node:crypto';

const gmailBase = 'https://gmail.googleapis.com/gmail/v1/users/me';
const credentials = ['GMAIL_CLIENT_ID', 'GMAIL_CLIENT_SECRET', 'GMAIL_REFRESH_TOKEN'];
const failure = () => ({ ok: false, error: 'Gmail est indisponible ou l’autorisation doit être renouvelée.' });

export function gmailConfigured(env = process.env) {
  return credentials.every(key => Boolean(env[key]?.trim()));
}

function messageHeader(payload, name) {
  return (payload?.headers ?? []).find(item => item.name.toLowerCase() === name)?.value?.slice(0, 250) ?? '';
}

function plainBody(part) {
  if (!part || part.filename) return '';
  if (part.mimeType === 'text/plain' && part.body?.data) {
    return Buffer.from(part.body.data.slice(0, 16000), 'base64url').toString('utf8');
  }
  for (const child of part.parts ?? []) {
    const body = plainBody(child);
    if (body) return body;
  }
  return '';
}

export function createGmailClient({ env = process.env, fetcher = fetch } = {}) {
  let token, pending;
  async function getToken() {
    if (token && token.expiresAt > Date.now()) return token.value;
    pending ??= (async () => {
      const body = new URLSearchParams({
        grant_type: 'refresh_token', client_id: env.GMAIL_CLIENT_ID,
        client_secret: env.GMAIL_CLIENT_SECRET, refresh_token: env.GMAIL_REFRESH_TOKEN,
      });
      const response = await fetcher('https://oauth2.googleapis.com/token', { method: 'POST', body, signal: AbortSignal.timeout(6000) });
      if (!response.ok) throw new Error('Autorisation Gmail indisponible.');
      const data = await response.json();
      if (typeof data.access_token !== 'string' || !data.access_token) throw new Error('Autorisation Gmail indisponible.');
      token = { value: data.access_token, expiresAt: Date.now() + Math.max(0, Number(data.expires_in) - 60) * 1000 };
      return token.value;
    })().finally(() => { pending = undefined; });
    return pending;
  }

  async function request(path, params, options = {}) {
    const url = new URL(gmailBase + path);
    url.search = new URLSearchParams(params);
    for (let attempt = 0; attempt < 2; attempt++) {
      const access = await getToken();
      const response = await fetcher(url, {
        ...options, signal: AbortSignal.timeout(6000),
        headers: { ...options.headers, Authorization: `Bearer ${access}` },
      });
      if (response.status === 401 && attempt === 0) {
        if (token?.value === access) token = undefined;
        continue;
      }
      if (!response.ok) throw new Error('Gmail indisponible.');
      return response.json();
    }
  }

  // Références liées à l’appel : les identifiants Gmail restent côté serveur.
  const known = new Map();
  async function search(query) {
    if (typeof query !== 'string' || !query.trim() || query.length > 240) return { ok: false, error: 'Précise le sujet, l’expéditeur ou la date à rechercher.' };
    try {
      const result = await request('/messages', { q: query.trim(), maxResults: '5', fields: 'messages(id),nextPageToken' });
      const items = await Promise.all((result.messages ?? []).slice(0, 5).map(async ({ id }) => {
        const info = await request('/messages/' + encodeURIComponent(id), [
          ['format', 'metadata'], ['metadataHeaders', 'Subject'], ['metadataHeaders', 'From'], ['metadataHeaders', 'Date'],
        ]);
        if (known.size >= 50) known.delete(known.keys().next().value);
        const reference = randomBytes(8).toString('hex');
        known.set(reference, id);
        return { reference, subject: messageHeader(info.payload, 'subject'), from: messageHeader(info.payload, 'from'), date: messageHeader(info.payload, 'date') };
      }));
      return { ok: true, messages: items, truncated: Boolean(result.nextPageToken) };
    } catch { return failure(); }
  }

  async function read(reference) {
    const id = known.get(reference);
    if (!id) return { ok: false, error: 'Recherche d’abord le message dans Gmail et utilise une référence proposée.' };
    try {
      const info = await request('/messages/' + encodeURIComponent(id), { format: 'full', fields: 'payload,snippet' });
      const body = plainBody(info.payload);
      return {
        ok: true, subject: messageHeader(info.payload, 'subject'), from: messageHeader(info.payload, 'from'),
        text: (body || info.snippet || '').slice(0, 4500), excerptOnly: !body || body.length > 4500,
      };
    } catch { return failure(); }
  }

  async function sendRecap(text) {
    const recipient = env.ANNA_SUMMARY_EMAIL?.trim();
    if (!recipient || !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(recipient)) return false;
    try {
      const account = await request('/profile', { fields: 'emailAddress' });
      if (account.emailAddress?.toLowerCase() !== recipient.toLowerCase()) return false;
      const message = [
        `From: ${recipient}`, `To: ${recipient}`, 'Subject: Compte rendu de ton appel avec Anna',
        'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64',
        '', Buffer.from(text).toString('base64').match(/.{1,76}/g).join('\r\n'),
      ].join('\r\n');
      await request('/messages/send', {}, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw: Buffer.from(message).toString('base64url') }),
      });
      return true;
    } catch { return false; }
  }
  return { search, read, sendRecap };
}

export const gmailTools = [
  { name: 'rechercher_emails', behavior: 'BLOCKING', description: 'Recherche au maximum cinq e-mails sur demande de Jean-Philippe.', parameters: {
    type: 'OBJECT', required: ['query'], properties: { query: { type: 'STRING', description: 'Termes ou filtres Gmail correspondant à la demande explicite.' } },
  } },
  { name: 'lire_email', behavior: 'BLOCKING', description: 'Lit le texte d’un message sélectionné dans les résultats précédents.', parameters: {
    type: 'OBJECT', required: ['reference'], properties: { reference: { type: 'STRING' } },
  } },
];
