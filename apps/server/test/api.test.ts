import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  ChaseSim, copInput, decodeReplay, encodeReplay, generateBotRun, getWorld, NEUTRAL, encodeInput, SIM_VERSION, statsOf,
  trackFromInputs, DEFAULT_WORLD, bountyFor, ESCAPE_ROYALTY,
} from '@getaway/sim';
import { buildApp } from '../src/app';
/** Cop holding the brake: never leaves the start. */
const PARKED = encodeInput(0, true, false);

const world = getWorld(DEFAULT_WORLD)!;
let app: FastifyInstance;

beforeEach(async () => { ({ app } = await buildApp({ rateLimit: 10000 })); });
afterEach(async () => { await app.close(); });

async function newPlayer() {
  const res = await app.inject({ method: 'POST', url: '/v1/players' });
  expect(res.statusCode).toBe(200);
  const body = res.json();
  return { token: body.token as string, id: body.player.id as string, auth: { authorization: `Bearer ${body.token}` } };
}

async function submitBotRun(auth: Record<string, string>, seed = 18) {
  const bot = generateBotRun(world, seed)!;
  const res = await app.inject({ method: 'POST', url: '/v1/runs', headers: auth, payload: { world: DEFAULT_WORLD, simVersion: SIM_VERSION, car: bot.carId, color: '#FF0000', replay: encodeReplay(bot.inputs) } });
  return { res, bot };
}


async function playChase(runId: string, pursue: boolean, car = 'vanta') {
  const r = (await app.inject({ method: 'GET', url: `/v1/runs/${runId}` })).json();
  const track = trackFromInputs(world, r.run.car, decodeReplay(r.replay, 10000)!)!;
  const sim = new ChaseSim(world, statsOf(car), track);
  while (!sim.result) sim.step(pursue ? copInput(sim) : PARKED);
  return { replay: encodeReplay(sim.inputs), result: sim.result };
}

describe('server', () => {
  it('reports health and seeds test drivers on the board', async () => {
    expect((await app.inject('/health')).json()).toMatchObject({ ok: true, simVersion: SIM_VERSION });
    const board = (await app.inject('/v1/wanted')).json();
    expect(board.runs.length).toBe(6);
    expect(board.runs[0]).toMatchObject({ bot: true, driver: 'Viper', escapes: 14, bounty: bountyFor(14) });
    expect(board.runs.every((r: { mine: boolean }) => !r.mine)).toBe(true);
  });

  it('creates guest players and renames them', async () => {
    const p = await newPlayer();
    expect((await app.inject({ url: '/v1/me', headers: p.auth })).json().player.cash).toBe(0);
    expect((await app.inject({ url: '/v1/me' })).statusCode).toBe(401);
    expect((await app.inject({ url: '/v1/me', headers: { authorization: 'Bearer nope-nope-nope-nope-nope-nope' } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'PATCH', url: '/v1/me', headers: p.auth, payload: { name: '<script>' } })).statusCode).toBe(400);
    const ok = await app.inject({ method: 'PATCH', url: '/v1/me', headers: p.auth, payload: { name: 'Arkel 99' } });
    expect(ok.json().player.name).toBe('Arkel 99');
  });

  it('accepts a verified getaway and puts it on the board', async () => {
    const p = await newPlayer();
    const { res, bot } = await submitBotRun(p.auth);
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.run).toMatchObject({ mine: true, bot: false, car: bot.carId, color: '#ff0000', ticks: bot.ticks, escapes: 0, bounty: 300 });
    expect(body.rank).toBeGreaterThan(6);
    const board = (await app.inject({ url: '/v1/wanted', headers: p.auth })).json();
    expect(board.runs.some((r: { id: string; mine: boolean }) => r.id === body.run.id && r.mine)).toBe(true);
    const mine = (await app.inject({ url: '/v1/me/runs', headers: p.auth })).json();
    expect(mine.runs).toHaveLength(1);
  });

  it('rejects tampered, truncated, unknown-car and outdated runs', async () => {
    const p = await newPlayer();
    const bot = generateBotRun(world, 18)!;
    const base = { world: DEFAULT_WORLD, simVersion: SIM_VERSION, car: bot.carId, color: '#112233' };
    const post = (payload: object) => app.inject({ method: 'POST', url: '/v1/runs', headers: p.auth, payload });
    expect((await post({ ...base, replay: encodeReplay(bot.inputs.slice(0, -30)) })).statusCode).toBe(422);
    expect((await post({ ...base, replay: encodeReplay(bot.inputs.map((c, i) => (i === 50 ? NEUTRAL + 1 : c))) })).statusCode).not.toBe(201);
    expect((await post({ ...base, car: 'batmobile', replay: encodeReplay(bot.inputs) })).statusCode).toBe(400);
    expect((await post({ ...base, simVersion: 0, replay: encodeReplay(bot.inputs) })).statusCode).toBe(409);
    expect((await post({ ...base, replay: 'garbage' })).statusCode).toBe(400);
    expect((await post({ ...base, color: 'red', replay: encodeReplay(bot.inputs) })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/v1/runs', payload: { ...base, replay: encodeReplay(bot.inputs) } })).statusCode).toBe(401);
  });

  it('pays the bounty for a bust, once per cop per getaway', async () => {
    const robber = await newPlayer(), cop = await newPlayer();
    const { res } = await submitBotRun(robber.auth);
    const runId = res.json().run.id;
    const chase = await playChase(runId, true);
    expect(chase.result).toBe('busted');
    const post = () => app.inject({ method: 'POST', url: '/v1/chases', headers: cop.auth, payload: { runId, car: 'vanta', replay: chase.replay } });
    const first = (await post()).json();
    expect(first).toMatchObject({ result: 'busted', payout: 300, counted: true, cash: 300 });
    const again = (await post()).json();
    expect(again).toMatchObject({ result: 'busted', payout: 0, counted: false, cash: 300 });
  });

  it('a failed chase raises the bounty and pays the getaway driver a royalty', async () => {
    const robber = await newPlayer(), cop = await newPlayer();
    const runId = (await submitBotRun(robber.auth)).res.json().run.id;
    const chase = await playChase(runId, false);
    expect(chase.result).toBe('gotaway');
    const out = (await app.inject({ method: 'POST', url: '/v1/chases', headers: cop.auth, payload: { runId, car: 'vanta', replay: chase.replay } })).json();
    expect(out).toMatchObject({ result: 'gotaway', escapes: 1, bounty: 400, counted: true });
    expect((await app.inject({ url: '/v1/me', headers: robber.auth })).json().player.cash).toBe(ESCAPE_ROYALTY);
  });

  it('chasing your own getaway is practice: nothing paid or counted', async () => {
    const p = await newPlayer();
    const runId = (await submitBotRun(p.auth)).res.json().run.id;
    const chase = await playChase(runId, true);
    const out = (await app.inject({ method: 'POST', url: '/v1/chases', headers: p.auth, payload: { runId, car: 'vanta', replay: chase.replay } })).json();
    expect(out).toMatchObject({ result: 'busted', payout: 0, counted: false, cash: 0 });
  });

  it('rejects a chase replay that claims a catch it did not make', async () => {
    const cop = await newPlayer();
    const board = (await app.inject('/v1/wanted')).json();
    const runId = board.runs[0].id;
    const parked = await playChase(runId, false);
    const inputs = decodeReplay(parked.replay, 100000)!;
    const res = await app.inject({ method: 'POST', url: '/v1/chases', headers: cop.auth, payload: { runId, car: 'vanta', replay: encodeReplay(inputs.slice(0, 500)) } });
    expect(res.statusCode).toBe(422);
    expect((await app.inject({ method: 'POST', url: '/v1/chases', headers: cop.auth, payload: { runId: 'run_nope', car: 'vanta', replay: parked.replay } })).statusCode).toBe(404);
  });
});
