import { PAINTS, STREET_IDS, type CarStats } from './cars';
import { HEAD_START_TICKS, TICK_HZ } from './constants';
import { encodeInput, NEUTRAL } from './input';
import { angNorm, clamp, datan2, dlen, mulberry32 } from './math';
import type { CarState } from './physics';
import { ChaseSim, GetawaySim, statsOf } from './session';
import type { Pose, World } from './world';

export interface BotRun { seed: number; carId: string; color: string; inputs: number[]; ticks: number; track: Pose[] }

/** Steering and braking towards a point, as a quantised input code. */
function driveTowards(c: CarState, tx: number, tz: number, brakeK: number, isLast: boolean, wantNitro: boolean): number {
  const dx = tx - c.x, dz = tz - c.z, dist = dlen(dx, dz);
  const diff = angNorm(datan2(dx, dz) - c.h), steer = clamp(-diff * 2.4, -1, 1);
  let brake = false;
  if (!isLast && dist < c.speed * brakeK && c.speed > 22) brake = true;
  if (Math.abs(diff) > 0.7 && c.speed > 16) brake = true;
  return encodeInput(steer, brake, wantNitro && c.nitro >= 1 && Math.abs(diff) < 0.1 && dist > 120);
}

/**
 * A "test driver": drives a random monotone route through the grid to the exit.
 * Used to fill the Most Wanted board before real players exist, and in tests.
 * Returns null if this seed's route does not escape in time.
 */
export interface BotOptions {
  /** Drive this car instead of a random street car. */
  carId?: string;
  /** Override the car's stats (story rivals are tuned per chapter). */
  stats?: CarStats;
  /** 0..1: later braking and sharper lines. Default derives from the seed. */
  skill?: number;
}

export function generateBotRun(world: World, seed: number, opts: BotOptions = {}): BotRun | null {
  const rnd = mulberry32(seed), { rc, nb, exit } = world;
  let i = 0, j = 0;
  const pts: [number, number][] = [[rc(0), rc(0)]];
  while (i < nb || j < nb) {
    if (i < nb && (j >= nb || rnd() < 0.5)) i++; else j++;
    pts.push([rc(i), rc(j)]);
  }
  pts.push([exit.x + 12, rc(nb)]);
  const wp: [number, number][] = [];
  for (let k = 1; k < pts.length - 1; k++) {
    const a = pts[k - 1], b = pts[k], d = pts[k + 1];
    if (Math.sign(b[0] - a[0]) !== Math.sign(d[0] - b[0]) || Math.sign(b[1] - a[1]) !== Math.sign(d[1] - b[1])) wp.push(b);
  }
  wp.push(pts[pts.length - 1]);
  let brakeK = 0.5 + rnd() * 0.3;
  let carId = STREET_IDS[1 + Math.floor(rnd() * (STREET_IDS.length - 1))];
  const color = PAINTS[Math.floor(rnd() * PAINTS.length)];
  if (opts.skill !== undefined) brakeK = 0.8 - 0.35 * opts.skill;
  if (opts.carId) carId = opts.carId;
  const sim = new GetawaySim(world, opts.stats ?? statsOf(carId));
  let w = 0, backUp = 0, lastX = sim.car.x, lastZ = sim.car.z;
  while (!sim.result) {
    const c = sim.car, tg = wp[w];
    if (dlen(tg[0] - c.x, tg[1] - c.z) < 7 && w < wp.length - 1) { w++; continue; }
    if (backUp > 0) {
      // reverse out, steering the nose back towards the target
      backUp--;
      const diff = angNorm(datan2(tg[0] - c.x, tg[1] - c.z) - c.h);
      sim.step(encodeInput(clamp(diff * 2.4, -1, 1), true, false));
      continue;
    }
    // every second, check we actually moved; if not, back up and try again
    if (sim.tick % 60 === 0 && sim.tick > 60) {
      if (dlen(c.x - lastX, c.z - lastZ) < 6) backUp = 75;
      lastX = c.x; lastZ = c.z;
      if (backUp) continue;
    }
    // pure pursuit: aim at a point a little ahead on the road's centre line, not at the corner itself
    const pv = w === 0 ? [world.start.x, world.start.z] : wp[w - 1], sx = tg[0] - pv[0], sz = tg[1] - pv[1], sl = dlen(sx, sz) || 1;
    const along = Math.max(0, ((c.x - pv[0]) * sx + (c.z - pv[1]) * sz) / sl), aim = Math.min(sl, along + 16);
    const ax = pv[0] + (sx / sl) * aim, az = pv[1] + (sz / sl) * aim;
    const code = driveTowards(c, ax, az, brakeK, w === wp.length - 1, true);
    // braking still looks at the real corner
    const dist = dlen(tg[0] - c.x, tg[1] - c.z), late = w < wp.length - 1 && dist < c.speed * brakeK && c.speed > 22;
    sim.step(late ? code | 2 : code);
  }
  if (sim.result !== 'escaped') return null;
  return { seed, carId, color, inputs: sim.inputs, ticks: sim.tick, track: sim.track };
}

/**
 * A simple pursuit driver for a chase: aims at where the robber will be shortly.
 * Used by tests, and later for AI cops in single-player.
 */
export function copInput(sim: ChaseSim, lookAheadTicks = 30): number {
  if (sim.tick < HEAD_START_TICKS) return NEUTRAL;
  const target = sim.robberAt(sim.tick + lookAheadTicks);
  return driveTowards(sim.car, target.x, target.z, 0.35, true, true);
}

export const BOT_NAMES = ['Viper', 'Nova', 'Rook', 'Jinx', 'Kade', 'Mara'];
export const ticksToSeconds = (ticks: number): number => ticks / TICK_HZ;
