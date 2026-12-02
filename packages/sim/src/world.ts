import { mulberry32 } from './math';

/** Axis-aligned solid box on the ground plane (buildings, parked cars, edge barriers). */
export interface Box { x0: number; x1: number; z0: number; z1: number }
/** Round solid (trees, lamp posts, traffic-light posts, fountains). */
export interface Post { x: number; z: number; r: number }

export interface ParkedCar { x: number; z: number; h: number; type: number; col: number }

/** A traffic car loops forever along one lane. Its position is a pure function of time. */
export interface TrafficCar { axis: 'x' | 'z'; dir: 1 | -1; lane: number; s0: number; v: number; span: number; type: number; col: number }

export interface Pose { x: number; z: number; h: number }

/** A building plot. The footprint (w x d) is exactly what you can crash into. */
export interface Lot { x: number; z: number; w: number; d: number; seed: number; ring: number }

/** Spatial hash of solids, so each physics step only tests what is near the car. */
export interface SolidGrid { cell: number; boxes: Map<number, number[]>; posts: Map<number, number[]> }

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
  /** Everything box-shaped you can hit: building footprints, parked cars, edge barriers. */
  solids: readonly Box[];
  /** Everything round you can hit. */
  posts: readonly Post[];
  /** Building plots (rendered as buildings over exactly these footprints). */
  lots: readonly Lot[];
  /** Concrete barriers around the city edge (also in solids). */
  walls: readonly Box[];
  trees: readonly { x: number; z: number; s: number }[];
  lamps: readonly { x: number; z: number; sgn: number }[];
  signals: readonly { x: number; z: number }[];
  parked: readonly ParkedCar[];
  traffic: readonly TrafficCar[];
  grid: SolidGrid;
}

const GRID = 16, GRID_PAD = 3;
const key = (cx: number, cz: number) => cx * 4096 + cz;
function addToGrid(map: Map<number, number[]>, i: number, x0: number, x1: number, z0: number, z1: number): void {
  for (let cx = Math.floor((x0 - GRID_PAD) / GRID); cx <= Math.floor((x1 + GRID_PAD) / GRID); cx++)
    for (let cz = Math.floor((z0 - GRID_PAD) / GRID); cz <= Math.floor((z1 + GRID_PAD) / GRID); cz++) {
      const k = key(cx, cz);
      let a = map.get(k);
      if (!a) map.set(k, (a = []));
      a.push(i);
    }
}
/** Indices of solids near (x, z). */
export function nearSolids(world: World, x: number, z: number): { boxes: readonly number[]; posts: readonly number[] } {
  const k = key(Math.floor(x / GRID), Math.floor(z / GRID));
  return { boxes: world.grid.boxes.get(k) ?? EMPTY, posts: world.grid.posts.get(k) ?? EMPTY };
}
const EMPTY: number[] = [];

/** The first city: a 6x6 grid of blocks with four open plazas, exit on the east edge. */
export function createDowntown(): World {
  const block = 60, road = 18, nb = 6;
  const half = (nb * block + (nb + 1) * road) / 2;
  const rc = (i: number) => -half + road / 2 + i * (block + road);
  const plazas = new Set(['1,3', '3,1', '4,4', '2,0']);
  const exit = { x: half + 10, z: rc(6) };
  const solids: Box[] = [], posts: Post[] = [], lots: Lot[] = [], trees: { x: number; z: number; s: number }[] = [];
  const inside = (x: number, z: number) => Math.abs(x) < half - 0.5 && Math.abs(z) < half - 0.5;

  // Building plots: downtown towers in the middle, smaller plots towards the edge.
  {
    const r = mulberry32(4242), centre = (nb - 1) / 2, inset = 3.5;
    for (let i = 0; i < nb; i++) for (let j = 0; j < nb; j++) {
      const x0 = rc(i) + road / 2, z0 = rc(j) + road / 2, x1 = rc(i + 1) - road / 2, z1 = rc(j + 1) - road / 2, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      if (plazas.has(i + ',' + j)) { posts.push({ x: cx, z: cz, r: 6.4 }); continue; }
      const ring = Math.max(Math.abs(i - centre), Math.abs(j - centre));
      const n = ring < 1 ? (r() < 0.6 ? 1 : 2) : (r() < 0.25 ? 1 : 2), lw = (block - inset * 2) / n;
      for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
        const seed = r() * 100, w = lw - 1.5 - r() * 3, d = lw - 1.5 - r() * 3, x = x0 + inset + lw * a + lw / 2, z = z0 + inset + lw * b + lw / 2;
        lots.push({ x, z, w, d, seed, ring });
        solids.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
      }
      // street trees along the kerbs, gaps near the corners
      for (let t = -block / 2 + 9; t <= block / 2 - 9; t += 12)
        for (const [tx, tz] of [[cx + t, z0 + 1.6], [cx + t, z1 - 1.6], [x0 + 1.6, cz + t], [x1 - 1.6, cz + t]]) if (r() < 0.8) {
          trees.push({ x: tx, z: tz, s: 0.8 + r() * 0.5 });
          posts.push({ x: tx, z: tz, r: 0.35 });
        }
    }
  }
  // Street lamps and traffic lights at every crossing (posts you can hit).
  const lamps: { x: number; z: number; sgn: number }[] = [], signals: { x: number; z: number }[] = [];
  for (let i = 0; i <= nb; i++) for (let j = 0; j <= nb; j++) {
    for (const sgn of [1, -1]) {
      const x = rc(i) + sgn * (road / 2 + 0.9), z = rc(j) + sgn * (road / 2 + 0.9);
      lamps.push({ x, z, sgn });
      if (inside(x, z)) posts.push({ x, z, r: 0.3 });
    }
    const x = rc(i) - road / 2 - 0.8, z = rc(j) + road / 2 + 0.8;
    signals.push({ x, z });
    if (inside(x, z)) posts.push({ x, z, r: 0.25 });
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
        if (!inside(p.x, p.z)) continue;
        parked.push(p);
        solids.push(axis === 'z'
          ? { x0: lane - 1.0, x1: lane + 1.0, z0: along - 2.3, z1: along + 2.3 }
          : { x0: along - 2.3, x1: along + 2.3, z0: lane - 1.0, z1: lane + 1.0 });
      }
    }
  }

  // Concrete barriers around the edge, with the exit gap and a short exit corridor.
  const T = 1.2, E = half + T, ez0 = exit.z - road / 2, ez1 = exit.z + road / 2;
  const walls: Box[] = [
    { x0: -E, x1: -half, z0: -E, z1: E },
    { x0: -E, x1: E, z0: -E, z1: -half },
    { x0: -E, x1: E, z0: half, z1: E },
    { x0: half, x1: E, z0: -E, z1: ez0 },
    { x0: half, x1: E, z0: ez1, z1: E },
    { x0: half, x1: half + 40, z0: ez0 - T, z1: ez0 },
    { x0: half, x1: half + 40, z0: ez1, z1: ez1 + T },
  ];
  solids.push(...walls);

  const traffic: TrafficCar[] = [];
  {
    const r = mulberry32(90210), span = 2 * half + 40;
    for (let i = 0; i <= nb; i++) for (const axis of ['z', 'x'] as const) for (const dir of [1, -1] as const) {
      const lane = rc(i) + (axis === 'z' ? dir * 4.5 : -dir * 4.5), n = 2 + (r() < 0.5 ? 1 : 0);
      for (let k = 0; k < n; k++) traffic.push({ axis, dir, lane, s0: r() * span, v: 13 + r() * 8, span, type: Math.floor(r() * 4), col: Math.floor(r() * 1000) });
    }
  }

  const grid: SolidGrid = { cell: GRID, boxes: new Map(), posts: new Map() };
  solids.forEach((b, i) => addToGrid(grid.boxes, i, b.x0, b.x1, b.z0, b.z1));
  posts.forEach((p, i) => addToGrid(grid.posts, i, p.x - p.r, p.x + p.r, p.z - p.r, p.z + p.r));

  return {
    id: 'downtown-2',
    block, road, nb, half, rc,
    start: { x: rc(0), z: rc(0), h: 0 },
    exit, plazas, solids, posts, lots, walls, trees, lamps, signals, parked, traffic, grid,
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
  if (id === 'downtown-2') return (downtown ??= createDowntown());
  return null;
}
export const DEFAULT_WORLD = 'downtown-2';
