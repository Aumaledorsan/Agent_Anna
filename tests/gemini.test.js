import test from 'node:test';
import assert from 'node:assert/strict';
import { geminiSetup, createGeminiSession } from '../src/gemini-live.js';
test('Identité Gemini Live et périmètre test', () => {
  const config = geminiSetup({}); assert.equal(config.model, 'models/gemini-3.8-live');
  assert.equal(config.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Aoede');
  assert.match(config.systemInstruction.parts[0].text, /aucun agenda/);
});
test('Sans clé Gemini, pas de requête réseau', async () => {
  const response = await createGeminiSession({ env: {}, fetcher: () => assert.fail() }); assert.equal(response.status, 503);
});
test('Jeton temporaire à usage unique, clé jamais exposée au navigateur', async () => {
  const response = await createGeminiSession({ env: { GEMINI_API_KEY: 'secret-test' }, fetcher: async (url, req) => {
    assert.match(url, /v1beta\/auth_tokens$/); assert.equal(req.headers['x-goog-api-key'], 'secret-test');
    assert.equal(JSON.parse(req.body).uses, 1); return Response.json({ name: 'auth_tokens/test' });
  }});
  assert.equal(response.status, 200); const data = await response.json(); assert.equal(data.token, 'auth_tokens/test'); assert.doesNotMatch(JSON.stringify(data), /secret-test/);
});
