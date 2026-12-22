// Twilio: G.711 μ-law, 8 kHz; Gemini: PCM signed 16-bit LE.
export function decodeMuLaw(byte) {
  const code = (~byte) & 255;
  const sample = (((code & 15) << 3) + 132) << ((code >> 4) & 7);
  return (code & 128) ? 132 - sample : sample - 132;
}

export function encodeMuLaw(value) {
  const negative = value < 0;
  const magnitude = Math.min(32635, Math.abs(Math.round(value))) + 132;
  let exponent = 7;
  while (exponent > 0 && !(magnitude & (1 << (exponent + 7)))) exponent--;
  return (~((negative ? 128 : 0) | (exponent << 4) | ((magnitude >> (exponent + 3)) & 15))) & 255;
}

export function twilioToGemini(payload) {
  const mulaw = Buffer.from(payload, 'base64');
  const pcm = Buffer.alloc(mulaw.length * 4);
  for (let i = 0; i < mulaw.length; i++) {
    const sample = decodeMuLaw(mulaw[i]);
    pcm.writeInt16LE(sample, i * 4);
    pcm.writeInt16LE(sample, i * 4 + 2);
  }
  return pcm.toString('base64');
}

export class GeminiToTwilio {
  #pending = Buffer.alloc(0);
  reset() { this.#pending = Buffer.alloc(0); }
  convert(payload) {
    const input = Buffer.concat([this.#pending, Buffer.from(payload, 'base64')]);
    const count = Math.floor(input.length / 6);
    const output = Buffer.alloc(count);
    for (let i = 0; i < count; i++) {
      const n = i * 6;
      output[i] = encodeMuLaw((input.readInt16LE(n) + input.readInt16LE(n + 2) + input.readInt16LE(n + 4)) / 3);
    }
    this.#pending = input.subarray(count * 6);
    return output.toString('base64');
  }
}
