import { angNorm, dcos, dsin, dlen } from './math';
import { DT } from './constants';
import type { CarStats } from './cars';
import type { TickInput } from './input';
import { nearSolids, trafficPos, type World } from './world';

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
const REVERSE_MAX = 12;
/** Car body: two circles of this radius, AXLE metres ahead of and behind the centre. */
const BODY_R = 1.0, AXLE = 1.25;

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
  if (inp.brake && !drift) {
    // brake; once stopped, holding brake reverses (so you can always back out)
    if (c.speed > 0.3) c.speed = Math.max(0, c.speed - 50 * DT);
    else c.speed = Math.max(-REVERSE_MAX, c.speed - 14 * DT);
  } else if (drift) c.speed = Math.max(0, c.speed - 10 * DT);
  else if (c.speed < maxS) c.speed = Math.min(maxS, c.speed + (boosting ? 40 : 22) * st.nitro * DT);
  else c.speed = Math.max(maxS, c.speed - 26 * DT);
  c.steerS += (inp.steer - c.steerS) * Math.min(1, DT * 11);
  const sf = Math.min(1, Math.abs(c.speed) / 50);
  const rate = (drift ? 2.85 : 2.45 - 1.05 * sf) * st.handling * Math.max(-1, Math.min(1, c.speed / 5));
  c.h = angNorm(c.h - c.steerS * rate * DT);
  const fx = dsin(c.h), fz = dcos(c.h), k = Math.min(1, (drift ? 2.0 : 7.5 * st.handling) * DT);
  c.vx += (fx * c.speed - c.vx) * k;
  c.vz += (fz * c.speed - c.vz) * k;
  c.x += c.vx * DT;
  c.z += c.vz * DT;
  c.drift = drift;
  if (drift && c.speed > 25) { c.driftT += DT; c.nitro = Math.min(1, c.nitro + 0.11 * st.nitro * DT); }
  else c.driftT = 0;

  // Body: two circles along the car (front and rear axle), so long cars hit
  // things where they visibly are, not inside an oversized ring.
  let touched = false;
  for (const k of [AXLE, -AXLE]) {
    const near = nearSolids(world, c.x + fx * k, c.z + fz * k);
    for (const bi of near.boxes) {
      const b = world.solids[bi], px = c.x + fx * k, pz = c.z + fz * k, R = BODY_R;
      if (px > b.x0 - R && px < b.x1 + R && pz > b.z0 - R && pz < b.z1 + R) {
        // closest point on the box
        const qx = Math.max(b.x0, Math.min(px, b.x1)), qz = Math.max(b.z0, Math.min(pz, b.z1));
        let dx = px - qx, dz = pz - qz, d = Math.sqrt(dx * dx + dz * dz);
        if (d >= R) continue;
        if (d === 0) {
          // centre inside the box: push out along the shallowest side
          const pl = px - b.x0, pr = b.x1 - px, pd = pz - b.z0, pu = b.z1 - pz, m = Math.min(pl, pr, pd, pu);
          if (m === pl) { dx = -1; dz = 0; d = -pl; } else if (m === pr) { dx = 1; dz = 0; d = -pr; } else if (m === pd) { dx = 0; dz = -1; d = -pd; } else { dx = 0; dz = 1; d = -pu; }
          c.x += dx * (R - d); c.z += dz * (R - d);
          wallHit(c, dx, dz, ev); touched = true;
          continue;
        }
        const nx = dx / d, nz = dz / d;
        c.x += nx * (R - d); c.z += nz * (R - d);
        wallHit(c, nx, nz, ev); touched = true;
      }
    }
    for (const pi of near.posts) {
      const p = world.posts[pi], px = c.x + fx * k, pz = c.z + fz * k, dx = px - p.x, dz = pz - p.z, min = p.r + BODY_R, d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2), nx = d > 0 ? dx / d : 1, nz = d > 0 ? dz / d : 0;
      c.x += nx * (min - d); c.z += nz * (min - d);
      wallHit(c, nx, nz, ev); touched = true;
    }
  }
  // Pressed against something: forward speed cannot exceed how fast you are really moving forward.
  if (touched && c.speed > 0) c.speed = Math.min(c.speed, Math.max(0, c.vx * fx + c.vz * fz) + 2);

  if (c.crashCd > 0) c.crashCd -= DT;
  const traffic = world.traffic;
  for (let i = 0; i < traffic.length; i++) {
    const tc = traffic[i], p = trafficPos(tc, t), cdx = c.x - p.x, cdz = c.z - p.z;
    if (cdx * cdx + cdz * cdz > 100) continue;
    // both cars as two-circle bodies; find the closest pair
    const tfx = tc.axis === 'x' ? tc.dir : 0, tfz = tc.axis === 'z' ? tc.dir : 0;
    let best = 1e9, bnx = 0, bnz = 0;
    for (const a of [AXLE, -AXLE]) for (const b of [AXLE, -AXLE]) {
      const dx = c.x + fx * a - (p.x + tfx * b), dz = c.z + fz * a - (p.z + tfz * b), d = Math.sqrt(dx * dx + dz * dz);
      if (d < best) { best = d; bnx = d > 0 ? dx / d : 1; bnz = d > 0 ? dz / d : 0; }
    }
    const contact = 2 * BODY_R;
    if (best < contact) {
      // separate exactly to contact, so the car never jumps
      c.x += bnx * (contact - best); c.z += bnz * (contact - best);
      const vn = c.vx * bnx + c.vz * bnz;
      if (vn < 0) { c.vx -= 1.6 * vn * bnx; c.vz -= 1.6 * vn * bnz; }
      if (c.crashCd <= 0) {
        c.crashCd = 0.6;
        c.speed *= 0.35 + 0.4 * (st.armor ?? 0);
        c.vx += bnx * 4; c.vz += bnz * 4;
        ev?.push('crash');
      }
    } else if (best < contact + 1.8 && c.speed > 28 && !((c.nearMiss.get(i) ?? -1) > tick) && c.crashCd <= 0) {
      c.nearMiss.set(i, tick + 120);
      c.nitro = Math.min(1, c.nitro + 0.25 * st.nitro);
      ev?.push('near');
    }
  }
}

/** Distance between two cars, deterministic. */
export const carDist = (a: { x: number; z: number }, b: { x: number; z: number }): number => dlen(a.x - b.x, a.z - b.z);
