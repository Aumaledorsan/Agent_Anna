import { createHash } from 'node:crypto';
import { instructions } from './anna.js';

export const DEFAULT_MODEL = 'gpt-realtime-2.1-mini';
export const DEFAULT_VOICE = 'marin';
export const TEST_LIMIT_MS = 180_000;

export function voiceSession(env = process.env) {
  return {
    type: 'realtime',
    model: env.OPENAI_REALTIME_MODEL || DEFAULT_MODEL,
    instructions: `${instructions}\nMODE TEST LOCAL : aucun agenda ni mémoire ni envoi d'e-mail n'est connecté. Dis-le si nécessaire et ne prétends jamais avoir effectué une action externe. Pour les essais, parle avec des phrases courtes, clairement et naturellement.`,
    audio: { output: { voice: env.ANNA_VOICE || DEFAULT_VOICE } },
  };
}

export async function createVoiceSession(sdp, { env = process.env, fetcher = fetch } = {}) {
  if (!env.OPENAI_API_KEY?.trim()) return new Response('Clé API OpenAI absente du fichier .env local.', { status: 503 });
  if (typeof sdp !== 'string' || !sdp.startsWith('v=0') || sdp.length > 64_000) {
    return new Response('Offre audio invalide.', { status: 400 });
  }
  const form = new FormData();
  form.set('sdp', sdp);
  form.set('session', JSON.stringify(voiceSession(env)));
  try {
    const upstream = await fetcher('https://api.openai.com/v1/realtime/calls', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, 'OpenAI-Safety-Identifier': createHash('sha256').update('anna-owner-local').digest('hex') },
      body: form,
      signal: AbortSignal.timeout(25_000),
    });
    if (!upstream.ok) {
      const hints = { 401: 'Clé API invalide.', 403: 'Accès au modèle refusé.', 429: 'Quota ou limite API atteint.' };
      return new Response(hints[upstream.status] || `Connexion OpenAI refusée (${upstream.status}).`, { status: 502 });
    }
    return new Response(await upstream.text(), { headers: { 'Content-Type': 'application/sdp', 'Cache-Control': 'no-store' } });
  } catch {
    return new Response('Connexion OpenAI indisponible. Réessaie plus tard.', { status: 502 });
  }
}
