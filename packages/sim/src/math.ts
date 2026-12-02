/**
 * Deterministic math.
 *
 * Every player's run is re-simulated on the server, and ghosts are replayed on
 * other phones. Basic IEEE-754 arithmetic (+ - * / sqrt) gives identical results
 * on every JavaScript engine, but Math.sin/cos/atan2/hypot do not: V8 (Android),
 * JavaScriptCore (iPhone) and the server may differ in the last bits, and over
 * thousands of physics steps that drift changes who wins. So the simulation only
 * uses the functions in this file, which are built from exact operations.
 */
export const PI = Math.PI;
const TAU = 2 * PI;
const HALF_PI = PI / 2;

const S3 = -1 / 6, S5 = 1 / 120, S7 = -1 / 5040, S9 = 1 / 362880, S11 = -1 / 39916800, S13 = 1 / 6227020800;

/** sin(x), error below 1e-10 for any finite x. */
export function dsin(x: number): number {
  x = x - Math.round(x / TAU) * TAU;
  if (x > HALF_PI) x = PI - x;
  else if (x < -HALF_PI) x = -PI - x;
  const x2 = x * x;
  return x * (1 + x2 * (S3 + x2 * (S5 + x2 * (S7 + x2 * (S9 + x2 * (S11 + x2 * S13))))));
}

/** cos(x), error below 1e-10. */
export function dcos(x: number): number {
  return dsin(x + HALF_PI);
}

/** atan(z) for |z| <= 1 via two half-angle reductions and a Taylor series. */
function datanUnit(z: number): number {
  z = z / (1 + Math.sqrt(1 + z * z));
  z = z / (1 + Math.sqrt(1 + z * z));
  const z2 = z * z;
  let term = z, sum = z;
  for (let k = 3; k <= 19; k += 2) {
    term = -term * z2;
    sum += term / k;
  }
  return 4 * sum;
}

/** atan2(y, x), error below 1e-10. */
export function datan2(y: number, x: number): number {
  if (x === 0 && y === 0) return 0;
  if (Math.abs(y) <= Math.abs(x)) {
    const a = datanUnit(y / x);
    if (x > 0) return a;
    return y >= 0 ? a + PI : a - PI;
  }
  return (y > 0 ? HALF_PI : -HALF_PI) - datanUnit(x / y);
}

/** Length of (x, y) without Math.hypot, which is not exactly rounded everywhere. */
export function dlen(x: number, y: number): number {
  return Math.sqrt(x * x + y * y);
}

export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

/** Wrap an angle to [-PI, PI]. */
export function angNorm(a: number): number {
  while (a > PI) a -= TAU;
  while (a < -PI) a += TAU;
  return a;
}

/** Small, fast, deterministic PRNG (mulberry32). Returns floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
