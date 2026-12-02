/**
 * One tick of player input. Steering is quantised to 17 levels (-8..8) so a whole
 * tick fits in one small integer and replays stay tiny.
 */
export interface TickInput {
  /** -1 (full left) .. 1 (full right), multiples of 1/8. */
  steer: number;
  brake: boolean;
  nitro: boolean;
}

export const STEER_LEVELS = 8;
export const MAX_CODE = (2 * STEER_LEVELS) * 4 + 3; // 67

export function encodeInput(steer: number, brake: boolean, nitro: boolean): number {
  const s = Math.max(-STEER_LEVELS, Math.min(STEER_LEVELS, Math.round(steer * STEER_LEVELS)));
  return (s + STEER_LEVELS) * 4 + (brake ? 2 : 0) + (nitro ? 1 : 0);
}

export function decodeInput(code: number): TickInput {
  return { steer: ((code >> 2) - STEER_LEVELS) / STEER_LEVELS, brake: (code & 2) !== 0, nitro: (code & 1) !== 0 };
}

export const NEUTRAL = encodeInput(0, false, false);
