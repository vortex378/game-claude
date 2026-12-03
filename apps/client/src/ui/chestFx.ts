import { CHESTS, UPGRADES, type ChestKind, type Reward } from '@getaway/sim';
import { $, show } from '../dom';
import { blip, noise } from '../game/audio';

/**
 * Full-screen chest opening: the chest shakes on each tap, then bursts open
 * with a flash, spinning light rays, sparks and flying coins, and the rewards
 * flip in one by one.
 */
export function playChestOpening(kind: ChestKind, rewards: Reward[]): Promise<void> {
  const root = $('chestFx'), c = CHESTS[kind];
  root.innerHTML = `<div class="cfx-rays"></div><canvas></canvas><div class="flash"></div>
    <div class="cfx-title" style="--c:${c.color}">${c.name}</div>
    <div class="big-chest" style="--c:${c.color}"><i class="base"></i><i class="lid"></i><span class="band"></span><span class="lock"></span></div>
    <div class="cfx-hint">Tap the chest to open</div>`;
  show('chestFx', true);
  const canvas = root.querySelector('canvas')!, g = canvas.getContext('2d')!;
  const dpr = Math.min(2, devicePixelRatio);
  canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  g.scale(dpr, dpr);
  const chest = root.querySelector<HTMLElement>('.big-chest')!, hint = root.querySelector<HTMLElement>('.cfx-hint')!;

  interface P { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string; coin: boolean; spin: number }
  const parts: P[] = [];
  let raf = 0, last = performance.now();
  const burst = (n: number, cx: number, cy: number) => {
    const colors = [c.color, '#ffd75e', '#ffffff', '#ff7ab6', '#7ff6ff'];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = 200 + Math.random() * 700, coin = i % 5 === 0;
      parts.push({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 350, life: 0, max: 1.2 + Math.random() * 1.4, size: coin ? 9 : 2 + Math.random() * 4, color: coin ? '#ffc531' : colors[i % colors.length], coin, spin: Math.random() * 6 });
    }
  };
  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    g.clearRect(0, 0, innerWidth, innerHeight);
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life += dt;
      if (p.life > p.max) { parts.splice(i, 1); continue; }
      p.vy += 900 * dt; p.vx *= 0.99; p.x += p.vx * dt; p.y += p.vy * dt;
      const a = 1 - p.life / p.max;
      g.globalAlpha = a;
      if (p.coin) {
        const w = Math.abs(Math.cos(p.life * 8 + p.spin)) * p.size;
        g.fillStyle = '#b07800'; g.beginPath(); g.ellipse(p.x, p.y, w + 1, p.size + 1, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = p.color; g.beginPath(); g.ellipse(p.x, p.y, w, p.size, 0, 0, Math.PI * 2); g.fill();
      } else {
        g.fillStyle = p.color; g.shadowColor = p.color; g.shadowBlur = 10;
        g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
        g.shadowBlur = 0;
      }
    }
    g.globalAlpha = 1;
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  return new Promise((resolve) => {
    let taps = 0, opened = false;
    const shake = () => { chest.classList.remove('shake'); void chest.offsetWidth; chest.classList.add('shake'); };
    chest.addEventListener('click', () => {
      if (opened) return;
      taps++;
      shake();
      blip(300 + taps * 120, 500 + taps * 160, 0.18, 0.06);
      const r = chest.getBoundingClientRect();
      burst(8 * taps, r.left + r.width / 2, r.top + r.height * 0.4);
      if (taps < 3) { hint.textContent = taps === 1 ? 'Again!' : 'One more!'; return; }
      opened = true;
      hint.remove();
      setTimeout(() => {
        chest.classList.add('open');
        root.querySelector('.flash')!.classList.add('go');
        root.querySelector('.cfx-rays')!.classList.add('on');
        noise(0.6, 0.25, 900); blip(400, 1600, 0.7, 0.09);
        burst(220, r.left + r.width / 2, r.top + r.height * 0.4);
        setTimeout(() => {
          chest.style.transition = 'transform .5s, opacity .5s';
          chest.style.transform = 'translateY(30vh) scale(.6)';
          chest.style.opacity = '.25';
          const cards = rewards.map((rw, i) => {
            const st = `style="animation-delay:${0.15 + i * 0.35}s;--r:${(i - (rewards.length - 1) / 2) * 5}deg"`;
            if (rw.kind === 'coins') return `<div class="rw" ${st}><div class="kind">Coins</div><div class="ico"><span class="coin"></span></div><b>+${rw.amount.toLocaleString('en-US')}</b></div>`;
            if (rw.kind === 'part') return `<div class="rw" ${st}><div class="kind">${UPGRADES[rw.key].partKind}</div><div class="ico"><i class="gear"></i></div><b>${UPGRADES[rw.key].part}</b><span>x${rw.amount} · +${rw.amount} ${UPGRADES[rw.key].name} level${rw.amount > 1 ? 's' : ''}</span></div>`;
            return `<div class="rw" ${st}><div class="kind">Rare paint</div><div class="ico"><span class="dot" style="background:${rw.color};color:${rw.color}"></span></div><b>New colour</b></div>`;
          }).join('');
          const box = document.createElement('div');
          box.className = 'rewards';
          box.innerHTML = cards;
          root.appendChild(box);
          rewards.forEach((_, i) => setTimeout(() => blip(700 + i * 150, 1100 + i * 150, 0.15, 0.05), 150 + i * 350));
          const btn = document.createElement('button');
          btn.className = 'btn o cfx-hint';
          btn.style.cssText = 'left:50%;right:auto;transform:translateX(-50%);animation:none;padding:12px 40px;bottom:calc(var(--sb) + 8px);position:absolute';
          btn.textContent = 'Collect';
          btn.addEventListener('click', () => { cancelAnimationFrame(raf); show('chestFx', false); root.innerHTML = ''; resolve(); });
          setTimeout(() => root.appendChild(btn), 300 + rewards.length * 350);
        }, 650);
      }, 250);
    });
  });
}

/** Small chest icon markup for slots and result cards. */
export const chestIcon = (kind: ChestKind): string =>
  `<span class="chest" style="--c:${CHESTS[kind].color}"><i class="base"></i><i class="lid"></i><span class="lock"></span></span>`;
