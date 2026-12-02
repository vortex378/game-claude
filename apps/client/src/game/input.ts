import { encodeInput } from '@getaway/sim';

/**
 * Touch: hold the left or right half to steer, both halves to brake (or brake
 * while steering to drift). Keyboard: arrows/WASD, Space to brake, Up/W/Shift for nitro.
 */
const keys: Record<string, boolean> = {};
const pointers = new Map<number, number>();
let nitroTap = false;

addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; pointers.clear(); });

export const input = {
  pointerDown(id: number, x: number) { pointers.set(id, x); },
  pointerMove(id: number, x: number) { if (pointers.has(id)) pointers.set(id, x); },
  pointerUp(id: number) { pointers.delete(id); },
  clear() { pointers.clear(); },
  tapNitro() { nitroTap = true; },
  /** Read and encode this tick's input. */
  read(): number {
    let l = !!(keys.ArrowLeft || keys.KeyA), r = !!(keys.ArrowRight || keys.KeyD), brake = !!(keys.ArrowDown || keys.KeyS || keys.Space);
    let tl = false, tr = false;
    pointers.forEach((x) => { if (x < innerWidth / 2) tl = true; else tr = true; });
    if (tl && tr) brake = true; else { l = l || tl; r = r || tr; }
    const nitro = nitroTap || !!(keys.ArrowUp || keys.KeyW || keys.ShiftLeft || keys.ShiftRight);
    nitroTap = false;
    return encodeInput((r ? 1 : 0) - (l ? 1 : 0), brake, nitro);
  },
};
