import type { Pose, World } from '@getaway/sim';
import { $ } from '../dom';

const MS = 224;
export function createMinimap(world: World) {
  const mini = $<HTMLCanvasElement>('mini'), mg = mini.getContext('2d')!;
  const { half, road, rc, nb, plazas, exit } = world;
  const toMini = (v: number) => (v + half + 20) / (2 * half + 40) * MS;
  const base = document.createElement('canvas');
  base.width = base.height = MS;
  const g = base.getContext('2d')!;
  g.fillStyle = '#0b1030'; g.fillRect(0, 0, MS, MS);
  g.fillStyle = '#3a4374';
  const rw = road / (2 * half + 40) * MS;
  for (let i = 0; i <= nb; i++) {
    g.fillRect(toMini(rc(i)) - rw / 2, toMini(-half), rw, toMini(half) - toMini(-half));
    g.fillRect(toMini(-half), MS - toMini(rc(i)) - rw / 2, toMini(half) - toMini(-half), rw);
  }
  g.fillStyle = '#1f5248';
  plazas.forEach((k) => {
    const [i, j] = k.split(',').map(Number);
    g.fillRect(toMini(rc(i) + road / 2), MS - toMini(rc(j + 1) - road / 2), toMini(rc(i + 1)) - toMini(rc(i)) - rw, toMini(rc(j + 1)) - toMini(rc(j)) - rw);
  });
  g.fillStyle = '#3dff9a';
  g.fillRect(toMini(half) - 2, MS - toMini(exit.z) - 6, 10, 12);

  const arrow = (x: number, z: number, h: number, col: string) => {
    mg.save(); mg.translate(toMini(x), MS - toMini(z)); mg.rotate(h); mg.fillStyle = col;
    mg.beginPath(); mg.moveTo(0, -9); mg.lineTo(6, 7); mg.lineTo(-6, 7); mg.closePath(); mg.fill(); mg.restore();
  };
  return {
    draw(p: Pose, ghost: Pose | null, cop: boolean) {
      mg.drawImage(base, 0, 0);
      if (ghost) {
        mg.fillStyle = 'rgba(255,46,136,.35)'; mg.beginPath(); mg.arc(toMini(ghost.x), MS - toMini(ghost.z), 11, 0, 7); mg.fill();
        arrow(ghost.x, ghost.z, ghost.h, '#ff2e88');
      }
      arrow(p.x, p.z, p.h, cop ? '#22e6ff' : '#ffb020');
    },
  };
}
