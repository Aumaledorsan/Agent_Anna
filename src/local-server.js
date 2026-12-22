import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import health from '../api/health.js';
import { createGeminiSession } from './gemini-live.js';
import { calendarConfigured, createCalendarReader } from './google-calendar.js';
import { createGmailClient, gmailConfigured } from './gmail.js';

const port = Number(process.env.PORT ?? 3000);
const allowed = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
const readCalendar = createCalendarReader();
const voiceSessions = new Map();
const privateHeaders = { 'Cache-Control': 'no-store' };

async function handleVoiceRequest(req, path) {
  if (!allowed.includes(req.headers.origin) || req.headers.origin !== `http://${req.headers.host}` || req.headers['content-type'] !== 'application/json') {
    return new Response('Origine non autorisée.', { status: 403 });
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 4096) return new Response('Requête trop grande.', { status: 413 });
    chunks.push(chunk);
  }
  if (path === '/local/voice-session') {
    const calendarRead = calendarConfigured();
    const gmail = gmailConfigured();
    const response = await createGeminiSession({ calendarRead, gmail });
    if (!response.ok || (!calendarRead && !gmail)) return response;
    const now = Date.now();
    for (const [id, session] of voiceSessions) if (session.expires <= now) voiceSessions.delete(id);
    if (voiceSessions.size >= 32) voiceSessions.delete(voiceSessions.keys().next().value);
    const sessionId = randomBytes(24).toString('hex');
    voiceSessions.set(sessionId, { expires: now + 240_000, remaining: 12, calendarRead, gmail: gmail ? createGmailClient() : null });
    return Response.json({ ...await response.json(), sessionId }, { headers: privateHeaders });
  }
  let args;
  try { args = JSON.parse(Buffer.concat(chunks).toString()); }
  catch { return new Response('Requête invalide.', { status: 400 }); }
  const session = voiceSessions.get(args?.sessionId);
  if (!session || session.expires <= Date.now()) return new Response('Session expirée.', { status: 403 });
  if (session.remaining <= 0) return new Response('Limite de vérifications atteinte.', { status: 429 });
  session.remaining--;
  if (path === '/local/gmail') {
    if (!session.gmail) return new Response('Gmail doit être autorisé.', { status: 403 });
    const { name, query, reference } = args;
    if (name === 'rechercher_emails') return Response.json(await session.gmail.search(query), { headers: privateHeaders });
    if (name === 'lire_email') return Response.json(await session.gmail.read(reference), { headers: privateHeaders });
    return new Response('Action Gmail invalide.', { status: 400 });
  }
  if (!session.calendarRead) return new Response('Google Agenda doit être autorisé.', { status: 403 });
  const { start, end, mode } = args;
  if (!['activities', 'availability'].includes(mode)) return new Response('Type de consultation invalide.', { status: 400 });
  const result = await readCalendar({ start, end });
  let data = result;
  if (result.ok && mode === 'activities') {
    const { timeZone, truncated, events } = result;
    data = { ok: true, start, end, timeZone, truncated, events: events.map(({ title, start, end, allDay, status }) => ({ title, start, end, allDay, status })) };
  } else if (result.ok) {
    data = result.truncated
      ? { ok: false, error: 'Réduis la période pour vérifier la disponibilité.' }
      : { ok: true, available: !result.events.some(event => event.busy), start, end };
  }
  return Response.json(data, { headers: privateHeaders });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  let response;
  if (url.pathname === '/api/health') response = await health.fetch(new Request(url, { method: req.method }));
  else if (req.method === 'GET' && ['/voice-test', '/voice-test.js'].includes(url.pathname)) {
    const html = url.pathname === '/voice-test';
    response = new Response(await readFile(new URL(html ? './voice-test.html' : './gemini-test.js', import.meta.url)), { headers: { 'Content-Type': html ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' } });
  } else if (req.method === 'POST' && ['/local/voice-session', '/local/calendar', '/local/gmail'].includes(url.pathname)) {
    try { response = await handleVoiceRequest(req, url.pathname); }
    catch { response = new Response('Service local indisponible.', { status: 500 }); }
  } else response = new Response('Not found', { status: 404 });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(await response.text());
});
server.listen(port, '127.0.0.1', () => {
  console.log(`Anna : http://127.0.0.1:${port}/api/health`);
  console.log(`Essai vocal local : http://127.0.0.1:${port}/voice-test`);
});
