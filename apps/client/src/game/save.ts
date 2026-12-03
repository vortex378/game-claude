import { isCarId, noUpgrades, UPGRADE_KEYS, type ChestKind, type UpgradeKey, type Upgrades } from '@getaway/sim';

/** Everything stored on the device. */
export interface LocalRun { id: string; car: string; color: string; ticks: number; replay: string; escapes: number; catches: number; created: number }
export interface Save {
  car: string;
  colors: Record<string, string>;
  quality: 'low' | 'high' | null;
  sound: boolean;
  seenControls: boolean;
  /** Server session token (online play). */
  token: string | null;
  /** Story progress and the garage. Kept on the device for now. */
  career: {
    coins: number;
    /** Upgrade parts from chests; one part = one free level of that upgrade. */
    parts: Record<UpgradeKey, number>;
    owned: string[];
    upgrades: Record<string, Upgrades>;
    /** Car condition 0..100. */
    condition: Record<string, number>;
    /** Best stars per story event id. */
    stars: Record<string, number>;
    chests: { id: number; kind: ChestKind }[];
    chestSeq: number;
    /** Rare paints won from chests. */
    paints: string[];
  };
  /** Offline Most Wanted board. */
  local: { runs: LocalRun[]; botEscapes: number[]; paid: string[]; escaped: string[] };
}

const KEY = 'nightshift-save-v1';
const defaults = (): Save => ({
  car: 'skipjack', colors: {}, quality: null, sound: true, seenControls: false, token: null,
  career: { coins: 600, parts: { power: 1, handling: 1, nitro: 0 }, owned: ['skipjack'], upgrades: {}, condition: {}, stars: {}, chests: [{ id: 1, kind: 'bronze' }], chestSeq: 1, paints: [] },
  local: { runs: [], botEscapes: [14, 9, 6, 4, 2, 1], paid: [], escaped: [] },
});

function load(): Save {
  const d = defaults();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Save> | null;
    if (s && typeof s === 'object') Object.assign(d, s, { career: { ...d.career, ...(s.career ?? {}) }, local: { ...d.local, ...(s.local ?? {}) } });
  } catch { /* private mode or corrupt: start fresh */ }
  if (!isCarId(d.car) || !d.career.owned.includes(d.car)) d.car = d.career.owned[0] ?? 'skipjack';
  for (const k of UPGRADE_KEYS) d.career.parts[k] ??= 0;
  return d;
}

export const save: Save = load();
export function persist(): void {
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* storage full or blocked */ }
}
export const upgradesOf = (id: string): Upgrades => (save.career.upgrades[id] ??= noUpgrades());
export const totalParts = (): number => UPGRADE_KEYS.reduce((n, k) => n + save.career.parts[k], 0);
export const conditionOf = (id: string): number => save.career.condition[id] ?? 100;
