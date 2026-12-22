import WebSocket from 'ws';
import { geminiSetup } from './gemini-live.js';
import { verifyTicket } from './twilio-security.js';
import { twilioToGemini, GeminiToTwilio } from './telephone-audio.js';
import { calendarConfigured, createCalendarClient } from './google-calendar.js';
import { createCalendarCall } from './calendar-call.js';
import { createGmailClient, gmailConfigured } from './gmail.js';
import { createCallRecap } from './call-recap.js';

const GEMINI_URL = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
function send(socket, message) {
  if (socket?.readyState === WebSocket.OPEN && socket.bufferedAmount < 256_000) { socket.send(JSON.stringify(message)); return true; }
  return false;
}

export function attachTelephoneBridge(twilio, config, { env = process.env, connect = (url, options) => new WebSocket(url, options) } = {}) {
  let gemini, streamSid, ready = false, closed = false, started = false;
  const output = new GeminiToTwilio();
  const calendar = calendarConfigured(env) ? createCalendarCall(createCalendarClient({ env })) : null;
  const gmail = gmailConfigured(env) ? createGmailClient({ env }) : null;
  const recap = gmail && env.ANNA_SUMMARY_EMAIL ? createCallRecap({ env, gmail }) : null;
  let pendingTools = 0;
  const toolCalls = new Map();
  async function handleToolCalls(calls) {
    if ((!calendar && !gmail) || !Array.isArray(calls)) return;
    pendingTools++;
    try {
      const responses = [];
      for (const call of calls) {
        if (typeof call?.id !== 'string' || typeof call.name !== 'string' || toolCalls.has(call.id)) continue;
        if (toolCalls.size >= 24) { close(); return; }
        toolCalls.set(call.id, true);
        const args = call.args && typeof call.args === 'object' ? call.args : {};
        let response;
        if (gmail && call.name === 'rechercher_emails') {
          response = await gmail.search(args.query);
          if (response.ok) recap?.record('Recherche Gmail effectuée.');
        } else if (gmail && call.name === 'lire_email') {
          response = await gmail.read(args.reference);
          if (response.ok) recap?.record('Un e-mail a été consulté.');
        } else {
          response = calendar ? await calendar.handle(call.name, args) : { ok: false, error: 'Outil indisponible.' };
          if (response.ok && !response.confirmationRequired) {
            if (call.name === 'consulter_agenda') recap?.record('Agenda consulté.');
            if (call.name === 'creer_rendez_vous') recap?.record('Rendez-vous créé.');
          }
        }
        if (toolCalls.get(call.id)) responses.push({ id: call.id, name: call.name, response });
        if (closed) return;
      }
      if (responses.length && !send(gemini, { toolResponse: { functionResponses: responses } })) close();
    } catch { close(); }
    finally { pendingTools--; }
  }
  async function handleKeypad(digit) {
    pendingTools++;
    try {
      const result = await calendar.keypad(digit);
      if (!result || closed) return;
      if (result.ok && !result.cancelled) recap?.record(result.action === 'delete' ? 'Rendez-vous supprimé.' : 'Rendez-vous créé.');
      const outcome = result.cancelled ? 'Opération annulée par le clavier.'
        : !result.ok ? result.error
          : result.action === 'delete' ? 'Suppression confirmée par Google Agenda.'
            : 'Création confirmée par Google Agenda.';
      if (!send(gemini, { clientContent: { turns: [{ role: 'user', parts: [{ text: `Résultat du serveur pour l’action confirmée au clavier : ${outcome} Communique ce résultat à Jean-Philippe.` }] }], turnComplete: true } })) close();
    } catch { close(); }
    finally { pendingTools--; }
  }
  let connectTimer;
  const firstTimer = setTimeout(close, 10_000);
  const callTimer = setTimeout(close, config.maxSeconds * 1000);
  function close() {
    if (closed) return;
    closed = true; clearTimeout(firstTimer); clearTimeout(callTimer); clearTimeout(connectTimer);
    if (gemini?.readyState === WebSocket.CONNECTING || gemini?.readyState === WebSocket.OPEN) gemini.close();
    if (twilio.readyState === WebSocket.OPEN) twilio.close();
    if (ready && recap) void recap.send().catch(() => {});
  }
  function start(message) {
    const data = message.start;
    if (started || !data || data.accountSid !== config.account || !/^CA[a-f0-9]{32}$/i.test(data.callSid ?? '') || !/^MZ[a-f0-9]{32}$/i.test(data.streamSid ?? '') || data.mediaFormat?.encoding !== 'audio/x-mulaw' || data.mediaFormat?.sampleRate !== 8000 || data.mediaFormat?.channels !== 1 || !verifyTicket(config, data.callSid, data.customParameters?.ticket)) return close();
    started = true; clearTimeout(firstTimer); streamSid = data.streamSid;
    connectTimer = setTimeout(close, 15_000);
    try { gemini = connect(GEMINI_URL, { headers: { 'x-goog-api-key': env.GEMINI_API_KEY }, maxPayload: 1_000_000 }); } catch { return close(); }
    gemini.on('error', close); gemini.on('close', close);
    gemini.on('open', () => {
      try { send(gemini, { setup: geminiSetup(env, { calendar: Boolean(calendar), gmail: Boolean(gmail), recap: Boolean(recap) }) }); }
      catch { close(); }
    });
    gemini.on('message', raw => {
      try {
        const event = JSON.parse(raw.toString());
        recap?.capture(event.serverContent?.inputTranscription?.text);
        for (const id of event.toolCallCancellation?.ids ?? []) {
          if (toolCalls.has(id)) toolCalls.set(id, false);
        }
        if (ready && event.toolCall) void handleToolCalls(event.toolCall.functionCalls);
        if (event.setupComplete && !ready) {
          ready = true; clearTimeout(connectTimer);
          send(gemini, { clientContent: { turns: [{ role: 'user', parts: [{ text: 'Salue Jean-Philippe et invite-le à parler.' }] }], turnComplete: true } });
        }
        if (event.serverContent?.interrupted) { output.reset(); send(twilio, { event: 'clear', streamSid }); }
        for (const part of event.serverContent?.modelTurn?.parts ?? []) {
          if (part.inlineData?.mimeType?.startsWith('audio/pcm') && part.inlineData.data) {
            const payload = output.convert(part.inlineData.data);
            if (payload && !send(twilio, { event: 'media', streamSid, media: { payload } })) return close();
          }
        }
        if (event.goAway || event.error) close();
      } catch { close(); }
    });
  }
  twilio.on('message', raw => {
    try {
      const message = JSON.parse(raw.toString());
      if (message.event === 'start') start(message);
      else if (message.event === 'media' && ready && pendingTools === 0 && message.streamSid === streamSid && message.media?.track === 'inbound' && typeof message.media?.payload === 'string') {
        if (!send(gemini, { realtimeInput: { audio: { mimeType: 'audio/pcm;rate=16000', data: twilioToGemini(message.media.payload) } } })) close();
      } else if (message.event === 'dtmf' && ready && calendar && pendingTools === 0 && message.streamSid === streamSid && message.dtmf?.track === 'inbound') {
        void handleKeypad(message.dtmf.digit);
      } else if (message.event === 'stop') close();
    } catch { close(); }
  });
  twilio.on('close', close); twilio.on('error', close);
  return close;
}
