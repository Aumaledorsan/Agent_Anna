import twilio from 'twilio';
import { telephoneConfig, authorizedCaller, validPin, verifyWebhook, issueTicket } from '../src/twilio-security.js';

export function handleVoice(request, config) {
  return (async () => {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    if (!config) return new Response('Téléphonie non configurée.', { status: 503 });
    if (!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')) return new Response(null, { status: 415 });
    const body = await request.text();
    if (body.length > 32_000) return new Response(null, { status: 413 });
    const form = new URLSearchParams(body), params = Object.fromEntries(form);
    if (new Set(form.keys()).size !== [...form.keys()].length) return new Response(null, { status: 400 });
    const phase = new URL(request.url).search;
    if (phase !== '' && phase !== '?pin=1') return new Response(null, { status: 400 });
    if (!verifyWebhook(config, request.headers.get('x-twilio-signature'), '/api/twilio-voice' + phase, params)) return new Response(null, { status: 403 });
    const voice = new twilio.twiml.VoiceResponse();
    if (!authorizedCaller(config, params) || (phase && !validPin(config, params.Digits))) {
      voice.say({ language: 'fr-FR' }, 'Accès refusé. Au revoir.'); voice.hangup();
    } else if (!phase) {
      const gather = voice.gather({ input: 'dtmf', numDigits: 6, timeout: 8, action: `${config.base}/api/twilio-voice?pin=1`, method: 'POST' });
      gather.say({ language: 'fr-FR' }, 'Bonjour. Entre ton code personnel à six chiffres pour parler à Anna.');
      voice.hangup();
    } else {
      const stream = voice.connect().stream({ url: config.ws });
      stream.parameter({ name: 'ticket', value: issueTicket(config, params.CallSid) });
      voice.say({ language: 'fr-FR' }, 'La conversation est terminée. Au revoir.'); voice.hangup();
    }
    return new Response(voice.toString(), { headers: { 'Content-Type': 'text/xml; charset=utf-8', 'Cache-Control': 'no-store' } });
  })();
}

export default { fetch(request) { return handleVoice(request, telephoneConfig()); } };
