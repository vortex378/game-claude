import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export interface PlayerRow { id: string; name: string; cash: number; created_at: number }
export interface RunRow {
  id: string; player_id: string | null; bot_name: string | null; sim_version: number; world: string;
  car: string; color: string; ticks: number; replay: string; escapes: number; catches: number; created_at: number;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  cash INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  player_id TEXT REFERENCES players(id),
  bot_name TEXT,
  sim_version INTEGER NOT NULL,
  world TEXT NOT NULL,
  car TEXT NOT NULL,
  color TEXT NOT NULL,
  ticks INTEGER NOT NULL,
  replay TEXT NOT NULL,
  escapes INTEGER NOT NULL DEFAULT 0,
  catches INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS runs_board ON runs (sim_version, world, escapes DESC, ticks ASC);
CREATE INDEX IF NOT EXISTS runs_player ON runs (player_id, created_at DESC);
CREATE TABLE IF NOT EXISTS chases (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(id),
  player_id TEXT NOT NULL REFERENCES players(id),
  car TEXT NOT NULL,
  result TEXT NOT NULL,
  ticks INTEGER NOT NULL,
  payout INTEGER NOT NULL,
  counted INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS chases_pair ON chases (run_id, player_id, result);
`;

export type Db = DatabaseSync;

/** Opens (and migrates) the database. Use ':memory:' for tests. */
export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  db.exec(SCHEMA);
  return db;
}

/** Run fn inside a transaction; rolls back on throw. */
export function tx<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
