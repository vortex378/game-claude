import { describe, expect, it } from 'vitest';
import {
  ALL_EVENTS, CARS, CHAPTERS, createDowntown, damageFrom, generateBotRun, LEGEND_IDS, MAX_LEVEL, noUpgrades, openChest,
  payoutFor, rating, repairCost, rivalStats, starsFor, tunedStats, upgradeCost, chestFor, UPGRADE_KEYS,
} from '../src/index';

describe('career data', () => {
  it('has ten chapters of three events, one legend each', () => {
    expect(CHAPTERS).toHaveLength(10);
    expect(CHAPTERS.map((c) => c.legend)).toEqual(LEGEND_IDS);
    expect(ALL_EVENTS).toHaveLength(30);
    expect(new Set(ALL_EVENTS.map((e) => e.id)).size).toBe(30);
    for (const id of LEGEND_IDS) expect(CARS[id].kind).toBe('proc');
  });

  it('legends get stronger chapter by chapter', () => {
    const r = LEGEND_IDS.map((id) => rating(CARS[id].stats));
    for (let i = 1; i < r.length; i++) expect(r[i]).toBeGreaterThan(r[i - 1]);
  });

  it('every story rival can actually escape the city', () => {
    const world = createDowntown();
    for (const ev of ALL_EVENTS) {
      const run = generateBotRun(world, ev.seed, { carId: ev.rivalCar, stats: rivalStats(ev), skill: ev.rivalSkill });
      expect(run, ev.id).not.toBeNull();
    }
  });
});

describe('upgrades, damage and repair', () => {
  it('upgrades raise stats and rating; costs grow and cap', () => {
    const stock = tunedStats('skipjack', noUpgrades()), full = tunedStats('skipjack', { power: 10, handling: 10, nitro: 10 });
    expect(full.speed).toBeGreaterThan(stock.speed);
    expect(full.handling).toBeGreaterThan(stock.handling);
    expect(full.nitroStart).toBeCloseTo(1, 5);
    expect(rating(full)).toBeGreaterThan(rating(stock));
    for (const k of UPGRADE_KEYS) {
      expect(upgradeCost('skipjack', k, 1)!).toBeGreaterThan(upgradeCost('skipjack', k, 0)!);
      expect(upgradeCost('skipjack', k, MAX_LEVEL)).toBeNull();
      expect(upgradeCost('champion88', k, 0)!).toBeGreaterThan(upgradeCost('skipjack', k, 0)!);
    }
  });

  it('stock stats match the physics defaults (keeps Most Wanted runs fair)', () => {
    const s = tunedStats('vanta', noUpgrades());
    expect(s.speed).toBeCloseTo(CARS.vanta.stats.speed, 12);
    expect(s.nitroStart).toBe(0.35);
    expect(s.boostSec).toBe(2.6);
  });

  it('damage slows the car; armor reduces damage; repair costs scale', () => {
    expect(tunedStats('vanta', noUpgrades(), 40).speed).toBeLessThan(tunedStats('vanta', noUpgrades(), 100).speed);
    expect(damageFrom(['crash', 'wall', 'near'])).toBe(13);
    expect(repairCost('skipjack', 100)).toBe(0);
    expect(repairCost('champion88', 50)).toBeGreaterThan(repairCost('skipjack', 50));
  });
});

describe('rewards', () => {
  it('stars scale with margin', () => {
    expect(starsFor('sprint', false, 999)).toBe(0);
    expect(starsFor('sprint', true, 30)).toBe(1);
    expect(starsFor('sprint', true, 150)).toBe(2);
    expect(starsFor('sprint', true, 300)).toBe(3);
    expect(starsFor('pursuit', true, 60 * 15)).toBe(3);
  });

  it('pays more for better results and only pays first-clear bonuses once', () => {
    const ev = ALL_EVENTS[0], rs = { nearMisses: 2, driftSeconds: 3, crashes: 0 };
    const p3 = payoutFor(ev, 3, 0, rs), p1 = payoutFor(ev, 1, 0, rs), again = payoutFor(ev, 3, 3, rs), lose = payoutFor(ev, 0, 0, rs);
    expect(p3.total).toBeGreaterThan(p1.total);
    expect(again.firstClear).toBe(0);
    expect(lose.total).toBeGreaterThan(0);
    expect(lose.total).toBeLessThan(p1.total);
  });

  it('chests: right kind per result, deterministic contents', () => {
    expect(chestFor(0, false, false)).toBeNull();
    expect(chestFor(1, false, false)).toBe('bronze');
    expect(chestFor(3, false, false)).toBe('silver');
    expect(chestFor(2, true, false)).toBe('gold');
    expect(chestFor(2, true, true)).toBe('legend');
    expect(openChest('gold', 5, [])).toEqual(openChest('gold', 5, []));
    const legend = openChest('legend', 9, []);
    expect(legend.some((r) => r.kind === 'paint')).toBe(true);
    expect(legend.find((r) => r.kind === 'coins')!.kind).toBe('coins');
    expect(legend.filter((r) => r.kind === 'part').reduce((n, r) => n + (r.kind === 'part' ? r.amount : 0), 0)).toBeGreaterThanOrEqual(5);
  });
});
