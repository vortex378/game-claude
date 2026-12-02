import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { CARS, type CarSpec } from '@getaway/sim';
import { GLOW } from './textures';
import { buildProcCar } from './procCar';

const LOADER = new GLTFLoader();
LOADER.setMeshoptDecoder(MeshoptDecoder);
export const assetUrl = (file: string): string => import.meta.env.BASE_URL + file;
export function loadGLTF(file: string, onProgress?: (e: ProgressEvent) => void): Promise<GLTF> {
  return new Promise((res, rej) => LOADER.load(assetUrl(file), res, onProgress, rej));
}

export const SHARED = {
  trim: new THREE.MeshStandardMaterial({ color: 0x0b0c10, roughness: 0.5, metalness: 0.3 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0x0b1019, metalness: 0.25, roughness: 0.03, transparent: true, opacity: 0.62, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.2 }),
};

interface Kind {
  wheels: string[];
  paint: (n: string) => boolean; glass: (n: string) => boolean; head: (n: string) => boolean; tail: (n: string) => boolean; signal: (n: string) => boolean;
  /** Brake calipers are children of the wheels in this model; detach them so they do not spin. */
  pads: boolean;
}
const KIND: Record<CarSpec['kind'], Kind> = {
  concept: { wheels: ['WheelFrontL', 'WheelFrontR', 'WheelRearL', 'WheelRearR'], paint: (n) => /^Paint 1/.test(n), glass: (n) => n === 'Glass', head: (n) => n === 'Headlight', tail: (n) => n === 'Brakelight', signal: (n) => n === 'Signallight', pads: true },
  z: { wheels: ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'], paint: (n) => n === 'paint', glass: (n) => n === 'glass', head: (n) => n === 'headlight', tail: (n) => n === 'taillight', signal: (n) => n === 'signal', pads: false },
  proc: { wheels: ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'], paint: (n) => n === 'paint', glass: (n) => n === 'glass', head: (n) => n === 'headlight', tail: (n) => n === 'taillight', signal: (n) => n === 'signal', pads: false },
};

export interface CarModel {
  scene: THREE.Object3D; paint: THREE.MeshPhysicalMaterial; glassSet: Set<THREE.Material>; K: Kind;
  lift: number; wheelR: number; size: THREE.Vector3; zMin: number; zMax: number; top: number; cz: number; rear: THREE.Vector3[];
}

function toPhysicalPaint(m: THREE.Material): THREE.MeshPhysicalMaterial {
  if (m instanceof THREE.MeshPhysicalMaterial) {
    m.clearcoat = 1; m.clearcoatRoughness = 0.04; m.metalness = Math.max(m.metalness, 0.5); m.roughness = Math.min(m.roughness, 0.32); m.envMapIntensity = 1.35;
    return m;
  }
  const color = (m as THREE.MeshStandardMaterial).color?.clone() ?? new THREE.Color(0xffffff);
  return new THREE.MeshPhysicalMaterial({ color, metalness: 0.55, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.35, name: m.name });
}

function prepareModel(root: THREE.Object3D, kind: CarSpec['kind']): CarModel {
  const K = KIND[kind];
  root.updateMatrixWorld(true);
  if (K.pads) for (const n of K.wheels) {
    const w = root.getObjectByName(n);
    if (w?.parent) w.children.filter((c) => /BrakePad/.test(c.name)).forEach((c) => w.parent!.attach(c));
  }
  let paint: THREE.MeshPhysicalMaterial | null = null;
  const glassSet = new Set<THREE.Material>();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const m = o.material as THREE.MeshStandardMaterial, nm = m.name || '';
    if (K.paint(nm)) { paint ??= toPhysicalPaint(m); o.material = paint; }
    else if (K.glass(nm)) glassSet.add(m);
    else if (K.head(nm)) { m.emissive = new THREE.Color(1, 0.97, 0.92); m.emissiveIntensity = 4; }
    else if (K.tail(nm)) { m.emissive = new THREE.Color(1, 0.02, 0.04); m.emissiveIntensity = 3.5; }
    else if (K.signal(nm)) { m.emissive = new THREE.Color(1, 0.45, 0.05); m.emissiveIntensity = 0.5; }
  });
  const box = new THREE.Box3().setFromObject(root), wl = root.getObjectByName(K.wheels[2])!, wb = new THREE.Box3().setFromObject(wl);
  const lift = -wb.min.y, wheelR = (wb.max.y - wb.min.y) / 2;
  const rear = [K.wheels[2], K.wheels[3]].map((n) => root.getObjectByName(n)!.getWorldPosition(new THREE.Vector3()).setY(0.05));
  return {
    scene: root, paint: paint ?? new THREE.MeshPhysicalMaterial({ color: 0xffffff }), glassSet, K, lift, wheelR,
    size: box.getSize(new THREE.Vector3()), zMin: box.min.z, zMax: box.max.z, top: box.max.y + lift, cz: (box.min.z + box.max.z) / 2, rear,
  };
}

export const MODELS: Record<string, CarModel> = {};
const PENDING: Record<string, Promise<CarModel | null>> = {};

/** Loads a car's model once; resolves null (and logs) if it fails, so the game can use a stand-in. */
export function loadCar(id: string, onProgress?: (e: ProgressEvent) => void): Promise<CarModel | null> {
  if (MODELS[id]) return Promise.resolve(MODELS[id]);
  const spec = CARS[id];
  if (spec.file.startsWith('proc:')) {
    // Prototype legend body built in code (swap in a real model by changing `file`; see docs/MODELS.md).
    MODELS[id] = prepareModel(buildProcCar(spec.file.slice(5), 11 - (spec.chapter ?? 10)), 'proc');
    return Promise.resolve(MODELS[id]);
  }
  return (PENDING[id] ??= loadGLTF(CARS[id].file, onProgress)
    .then((g) => (MODELS[id] = prepareModel(g.scene, CARS[id].kind)))
    .catch((e) => { console.warn('Car model failed to load', id, e); delete PENDING[id]; return null; }));
}

export interface WheelRig { node: THREE.Object3D; q0: THREE.Quaternion; spin: THREE.Vector3; steer: THREE.Vector3; front: boolean; angle: number }
export interface CarRig {
  wheels: WheelRig[]; flames: THREE.Mesh[]; paint: THREE.MeshPhysicalMaterial; under: THREE.Mesh; id: string;
  wheelR: number; rear: THREE.Vector3[]; top: number; cz: number; bar?: THREE.Mesh[];
}
export const rigOf = (car: THREE.Object3D): CarRig => car.userData as CarRig;

/** A drivable instance of a loaded car model, painted. Ghosts are see-through with a beacon. */
export function buildCar(id: string, color: string, { ghost = false } = {}): THREE.Group {
  const M = MODELS[id] ?? MODELS.vanta ?? Object.values(MODELS)[0];
  if (!M) return fallbackCar(color, ghost);
  const g = new THREE.Group(), inner = M.scene.clone(true);
  inner.position.y = M.lift;
  g.add(inner);
  const paint = M.paint.clone();
  paint.color.set(color);
  inner.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (o.material === M.paint) o.material = paint;
    else if (M.glassSet.has(o.material)) o.material = SHARED.glass;
    if (ghost) { o.material = (o.material as THREE.Material).clone(); o.material.transparent = true; o.material.opacity = Math.min(o.material.opacity, 0.5); o.material.depthWrite = false; }
  });
  g.updateMatrixWorld(true);
  const wheels = M.K.wheels.map((n, i): WheelRig | null => {
    const node = inner.getObjectByName(n);
    if (!node?.parent) return null;
    const inv = new THREE.Matrix4().copy(node.parent.matrixWorld).invert();
    return { node, q0: node.quaternion.clone(), spin: new THREE.Vector3(1, 0, 0).transformDirection(inv), steer: new THREE.Vector3(0, 1, 0).transformDirection(inv), front: i < 2, angle: 0 };
  }).filter((w): w is WheelRig => w !== null);
  const flames: THREE.Mesh[] = [];
  for (const sd of [1, -1]) {
    const fl = new THREE.Mesh(new THREE.ConeGeometry(0.11, 1.1, 10, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.6, 4), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    fl.rotation.x = -Math.PI / 2; fl.position.set(sd * 0.42, 0.42, M.zMin - 0.5); fl.visible = false;
    g.add(fl); flames.push(fl);
  }
  const under = new THREE.Mesh(new THREE.PlaneGeometry(3, 5.4), new THREE.MeshBasicMaterial({ map: GLOW, color: 0xff2e88, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending }));
  under.rotation.x = -Math.PI / 2; under.position.set(0, 0.04, M.cz); g.add(under);
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(M.size.x * 1.05, M.size.z * 1.12), new THREE.MeshBasicMaterial({ map: GLOW, color: 0x000000, transparent: true, opacity: 0.85, depthWrite: false }));
  sh.rotation.x = -Math.PI / 2; sh.position.set(0, 0.03, M.cz); g.add(sh);
  if (ghost) {
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 90, 10, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 0.2, 0.7), transparent: true, opacity: 0.05, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide }));
    beam.position.y = 48; g.add(beam);
  }
  const rig: CarRig = { wheels, flames, paint, under, id, wheelR: M.wheelR, rear: M.rear, top: M.top, cz: M.cz };
  g.userData = rig;
  return g;
}

function fallbackCar(color: string, ghost: boolean): THREE.Group {
  const g = new THREE.Group(), paint = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(color), metalness: 0.5, roughness: 0.3, clearcoat: 1, transparent: ghost, opacity: ghost ? 0.5 : 1 });
  const b = new THREE.Mesh(new THREE.BoxGeometry(2, 0.8, 4.5), paint); b.position.y = 0.7;
  const c = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.6, 2.2), SHARED.glass); c.position.set(0, 1.35, -0.2);
  const under = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ visible: false }));
  g.add(b, c, under);
  const rig: CarRig = { wheels: [], flames: [], paint, under, id: 'fallback', wheelR: 0.4, rear: [new THREE.Vector3(0.85, 0.05, -1.4), new THREE.Vector3(-0.85, 0.05, -1.4)], top: 1.65, cz: 0 };
  g.userData = rig;
  return g;
}

const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
export function spinWheels(car: THREE.Object3D, dist: number, steer: number): void {
  const u = rigOf(car);
  for (const w of u.wheels) {
    w.angle += dist / u.wheelR;
    _qa.setFromAxisAngle(w.steer, w.front ? steer : 0);
    _qb.setFromAxisAngle(w.spin, w.angle);
    w.node.quaternion.copy(_qa).multiply(_qb).multiply(w.q0);
  }
}

export function addLightbar(car: THREE.Object3D): void {
  const u = rigOf(car), y = u.top, zc = u.cz - 0.25;
  const red = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.1, 0.15), toneMapped: false }), blue = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 0.5, 3.5), toneMapped: false });
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.07, 0.28), SHARED.trim); base.position.set(0, y + 0.02, zc);
  const a = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.24), red); a.position.set(0.28, y + 0.11, zc);
  const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.24), blue); b.position.set(-0.28, y + 0.11, zc);
  car.add(base, a, b);
  u.bar = [a, b];
}
