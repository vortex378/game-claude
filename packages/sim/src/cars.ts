export interface CarStats {
  /** Top speed multiplier. */
  speed: number;
  /** Turn rate and grip multiplier. */
  handling: number;
  /** Acceleration and nitro gain multiplier. */
  nitro: number;
}

export interface CarSpec {
  id: string;
  name: string;
  cls: 'S+' | 'S' | 'A' | 'B' | 'C' | 'D';
  /** glTF file under the client's public/models folder. */
  file: string;
  /** Which node and material naming scheme the model uses. */
  kind: 'concept' | 'z';
  color: string;
  desc: string;
  credit: 'vanta' | 'zuujis';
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
export const CAR_IDS = Object.keys(CARS);
export const PAINTS = ['#a10d16', '#0d0f14', '#e9edf3', '#ffb400', '#1e5bff', '#16c4a8', '#7a2cff', '#ff5a1f'];
export const isCarId = (id: unknown): id is string => typeof id === 'string' && Object.prototype.hasOwnProperty.call(CARS, id);
export const isPaint = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

/** Traffic and parked-car paint colours (index = col % length). */
export const TRAFFIC_COLORS = ['#d9dde3', '#121418', '#80878f', '#3a404c', '#5c1016', '#1c2c57', '#a69f8a', '#2c4636', '#e8e9ec', '#202226', '#6b7079', '#c9a227'];
