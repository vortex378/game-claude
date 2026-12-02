import { CARS, type CarStats } from './cars';
import { CATCH_DIST, HEAD_START_TICKS, TIME_LIMIT_TICKS } from './constants';
import { decodeInput } from './input';
import { carDist, newCarState, stepCar, type CarState, type SimEvent } from './physics';
import type { Pose, World } from './world';

export type GetawayResult = 'escaped' | 'roadblock';
export type ChaseResult = 'busted' | 'gotaway';

/**
 * A getaway (robber) run. The client drives one of these live, one tick at a
 * time; the server feeds the same class the recorded inputs to verify the run.
 */
export class GetawaySim {
  readonly car: CarState;
  tick = 0;
  result: GetawayResult | null = null;
  /** Input code for every simulated tick. */
  readonly inputs: number[] = [];
  /** Pose after every tick; track[0] is the start. Becomes the ghost others chase. */
  readonly track: Pose[] = [];

  constructor(readonly world: World, stats: CarStats) {
    this.car = newCarState(world, stats);
    this.track.push({ x: this.car.x, z: this.car.z, h: this.car.h });
  }

  step(code: number, ev: SimEvent[] | null = null): void {
    if (this.result) return;
    stepCar(this.world, this.car, decodeInput(code), this.tick, false, ev);
    this.inputs.push(code);
    this.tick++;
    const c = this.car;
    this.track.push({ x: c.x, z: c.z, h: c.h });
    if (c.x > this.world.exit.x) this.result = 'escaped';
    else if (this.tick > TIME_LIMIT_TICKS) this.result = 'roadblock';
  }
}

/** A chase: the player (cop) against a recorded getaway track. */
export class ChaseSim {
  readonly car: CarState;
  tick = 0;
  result: ChaseResult | null = null;
  readonly inputs: number[] = [];

  constructor(readonly world: World, stats: CarStats, readonly target: readonly Pose[]) {
    if (target.length < 2) throw new Error('target track too short');
    this.car = newCarState(world, stats);
  }

  /** Ticks the robber needs to escape. */
  get targetTicks(): number { return this.target.length - 1; }

  /** Robber pose at a tick (holds the last pose once escaped). */
  robberAt(tick: number): Pose {
    return this.target[Math.max(0, Math.min(tick, this.target.length - 1))];
  }

  step(code: number, ev: SimEvent[] | null = null): void {
    if (this.result) return;
    if (this.tick >= HEAD_START_TICKS) stepCar(this.world, this.car, decodeInput(code), this.tick, true, ev);
    this.inputs.push(code);
    this.tick++;
    if (this.tick >= HEAD_START_TICKS && carDist(this.car, this.robberAt(this.tick)) < CATCH_DIST) this.result = 'busted';
    else if (this.tick >= this.targetTicks) this.result = 'gotaway';
  }
}

export function statsOf(carId: string): CarStats {
  return CARS[carId]?.stats ?? CARS.vanta.stats;
}

export interface VerifiedGetaway { result: GetawayResult; ticks: number; track: Pose[] }

/**
 * Re-simulate a recorded getaway. Returns null if the inputs do not end exactly
 * when the run finishes (a truncated or padded replay is rejected).
 */
export function verifyGetaway(world: World, carId: string, inputs: readonly number[]): VerifiedGetaway | null {
  const sim = new GetawaySim(world, statsOf(carId));
  for (const code of inputs) {
    if (sim.result) return null;
    sim.step(code);
  }
  if (!sim.result) return null;
  return { result: sim.result, ticks: sim.tick, track: sim.track };
}

export function verifyChase(world: World, copCarId: string, target: readonly Pose[], inputs: readonly number[]): { result: ChaseResult; ticks: number } | null {
  const sim = new ChaseSim(world, statsOf(copCarId), target);
  for (const code of inputs) {
    if (sim.result) return null;
    sim.step(code);
  }
  if (!sim.result) return null;
  return { result: sim.result, ticks: sim.tick };
}

/** Rebuild a getaway track from its inputs (used to load ghosts). */
export function trackFromInputs(world: World, carId: string, inputs: readonly number[]): Pose[] | null {
  return verifyGetaway(world, carId, inputs)?.track ?? null;
}

/** Interpolated pose between ticks, for smooth rendering at any frame rate. */
export function poseAt(track: readonly Pose[], tickF: number): Pose {
  const n = track.length - 1;
  if (tickF <= 0) return track[0];
  if (tickF >= n) return track[n];
  const i = Math.floor(tickF), u = tickF - i, a = track[i], b = track[i + 1];
  let dh = b.h - a.h;
  if (dh > Math.PI) dh -= 2 * Math.PI; else if (dh < -Math.PI) dh += 2 * Math.PI;
  return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, h: a.h + dh * u };
}
