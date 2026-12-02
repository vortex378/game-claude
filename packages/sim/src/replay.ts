import { MAX_CODE } from './input';

/**
 * Replay = one input code per tick. Stored as run-length pairs (code, count),
 * varint-encoded, then base64url. A typical 40 s getaway is a few hundred bytes.
 * Format: "r1." + base64url(bytes).
 */
const PREFIX = 'r1.';
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_INV = new Map([...B64].map((ch, i) => [ch, i]));

function toBase64Url(bytes: number[]): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    if (b !== undefined) out += B64[(n >> 6) & 63];
    if (c !== undefined) out += B64[n & 63];
  }
  return out;
}

function fromBase64Url(s: string): number[] | null {
  const out: number[] = [];
  for (let i = 0; i < s.length; i += 4) {
    const chunk = s.slice(i, i + 4);
    if (chunk.length === 1) return null;
    let n = 0;
    for (let k = 0; k < 4; k++) {
      const v = k < chunk.length ? B64_INV.get(chunk[k]) : 0;
      if (v === undefined) return null;
      n = (n << 6) | v;
    }
    out.push((n >> 16) & 255);
    if (chunk.length > 2) out.push((n >> 8) & 255);
    if (chunk.length > 3) out.push(n & 255);
  }
  return out;
}

function pushVarint(out: number[], v: number): void {
  while (v >= 128) { out.push((v & 127) | 128); v = Math.floor(v / 128); }
  out.push(v);
}

export function encodeReplay(codes: readonly number[]): string {
  const bytes: number[] = [];
  for (let i = 0; i < codes.length;) {
    const c = codes[i];
    let n = 1;
    while (i + n < codes.length && codes[i + n] === c) n++;
    pushVarint(bytes, c);
    pushVarint(bytes, n);
    i += n;
  }
  return PREFIX + toBase64Url(bytes);
}

/**
 * Decode a replay. Returns null for anything malformed or longer than maxTicks,
 * so untrusted input from the network can be passed straight in.
 */
export function decodeReplay(s: unknown, maxTicks: number): number[] | null {
  if (typeof s !== 'string' || !s.startsWith(PREFIX) || s.length > 200_000) return null;
  const bytes = fromBase64Url(s.slice(PREFIX.length));
  if (!bytes) return null;
  const codes: number[] = [];
  let i = 0;
  const readVarint = (): number | null => {
    let v = 0, mul = 1;
    for (let k = 0; k < 4; k++) {
      if (i >= bytes.length) return null;
      const b = bytes[i++];
      v += (b & 127) * mul;
      if (b < 128) return v;
      mul *= 128;
    }
    return null;
  };
  while (i < bytes.length) {
    const code = readVarint(), n = readVarint();
    if (code === null || n === null || code > MAX_CODE || n < 1) return null;
    if (codes.length + n > maxTicks) return null;
    for (let k = 0; k < n; k++) codes.push(code);
  }
  return codes;
}
