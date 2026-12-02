import { createHash, randomBytes } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type { Db, PlayerRow } from './db';

export const newId = (prefix: string): string => prefix + '_' + randomBytes(9).toString('base64url');
export const newToken = (): string => randomBytes(32).toString('base64url');
export const hashToken = (t: string): string => createHash('sha256').update(t).digest('hex');

/** Resolves the player from "Authorization: Bearer <token>", or null. */
export function playerFromRequest(db: Db, req: FastifyRequest): PlayerRow | null {
  const h = req.headers.authorization;
  if (!h || !h.startsWith('Bearer ')) return null;
  const token = h.slice(7).trim();
  if (token.length < 20 || token.length > 100) return null;
  const row = db.prepare('SELECT id, name, cash, created_at FROM players WHERE token_hash = ?').get(hashToken(token));
  return (row as PlayerRow | undefined) ?? null;
}

const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} _.-]{1,15}$/u;
export const isValidName = (n: unknown): n is string => typeof n === 'string' && NAME_RE.test(n) && n === n.trim();

export function randomDriverName(): string {
  const a = ['Night', 'Neon', 'Ghost', 'Rapid', 'Silent', 'Chrome', 'Wild', 'Lucky', 'Static', 'Velvet'];
  const b = ['Fox', 'Wolf', 'Comet', 'Viper', 'Hawk', 'Shark', 'Rider', 'Bandit', 'Echo', 'Drift'];
  const r = randomBytes(3);
  return `${a[r[0] % a.length]} ${b[r[1] % b.length]} ${10 + (r[2] % 90)}`;
}
