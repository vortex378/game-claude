import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import {
  bountyFor, CARS, decodeReplay, DEFAULT_WORLD, getWorld, isCarId, isPaint, SIM_VERSION, TICK_HZ,
  TIME_LIMIT_TICKS, verifyChase, verifyGetaway, encodeReplay,
} from '@getaway/sim';
import { hashToken, isValidName, newId, newToken, playerFromRequest, randomDriverName } from './auth';
import { openDb, type Db, type PlayerRow } from './db';
import { applyChase, getRun, seedBots, summarize, trackOf, wantedBoard } from './game';

export interface AppOptions {
  dbPath?: string;
  /** Allowed browser origins; '*' allows any (development). */
  corsOrigins?: string[] | '*';
  logger?: boolean;
  /** Requests per minute per IP. */
  rateLimit?: number;
}

const MAX_BODY = 256 * 1024;

export async function buildApp(opts: AppOptions = {}): Promise<{ app: FastifyInstance; db: Db }> {
  const db = openDb(opts.dbPath ?? ':memory:');
  seedBots(db);
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: MAX_BODY, trustProxy: true });

  await app.register(cors, { origin: opts.corsOrigins === '*' || !opts.corsOrigins ? true : opts.corsOrigins });
  await app.register(rateLimit, { max: opts.rateLimit ?? 240, timeWindow: '1 minute' });

  const me = (req: FastifyRequest): PlayerRow | null => playerFromRequest(db, req);
  const requireMe = (req: FastifyRequest, reply: FastifyReply): PlayerRow | null => {
    const p = me(req);
    if (!p) void reply.code(401).send({ error: 'unauthorized', message: 'Missing or invalid token.' });
    return p;
  };
  const bad = (reply: FastifyReply, message: string) => reply.code(400).send({ error: 'bad_request', message });
  const publicPlayer = (p: PlayerRow) => ({ id: p.id, name: p.name, cash: p.cash });

  app.get('/health', async () => ({ ok: true, simVersion: SIM_VERSION, world: DEFAULT_WORLD }));

  app.post('/v1/players', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async () => {
    const id = newId('ply'), token = newToken(), name = randomDriverName();
    db.prepare('INSERT INTO players (id, token_hash, name, cash, created_at) VALUES (?, ?, ?, 0, ?)').run(id, hashToken(token), name, Date.now());
    return { token, player: { id, name, cash: 0 } };
  });

  app.get('/v1/me', async (req, reply) => {
    const p = requireMe(req, reply);
    if (!p) return;
    return { player: publicPlayer(p) };
  });

  app.patch<{ Body: { name?: unknown } }>('/v1/me', async (req, reply) => {
    const p = requireMe(req, reply);
    if (!p) return;
    const name = req.body?.name;
    if (!isValidName(name)) return bad(reply, 'Name must be 2-16 letters, numbers, spaces, dots, dashes or underscores.');
    db.prepare('UPDATE players SET name = ? WHERE id = ?').run(name, p.id);
    return { player: { ...publicPlayer(p), name } };
  });

  app.get<{ Querystring: { limit?: string } }>('/v1/wanted', async (req) => {
    const limit = Math.max(1, Math.min(50, Number(req.query.limit) || 20));
    const viewer = me(req)?.id ?? null;
    return { simVersion: SIM_VERSION, world: DEFAULT_WORLD, runs: wantedBoard(db, limit).map((r) => summarize(r, viewer)) };
  });

  app.get<{ Params: { id: string } }>('/v1/runs/:id', async (req, reply) => {
    const run = getRun(db, req.params.id);
    if (!run) return reply.code(404).send({ error: 'not_found', message: 'No such getaway.' });
    return { run: summarize(run, me(req)?.id ?? null), world: run.world, simVersion: run.sim_version, replay: run.replay };
  });

  app.get('/v1/me/runs', async (req, reply) => {
    const p = requireMe(req, reply);
    if (!p) return;
    const rows = db.prepare(`SELECT runs.*, players.name AS driver_name FROM runs JOIN players ON players.id = runs.player_id
      WHERE player_id = ? AND sim_version = ? ORDER BY ticks ASC LIMIT 20`).all(p.id, SIM_VERSION) as never[];
    return { runs: rows.map((r) => summarize(r, p.id)) };
  });

  app.post<{ Body: { world?: unknown; simVersion?: unknown; car?: unknown; color?: unknown; replay?: unknown } }>(
    '/v1/runs', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
      const p = requireMe(req, reply);
      if (!p) return;
      const { world: worldId, simVersion, car, color, replay } = req.body ?? {};
      if (simVersion !== SIM_VERSION) return reply.code(409).send({ error: 'outdated', message: 'Please update the game to submit runs.' });
      const world = typeof worldId === 'string' ? getWorld(worldId) : null;
      if (!world) return bad(reply, 'Unknown city.');
      if (!isCarId(car)) return bad(reply, 'Unknown car.');
      if (!isPaint(color)) return bad(reply, 'Paint must be a #rrggbb colour.');
      const inputs = decodeReplay(replay, TIME_LIMIT_TICKS + 1);
      if (!inputs) return bad(reply, 'Replay is malformed or too long.');
      const v = verifyGetaway(world, car, inputs);
      if (!v) return reply.code(422).send({ error: 'rejected', message: 'Replay does not match a finished run.' });
      if (v.result !== 'escaped') return reply.code(422).send({ error: 'rejected', message: 'Only escapes go on the board.' });
      const id = newId('run'), now = Date.now();
      db.prepare(`INSERT INTO runs (id, player_id, bot_name, sim_version, world, car, color, ticks, replay, escapes, catches, created_at)
        VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, 0, 0, ?)`).run(id, p.id, SIM_VERSION, world.id, car, color.toLowerCase(), v.ticks, encodeReplay(inputs), now);
      const rank = (db.prepare('SELECT COUNT(*) AS n FROM runs WHERE sim_version = ? AND world = ? AND (escapes > 0 OR ticks < ?)').get(SIM_VERSION, world.id, v.ticks) as { n: number }).n + 1;
      return reply.code(201).send({ run: summarize({ ...getRun(db, id)! }, p.id), seconds: v.ticks / TICK_HZ, rank });
    });

  app.post<{ Body: { runId?: unknown; car?: unknown; replay?: unknown } }>(
    '/v1/chases', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
      const p = requireMe(req, reply);
      if (!p) return;
      const { runId, car, replay } = req.body ?? {};
      if (typeof runId !== 'string') return bad(reply, 'runId is required.');
      if (!isCarId(car)) return bad(reply, 'Unknown car.');
      const run = getRun(db, runId);
      if (!run) return reply.code(404).send({ error: 'not_found', message: 'No such getaway.' });
      if (run.sim_version !== SIM_VERSION) return reply.code(409).send({ error: 'outdated', message: 'This getaway was recorded in an older version.' });
      const world = getWorld(run.world), track = trackOf(run);
      if (!world || !track) return reply.code(500).send({ error: 'corrupt_run', message: 'This getaway cannot be replayed.' });
      const inputs = decodeReplay(replay, track.length);
      if (!inputs) return bad(reply, 'Replay is malformed or too long.');
      const v = verifyChase(world, car, track, inputs);
      if (!v) return reply.code(422).send({ error: 'rejected', message: 'Replay does not match a finished chase.' });
      const out = applyChase(db, p, run, car, v.result, v.ticks);
      const fresh = me(req)!;
      return {
        result: out.result, ticks: out.ticks, seconds: out.ticks / TICK_HZ, payout: out.payout, counted: out.counted,
        bounty: bountyFor(out.run.escapes), escapes: out.run.escapes, cash: fresh.cash,
      };
    });

  app.get('/v1/cars', async () => ({ cars: Object.values(CARS).map(({ id, name, cls, stats }) => ({ id, name, cls, stats })) }));

  app.addHook('onClose', async () => db.close());
  return { app, db };
}
