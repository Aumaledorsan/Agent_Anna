import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceSession, createVoiceSession } from '../src/realtime.js';

test('Configuration vocale économique et garde-fou du prototype', () => {
  const config = voiceSession({});
  assert.equal(config.model, 'gpt-realtime-2.1-mini');
  assert.equal(config.audio.output.voice, 'marin');
  assert.match(config.instructions, /aucun agenda/);
});
test('Sans clé, aucune requête externe ne part', async () => {
  const result = await createVoiceSession('v=0\r\n', { env: {}, fetcher: () => assert.fail('appel externe') });
  assert.equal(result.status, 503);
});
test('Offre SDP et configuration transmises avec la clé côté serveur seulement', async () => {
  const result = await createVoiceSession('v=0\r\n', { env: { OPENAI_API_KEY: 'fake-test-secret' }, fetcher: async (url, request) => {
    assert.equal(url, 'https://api.openai.com/v1/realtime/calls');
    assert.equal(request.headers.Authorization, 'Bearer fake-test-secret');
    assert.equal(request.body.get('sdp'), 'v=0\r\n');
    assert.equal(JSON.parse(request.body.get('session')).model, 'gpt-realtime-2.1-mini');
    return new Response('v=0\r\n');
  }});
  assert.equal(result.status, 200);
  assert.equal(await result.text(), 'v=0\r\n');
});
test('Erreur fournisseur : le détail sensible reste absent', async () => {
  const result = await createVoiceSession('v=0\r\n', { env: { OPENAI_API_KEY: 'fake-test-secret' }, fetcher: async () => new Response('secret details', {status: 401}) });
  assert.equal(result.status, 502);
  assert.doesNotMatch(await result.text(), /secret details/);
});
