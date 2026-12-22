import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { once } from 'node:events';

const gmail = process.argv[3] === '--gmail';
const scopes = gmail
  ? ['https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/gmail.send']
  : ['https://www.googleapis.com/auth/calendar.events.owned'];
const prefix = gmail ? 'GMAIL' : 'GOOGLE';
const service = gmail ? 'Gmail' : 'Google Agenda';
const envFile = new URL('../.env', import.meta.url);

async function authorize(credentialsPath) {
  const { installed: client } = JSON.parse(await readFile(credentialsPath, 'utf8'));
  if (!client?.client_id || !client?.client_secret) throw new Error('Choisis le fichier JSON d’un client OAuth Google de type Application de bureau.');
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const server = createServer();
  const endpoint = once(server.listen(0, '127.0.0.1'), 'listening');
  await endpoint;
  const redirect = `http://127.0.0.1:${server.address().port}/callback`;
  try {
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: client.client_id, redirect_uri: redirect, response_type: 'code', scope: scopes.join(' '), state,
      code_challenge: challenge, code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent',
    });
    console.log(`Ouvre ce lien dans ton navigateur et sélectionne le compte ${service} à connecter :\n` + url.href);
    const code = await new Promise((resolve, reject) => {
      const deadline = setTimeout(() => reject(new Error('Délai d’autorisation dépassé. Relance la commande.')), 300_000);
      server.on('request', (req, res) => {
        const result = new URL(req.url, redirect);
        const headers = { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' };
        if (result.pathname !== '/callback' || result.searchParams.get('state') !== state) {
          res.writeHead(400, headers).end('Retour Google non reconnu.');
          return;
        }
        clearTimeout(deadline);
        const code = result.searchParams.get('code');
        res.writeHead(code ? 200 : 400, headers).end(code ? 'Autorisation reçue. Retourne au terminal pour voir le résultat.' : 'Autorisation Google refusée.');
        if (code) resolve(code);
        else reject(new Error('Autorisation Google refusée.'));
      });
    });
    const body = new URLSearchParams({
      client_id: client.client_id, client_secret: client.client_secret,
      grant_type: 'authorization_code', redirect_uri: redirect, code, code_verifier: verifier,
    });
    const response = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body, signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('Google n’a pas accepté l’échange de l’autorisation. Relance la commande.');
    const result = await response.json();
    if (!result.refresh_token || !scopes.every(scope => (result.scope || '').split(' ').includes(scope))) {
      throw new Error(`Les permissions hors ligne pour ${service} n’ont pas toutes été accordées.`);
    }
    const entries = {
      [`${prefix}_CLIENT_ID`]: client.client_id, [`${prefix}_CLIENT_SECRET`]: client.client_secret,
      [`${prefix}_REFRESH_TOKEN`]: result.refresh_token,
    };
    if (gmail) {
      const profile = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile?fields=emailAddress', {
        headers: { Authorization: `Bearer ${result.access_token}` }, signal: AbortSignal.timeout(6000),
      });
      if (!profile.ok) throw new Error('Impossible de vérifier le compte Gmail. Vérifie que Gmail API est activée dans le projet.');
      const { emailAddress } = await profile.json();
      if (typeof emailAddress !== 'string' || !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(emailAddress)) {
        throw new Error('Compte Gmail non reconnu.');
      }
      entries.ANNA_SUMMARY_EMAIL = emailAddress;
    }
    if (!Object.values(entries).every(value => typeof value === 'string' && /^[a-z\d_.~+/=@%-]+$/i.test(value))) {
      throw new Error('Google a renvoyé un identifiant dans un format inattendu.');
    }
    const existing = await readFile(envFile, 'utf8').catch(error => {
      if (error.code === 'ENOENT') return '';
      throw error;
    });
    const kept = existing.split(/\r?\n/).filter(line => {
      const key = line.match(/^\s*(?:export\s+)?([A-Z_]+)\s*=/)?.[1];
      return !Object.hasOwn(entries, key ?? '');
    }).join('\n').trimEnd();
    const config = Object.entries(entries).map(([key, value]) => `${key}=${value}`).join('\n');
    await writeFile(envFile, `${kept ? kept + '\n\n' : ''}${config}\n`, { mode: 0o600 });
    console.log(`Autorisation ${service} enregistrée localement dans .env.`);
  } finally { server.close(); }
}

if (!process.argv[2]) {
  console.log('Usage : node scripts/authorize-calendar.js "<chemin vers le JSON OAuth de bureau>" [--gmail]');
  process.exitCode = 1;
} else {
  try { await authorize(process.argv[2]); }
  catch (error) {
    console.error(error instanceof SyntaxError ? 'Le fichier OAuth ne contient pas un JSON valide.' : error.message);
    process.exitCode = 1;
  }
}
