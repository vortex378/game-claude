import { angNorm, dcos, dsin, dlen } from './math';
import { DT } from './constants';
import type { CarStats } from './cars';
import type { TickInput } from './input';
import { trafficPos, type World } from './world';

export type SimEvent = 'boost' | 'crash' | 'near' | 'wall' | 'scrape';

export interface CarState {
  x: number; z: number; h: number;
  vx: number; vz: number;
  speed: number;
  /** Smoothed steering (-1..1). */
  steerS: number;
  /** Nitro tank 0..1; a full tank can be fired. */
  nitro: number;
  /** Seconds of boost left. */
  boostT: number;
  /** Seconds before another traffic crash can register. */
  crashCd: number;
  /** Traffic index -> tick until which a near miss with it cannot pay again. */
  nearMiss: Map<number, number>;
  drift: boolean;
  /** Seconds the current drift has lasted. */
  driftT: number;
  stats: CarStats;
}

const COP_SPEED_BONUS = 52.5 / 50;
const CAR_RADIUS = 1.8;

export function newCarState(world: World, stats: CarStats): CarState {
  const s = world.start;
  return { x: s.x, z: s.z, h: s.h, vx: 0, vz: 0, speed: 0, steerS: 0, nitro: stats.nitroStart ?? 0.35, boostT: 0, crashCd: 0, nearMiss: new Map(), drift: false, driftT: 0, stats };
}

function wallHit(c: CarState, nx: number, nz: number, ev: SimEvent[] | null): void {
  const vn = c.vx * nx + c.vz * nz;
  if (vn >= 0) return;
  c.vx -= nx * vn * 1.25;
  c.vz -= nz * vn * 1.25;
  if (-vn > 9) { c.speed *= 0.55 + 0.3 * (c.stats.armor ?? 0); ev?.push('wall'); }
  else { c.speed *= 0.97; if (-vn > 3) ev?.push('scrape'); }
}

/**
 * Advance one car by one fixed step. `tick` is the tick being simulated (traffic
 * is evaluated at tick * DT). Deterministic: only uses ./math functions.
 */
export function stepCar(world: World, c: CarState, inp: TickInput, tick: number, isCop: boolean, ev: SimEvent[] | null): void {
  const st = c.stats, t = tick * DT;
  const base = 50 * (isCop ? COP_SPEED_BONUS : 1) * st.speed;
  if (inp.nitro && c.nitro >= 1 && c.boostT <= 0) { c.boostT = st.boostSec ?? 2.6; c.nitro = 0; ev?.push('boost'); }
  const boosting = c.boostT > 0;
  if (boosting) c.boostT -= DT;
  const maxS = base * (boosting ? 1.42 : 1);
  const drift = inp.brake && Math.abs(inp.steer) > 0.25 && c.speed > 16;
  if (inp.brake && !drift) c.speed = Math.max(0, c.speed - 50 * DT);
  else if (drift) c.speed = Math.max(0, c.speed - 10 * DT);
  else if (c.speed < maxS) c.speed = Math.min(maxS, c.speed + (boosting ? 40 : 22) * st.nitro * DT);
  else c.speed = Math.max(maxS, c.speed - 26 * DT);
  c.steerS += (inp.steer - c.steerS) * Math.min(1, DT * 11);
  const sf = Math.min(1, c.speed / 50);
  const rate = (drift ? 2.85 : 2.45 - 1.05 * sf) * st.handling * Math.min(1, c.speed / 5);
  c.h = angNorm(c.h - c.steerS * rate * DT);
  const fx = dsin(c.h), fz = dcos(c.h), k = Math.min(1, (drift ? 2.0 : 7.5 * st.handling) * DT);
  c.vx += (fx * c.speed - c.vx) * k;
  c.vz += (fz * c.speed - c.vz) * k;
  c.x += c.vx * DT;
  c.z += c.vz * DT;
  c.drift = drift;
  if (drift && c.speed > 25) { c.driftT += DT; c.nitro = Math.min(1, c.nitro + 0.11 * st.nitro * DT); }
  else c.driftT = 0;

  const R = CAR_RADIUS;
  for (const b of world.solids) {
    if (c.x > b.x0 - R && c.x < b.x1 + R && c.z > b.z0 - R && c.z < b.z1 + R) {
      const pl = c.x - (b.x0 - R), pr = (b.x1 + R) - c.x, pd = c.z - (b.z0 - R), pu = (b.z1 + R) - c.z, m = Math.min(pl, pr, pd, pu);
      let nx = 0, nz = 0;
      if (m === pl) { c.x = b.x0 - R; nx = -1; }
      else if (m === pr) { c.x = b.x1 + R; nx = 1; }
      else if (m === pd) { c.z = b.z0 - R; nz = -1; }
      else { c.z = b.z1 + R; nz = 1; }
      wallHit(c, nx, nz, ev);
    }
  }
  const { half, road, exit } = world;
  const inGap = Math.abs(c.z - exit.z) < road / 2 - 1;
  if (c.x < -half + R) { c.x = -half + R; wallHit(c, 1, 0, ev); }
  if (c.z < -half + R) { c.z = -half + R; wallHit(c, 0, 1, ev); }
  if (c.z > half - R) { c.z = half - R; wallHit(c, 0, -1, ev); }
  if (c.x > half - R && !inGap && c.x < half + 2) { c.x = half - R; wallHit(c, -1, 0, ev); }
  if (c.x > half) {
    if (c.z > exit.z + road / 2 - R) { c.z = exit.z + road / 2 - R; wallHit(c, 0, -1, ev); }
    if (c.z < exit.z - road / 2 + R) { c.z = exit.z - road / 2 + R; wallHit(c, 0, 1, ev); }
  }

  if (c.crashCd > 0) c.crashCd -= DT;
  const traffic = world.traffic;
  for (let i = 0; i < traffic.length; i++) {
    const p = trafficPos(traffic[i], t), dx = c.x - p.x, dz = c.z - p.z, d2 = dx * dx + dz * dz;
    if (d2 > 64) continue;
    const d = Math.sqrt(d2);
    if (d < 4.1) {
      if (c.crashCd <= 0) {
        c.crashCd = 0.6;
        c.speed *= 0.35 + 0.4 * (st.armor ?? 0);
        const nx = dx / (d || 1), nz = dz / (d || 1);
        c.x = p.x + nx * 4.2; c.z = p.z + nz * 4.2;
        c.vx = nx * 9; c.vz = nz * 9;
        ev?.push('crash');
      }
    } else if (d < 7.2 && c.speed > 28 && !((c.nearMiss.get(i) ?? -1) > tick) && c.crashCd <= 0) {
      c.nearMiss.set(i, tick + 120);
      c.nitro = Math.min(1, c.nitro + 0.25 * st.nitro);
      ev?.push('near');
    }
  }
}

/** Distance between two cars, deterministic. */
export const carDist = (a: { x: number; z: number }, b: { x: number; z: number }): number => dlen(a.x - b.x, a.z - b.z);
