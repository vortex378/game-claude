import { CARS, LEGEND_IDS, PAINTS, type CarStats } from './cars';
import { TICK_HZ } from './constants';
import { mulberry32 } from './math';
import type { SimEvent } from './physics';

/* ======================= upgrades ======================= */

export type UpgradeKey = 'engine' | 'tires' | 'turbo' | 'nitro' | 'armor';
export const UPGRADE_KEYS: UpgradeKey[] = ['engine', 'tires', 'turbo', 'nitro', 'armor'];
export const MAX_LEVEL = 5;
export type Upgrades = Record<UpgradeKey, number>;
export const noUpgrades = (): Upgrades => ({ engine: 0, tires: 0, turbo: 0, nitro: 0, armor: 0 });

export const UPGRADES: Record<UpgradeKey, { name: string; desc: string; base: number }> = {
  engine: { name: 'Engine', desc: '+2.5% top speed per level', base: 300 },
  tires: { name: 'Tires', desc: '+3% grip and turn rate per level', base: 250 },
  turbo: { name: 'Turbo', desc: '+3.5% acceleration and Nitro gain per level', base: 280 },
  nitro: { name: 'Nitro tank', desc: 'Start fuller, boost longer', base: 220 },
  armor: { name: 'Armor', desc: 'Keep more speed in crashes, take less damage', base: 200 },
};

/** Price tier: street cars 1, legends rise with their chapter. */
export const tierOf = (carId: string): number => 1 + (CARS[carId]?.chapter ?? 0) * 0.35;

export function upgradeCost(carId: string, key: UpgradeKey, level: number): number | null {
  if (level >= MAX_LEVEL) return null;
  return Math.round((UPGRADES[key].base * tierOf(carId) * Math.pow(1.6, level)) / 10) * 10;
}

/** Car stats after upgrades and damage. condition is 0..100. */
export function tunedStats(carId: string, up: Upgrades, condition = 100): CarStats {
  const b = CARS[carId].stats, c = Math.max(0, Math.min(100, condition)) / 100;
  return {
    speed: b.speed * (1 + 0.025 * up.engine) * (0.82 + 0.18 * c),
    handling: b.handling * (1 + 0.03 * up.tires) * (0.9 + 0.1 * c),
    nitro: b.nitro * (1 + 0.035 * up.turbo),
    nitroStart: 0.35 + 0.13 * up.nitro,
    boostSec: 2.6 + 0.2 * up.nitro,
    armor: 0.15 * up.armor,
  };
}

/** Overall rating shown in the garage (stock Skipjack ≈ 300). */
export function rating(s: CarStats): number {
  return Math.round(100 * (s.speed * 1.4 + s.handling + s.nitro * 0.8 + (s.armor ?? 0) * 0.3 + ((s.nitroStart ?? 0.35) - 0.35) * 0.4) / 1.07);
}

/* ======================= damage and repair ======================= */

/** Condition points lost in a race. */
export function damageFrom(events: readonly SimEvent[], armorLevel: number): number {
  let d = 0;
  for (const e of events) d += e === 'crash' ? 8 : e === 'wall' ? 5 : e === 'scrape' ? 0.4 : 0;
  return Math.round(d * (1 - 0.12 * armorLevel));
}

export function repairCost(carId: string, condition: number): number {
  return Math.ceil((100 - condition) * 4 * tierOf(carId));
}

/** Street cars for sale. Legends are only won in the story. */
export const SHOP_PRICES: Record<string, number> = { skipjack: 0, quickstep: 1500, broadside: 2500, windshift: 4000, longnote: 6000, bluehour: 9000, vanta: 12000 };

/* ======================= story ======================= */

export type EventKind = 'sprint' | 'timeattack' | 'pursuit';
export interface StoryEvent {
  id: string; chapter: number; kind: EventKind; title: string; brief: string;
  rival: string; rivalCar: string; rivalSkill: number; rivalPower: number;
  /** Seed for the rival's route. */
  seed: number;
  /** Base coin reward for one star. */
  reward: number;
}
export interface Chapter { n: number; legend: string; title: string; story: string; rival: string; events: StoryEvent[] }

const CHAPTER_TEXT: [string, string, string][] = [
  ['The Rotary Scream', 'Hiroshima, 1991. A rotary-engined prototype became the first Japanese car, and the only rotary, to win the 24-hour race at Le Mans. The Curator keeps its spiritual successor under a sheet. Earn the right to lift it.', 'Kenji'],
  ['Gravel Kings', 'Six straight world rally titles, 1987 to 1992. A boxy Italian hatchback that never stopped winning. Its heir waits for someone who can drive sideways on purpose.', 'Lucia'],
  ['Four Wheels Driven', '1980. A German coupe sent power to all four wheels and rally racing was never the same. Prove you can put power down where others spin.', 'Hans'],
  ['Ground Effect', '2023. A single-seater won 21 of 22 Grands Prix, the most dominant season ever. Its echo is fast, cold and unforgiving. So is its driver.', 'Max V.'],
  ['End The Dynasty', '1966. An American GT, forty inches tall, finished one-two-three at Le Mans and ended a dynasty. Four wins in a row followed. Now you are the challenger.', 'Carroll'],
  ['Box Arches', 'The most successful touring car ever built: over 1,500 wins. A saloon with a racer\'s heart. Win the streets like it won every circuit.', 'Roberto'],
  ['Long Tail', '1970. A flat-twelve long-tail with over a thousand horsepower in later form. Brutal, unstable and beautiful. Tame it.', 'Jo'],
  ['Unbreakable', '2000 to 2006. An open prototype that won 63 of 79 races and five 24-hour titles. Its secret was never breaking. Do not crash.', 'Tom'],
  ['Tunnels Under', 'Group C. Ground-effect tunnels sucked a prototype to the road and it won Le Mans seven times. One driver still owns these streets at night.', 'Derek'],
  ['Fifteen Of Sixteen', '1988. Two legends in one team won 15 of 16 races. The Curator\'s last key. Beat the Phantom and the greatest of them all is yours.', 'The Phantom'],
];

const RIVAL_CARS = ['skipjack', 'quickstep', 'broadside', 'windshift', 'longnote', 'bluehour', 'vanta', 'bluehour', 'vanta', 'vanta'];

export const CHAPTERS: Chapter[] = CHAPTER_TEXT.map(([title, story, rival], i) => {
  const n = i + 1, power = 0.9 + 0.035 * i, skill = Math.min(1, 0.15 + 0.09 * i), rivalCar = RIVAL_CARS[i];
  const mk = (k: number, kind: EventKind, t: string, brief: string): StoryEvent => ({
    id: `c${n}e${k}`, chapter: n, kind, title: t, brief, rival, rivalCar, rivalSkill: Math.min(1, skill + 0.05 * k), rivalPower: power + 0.015 * k,
    seed: 1000 + n * 37 + k * 11, reward: Math.round((120 + 70 * i) * (1 + 0.25 * k) / 10) * 10,
  });
  return {
    n, legend: LEGEND_IDS[i], title, story, rival,
    events: [
      mk(0, 'sprint', 'Street Sprint', `Race ${rival} to the exit. First one out wins.`),
      mk(1, 'timeattack', 'Against The Clock', `Beat ${rival}'s best escape time.`),
      mk(2, 'pursuit', 'Hunt Them Down', `${rival} stole a car. Chase them down before they reach the exit.`),
    ],
  };
});
export const ALL_EVENTS = CHAPTERS.flatMap((c) => c.events);
export const eventById = (id: string): StoryEvent | undefined => ALL_EVENTS.find((e) => e.id === id);

/** Rival car stats for an event (their car, scaled by chapter power). */
export function rivalStats(ev: StoryEvent): CarStats {
  const b = CARS[ev.rivalCar].stats;
  return { speed: b.speed * ev.rivalPower, handling: b.handling * Math.min(1.25, ev.rivalPower + 0.08), nitro: b.nitro * ev.rivalPower };
}

/**
 * Stars for a result. `margin` is in ticks:
 * sprint: rival ticks - your ticks (positive = you won);
 * timeattack: target ticks - your ticks;
 * pursuit: robber ticks remaining when caught.
 */
export function starsFor(kind: EventKind, won: boolean, margin: number): 0 | 1 | 2 | 3 {
  if (!won) return 0;
  const s = margin / TICK_HZ;
  const [two, three] = kind === 'pursuit' ? [6, 14] : [1.5, 4];
  return s >= three ? 3 : s >= two ? 2 : 1;
}

export interface RaceStats { nearMisses: number; driftSeconds: number; crashes: number }
export interface Payout { base: number; stars: number; style: number; firstClear: number; total: number }

export function payoutFor(ev: StoryEvent, stars: number, prevStars: number, rs: RaceStats): Payout {
  const base = stars > 0 ? ev.reward : Math.round(ev.reward * 0.15);
  const starBonus = Math.round(ev.reward * 0.25 * Math.max(0, stars - 1));
  const style = Math.min(ev.reward, rs.nearMisses * 15 + Math.round(rs.driftSeconds * 10));
  const firstClear = stars > prevStars ? Math.round(ev.reward * 0.5 * (stars - prevStars)) : 0;
  return { base, stars: starBonus, style, firstClear, total: base + starBonus + style + firstClear };
}

/* ======================= chests ======================= */

export type ChestKind = 'bronze' | 'silver' | 'gold' | 'legend';
export const CHEST_SLOTS = 4;
export const CHESTS: Record<ChestKind, { name: string; coins: [number, number]; tokens: [number, number]; paintChance: number; color: string }> = {
  bronze: { name: 'Bronze Chest', coins: [80, 200], tokens: [0, 0], paintChance: 0.1, color: '#d98a4a' },
  silver: { name: 'Silver Chest', coins: [200, 450], tokens: [0, 1], paintChance: 0.25, color: '#c9d3e6' },
  gold: { name: 'Gold Chest', coins: [500, 1000], tokens: [1, 2], paintChance: 0.5, color: '#ffc531' },
  legend: { name: 'Legend Chest', coins: [1200, 2200], tokens: [2, 4], paintChance: 1, color: '#ff4fd8' },
};

/** Which chest a race earns, if any. */
export function chestFor(stars: number, chapterDone: boolean, lastChapter: boolean): ChestKind | null {
  if (chapterDone) return lastChapter ? 'legend' : 'gold';
  if (stars === 3) return 'silver';
  if (stars >= 1) return 'bronze';
  return null;
}

export type Reward = { kind: 'coins'; amount: number } | { kind: 'token'; amount: number } | { kind: 'paint'; color: string };

/** Paints beyond the basic palette, found in chests. */
export const RARE_PAINTS = ['#00ffd5', '#ff0055', '#c6ff00', '#ffd700', '#8a2be2', '#ff7ab6', '#2de2e6', '#f5f5dc'];

export function openChest(kind: ChestKind, seed: number, ownedPaints: readonly string[]): Reward[] {
  const r = mulberry32(seed), c = CHESTS[kind], out: Reward[] = [];
  const between = ([a, b]: [number, number]) => a + Math.floor(r() * (b - a + 1));
  out.push({ kind: 'coins', amount: Math.round(between(c.coins) / 10) * 10 });
  const tokens = between(c.tokens);
  if (tokens > 0) out.push({ kind: 'token', amount: tokens });
  if (r() < c.paintChance) {
    const pool = RARE_PAINTS.filter((p) => !ownedPaints.includes(p));
    if (pool.length) out.push({ kind: 'paint', color: pool[Math.floor(r() * pool.length)] });
    else out.push({ kind: 'coins', amount: 150 });
  }
  return out;
}
export const BASIC_PAINTS = PAINTS;
