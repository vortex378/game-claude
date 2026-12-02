import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TRAFFIC_COLORS, trafficPos, type World } from '@getaway/sim';
import { scene } from './core';
import { loadGLTF } from './cars';

/** Traffic and parked cars: real models, baked per material and drawn instanced. */
const TRAFFIC_FILES = ['models/t-skipjack.json', 'models/t-broadside.json', 'models/t-quickstep.json', 'models/t-longnote.json'];
type Cat = 'paint' | 'glass' | 'dark' | 'metal' | 'head' | 'tail';
const TMAT: Record<Cat, THREE.Material> = {
  paint: new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.5, roughness: 0.32, clearcoat: 0.9, clearcoatRoughness: 0.06, envMapIntensity: 1.1 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0x0a0e16, metalness: 0.3, roughness: 0.05, clearcoat: 1, envMapIntensity: 1.6 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x0b0c0f, roughness: 0.7 }),
  metal: new THREE.MeshStandardMaterial({ color: 0x8a9099, metalness: 0.9, roughness: 0.3 }),
  head: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 1.9, 1.8), toneMapped: false }),
  tail: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 0.05, 0.08), toneMapped: false }),
};
function catOf(n: string): Cat {
  if (n === 'paint') return 'paint';
  if (n === 'glass') return 'glass';
  if (n === 'headlight') return 'head';
  if (n === 'taillight' || n === 'signal') return 'tail';
  if (n === 'chrome' || n === 'rim') return 'metal';
  return 'dark';
}
/** Copy a (possibly quantised) geometry to plain float attributes so it can be merged. */
function floatGeo(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal']) {
    const a = src.getAttribute(name);
    if (!a) continue;
    const arr = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) { arr[i * 3] = a.getX(i); arr[i * 3 + 1] = a.getY(i); arr[i * 3 + 2] = a.getZ(i); }
    g.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  if (src.index) g.setIndex(Array.from(src.index.array));
  return g;
}
function bakeTypeGeometries(root: THREE.Object3D): Partial<Record<Cat, THREE.BufferGeometry>> {
  root.updateMatrixWorld(true);
  const groups: Partial<Record<Cat, THREE.BufferGeometry[]>> = {};
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const cat = catOf((o.material as THREE.Material).name), g = floatGeo(o.geometry);
    g.applyMatrix4(o.matrixWorld);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    (groups[cat] ??= []).push(g);
  });
  const out: Partial<Record<Cat, THREE.BufferGeometry>> = {};
  for (const k in groups) out[k as Cat] = mergeGeometries(groups[k as Cat]!);
  return out;
}
type InstSet = Partial<Record<Cat, THREE.InstancedMesh>>;
function makeInstancedSet(geos: Partial<Record<Cat, THREE.BufferGeometry>>, count: number): InstSet {
  const set: InstSet = {};
  for (const k in geos) {
    const im = new THREE.InstancedMesh(geos[k as Cat]!, TMAT[k as Cat], Math.max(1, count));
    im.count = 0; im.frustumCulled = false; scene.add(im);
    set[k as Cat] = im;
  }
  return set;
}
const each = (set: InstSet, fn: (im: THREE.InstancedMesh) => void) => { for (const k in set) fn(set[k as Cat]!); };

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _y = new THREE.Vector3(0, 1, 0), _c = new THREE.Color();
const DRAW_DIST2 = 260 * 260;

export interface Traffic { loaded: number; drawn: number; update(t: number, cam: THREE.Vector3): void }

export async function loadTraffic(world: World): Promise<Traffic> {
  const scenes = await Promise.all(TRAFFIC_FILES.map((f) => loadGLTF(f).then((g) => g.scene).catch(() => null)));
  const moving: { ids: number[]; set: InstSet }[] = [];
  scenes.forEach((s, type) => {
    if (!s) return;
    const geos = bakeTypeGeometries(s);
    const ids = world.traffic.map((c, i) => (c.type === type ? i : -1)).filter((i) => i >= 0);
    moving.push({ ids, set: makeInstancedSet(geos, ids.length) });
    const pk = world.parked.filter((p) => p.type === type), pset = makeInstancedSet(geos, pk.length);
    pk.forEach((p, k) => {
      _q.setFromAxisAngle(_y, p.h); _m.compose(_v.set(p.x, 0, p.z), _q, _s);
      each(pset, (im) => im.setMatrixAt(k, _m));
      pset.paint?.setColorAt(k, _c.set(TRAFFIC_COLORS[p.col % TRAFFIC_COLORS.length]));
    });
    each(pset, (im) => { im.count = pk.length; im.instanceMatrix.needsUpdate = true; });
    if (pset.paint?.instanceColor) pset.paint.instanceColor.needsUpdate = true;
  });
  const traffic: Traffic = {
    loaded: moving.length,
    drawn: 0,
    update(t, cam) {
      let total = 0;
      for (const tt of moving) {
        let n = 0;
        for (const id of tt.ids) {
          const p = trafficPos(world.traffic[id], t), dx = p.x - cam.x, dz = p.z - cam.z;
          if (dx * dx + dz * dz > DRAW_DIST2) continue;
          _q.setFromAxisAngle(_y, p.h); _m.compose(_v.set(p.x, 0, p.z), _q, _s);
          each(tt.set, (im) => im.setMatrixAt(n, _m));
          tt.set.paint?.setColorAt(n, _c.set(TRAFFIC_COLORS[world.traffic[id].col % TRAFFIC_COLORS.length]));
          n++;
        }
        each(tt.set, (im) => { im.count = n; im.instanceMatrix.needsUpdate = true; });
        if (tt.set.paint?.instanceColor) tt.set.paint.instanceColor.needsUpdate = true;
        total += n;
      }
      traffic.drawn = total;
    },
  };
  return traffic;
}
