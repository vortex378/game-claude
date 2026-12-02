import {
  BOT_NAMES, bountyFor, decodeReplay, DEFAULT_WORLD, encodeReplay, generateBotRun, getWorld, SIM_VERSION,
  TIME_LIMIT_TICKS, trackFromInputs, verifyChase, type BotRun,
} from '@getaway/sim';
import { persist, save } from './save';

export interface BoardRun {
  id: string; driver: string; bot: boolean; mine: boolean; car: string; color: string;
  ticks: number; escapes: number; catches: number; bounty: number;
}
export interface ChaseReceipt { result: 'busted' | 'gotaway'; payout: number; counted: boolean; bounty: number; escapes: number; cash: number }
export interface Profile { name: string; cash: number }

/**
 * Where runs live. Online, the game server verifies and stores everything.
 * Offline (no server configured, or it is unreachable) the same rules run on
 * the device against test drivers, so the game is always playable.
 */
export interface Backend {
  readonly online: boolean;
  profile: Profile;
  board(): Promise<BoardRun[]>;
  runInputs(id: string): Promise<{ run: BoardRun; inputs: number[] }>;
  submitRun(car: string, color: string, inputs: number[]): Promise<{ run: BoardRun; rank: number }>;
  submitChase(runId: string, car: string, inputs: number[]): Promise<ChaseReceipt>;
}

/* ---------------- offline ---------------- */

class LocalBackend implements Backend {
  readonly online = false;
  profile: Profile = { name: 'You', cash: save.career.coins };
  private bots: (BotRun & { name: string; id: string })[] = [];

  constructor() {
    const world = getWorld(DEFAULT_WORLD)!;
    for (let seed = 11; this.bots.length < BOT_NAMES.length && seed < 400; seed += 7) {
      const b = generateBotRun(world, seed);
      if (b && b.ticks < 62 * 60) this.bots.push({ ...b, name: BOT_NAMES[this.bots.length], id: 'bot-' + this.bots.length });
    }
  }

  private all(): BoardRun[] {
    const l = save.local;
    const bots = this.bots.map((b, i): BoardRun => ({ id: b.id, driver: b.name, bot: true, mine: false, car: b.carId, color: b.color, ticks: b.ticks, escapes: l.botEscapes[i] ?? 0, catches: 0, bounty: bountyFor(l.botEscapes[i] ?? 0) }));
    const mine = l.runs.map((r): BoardRun => ({ id: r.id, driver: 'Your getaway', bot: false, mine: true, car: r.car, color: r.color, ticks: r.ticks, escapes: r.escapes, catches: r.catches, bounty: bountyFor(r.escapes) }));
    return [...bots, ...mine].sort((a, b) => b.escapes - a.escapes || a.ticks - b.ticks);
  }

  async board() { return this.all(); }

  async runInputs(id: string) {
    const run = this.all().find((r) => r.id === id);
    if (!run) throw new Error('That getaway no longer exists.');
    const bot = this.bots.find((b) => b.id === id);
    const inputs = bot ? bot.inputs : decodeReplay(save.local.runs.find((r) => r.id === id)!.replay, TIME_LIMIT_TICKS + 1)!;
    return { run, inputs };
  }

  async submitRun(car: string, color: string, inputs: number[]) {
    const ticks = inputs.length;
    const r = { id: 'me-' + Date.now(), car, color, ticks, replay: encodeReplay(inputs), escapes: 0, catches: 0, created: Date.now() };
    const l = save.local;
    l.runs.push(r);
    // keep your 8 fastest getaways
    l.runs.sort((a, b) => a.ticks - b.ticks);
    l.runs = l.runs.slice(0, 8);
    persist();
    const board = this.all(), rank = board.findIndex((b) => b.id === r.id) + 1;
    return { run: board.find((b) => b.id === r.id) ?? board[board.length - 1], rank: rank || board.length };
  }

  async submitChase(runId: string, car: string, inputs: number[]): Promise<ChaseReceipt> {
    const world = getWorld(DEFAULT_WORLD)!, { run, inputs: robber } = await this.runInputs(runId);
    const track = trackFromInputs(world, run.car, robber)!, v = verifyChase(world, car, track, inputs);
    if (!v) throw new Error('Chase could not be verified.');
    const l = save.local, own = run.mine;
    let payout = 0, counted = false;
    const botIdx = this.bots.findIndex((b) => b.id === runId);
    if (v.result === 'busted' && !own && !l.paid.includes(runId)) {
      payout = bountyFor(run.escapes); save.career.coins += payout; l.paid.push(runId); counted = true;
    } else if (v.result === 'gotaway' && !own && !l.escaped.includes(runId)) {
      l.escaped.push(runId); counted = true;
      if (botIdx >= 0) l.botEscapes[botIdx] = (l.botEscapes[botIdx] ?? 0) + 1;
    }
    persist();
    this.profile.cash = save.career.coins;
    const after = this.all().find((r) => r.id === runId)!;
    return { result: v.result, payout, counted, bounty: after.bounty, escapes: after.escapes, cash: save.career.coins };
  }
}

/* ---------------- online ---------------- */

class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

class RemoteBackend implements Backend {
  readonly online = true;
  profile: Profile = { name: '', cash: 0 };
  constructor(private readonly base: string) {}

  private async req<T>(method: string, path: string, body?: unknown, timeoutMs = 8000): Promise<T> {
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(this.base + path, {
        method, signal: ctrl.signal,
        headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(save.token ? { authorization: `Bearer ${save.token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new ApiError(res.status, (data as { message?: string }).message ?? `Server error ${res.status}`);
      return data as T;
    } finally { clearTimeout(timer); }
  }

  async init(): Promise<void> {
    await this.req('GET', '/health', undefined, 4000);
    if (save.token) {
      try {
        this.profile = (await this.req<{ player: Profile }>('GET', '/v1/me')).player;
        return;
      } catch (e) { if (!(e instanceof ApiError && e.status === 401)) throw e; }
    }
    const r = await this.req<{ token: string; player: Profile }>('POST', '/v1/players');
    save.token = r.token; persist();
    this.profile = r.player;
  }

  async board() { return (await this.req<{ runs: BoardRun[] }>('GET', '/v1/wanted?limit=20')).runs; }

  async runInputs(id: string) {
    const r = await this.req<{ run: BoardRun; replay: string }>('GET', `/v1/runs/${encodeURIComponent(id)}`);
    const inputs = decodeReplay(r.replay, TIME_LIMIT_TICKS + 1);
    if (!inputs) throw new Error('That getaway could not be loaded.');
    return { run: r.run, inputs };
  }

  async submitRun(car: string, color: string, inputs: number[]) {
    return this.req<{ run: BoardRun; rank: number }>('POST', '/v1/runs', { world: DEFAULT_WORLD, simVersion: SIM_VERSION, car, color, replay: encodeReplay(inputs) });
  }

  async submitChase(runId: string, car: string, inputs: number[]) {
    const r = await this.req<ChaseReceipt>('POST', '/v1/chases', { runId, car, replay: encodeReplay(inputs) });
    this.profile.cash = r.cash;
    return r;
  }
}

export async function connectBackend(): Promise<{ backend: Backend; error: string | null }> {
  const url = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '');
  if (url) {
    const remote = new RemoteBackend(url);
    try {
      await remote.init();
      return { backend: remote, error: null };
    } catch (e) {
      console.warn('Game server unreachable, playing offline', e);
      return { backend: new LocalBackend(), error: 'Could not reach the game server. Playing offline.' };
    }
  }
  return { backend: new LocalBackend(), error: null };
}
