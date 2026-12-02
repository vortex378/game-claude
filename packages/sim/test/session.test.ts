import { describe, expect, it } from 'vitest';
import {
  CATCH_DIST, ChaseSim, copInput, createDowntown, decodeReplay, encodeReplay, generateBotRun, HEAD_START_TICKS,
  NEUTRAL, encodeInput, TIME_LIMIT_TICKS, verifyChase, verifyGetaway, GetawaySim, statsOf, poseAt,
} from '../src/index';
/** Cop holding the brake: never leaves the start. */
const PARKED = encodeInput(0, true, false);

const world = createDowntown();

describe('world', () => {
  it('builds the same layout every time', () => {
    const b = createDowntown();
    expect(b.solids).toEqual(world.solids);
    expect(b.traffic).toEqual(world.traffic);
    expect(world.solids.length).toBeGreaterThan(36);
    expect(world.traffic.length).toBeGreaterThan(50);
  });
});

describe('getaway runs', () => {
  const bot = generateBotRun(world, 11)!;

  it('a test driver escapes the city', () => {
    expect(bot).not.toBeNull();
    expect(bot.ticks).toBeLessThan(TIME_LIMIT_TICKS);
  });

  it('re-simulating the recorded inputs reproduces the run exactly', () => {
    const v = verifyGetaway(world, bot.carId, bot.inputs)!;
    expect(v.result).toBe('escaped');
    expect(v.ticks).toBe(bot.ticks);
    expect(v.track).toEqual(bot.track);
  });

  it('survives the network encoding', () => {
    const codes = decodeReplay(encodeReplay(bot.inputs), TIME_LIMIT_TICKS + 1)!;
    expect(verifyGetaway(world, bot.carId, codes)!.ticks).toBe(bot.ticks);
  });

  it('rejects truncated and padded replays', () => {
    expect(verifyGetaway(world, bot.carId, bot.inputs.slice(0, -1))).toBeNull();
    expect(verifyGetaway(world, bot.carId, [...bot.inputs, NEUTRAL])).toBeNull();
  });

  it('rejects a run claimed with a faster car than was driven', () => {
    const v = verifyGetaway(world, 'bluehour', bot.inputs);
    expect(v === null || v.ticks !== bot.ticks || v.result !== 'escaped').toBe(true);
  });

  it('times out at the roadblock if you never reach the exit', () => {
    const sim = new GetawaySim(world, statsOf('vanta'));
    while (!sim.result) sim.step(encodeInput(0, true, false));
    expect(sim.result).toBe('roadblock');
    expect(sim.tick).toBe(TIME_LIMIT_TICKS + 1);
  });

  it('golden: physics has not changed (bump SIM_VERSION if this fails on purpose)', () => {
    expect({ ticks: bot.ticks, car: bot.carId }).toMatchSnapshot();
  });

  it('several seeds produce escapes', () => {
    let ok = 0;
    for (let s = 11; s < 120; s += 7) if (generateBotRun(world, s)) ok++;
    expect(ok).toBeGreaterThan(5);
  });
});

describe('chases', () => {
  const bot = generateBotRun(world, 11)!;

  it('a parked cop lets the getaway escape', () => {
    const sim = new ChaseSim(world, statsOf('vanta'), bot.track);
    while (!sim.result) sim.step(PARKED);
    expect(sim.result).toBe('gotaway');
    expect(sim.tick).toBe(bot.ticks);
    expect(verifyChase(world, 'vanta', bot.track, sim.inputs)).toEqual({ result: 'gotaway', ticks: bot.ticks });
  });

  it('a pursuing cop catches it, and the server agrees', () => {
    const sim = new ChaseSim(world, statsOf('vanta'), bot.track);
    while (!sim.result) sim.step(copInput(sim));
    expect(sim.result).toBe('busted');
    expect(sim.tick).toBeGreaterThan(HEAD_START_TICKS);
    const p = sim.robberAt(sim.tick), c = sim.car;
    expect(Math.hypot(p.x - c.x, p.z - c.z)).toBeLessThan(CATCH_DIST);
    expect(verifyChase(world, 'vanta', bot.track, sim.inputs)).toEqual({ result: 'busted', ticks: sim.tick });
  });

  it('a busted chase cannot be replayed with extra inputs', () => {
    const sim = new ChaseSim(world, statsOf('vanta'), bot.track);
    while (!sim.result) sim.step(copInput(sim));
    expect(verifyChase(world, 'vanta', bot.track, [...sim.inputs, NEUTRAL])).toBeNull();
  });

  it('interpolates ghost poses between ticks', () => {
    const a = bot.track[100], b = bot.track[101], m = poseAt(bot.track, 100.5);
    expect(m.x).toBeCloseTo((a.x + b.x) / 2, 9);
    expect(poseAt(bot.track, -5)).toBe(bot.track[0]);
    expect(poseAt(bot.track, 1e9)).toBe(bot.track[bot.track.length - 1]);
  });
});
