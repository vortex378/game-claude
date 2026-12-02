export interface CarStats {
  /** Top speed multiplier. */
  speed: number;
  /** Turn rate and grip multiplier. */
  handling: number;
  /** Acceleration and nitro gain multiplier. */
  nitro: number;
  /** Nitro tank at the start of a run, 0..1 (default 0.35). */
  nitroStart?: number;
  /** Seconds one nitro boost lasts (default 2.6). */
  boostSec?: number;
  /** 0..1: how much speed survives crashes (default 0, stock). */
  armor?: number;
}

export interface CarSpec {
  id: string;
  name: string;
  cls: 'S+' | 'S' | 'A' | 'B' | 'C' | 'D';
  /** glTF file under the client's public/models folder. */
  file: string;
  /** Which node and material naming scheme the model uses. */
  kind: 'concept' | 'z' | 'proc';
  color: string;
  desc: string;
  credit: 'vanta' | 'zuujis' | 'original';
  /** Story legends: chapter number (1 = first unlocked). */
  chapter?: number;
  stats: CarStats;
}

export const CARS: Record<string, CarSpec> = {
  vanta: { id: 'vanta', name: 'Vanta GT', cls: 'S+', file: 'models/vanta.json', kind: 'concept', color: '#a10d16', credit: 'vanta', desc: 'Concept hypercar. Carbon roof, cabin built around the driver.', stats: { speed: 1.08, handling: 1.1, nitro: 1.06 } },
  bluehour: { id: 'bluehour', name: 'Blue Hour', cls: 'S+', file: 'models/bluehour.json', kind: 'z', color: '#00b8d0', credit: 'zuujis', desc: 'Mid-engine balance, deep side ducts, speed that eats the horizon.', stats: { speed: 1.1, handling: 1.15, nitro: 1.1 } },
  longnote: { id: 'longnote', name: 'Longnote', cls: 'S', file: 'models/longnote.json', kind: 'z', color: '#b000ee', credit: 'zuujis', desc: 'A long bonnet, a distant redline and twelve cylinders between them.', stats: { speed: 1.05, handling: 1.11, nitro: 1.05 } },
  windshift: { id: 'windshift', name: 'Windshift', cls: 'A', file: 'models/windshift.json', kind: 'z', color: '#22cc55', credit: 'zuujis', desc: 'Four driven wheels and a high wing keep it planted in the bends.', stats: { speed: 1.01, handling: 1.16, nitro: 1.03 } },
  broadside: { id: 'broadside', name: 'Broadside', cls: 'B', file: 'models/broadside.json', kind: 'z', color: '#ffaa00', credit: 'zuujis', desc: 'Big V8 torque, square shoulders and a long stretch of bonnet.', stats: { speed: 0.97, handling: 0.88, nitro: 1.02 } },
  quickstep: { id: 'quickstep', name: 'Quickstep', cls: 'C', file: 'models/quickstep.json', kind: 'z', color: '#ff4422', credit: 'zuujis', desc: 'Two seats, rear drive and a tail that follows your lead.', stats: { speed: 0.94, handling: 1.01, nitro: 0.94 } },
  skipjack: { id: 'skipjack', name: 'Skipjack', cls: 'D', file: 'models/skipjack.json', kind: 'z', color: '#4488ff', credit: 'zuujis', desc: 'Five doors, front drive and a knack for finding gaps.', stats: { speed: 0.9, handling: 1.08, nitro: 0.9 } },
};

/** The original street cars (test drivers pick from these). */
export const STREET_IDS = Object.keys(CARS);

/**
 * The ten story legends. Fictional cars, each inspired by a record-breaking
 * race car (era, discipline and shape), built procedurally in the client.
 * Their bodies come from the shape id in `file` ("proc:<shape>").
 */
const LEGENDS: [string, string, CarSpec['cls'], string, string, string, [number, number, number]][] = [
  ['rotary91', 'Rotary 91', 'B', 'proc:lmp-closed', '#ff6a00', 'A screaming four-rotor endurance prototype. Built to last 24 hours, tuned to win in one night.', [0.98, 1.02, 1.0]],
  ['sterrato', 'Sterrato HF', 'B', 'proc:rally-hatch', '#e8e8ea', 'Boxed arches, short wheelbase, all four wheels driven. Gravel or tarmac, it does not care.', [0.97, 1.14, 1.02]],
  ['allrad', 'Allrad S1', 'A', 'proc:rally-coupe', '#f4f4f6', 'The coupe that proved four driven wheels beat everything on loose ground. Turbo lag included.', [1.0, 1.12, 1.06]],
  ['apex23', 'Apex 23', 'A', 'proc:f1-modern', '#14204a', 'A modern ground-effect single-seater that won almost everything it entered.', [1.03, 1.18, 1.06]],
  ['lowline40', 'Lowline 40', 'A', 'proc:gt-60s', '#1b3fa0', 'Forty inches tall, built for one purpose: end a rival dynasty at the 24-hour race.', [1.08, 1.12, 1.08]],
  ['touring87', 'Touring 87', 'S', 'proc:touring', '#f2f2f2', 'Box arches and a four-cylinder that revs forever. The most winning saloon of its time.', [1.04, 1.2, 1.08]],
  ['langheck', 'Langheck 70', 'S', 'proc:longtail', '#7fb3e6', 'A long-tail flat-twelve monster with more power than its chassis knew what to do with.', [1.12, 1.1, 1.1]],
  ['endura00', 'Endura 00', 'S', 'proc:lmp-open', '#c0c4cc', 'An open prototype so reliable it won five of six 24-hour races it started.', [1.12, 1.14, 1.1]],
  ['venturi82', 'Venturi 82', 'S+', 'proc:groupc', '#f5f5f5', 'Ground-effect tunnels glue it to the road. The car that defined an era of endurance racing.', [1.12, 1.18, 1.12]],
  ['champion88', 'Champion 88', 'S+', 'proc:f1-88', '#f7f7f7', 'Fifteen wins from sixteen. Low, turbocharged and the benchmark every legend is measured against.', [1.14, 1.22, 1.14]],
];
LEGENDS.forEach(([id, name, cls, file, color, desc, [speed, handling, nitro]], i) => {
  CARS[id] = { id, name, cls, file, kind: file.startsWith('proc:') ? 'proc' : 'z', color, desc, credit: 'original', chapter: i + 1, stats: { speed, handling, nitro } };
});
export const LEGEND_IDS = LEGENDS.map((l) => l[0]);
export const CAR_IDS = Object.keys(CARS);
export const PAINTS = ['#a10d16', '#0d0f14', '#e9edf3', '#ffb400', '#1e5bff', '#16c4a8', '#7a2cff', '#ff5a1f'];
export const isCarId = (id: unknown): id is string => typeof id === 'string' && Object.prototype.hasOwnProperty.call(CARS, id);
export const isPaint = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

/** Traffic and parked-car paint colours (index = col % length). */
export const TRAFFIC_COLORS = ['#d9dde3', '#121418', '#80878f', '#3a404c', '#5c1016', '#1c2c57', '#a69f8a', '#2c4636', '#e8e9ec', '#202226', '#6b7079', '#c9a227'];
