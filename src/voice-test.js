const start = document.querySelector('#start');
const stop = document.querySelector('#stop');
const status = document.querySelector('#status');
const audio = document.querySelector('#audio');
const LIMIT_MS = 180_000;
let active;

function finish(message = 'Essai terminé. Microphone coupé.') {
  const run = active;
  active = undefined;
  if (run) {
    clearTimeout(run.timer);
    run.abort.abort();
    run.stream?.getTracks().forEach(track => track.stop());
    run.pc?.close();
  }
  audio.srcObject = null;
  start.disabled = false;
  stop.disabled = true;
  status.textContent = message;
}
stop.onclick = () => finish();
window.addEventListener('pagehide', () => finish());
start.onclick = async () => {
  if (active) return;
  const run = { abort: new AbortController() };
  active = run;
  start.disabled = true;
  stop.disabled = false;
  status.textContent = 'Autorisation du microphone…';
  try {
    run.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    if (active !== run) { run.stream.getTracks().forEach(track => track.stop()); return; }
    const pc = run.pc = new RTCPeerConnection();
    pc.ontrack = event => { if (active === run) audio.srcObject = event.streams[0]; };
    pc.onconnectionstatechange = () => {
      if (active !== run) return;
      if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) finish('Connexion interrompue. Tu peux réessayer.');
    };
    run.stream.getTracks().forEach(track => pc.addTrack(track, run.stream));
    const channel = pc.createDataChannel('oai-events');
    channel.onopen = () => {
      if (active !== run) return;
      status.textContent = 'Anna est à l’écoute. Essai limité à 3 minutes.';
      channel.send(JSON.stringify({ type: 'response.create', response: { instructions: 'Salue Jean-Philippe en français et invite-le à parler brièvement.' } }));
    };
    channel.onmessage = event => {
      if (active !== run) return;
      try { if (JSON.parse(event.data).type === 'error') status.textContent = 'Anna a rencontré une erreur. Termine et relance si nécessaire.'; } catch { /* Ignore unknown events. */ }
    };
    await pc.setLocalDescription(await pc.createOffer());
    run.timer = setTimeout(() => { if (active === run) finish('Limite de trois minutes atteinte.'); }, LIMIT_MS);
    status.textContent = 'Connexion à OpenAI…';
    const response = await fetch('/local/voice-session', { method: 'POST', headers: { 'Content-Type': 'application/sdp' }, body: pc.localDescription.sdp, signal: run.abort.signal });
    const sdp = await response.text();
    if (active !== run) return;
    if (!response.ok) throw new Error(sdp);
    await pc.setRemoteDescription({ type: 'answer', sdp });
  } catch (error) {
    if (active === run) finish(`Impossible de lancer l’essai : ${error.message}`);
  }
};
