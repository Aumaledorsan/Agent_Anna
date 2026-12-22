import test from 'node:test';
import assert from 'node:assert/strict';
import twilio from 'twilio';
import { handleVoice } from '../api/twilio-voice.js';
import { telephoneConfig, issueTicket, verifyTicket, verifyUpgrade } from '../src/twilio-security.js';
import { decodeMuLaw, encodeMuLaw, twilioToGemini, GeminiToTwilio } from '../src/telephone-audio.js';
import { attachTelephoneBridge } from '../src/telephone-bridge.js';
import { EventEmitter } from 'node:events';

const env = { ANNA_PUBLIC_URL: 'https://anna.example.test', TWILIO_ACCOUNT_SID: 'AC' + 'a'.repeat(32), TWILIO_AUTH_TOKEN: 'test-token', TWILIO_PHONE_NUMBER: '+33111111111', ANNA_OWNER_PHONE: '+33611111111', ANNA_CALL_PIN: '123456', ANNA_STREAM_SECRET: 's'.repeat(32), GEMINI_API_KEY: 'test-key' };
const config = telephoneConfig(env);
const call = { CallSid: 'CA' + 'b'.repeat(32), AccountSid: config.account, Direction: 'inbound', From: config.owner, To: config.phone };
function request(params, suffix = '', valid = true) {
  const url = config.base + '/api/twilio-voice' + suffix;
  const signature = valid ? twilio.getExpectedTwilioSignature(config.auth, url, params) : 'invalid';
  return new Request(url, { method: 'POST', headers: { 'x-twilio-signature': signature, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params) });
}
test('Configuration incomplète : refus fermé', () => assert.equal(telephoneConfig({}), null));
test('Webhook signé uniquement, numéro personnel uniquement', async () => {
  assert.equal((await handleVoice(request(call, '', false), config)).status, 403);
  const denied = await handleVoice(request({ ...call, From: '+33622222222' }), config);
  assert.match(await denied.text(), /Accès refusé/);
  const response = await handleVoice(request(call), config);
  assert.match(await response.text(), /<Gather/);
});
test('PIN requis et validé avant ouverture du flux', async () => {
  const bad = await handleVoice(request({ ...call, Digits: '999999' }, '?pin=1'), config);
  assert.doesNotMatch(await bad.text(), /<Stream/);
  const good = await handleVoice(request({ ...call, Digits: config.pin }, '?pin=1'), config);
  const xml = await good.text(); assert.match(xml, /<Stream/); assert.match(xml, /name="ticket"/); assert.doesNotMatch(xml, /123456/);
});
test('Signature de connexion et ticket expirant lié à CallSid', () => {
  const sig = twilio.getExpectedTwilioSignature(config.auth, config.ws, {});
  assert.ok(verifyUpgrade(config, sig)); assert.ok(!verifyUpgrade(config, 'fake'));
  const ticket = issueTicket(config, call.CallSid, 1000);
  assert.ok(verifyTicket(config, call.CallSid, ticket, 2000));
  assert.ok(!verifyTicket(config, 'another', ticket, 2000));
  assert.ok(!verifyTicket(config, call.CallSid, ticket, 62000));
});
test('Conversion μ-law/PCM : silence, polarité, fréquence et fragments', () => {
  assert.equal(decodeMuLaw(255), 0); assert.equal(encodeMuLaw(0), 255);
  assert.ok(decodeMuLaw(encodeMuLaw(10000)) > 0); assert.ok(decodeMuLaw(encodeMuLaw(-10000)) < 0);
  const incoming = Buffer.from(twilioToGemini(Buffer.alloc(160, 255).toString('base64')), 'base64');
  assert.equal(incoming.length, 640); assert.ok(incoming.every(x => x === 0));
  const converter = new GeminiToTwilio(); const silence = Buffer.alloc(960);
  const a = converter.convert(silence.subarray(0, 5).toString('base64')); assert.equal(a, '');
  const b = Buffer.from(converter.convert(silence.subarray(5).toString('base64')), 'base64');
  assert.equal(b.length, 160); assert.ok(b.every(x => x === 255));
});
test('Pont téléphonique simulé : conversation, interruption, fermeture', () => {
  class FakeSocket extends EventEmitter {
    readyState = 1; bufferedAmount = 0; sent = [];
    send(value) { this.sent.push(JSON.parse(value)); }
    close() { this.readyState = 3; this.emit('close'); }
    receive(value) { this.emit('message', Buffer.from(JSON.stringify(value))); }
  }
  const phone = new FakeSocket(), gemini = new FakeSocket();
  const streamSid = 'MZ' + 'c'.repeat(32);
  const close = attachTelephoneBridge(phone, config, { env, connect: () => gemini });
  try {
    phone.receive({ event: 'start', start: { accountSid: config.account, callSid: call.CallSid, streamSid, mediaFormat: { encoding: 'audio/x-mulaw', sampleRate: 8000, channels: 1 }, customParameters: { ticket: issueTicket(config, call.CallSid) } } });
    gemini.emit('open'); assert.equal(gemini.sent[0].setup.model, 'models/gemini-3.8-live');
    gemini.receive({ setupComplete: {} }); assert.ok(gemini.sent[1].clientContent);
    phone.receive({ event: 'media', streamSid, media: { track: 'inbound', payload: Buffer.alloc(160, 255).toString('base64') } });
    assert.equal(gemini.sent[2].realtimeInput.audio.mimeType, 'audio/pcm;rate=16000');
    gemini.receive({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: Buffer.alloc(960).toString('base64') } }] } } });
    assert.equal(phone.sent[0].event, 'media'); assert.equal(Buffer.from(phone.sent[0].media.payload, 'base64').length, 160);
    gemini.receive({ serverContent: { interrupted: true } }); assert.equal(phone.sent[1].event, 'clear');
    phone.receive({ event: 'stop' }); assert.equal(gemini.readyState, 3);
  } finally { close(); }
});
