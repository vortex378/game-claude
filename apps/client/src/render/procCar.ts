import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Prototype bodies for the story legends, built from code: each body is a loft
 * of rounded cross-sections along the car, with a glass canopy, wheels, wings
 * and lights. Stand-ins until real models arrive (see docs/MODELS.md); they use
 * the same node and material names as imported models so the rest of the game
 * cannot tell the difference.
 */

/** [z (0 = rear, 1 = nose), bottom y, top y, half width] */
type Key = [number, number, number, number];
interface Shape {
  length: number;
  wheelR: number; tireW: number; wheelbase: number; frontZ: number; track: number;
  /** Superellipse exponent: 2 = round, higher = boxier. */
  boxy: number;
  body: Key[];
  /** Glass canopy: [z, bottom y, top y, half width]; empty for open cars. */
  cabin: Key[];
  openWheels?: boolean;
  rearWing?: { z: number; y: number; w: number; chord: number; endplates?: boolean };
  frontWing?: { z: number; y: number; w: number; chord: number };
  halo?: boolean; rollHoop?: boolean; airbox?: boolean; lightPod?: boolean; fins?: boolean;
  head: 'strip' | 'round' | 'pods' | 'none';
  livery: 'stripes' | 'band' | 'split' | 'arrow' | 'checker' | 'twin';
  accent: string;
}

const S: Record<string, Shape> = {
  'lmp-closed': {
    length: 4.8, wheelR: 0.36, tireW: 0.34, wheelbase: 2.75, frontZ: 0.78, track: 0.82, boxy: 3,
    body: [[0, 0.22, 0.78, 0.98], [0.12, 0.16, 0.92, 1.0], [0.35, 0.14, 0.8, 1.0], [0.55, 0.14, 0.74, 1.0], [0.75, 0.16, 0.72, 1.0], [0.92, 0.16, 0.52, 0.95], [1, 0.2, 0.3, 0.8]],
    cabin: [[0.38, 0.7, 0.72, 0.42], [0.47, 0.72, 1.06, 0.5], [0.6, 0.72, 1.02, 0.5], [0.7, 0.7, 0.74, 0.44]],
    rearWing: { z: 0.02, y: 1.12, w: 0.95, chord: 0.38, endplates: true }, head: 'strip', livery: 'split', accent: '#00a37a',
  },
  groupc: {
    length: 4.8, wheelR: 0.36, tireW: 0.34, wheelbase: 2.77, frontZ: 0.78, track: 0.83, boxy: 2.6,
    body: [[0, 0.2, 0.86, 0.96], [0.15, 0.13, 0.9, 1.0], [0.4, 0.12, 0.76, 1.0], [0.7, 0.13, 0.7, 1.0], [0.9, 0.14, 0.5, 0.96], [1, 0.18, 0.26, 0.82]],
    cabin: [[0.4, 0.7, 0.72, 0.44], [0.5, 0.72, 1.04, 0.52], [0.62, 0.72, 1.0, 0.52], [0.72, 0.68, 0.7, 0.44]],
    rearWing: { z: 0.03, y: 1.0, w: 0.98, chord: 0.34, endplates: true }, head: 'strip', livery: 'band', accent: '#003a8c',
  },
  'lmp-open': {
    length: 4.65, wheelR: 0.36, tireW: 0.34, wheelbase: 2.73, frontZ: 0.78, track: 0.82, boxy: 3,
    body: [[0, 0.22, 0.82, 0.95], [0.15, 0.15, 0.86, 1.0], [0.4, 0.13, 0.74, 1.0], [0.55, 0.13, 0.66, 0.98], [0.78, 0.15, 0.7, 1.0], [0.94, 0.15, 0.46, 0.92], [1, 0.2, 0.26, 0.76]],
    cabin: [[0.46, 0.64, 0.66, 0.36], [0.52, 0.64, 0.86, 0.36], [0.58, 0.64, 0.82, 0.38], [0.64, 0.64, 0.66, 0.36]],
    rearWing: { z: 0.02, y: 1.14, w: 0.95, chord: 0.36, endplates: true }, rollHoop: true, head: 'strip', livery: 'arrow', accent: '#c4001a',
  },
  longtail: {
    length: 5.0, wheelR: 0.35, tireW: 0.33, wheelbase: 2.3, frontZ: 0.74, track: 0.8, boxy: 2.2,
    body: [[0, 0.3, 0.62, 0.82], [0.12, 0.2, 0.82, 0.98], [0.3, 0.16, 0.86, 1.0], [0.55, 0.14, 0.74, 1.0], [0.75, 0.15, 0.68, 1.0], [0.92, 0.16, 0.5, 0.92], [1, 0.22, 0.3, 0.72]],
    cabin: [[0.42, 0.74, 0.78, 0.44], [0.5, 0.76, 1.0, 0.5], [0.6, 0.74, 0.98, 0.5], [0.7, 0.7, 0.72, 0.42]],
    fins: true, head: 'round', livery: 'twin', accent: '#ff7a00',
  },
  'gt-60s': {
    length: 4.2, wheelR: 0.36, tireW: 0.3, wheelbase: 2.42, frontZ: 0.8, track: 0.8, boxy: 2.2,
    body: [[0, 0.26, 0.78, 0.9], [0.1, 0.2, 0.84, 0.98], [0.3, 0.16, 0.8, 1.0], [0.55, 0.16, 0.72, 0.98], [0.78, 0.18, 0.72, 1.0], [0.93, 0.2, 0.58, 0.9], [1, 0.26, 0.4, 0.66]],
    cabin: [[0.3, 0.76, 0.8, 0.5], [0.4, 0.78, 1.04, 0.56], [0.55, 0.76, 1.02, 0.58], [0.66, 0.72, 0.76, 0.5]],
    head: 'round', livery: 'stripes', accent: '#f2f2f2',
  },
  touring: {
    length: 4.35, wheelR: 0.33, tireW: 0.3, wheelbase: 2.56, frontZ: 0.8, track: 0.82, boxy: 5,
    body: [[0, 0.24, 0.9, 0.92], [0.06, 0.2, 0.94, 0.98], [0.3, 0.18, 0.92, 1.0], [0.7, 0.18, 0.88, 1.0], [0.94, 0.2, 0.82, 0.98], [1, 0.24, 0.66, 0.92]],
    cabin: [[0.22, 0.9, 0.92, 0.8], [0.3, 0.92, 1.36, 0.74], [0.6, 0.92, 1.38, 0.76], [0.7, 0.9, 0.92, 0.82]],
    rearWing: { z: 0.04, y: 1.04, w: 0.8, chord: 0.24 }, head: 'pods', livery: 'stripes', accent: '#1a5ec8',
  },
  'rally-hatch': {
    length: 3.95, wheelR: 0.34, tireW: 0.32, wheelbase: 2.48, frontZ: 0.79, track: 0.82, boxy: 5,
    body: [[0, 0.28, 1.0, 0.94], [0.06, 0.24, 1.04, 1.0], [0.4, 0.22, 0.96, 1.02], [0.75, 0.22, 0.9, 1.02], [0.95, 0.24, 0.82, 0.98], [1, 0.28, 0.66, 0.9]],
    cabin: [[0.06, 1.0, 1.02, 0.86], [0.12, 1.02, 1.46, 0.78], [0.58, 1.0, 1.48, 0.8], [0.7, 0.96, 0.98, 0.86]],
    lightPod: true, head: 'pods', livery: 'twin', accent: '#d4001f',
  },
  'rally-coupe': {
    length: 4.4, wheelR: 0.34, tireW: 0.32, wheelbase: 2.52, frontZ: 0.79, track: 0.82, boxy: 4.5,
    body: [[0, 0.26, 0.92, 0.94], [0.06, 0.22, 0.96, 1.0], [0.35, 0.2, 0.9, 1.0], [0.75, 0.2, 0.86, 1.0], [0.95, 0.22, 0.78, 0.98], [1, 0.26, 0.62, 0.9]],
    cabin: [[0.16, 0.92, 0.94, 0.8], [0.24, 0.94, 1.34, 0.72], [0.52, 0.92, 1.36, 0.76], [0.62, 0.88, 0.9, 0.82]],
    rearWing: { z: 0.03, y: 1.08, w: 0.85, chord: 0.3 }, head: 'pods', livery: 'band', accent: '#e2001a',
  },
  'f1-modern': {
    length: 5.4, wheelR: 0.36, tireW: 0.4, wheelbase: 3.5, frontZ: 0.8, track: 0.92, boxy: 2.4, openWheels: true,
    body: [[0, 0.16, 0.6, 0.18], [0.08, 0.12, 0.66, 0.36], [0.25, 0.1, 0.62, 0.68], [0.45, 0.1, 0.62, 0.66], [0.6, 0.1, 0.6, 0.32], [0.8, 0.12, 0.42, 0.18], [1, 0.12, 0.22, 0.08]],
    cabin: [[0.5, 0.56, 0.58, 0.2], [0.54, 0.58, 0.8, 0.22], [0.6, 0.58, 0.76, 0.22], [0.64, 0.56, 0.58, 0.2]],
    rearWing: { z: 0.0, y: 0.92, w: 0.5, chord: 0.4, endplates: true }, frontWing: { z: 0.99, y: 0.12, w: 0.95, chord: 0.36 },
    halo: true, airbox: true, head: 'none', livery: 'arrow', accent: '#ffcc00',
  },
  'f1-88': {
    length: 4.4, wheelR: 0.33, tireW: 0.42, wheelbase: 2.88, frontZ: 0.8, track: 0.9, boxy: 2.2, openWheels: true,
    body: [[0, 0.14, 0.54, 0.22], [0.08, 0.1, 0.6, 0.4], [0.25, 0.08, 0.56, 0.62], [0.45, 0.08, 0.5, 0.6], [0.6, 0.08, 0.5, 0.28], [0.8, 0.1, 0.36, 0.16], [1, 0.1, 0.18, 0.08]],
    cabin: [[0.52, 0.46, 0.48, 0.18], [0.56, 0.48, 0.66, 0.2], [0.62, 0.48, 0.64, 0.2], [0.66, 0.46, 0.48, 0.18]],
    rearWing: { z: 0.0, y: 0.8, w: 0.46, chord: 0.34, endplates: true }, frontWing: { z: 0.99, y: 0.1, w: 0.85, chord: 0.3 },
    airbox: true, head: 'none', livery: 'checker', accent: '#e8002a',
  },
};
export const PROC_SHAPES = Object.keys(S);

/** Smooth interpolation through keyframes (cosine between neighbours). */
function sample(keys: Key[], z: number): [number, number, number] {
  if (z <= keys[0][0]) return [keys[0][1], keys[0][2], keys[0][3]];
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i];
    if (z <= b[0]) {
      const u = (z - a[0]) / (b[0] - a[0]), s = (1 - Math.cos(u * Math.PI)) / 2;
      return [a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s, a[3] + (b[3] - a[3]) * s];
    }
  }
  const l = keys[keys.length - 1];
  return [l[1], l[2], l[3]];
}

/** Loft rounded cross-sections along z. widthScale maps half-width keys to metres. */
function loft(keys: Key[], length: number, widthScale: number, boxy: number, z0: number, z1: number, slices = 44, ring = 28): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const e = 2 / boxy;
  for (let i = 0; i <= slices; i++) {
    const t = z0 + (z1 - z0) * (i / slices), [bot, top, hw] = sample(keys, t);
    const z = (t - 0.5) * length, mid = (top + bot) / 2, hh = Math.max(0.001, (top - bot) / 2), w = Math.max(0.001, hw * widthScale);
    for (let j = 0; j <= ring; j++) {
      const a = (j / ring) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      pos.push(Math.sign(c) * Math.pow(Math.abs(c), e) * w, mid + Math.sign(s) * Math.pow(Math.abs(s), e) * hh, z);
      uv.push(t, j / ring);
    }
  }
  for (let i = 0; i < slices; i++) for (let j = 0; j < ring; j++) {
    const a = i * (ring + 1) + j, b = a + ring + 1;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  // end caps
  for (const [slice, flip] of [[0, true], [slices, false]] as const) {
    const centre = pos.length / 3, base = slice * (ring + 1);
    let cy = 0;
    for (let j = 0; j < ring; j++) cy += pos[(base + j) * 3 + 1];
    pos.push(0, cy / ring, pos[base * 3 + 2]); uv.push(slice / slices, 0.5);
    for (let j = 0; j < ring; j++) flip ? idx.push(centre, base + j + 1, base + j) : idx.push(centre, base + j, base + j + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Racing livery painted into the body's UV space (u = along the car, v = around it). White areas take the paint colour. */
function liveryTexture(shape: Shape, number: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, 1024, 512);
  g.fillStyle = shape.accent;
  // v: 0 = right side middle, 0.25 = top, 0.5 = left side, 0.75 = bottom
  const H = 512;
  switch (shape.livery) {
    case 'stripes': g.fillRect(0, H * 0.21, 1024, H * 0.035); g.fillRect(0, H * 0.255, 1024, H * 0.035); break;
    case 'band': g.fillRect(0, H * -0.03, 1024, H * 0.08); g.fillRect(0, H * 0.45, 1024, H * 0.08); g.fillRect(0, H * 0.97, 1024, H * 0.06); break;
    case 'split': g.fillRect(0, 0, 420, H); g.fillStyle = '#111'; g.fillRect(420, 0, 30, H); break;
    case 'arrow': for (const y of [0, 0.5, 1]) { g.beginPath(); g.moveTo(0, H * (y - 0.12)); g.lineTo(900, H * y); g.lineTo(0, H * (y + 0.12)); g.fill(); } break;
    case 'checker': g.fillRect(0, H * 0.12, 1024, H * 0.26); g.fillStyle = '#fff'; g.fillRect(560, H * 0.12, 520, H * 0.26); g.fillStyle = shape.accent; g.fillRect(0, H * 0.62, 1024, H * 0.26); g.fillStyle = '#fff'; g.fillRect(560, H * 0.62, 520, H * 0.26); break;
    case 'twin': g.fillRect(0, H * 0.0, 1024, H * 0.05); g.fillRect(0, H * 0.5, 1024, H * 0.05); g.fillStyle = '#222'; g.fillRect(0, H * 0.06, 1024, H * 0.015); g.fillRect(0, H * 0.56, 1024, H * 0.015); break;
  }
  // number roundels on both sides
  for (const v of [0.02, 0.52]) {
    g.save(); g.translate(560, H * v + 8); g.scale(1, 0.8);
    g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, 46, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#111'; g.font = '700 58px "Chakra Petch", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(number), 0, 4);
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false; // canvas y = v
  t.anisotropy = 4;
  return t;
}

const MAT = {
  dark: new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.6, metalness: 0.2, name: 'trim' }),
  carbon: new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.35, metalness: 0.4, name: 'carbon' }),
  tire: new THREE.MeshStandardMaterial({ color: 0x101012, roughness: 0.9, name: 'tire' }),
  rim: new THREE.MeshStandardMaterial({ color: 0xb8bec8, roughness: 0.25, metalness: 0.95, name: 'rim' }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0x0b1019, roughness: 0.05, metalness: 0.3, name: 'glass' }),
  head: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: new THREE.Color(1, 0.97, 0.92), emissiveIntensity: 4, name: 'headlight' }),
  tail: new THREE.MeshStandardMaterial({ color: 0x330000, emissive: new THREE.Color(1, 0.02, 0.04), emissiveIntensity: 3.5, name: 'taillight' }),
};

function box(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

/** Build a legend body. Returns a scene graph shaped like an imported car model. */
export function buildProcCar(shapeId: string, number: number): THREE.Group {
  const sh = S[shapeId] ?? S['lmp-closed'];
  const L = sh.length, root = new THREE.Group();
  const halfW = 1.0; // body half-width keys are in metres already (about 1 m)
  const paint = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: liveryTexture(sh, number), metalness: 0.5, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.04, name: 'paint' });

  const body = new THREE.Mesh(loft(sh.body, L, halfW * 0.98, sh.boxy, 0, 1), paint);
  root.add(body);
  if (sh.cabin.length) {
    const z0 = sh.cabin[0][0], z1 = sh.cabin[sh.cabin.length - 1][0];
    root.add(new THREE.Mesh(loft(sh.cabin, L, 1, 2.6, z0, z1, 20, 24), MAT.glass));
  }

  // aero and details (merged per material)
  const carbon: THREE.BufferGeometry[] = [], dark: THREE.BufferGeometry[] = [], paintBits: THREE.BufferGeometry[] = [];
  const zAt = (t: number) => (t - 0.5) * L;
  if (sh.rearWing) {
    const w = sh.rearWing, z = zAt(w.z) + w.chord / 2;
    paintBits.push(box(w.w * 2, 0.05, w.chord, 0, w.y, z));
    dark.push(box(0.05, w.y - 0.5, 0.12, 0.35, (w.y + 0.5) / 2, z), box(0.05, w.y - 0.5, 0.12, -0.35, (w.y + 0.5) / 2, z));
    if (w.endplates) carbon.push(box(0.03, 0.32, w.chord + 0.1, w.w, w.y + 0.05, z), box(0.03, 0.32, w.chord + 0.1, -w.w, w.y + 0.05, z));
  }
  if (sh.frontWing) {
    const w = sh.frontWing, z = zAt(w.z) - w.chord / 2;
    carbon.push(box(w.w * 2, 0.04, w.chord, 0, w.y, z), box(w.w * 2 * 0.9, 0.03, w.chord * 0.6, 0, w.y + 0.07, z - 0.05));
    carbon.push(box(0.03, 0.18, w.chord + 0.1, w.w, w.y + 0.06, z), box(0.03, 0.18, w.chord + 0.1, -w.w, w.y + 0.06, z));
  }
  if (sh.halo) {
    const halo = new THREE.TorusGeometry(0.3, 0.035, 8, 24, Math.PI);
    halo.rotateX(-Math.PI / 2); halo.translate(0, 0.86, zAt(0.57));
    carbon.push(halo, box(0.05, 0.3, 0.05, 0, 0.72, zAt(0.64)));
  }
  if (sh.airbox) paintBits.push(loft([[0, 0.5, 0.62, 0.1], [0.3, 0.5, 0.98, 0.16], [0.75, 0.5, 0.95, 0.15], [1, 0.5, 0.6, 0.06]], L * 0.25, 1, 2.4, 0, 1, 12, 16).translate(0, 0, zAt(0.37)));
  if (sh.rollHoop) carbon.push(box(0.5, 0.06, 0.08, 0, 1.02, zAt(0.47)), box(0.06, 0.38, 0.08, 0.22, 0.84, zAt(0.47)), box(0.06, 0.38, 0.08, -0.22, 0.84, zAt(0.47)));
  if (sh.fins) paintBits.push(box(0.04, 0.3, 1.0, 0.55, 0.88, zAt(0.1)), box(0.04, 0.3, 1.0, -0.55, 0.88, zAt(0.1)));
  if (sh.lightPod) dark.push(box(1.3, 0.22, 0.12, 0, 0.98, zAt(0.97)));
  // splitter and diffuser
  if (!sh.openWheels) dark.push(box(1.9, 0.04, 0.4, 0, 0.12, zAt(0.98)), box(1.7, 0.18, 0.3, 0, 0.24, zAt(0.02)));
  if (carbon.length) root.add(new THREE.Mesh(mergeGeometries(carbon), MAT.carbon));
  if (dark.length) root.add(new THREE.Mesh(mergeGeometries(dark), MAT.dark));
  if (paintBits.length) root.add(new THREE.Mesh(mergeGeometries(paintBits), paint));

  // lights
  const heads: THREE.BufferGeometry[] = [], tails: THREE.BufferGeometry[] = [];
  const [, frontTop, frontW] = sample(sh.body, 0.96), [, rearTop, rearW] = sample(sh.body, 0.02);
  const hy = Math.max(0.3, frontTop - 0.12), zf = zAt(0.995);
  if (sh.head === 'strip') for (const s of [1, -1]) heads.push(box(0.36, 0.05, 0.08, s * frontW * 0.62, hy, zf - 0.08));
  if (sh.head === 'round') for (const s of [1, -1]) heads.push(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 16).rotateX(Math.PI / 2).translate(s * frontW * 0.6, hy, zf - 0.1));
  if (sh.head === 'pods') for (const s of [1, -1]) heads.push(box(0.3, 0.12, 0.06, s * frontW * 0.62, hy - 0.05, zf - 0.02));
  if (sh.lightPod) for (const x of [-0.45, -0.15, 0.15, 0.45]) heads.push(new THREE.CylinderGeometry(0.09, 0.09, 0.04, 16).rotateX(Math.PI / 2).translate(x, 0.98, zAt(0.97) + 0.07));
  for (const s of [1, -1]) tails.push(box(sh.openWheels ? 0.08 : 0.42, 0.06, 0.06, s * (sh.openWheels ? 0 : rearW * 0.6), Math.max(0.3, rearTop - 0.2), zAt(0.0) - 0.02));
  if (sh.openWheels) tails.push(box(0.1, 0.1, 0.05, 0, 0.34, zAt(0.0) - 0.05));
  if (heads.length) root.add(new THREE.Mesh(mergeGeometries(heads), MAT.head));
  root.add(new THREE.Mesh(mergeGeometries(tails), MAT.tail));

  // wheels: nodes named like imported models so steering and spin work the same
  const tire = new THREE.CylinderGeometry(sh.wheelR, sh.wheelR, sh.tireW, 28).rotateZ(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(sh.wheelR * 0.66, sh.wheelR * 0.66, sh.tireW + 0.02, 10).rotateZ(Math.PI / 2);
  const spokes = mergeGeometries([0, 1, 2, 3, 4].map((k) => box(sh.tireW + 0.03, sh.wheelR * 1.2, 0.06, 0, 0, 0).rotateX((k / 5) * Math.PI)));
  const frontZ = zAt(sh.frontZ), rearZ = frontZ - sh.wheelbase;
  const names: [string, number, number][] = [['wheel_fl', 1, frontZ], ['wheel_fr', -1, frontZ], ['wheel_rl', 1, rearZ], ['wheel_rr', -1, rearZ]];
  for (const [name, side, z] of names) {
    const node = new THREE.Object3D();
    node.name = name;
    node.position.set(side * sh.track, sh.wheelR, z);
    node.add(new THREE.Mesh(tire, MAT.tire), new THREE.Mesh(rim, MAT.rim), new THREE.Mesh(spokes, MAT.rim));
    root.add(node);
  }
  return root;
}
