import * as THREE from 'three';
import { mulberry32 } from '@getaway/sim';
import { ANISO } from './core';

type Ctx = CanvasRenderingContext2D;
export function cv(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}
export function tex(c: HTMLCanvasElement, srgb = true, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = ANISO;
  return t;
}

/** Tileable value noise, normalised to 0..1. */
function noiseField(n: number, seed: number, oct: number): Float32Array {
  const r = mulberry32(seed), f = new Float32Array(n * n);
  for (let o = 0; o < oct; o++) {
    const cell = Math.max(1, n >> (o + 2)), gs = Math.ceil(n / cell) + 1, g: number[] = [];
    for (let i = 0; i < gs * gs; i++) g.push(r());
    const amp = 1 / (o + 1);
    const w = (xx: number, yy: number) => g[(yy % (gs - 1)) * gs + (xx % (gs - 1))];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const gx = x / cell, gy = y / cell, x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0;
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      f[y * n + x] += (w(x0, y0) * (1 - sx) * (1 - sy) + w(x0 + 1, y0) * sx * (1 - sy) + w(x0, y0 + 1) * (1 - sx) * sy + w(x0 + 1, y0 + 1) * sx * sy) * amp;
    }
  }
  let mx = 0;
  for (const v of f) mx = Math.max(mx, v);
  for (let i = 0; i < f.length; i++) f[i] /= mx;
  return f;
}

export function asphaltTextures() {
  const n = 256, f = noiseField(n, 77, 4), r = mulberry32(3);
  const [c1, g1] = cv(n, n), [c2, g2] = cv(n, n), [c3, g3] = cv(n, n);
  const im = g1.createImageData(n, n), nm = g2.createImageData(n, n), rm = g3.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, v = f[i], sp = r();
    const base = 18 + v * 16 + (sp > 0.97 ? 18 : 0) - (sp < 0.03 ? 8 : 0);
    im.data.set([base, base + 1, base + 5, 255], i * 4);
    const hx = f[y * n + ((x + 1) % n)] - f[y * n + ((x - 1 + n) % n)], hy = f[((y + 1) % n) * n + x] - f[((y - 1 + n) % n) * n + x];
    nm.data.set([128 - hx * 180 + (sp - 0.5) * 30, 128 - hy * 180 + (r() - 0.5) * 30, 255, 255], i * 4);
    const rough = v > 0.55 ? 40 : 150 + sp * 80;
    rm.data.set([rough, rough, rough, 255], i * 4);
  }
  g1.putImageData(im, 0, 0); g2.putImageData(nm, 0, 0); g3.putImageData(rm, 0, 0);
  const map = tex(c1), normal = tex(c2, false), rough = tex(c3, false);
  [map, normal, rough].forEach((t) => t.repeat.set(90, 90));
  return { map, normal, rough };
}

export function puddleNoise(): THREE.CanvasTexture {
  const n = 256, f = noiseField(n, 991, 3), f2 = noiseField(n, 123, 4), [c, g] = cv(n, n), im = g.createImageData(n, n);
  for (let i = 0; i < n * n; i++) im.data.set([f[i] * 255, f2[i] * 255, 0, 255], i * 4);
  g.putImageData(im, 0, 0);
  return tex(c, false);
}

export function shopTex(): THREE.CanvasTexture {
  const r = mulberry32(55), [c, g] = cv(512, 64);
  g.fillStyle = '#07080e'; g.fillRect(0, 0, 512, 64);
  const cols = ['#ffcf8a', '#9fd8ff', '#ff8fc8', '#b7ffcf', '#fff1c9', '#ffb27a'];
  for (let x = 0; x < 512;) {
    const w = 40 + r() * 70, col = cols[Math.floor(r() * cols.length)];
    if (r() < 0.75) {
      const gr = g.createLinearGradient(0, 14, 0, 62);
      gr.addColorStop(0, col); gr.addColorStop(1, '#3a2a1c');
      g.fillStyle = gr; g.fillRect(x + 3, 16, w - 6, 46);
      g.fillStyle = ['#ff2e88', '#22e6ff', '#ffb020', '#3dff9a'][Math.floor(r() * 4)]; g.fillRect(x + 3, 4, w - 6, 8);
    } else { g.fillStyle = '#12151f'; g.fillRect(x + 3, 16, w - 6, 46); }
    x += w;
  }
  return tex(c);
}

export function signTex(text: string, color: string): THREE.CanvasTexture {
  const [c, g] = cv(512, 160);
  g.font = 'italic 700 104px "Chakra Petch", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = color; g.shadowBlur = 26; g.fillStyle = color; g.fillText(text, 256, 84);
  g.shadowBlur = 8; g.fillStyle = '#fff'; g.globalAlpha = 0.85; g.fillText(text, 256, 84);
  return tex(c, true, false);
}

function glowTex() {
  const [c, g] = cv(128, 128), gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return tex(c, false, false);
}
function vgradTex() {
  const [c, g] = cv(4, 128), gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 128);
  return tex(c, false, false);
}
export const GLOW = glowTex(), VGRAD = vgradTex();

const BB_TEXTS = [['VOLT', 'ENERGY DRINK', '#22e6ff', '#3a00ff'], ['NOVA', 'PHONE X', '#ff2e88', '#ff8a00'], ['HYPER', 'DRIVE', '#3dff9a', '#007aff'], ['ZEN', 'RAMEN', '#ffb020', '#ff2e88']];
const bbCanvases = [0, 1, 2, 3].map(() => cv(512, 256)[0]);
/** Animated billboard ad, redrawn a few times a second. */
export function billboardCanvas(i: number, phase: number): HTMLCanvasElement {
  const c = bbCanvases[i], g = c.getContext('2d')!, [a, b, c1, c2] = BB_TEXTS[i];
  const gr = g.createLinearGradient(0, 0, 512, 256);
  gr.addColorStop(0, c2); gr.addColorStop(1, '#05060c');
  g.fillStyle = gr; g.fillRect(0, 0, 512, 256);
  g.globalAlpha = 0.25;
  for (let k = 0; k < 8; k++) { g.fillStyle = c1; g.fillRect(((k * 70 + phase * 120) % 600) - 80, 0, 30, 256); }
  g.globalAlpha = 1;
  g.font = 'italic 700 110px "Chakra Petch", Arial'; g.fillStyle = '#fff'; g.shadowColor = c1; g.shadowBlur = 30; g.fillText(a, 30, 130); g.shadowBlur = 0;
  g.font = '600 40px "Chakra Petch", Arial'; g.fillStyle = c1; g.fillText(b, 34, 196);
  return c;
}
