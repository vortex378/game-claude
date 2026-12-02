import {
  BOT_NAMES, bountyFor, decodeReplay, DEFAULT_WORLD, encodeReplay, ESCAPE_ROYALTY, generateBotRun, getWorld,
  SIM_VERSION, TICK_HZ, trackFromInputs, TIME_LIMIT_TICKS, type Pose,
} from '@getaway/sim';
import { newId } from './auth';
import { tx, type Db, type PlayerRow, type RunRow } from './db';

/** Public view of a getaway on the board. */
export interface RunSummary {
  id: string; driver: string; bot: boolean; mine: boolean; car: string; color: string;
  ticks: number; seconds: number; escapes: number; catches: number; bounty: number; createdAt: number;
}

export function summarize(r: RunRow & { driver_name?: string | null }, viewerId: string | null): RunSummary {
  return {
    id: r.id, driver: r.bot_name ?? r.driver_name ?? 'Unknown', bot: r.player_id === null, mine: viewerId !== null && r.player_id === viewerId,
    car: r.car, color: r.color, ticks: r.ticks, seconds: r.ticks / TICK_HZ, escapes: r.escapes, catches: r.catches,
    bounty: bountyFor(r.escapes), createdAt: r.created_at,
  };
}

const RUN_SELECT = `SELECT runs.*, players.name AS driver_name FROM runs LEFT JOIN players ON players.id = runs.player_id`;

export function getRun(db: Db, id: string): (RunRow & { driver_name: string | null }) | null {
  return (db.prepare(`${RUN_SELECT} WHERE runs.id = ?`).get(id) as (RunRow & { driver_name: string | null }) | undefined) ?? null;
}

/** Most Wanted: highest bounty first, then fastest. */
export function wantedBoard(db: Db, limit: number): (RunRow & { driver_name: string | null })[] {
  return db.prepare(`${RUN_SELECT} WHERE sim_version = ? AND world = ? ORDER BY escapes DESC, ticks ASC, created_at ASC LIMIT ?`)
    .all(SIM_VERSION, DEFAULT_WORLD, limit) as unknown as (RunRow & { driver_name: string | null })[];
}

/** Tracks are rebuilt from replays on demand; keep recent ones in memory. */
const trackCache = new Map<string, Pose[]>();
export function trackOf(run: RunRow): Pose[] | null {
  const hit = trackCache.get(run.id);
  if (hit) return hit;
  const world = getWorld(run.world);
  const inputs = world && decodeReplay(run.replay, TIME_LIMIT_TICKS + 1);
  const track = world && inputs ? trackFromInputs(world, run.car, inputs) : null;
  if (track) {
    if (trackCache.size > 500) trackCache.delete(trackCache.keys().next().value!);
    trackCache.set(run.id, track);
  }
  return track;
}

/** Fill the board with test drivers so a brand-new server is playable. */
export function seedBots(db: Db): number {
  const have = db.prepare('SELECT COUNT(*) AS n FROM runs WHERE player_id IS NULL AND sim_version = ? AND world = ?').get(SIM_VERSION, DEFAULT_WORLD) as { n: number };
  if (have.n > 0) return 0;
  const world = getWorld(DEFAULT_WORLD)!;
  const starting = [14, 9, 6, 4, 2, 1];
  const insert = db.prepare(`INSERT INTO runs (id, player_id, bot_name, sim_version, world, car, color, ticks, replay, escapes, catches, created_at)
    VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`);
  let added = 0;
  tx(db, () => {
    for (let seed = 11; added < BOT_NAMES.length && seed < 400; seed += 7) {
      const bot = generateBotRun(world, seed);
      if (!bot || bot.ticks >= 62 * TICK_HZ) continue;
      insert.run(newId('run'), BOT_NAMES[added], SIM_VERSION, DEFAULT_WORLD, bot.carId, bot.color, bot.ticks, encodeReplay(bot.inputs), starting[added], Date.now());
      added++;
    }
  });
  return added;
}

export interface ChaseOutcome { result: 'busted' | 'gotaway'; ticks: number; payout: number; counted: boolean; run: RunRow }

/**
 * Apply a verified chase. Each cop can earn a run's bounty once and raise its
 * escape count once, so friends cannot farm each other's runs. Chasing your own
 * getaway is practice: nothing is paid or counted.
 */
export function applyChase(db: Db, player: PlayerRow, run: RunRow, car: string, result: 'busted' | 'gotaway', ticks: number): ChaseOutcome {
  return tx(db, () => {
    const own = run.player_id === player.id;
    const prior = db.prepare('SELECT 1 FROM chases WHERE run_id = ? AND player_id = ? AND result = ? AND counted = 1 LIMIT 1').get(run.id, player.id, result);
    const counted = !own && !prior;
    let payout = 0;
    if (counted && result === 'busted') {
      payout = bountyFor(run.escapes);
      db.prepare('UPDATE players SET cash = cash + ? WHERE id = ?').run(payout, player.id);
      db.prepare('UPDATE runs SET catches = catches + 1 WHERE id = ?').run(run.id);
    } else if (counted && result === 'gotaway') {
      db.prepare('UPDATE runs SET escapes = escapes + 1 WHERE id = ?').run(run.id);
      if (run.player_id) db.prepare('UPDATE players SET cash = cash + ? WHERE id = ?').run(ESCAPE_ROYALTY, run.player_id);
    }
    db.prepare('INSERT INTO chases (id, run_id, player_id, car, result, ticks, payout, counted, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(newId('chs'), run.id, player.id, car, result, ticks, payout, counted ? 1 : 0, Date.now());
    const fresh = db.prepare('SELECT * FROM runs WHERE id = ?').get(run.id) as unknown as RunRow;
    return { result, ticks, payout, counted, run: fresh };
  });
}
