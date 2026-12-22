const start = document.querySelector('#start'), stop = document.querySelector('#stop'), status = document.querySelector('#status');
let active;
function clearPlayback(run) {
  for (const source of run.players) { try { source.stop(); } catch {} }
  run.players.clear(); run.next = run.context?.currentTime || 0;
}
function finish(message = 'Essai terminé. Microphone coupé.') {
  const run = active; active = undefined;
  if (run) { clearTimeout(run.timer); run.abort.abort(); run.stream?.getTracks().forEach(track => track.stop()); run.processor?.disconnect(); clearPlayback(run); run.socket?.close(); run.context?.close().catch(() => {}); }
  start.disabled = false; stop.disabled = true; status.textContent = message;
}
function encode(samples) {
  const bytes = new Uint8Array(samples.length * 2), view = new DataView(bytes.buffer);
  samples.forEach((sample, i) => view.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true));
  return btoa(String.fromCharCode(...bytes));
}
function play(run, data) {
  const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0)), count = Math.floor(bytes.length / 2);
  if (!count) return;
  const view = new DataView(bytes.buffer), buffer = run.context.createBuffer(1, count, 24000), samples = buffer.getChannelData(0);
  for (let i = 0; i < count; i++) samples[i] = view.getInt16(i * 2, true) / 32768;
  const source = run.context.createBufferSource(); source.buffer = buffer; source.connect(run.context.destination);
  run.next = Math.max(run.next, run.context.currentTime + 0.025); source.onended = () => run.players.delete(source);
  run.players.add(source); source.start(run.next); run.next += buffer.duration;
}
stop.onclick = () => finish(); window.addEventListener('pagehide', () => finish());

const toolEndpoints = new Map([
  ['consulter_agenda', '/local/calendar'],
  ['rechercher_emails', '/local/gmail'],
  ['lire_email', '/local/gmail'],
]);

async function callLocalTool(run, endpoint, name, args) {
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...args, name, sessionId: run.sessionId }),
      signal: run.abort.signal,
    });
    if (response.ok) return await response.json();
  } catch {}
  return { ok: false, error: endpoint === '/local/gmail' ? 'Le service de consultation Gmail est inaccessible.' : 'Le service de consultation de l’agenda est inaccessible.' };
}

async function answerToolCalls(run, calls) {
  const responses = [];
  for (const { id, name, args } of calls) {
    const endpoint = toolEndpoints.get(name);
    if (active !== run || !endpoint || !run.sessionId || typeof id !== 'string') continue;
    const response = await callLocalTool(run, endpoint, name, args);
    if (!run.cancelledCalls.has(id)) responses.push({ id, name, response });
  }
  if (responses.length && active === run && run.socket.readyState === WebSocket.OPEN) {
    run.socket.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
  }
}

start.onclick = async () => {
  if (active) return;
  const run = { abort: new AbortController(), players: new Set(), cancelledCalls: new Set(), next: 0 }; active = run;
  start.disabled = true; stop.disabled = false; status.textContent = 'Autorisation du microphone…';
  try {
    run.context = new AudioContext(); await run.context.resume();
    run.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
    if (active !== run) { run.stream.getTracks().forEach(track => track.stop()); return; }
    run.timer = setTimeout(() => { if (active === run) finish('Limite de trois minutes atteinte.'); }, 180000);
    status.textContent = 'Connexion à Gemini Live…';
    const r = await fetch('/local/voice-session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: run.abort.signal });
    if (!r.ok) throw new Error(await r.text());
    const { token, setup, sessionId } = await r.json(); if (active !== run) return;
    run.sessionId = sessionId;
    const socket = run.socket = new WebSocket(`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(token)}`);
    socket.binaryType = 'arraybuffer'; socket.onopen = () => socket.send(JSON.stringify({ setup }));
    socket.onmessage = event => {
      if (active !== run) return;
      try {
        const message = JSON.parse(typeof event.data === 'string' ? event.data : new TextDecoder().decode(event.data));
        if (message.setupComplete && !run.processor) {
          status.textContent = 'Anna est à l’écoute. Essai limité à trois minutes.';
          socket.send(JSON.stringify({ realtimeInput: { text: 'Salue Jean-Philippe et invite-le à parler.' } }));
          const input = run.context.createMediaStreamSource(run.stream), processor = run.processor = run.context.createScriptProcessor(2048, 1, 1), mute = run.context.createGain();
          mute.gain.value = 0; input.connect(processor); processor.connect(mute); mute.connect(run.context.destination);
          processor.onaudioprocess = e => { if (socket.readyState === WebSocket.OPEN && socket.bufferedAmount < 256000) socket.send(JSON.stringify({ realtimeInput: { audio: { mimeType: `audio/pcm;rate=${run.context.sampleRate}`, data: encode(e.inputBuffer.getChannelData(0)) } } })); };
        }
        for (const id of message.toolCallCancellation?.ids ?? []) run.cancelledCalls.add(id);
        if (message.toolCall?.functionCalls) void answerToolCalls(run, message.toolCall.functionCalls);
        const content = message.serverContent;
        if (content?.interrupted) clearPlayback(run);
        for (const part of content?.modelTurn?.parts || []) if (part.inlineData?.mimeType?.startsWith('audio/pcm') && part.inlineData.data) play(run, part.inlineData.data);
        if (message.goAway) finish('Gemini a terminé la session. Relance si nécessaire.');
      } catch { finish('Réponse Gemini illisible. Réessaie.'); }
    };
    socket.onerror = () => { if (active === run) finish('Connexion Gemini impossible. Vérifie l’accès et le quota.'); };
    socket.onclose = event => { if (active === run) finish(`Session Gemini fermée (${event.code}).`); };
  } catch (error) { if (active === run) finish(`Impossible de lancer l’essai : ${error.message}`); }
};
