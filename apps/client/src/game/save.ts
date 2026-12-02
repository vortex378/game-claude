import { isCarId } from '@getaway/sim';

/** Everything stored on the device. Offline progress lives in `local`. */
export interface LocalRun { id: string; car: string; color: string; ticks: number; replay: string; escapes: number; catches: number; created: number }
export interface Save {
  car: string;
  colors: Record<string, string>;
  quality: 'low' | 'high' | null;
  sound: boolean;
  seenControls: boolean;
  /** Server session token (online play). */
  token: string | null;
  local: {
    cash: number;
    runs: LocalRun[];
    /** Escape counts for the offline test drivers, by bot index. */
    botEscapes: number[];
    /** Run ids this device has already been paid for / counted an escape on. */
    paid: string[];
    escaped: string[];
  };
}

const KEY = 'getaway-save-v1';
const defaults = (): Save => ({
  car: 'vanta', colors: {}, quality: null, sound: true, seenControls: false, token: null,
  local: { cash: 0, runs: [], botEscapes: [14, 9, 6, 4, 2, 1], paid: [], escaped: [] },
});

function load(): Save {
  const d = defaults();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Save> | null;
    if (s && typeof s === 'object') Object.assign(d, s, { local: { ...d.local, ...(s.local ?? {}) } });
  } catch { /* private mode or corrupt: start fresh */ }
  if (!isCarId(d.car)) d.car = 'vanta';
  return d;
}

export const save: Save = load();
export function persist(): void {
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* storage full or blocked */ }
}
