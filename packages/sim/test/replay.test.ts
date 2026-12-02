import { describe, expect, it } from 'vitest';
import { decodeInput, encodeInput, MAX_CODE } from '../src/input';
import { decodeReplay, encodeReplay } from '../src/replay';
import { mulberry32 } from '../src/math';

describe('input codes', () => {
  it('round-trips every code', () => {
    for (let code = 0; code <= MAX_CODE; code++) {
      const i = decodeInput(code);
      expect(encodeInput(i.steer, i.brake, i.nitro)).toBe(code);
    }
  });
  it('quantises and clamps steering', () => {
    expect(decodeInput(encodeInput(0.49, false, false)).steer).toBe(0.5);
    expect(decodeInput(encodeInput(7, false, false)).steer).toBe(1);
    expect(decodeInput(encodeInput(-7, true, true))).toEqual({ steer: -1, brake: true, nitro: true });
  });
});

describe('replay codec', () => {
  it('round-trips random input streams of many lengths', () => {
    const r = mulberry32(7);
    for (let len = 0; len < 300; len += 7) {
      const codes: number[] = [];
      let c = 0;
      for (let i = 0; i < len; i++) { if (r() < 0.2) c = Math.floor(r() * (MAX_CODE + 1)); codes.push(c); }
      expect(decodeReplay(encodeReplay(codes), 10000)).toEqual(codes);
    }
  });
  it('round-trips long runs (varint > 1 byte)', () => {
    const codes = new Array(5000).fill(34);
    const s = encodeReplay(codes);
    expect(s.length).toBeLessThan(12);
    expect(decodeReplay(s, 5000)).toEqual(codes);
  });
  it('rejects malformed or oversized input', () => {
    expect(decodeReplay(123, 10)).toBeNull();
    expect(decodeReplay('nope', 10)).toBeNull();
    expect(decodeReplay('r1.***', 10)).toBeNull();
    expect(decodeReplay(encodeReplay(new Array(11).fill(1)), 10)).toBeNull();
    expect(decodeReplay(encodeReplay([MAX_CODE + 1]), 10)).toBeNull();
    expect(decodeReplay('r1.A', 10)).toBeNull();
  });
});
