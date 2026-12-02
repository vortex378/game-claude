import { describe, expect, it } from 'vitest';
import { datan2, dcos, dsin, mulberry32 } from '../src/math';

describe('deterministic math', () => {
  it('sin and cos match Math within 1e-9 over a wide range', () => {
    const r = mulberry32(1);
    for (let i = 0; i < 20000; i++) {
      const x = (r() - 0.5) * 200;
      expect(Math.abs(dsin(x) - Math.sin(x))).toBeLessThan(1e-9);
      expect(Math.abs(dcos(x) - Math.cos(x))).toBeLessThan(1e-9);
    }
  });

  it('atan2 matches Math.atan2 within 1e-9 in every quadrant', () => {
    const r = mulberry32(2);
    for (let i = 0; i < 20000; i++) {
      const y = (r() - 0.5) * 100, x = (r() - 0.5) * 100;
      expect(Math.abs(datan2(y, x) - Math.atan2(y, x))).toBeLessThan(1e-9);
    }
    expect(datan2(0, 0)).toBe(0);
    expect(datan2(1, 0)).toBeCloseTo(Math.PI / 2, 12);
    expect(datan2(-1, 0)).toBeCloseTo(-Math.PI / 2, 12);
    expect(datan2(0, -1)).toBeCloseTo(Math.PI, 12);
  });

  it('mulberry32 is reproducible', () => {
    const a = mulberry32(42), b = mulberry32(42);
    for (let i = 0; i < 100; i++) expect(a()).toBe(b());
  });
});
