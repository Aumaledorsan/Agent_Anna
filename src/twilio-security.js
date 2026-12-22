import twilio from 'twilio';
import { createHmac, timingSafeEqual } from 'node:crypto';

export function telephoneConfig(env = process.env) {
  const base = env.ANNA_PUBLIC_URL?.replace(/\/$/, '');
  if (!base || !/^https:\/\/[a-z0-9.-]+$/i.test(base) || !/^AC[a-f0-9]{32}$/i.test(env.TWILIO_ACCOUNT_SID ?? '') || !env.TWILIO_AUTH_TOKEN || !/^\+[1-9]\d{7,14}$/.test(env.ANNA_OWNER_PHONE ?? '') || !/^\+[1-9]\d{7,14}$/.test(env.TWILIO_PHONE_NUMBER ?? '') || !/^\d{6}$/.test(env.ANNA_CALL_PIN ?? '') || (env.ANNA_STREAM_SECRET?.length ?? 0) < 32 || !env.GEMINI_API_KEY) return null;
  const requested = Number(env.ANNA_MAX_CALL_SECONDS || 180);
  return { base, ws: base.replace(/^https:/, 'wss:') + '/api/twilio-media', account: env.TWILIO_ACCOUNT_SID, auth: env.TWILIO_AUTH_TOKEN, owner: env.ANNA_OWNER_PHONE, phone: env.TWILIO_PHONE_NUMBER, pin: env.ANNA_CALL_PIN, secret: env.ANNA_STREAM_SECRET, maxSeconds: Number.isInteger(requested) && requested >= 30 && requested <= 240 ? requested : 180 };
}
function equal(a, b) {
  const x = Buffer.from(String(a ?? '')), y = Buffer.from(String(b ?? ''));
  return x.length === y.length && timingSafeEqual(x, y);
}
export function authorizedCaller(config, params) {
  return params.AccountSid === config.account && params.From === config.owner && params.To === config.phone && /^CA[a-f0-9]{32}$/i.test(params.CallSid ?? '') && params.Direction === 'inbound';
}
export function validPin(config, digits) { return equal(config.pin, digits); }
export function verifyWebhook(config, signature, path, params) {
  return typeof signature === 'string' && twilio.validateRequest(config.auth, signature, config.base + path, params);
}
export function verifyUpgrade(config, signature) {
  if (typeof signature !== 'string') return false;
  const https = config.ws.replace(/^wss:/, 'https:');
  return [config.ws, https, config.ws + '/', https + '/'].some(url => twilio.validateRequest(config.auth, signature, url, {}));
}
export function issueTicket(config, callSid, now = Date.now()) {
  const expiration = now + 60_000;
  const text = `${callSid}.${expiration}`;
  const mac = createHmac('sha256', config.secret).update(text).digest('base64url');
  return `${expiration}.${mac}`;
}
export function verifyTicket(config, callSid, ticket, now = Date.now()) {
  if (typeof ticket !== 'string') return false;
  const [expiration, mac, extra] = ticket.split('.');
  const expires = Number(expiration);
  if (extra !== undefined || !Number.isSafeInteger(expires) || expires < now || expires > now + 60_000 || !mac) return false;
  return equal(mac, createHmac('sha256', config.secret).update(`${callSid}.${expiration}`).digest('base64url'));
}
