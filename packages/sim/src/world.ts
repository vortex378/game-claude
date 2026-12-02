import { mulberry32 } from './math';

/** Axis-aligned solid box on the ground plane (buildings, plaza fountains, parked cars). */
export interface Box { x0: number; x1: number; z0: number; z1: number }

export interface ParkedCar { x: number; z: number; h: number; type: number; col: number }

/** A traffic car loops forever along one lane. Its position is a pure function of time. */
export interface TrafficCar { axis: 'x' | 'z'; dir: 1 | -1; lane: number; s0: number; v: number; span: number; type: number; col: number }

export interface Pose { x: number; z: number; h: number }

export interface World {
  /** Identifies the layout. Runs recorded in one world cannot be replayed in another. */
  id: string;
  block: number;
  road: number;
  /** Blocks per side. */
  nb: number;
  /** Half the city width, in metres. */
  half: number;
  /** Centre line of road i (0..nb). */
  rc: (i: number) => number;
  start: Pose;
  exit: { x: number; z: number };
  plazas: ReadonlySet<string>;
  solids: readonly Box[];
  parked: readonly ParkedCar[];
  traffic: readonly TrafficCar[];
}

/** The first city: a 6x6 grid of blocks with four open plazas, exit at the top-right edge. */
export function createDowntown(): World {
  const block = 60, road = 18, nb = 6;
  const half = (nb * block + (nb + 1) * road) / 2;
  const rc = (i: number) => -half + road / 2 + i * (block + road);
  const plazas = new Set(['1,3', '3,1', '4,4', '2,0']);
  const solids: Box[] = [];
  for (let i = 0; i < nb; i++) for (let j = 0; j < nb; j++) {
    const x0 = rc(i) + road / 2, x1 = rc(i + 1) - road / 2, z0 = rc(j) + road / 2, z1 = rc(j + 1) - road / 2;
    if (plazas.has(i + ',' + j)) {
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      solids.push({ x0: cx - 6, x1: cx + 6, z0: cz - 6, z1: cz + 6 });
    } else solids.push({ x0, x1, z0, z1 });
  }

  // Parked cars along the kerbs. Same for every player, so they are part of the course.
  const parked: ParkedCar[] = [];
  {
    const r = mulberry32(5150);
    for (let i = 0; i <= nb; i++) for (let j = 0; j < nb; j++) for (const axis of ['z', 'x'] as const) for (const side of [1, -1]) {
      if (r() < 0.55) continue;
      const a = rc(j) + road / 2 + 14, b = rc(j + 1) - road / 2 - 14, s = a + r() * (b - a - 6), lane = rc(i) + side * 7.4, n = 1 + (r() < 0.45 ? 1 : 0);
      for (let k = 0; k < n; k++) {
        const along = s + k * 6.2;
        if (along > b) break;
        const p: ParkedCar = axis === 'z'
          ? { x: lane, z: along, h: r() < 0.5 ? 0 : Math.PI, type: 0, col: 0 }
          : { x: along, z: lane, h: r() < 0.5 ? Math.PI / 2 : -Math.PI / 2, type: 0, col: 0 };
        p.type = Math.floor(r() * 4);
        p.col = Math.floor(r() * 1000);
        parked.push(p);
        solids.push(axis === 'z'
          ? { x0: lane - 1.1, x1: lane + 1.1, z0: along - 2.4, z1: along + 2.4 }
          : { x0: along - 2.4, x1: along + 2.4, z0: lane - 1.1, z1: lane + 1.1 });
      }
    }
  }

  const traffic: TrafficCar[] = [];
  {
    const r = mulberry32(90210), span = 2 * half + 40;
    for (let i = 0; i <= nb; i++) for (const axis of ['z', 'x'] as const) for (const dir of [1, -1] as const) {
      const lane = rc(i) + (axis === 'z' ? dir * 4.5 : -dir * 4.5), n = 2 + (r() < 0.5 ? 1 : 0);
      for (let k = 0; k < n; k++) traffic.push({ axis, dir, lane, s0: r() * span, v: 13 + r() * 8, span, type: Math.floor(r() * 4), col: Math.floor(r() * 1000) });
    }
  }

  return {
    id: 'downtown-1',
    block, road, nb, half, rc,
    start: { x: rc(0), z: rc(0), h: 0 },
    exit: { x: half + 10, z: rc(6) },
    plazas, solids, parked, traffic,
  };
}

/** Where a traffic car is at time t (seconds). */
export function trafficPos(c: TrafficCar, t: number): Pose {
  let s = (c.s0 + c.dir * c.v * t) % c.span;
  if (s < 0) s += c.span;
  s -= c.span / 2;
  return c.axis === 'z'
    ? { x: c.lane, z: s, h: c.dir > 0 ? 0 : Math.PI }
    : { x: s, z: c.lane, h: c.dir > 0 ? Math.PI / 2 : -Math.PI / 2 };
}

let downtown: World | null = null;
/** Shared instance; worlds are immutable. */
export function getWorld(id: string): World | null {
  if (id === 'downtown-1') return (downtown ??= createDowntown());
  return null;
}
export const DEFAULT_WORLD = 'downtown-1';
