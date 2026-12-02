import { encodeInput } from '@getaway/sim';

/**
 * Landscape controls: left thumb steers (two buttons), right thumb brakes
 * (brake while steering to drift) and fires Nitro. Keyboard: arrows/WASD,
 * Space or Down to brake, Up/W/Shift for nitro.
 */
const keys: Record<string, boolean> = {};
const held = { left: new Set<number>(), right: new Set<number>(), brake: new Set<number>() };
let nitroTap = false;

addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => input.clear());

/** Wire a hold-to-press button. Pointer capture keeps it pressed while the thumb slides. */
function bindHold(el: HTMLElement, set: Set<number>): void {
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); set.add(e.pointerId); el.classList.add('on'); });
  const up = (e: PointerEvent) => { set.delete(e.pointerId); if (!set.size) el.classList.remove('on'); };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('lostpointercapture', up);
}

export const input = {
  bind(left: HTMLElement, right: HTMLElement, brake: HTMLElement, nitro: HTMLElement) {
    bindHold(left, held.left); bindHold(right, held.right); bindHold(brake, held.brake);
    nitro.addEventListener('pointerdown', (e) => { e.preventDefault(); nitroTap = true; });
  },
  clear() {
    for (const k in keys) keys[k] = false;
    held.left.clear(); held.right.clear(); held.brake.clear();
    document.querySelectorAll('.pedal.on').forEach((el) => el.classList.remove('on'));
  },
  /** Read and encode this tick's input. */
  read(): number {
    const l = !!(keys.ArrowLeft || keys.KeyA) || held.left.size > 0;
    const r = !!(keys.ArrowRight || keys.KeyD) || held.right.size > 0;
    const brake = !!(keys.ArrowDown || keys.KeyS || keys.Space) || held.brake.size > 0;
    const nitro = nitroTap || !!(keys.ArrowUp || keys.KeyW || keys.ShiftLeft || keys.ShiftRight);
    nitroTap = false;
    return encodeInput((r ? 1 : 0) - (l ? 1 : 0), brake, nitro);
  },
};
