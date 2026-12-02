import * as THREE from 'three';
import { mulberry32 } from '@getaway/sim';
import { scene } from './core';
import { GLOW } from './textures';

/** GPU point sprites for smoke, sparks and road spray. Fixed-size ring buffer. */
export class Particles {
  readonly mat: THREE.ShaderMaterial;
  private i = 0;
  private readonly pos: Float32Array; private readonly alpha: Float32Array; private readonly size: Float32Array;
  private readonly vel: Float32Array; private readonly life: Float32Array; private readonly maxLife: Float32Array;
  private readonly grow: Float32Array; private readonly a0: Float32Array;
  private readonly points: THREE.Points;

  constructor(private readonly max: number, { additive = false, color = [1, 1, 1] as [number, number, number] } = {}) {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.alpha = new Float32Array(max); this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.grow = new Float32Array(max); this.a0 = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: GLOW }, uScale: { value: 600 }, uColor: { value: new THREE.Vector3(...color) } },
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `attribute float aAlpha;attribute float aSize;varying float vA;uniform float uScale;void main(){vA=aAlpha;vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=min(aSize*uScale/max(.1,-mv.z),110.);gl_Position=projectionMatrix*mv;}`,
      fragmentShader: `uniform sampler2D map;uniform vec3 uColor;varying float vA;void main(){vec4 t=texture2D(map,gl_PointCoord);gl_FragColor=vec4(uColor,t.a*vA);if(gl_FragColor.a<.01)discard;}`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, grow: number, a: number): void {
    if (!Number.isFinite(x + y + z)) return;
    const i = this.i;
    this.i = (this.i + 1) % this.max;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3);
    this.life[i] = life; this.maxLife[i] = life; this.size[i] = size; this.grow[i] = grow; this.a0[i] = a;
  }

  update(dt: number, gravity = 0): void {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      this.life[i] -= dt;
      const k = i * 3;
      this.vel[k + 1] -= gravity * dt;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      this.vel[k] *= 0.97; this.vel[k + 2] *= 0.97;
      this.size[i] += this.grow[i] * dt;
      const u = this.life[i] / this.maxLife[i];
      this.alpha[i] = this.a0[i] * Math.min(1, u * 2) * Math.min(1, (1 - u) * 6 + 0.2);
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.aAlpha.needsUpdate = a.aSize.needsUpdate = true;
  }
}

export const smoke = new Particles(260, { color: [0.55, 0.57, 0.66] });
export const sparks = new Particles(160, { additive: true, color: [3, 1.6, 0.5] });
export const spray = new Particles(220, { additive: true, color: [0.35, 0.42, 0.6] });
export const allParticles = [smoke, sparks, spray];

export function sparkBurst(x: number, z: number, n: number): void {
  for (let i = 0; i < n; i++) sparks.spawn(x, 0.6, z, (Math.random() - 0.5) * 14, 2 + Math.random() * 6, (Math.random() - 0.5) * 14, 0.4 + Math.random() * 0.4, 0.18, 0, 1);
}

/* skid marks: a ring of flat instanced quads */
const SKN = 700;
const skids = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.32, 0.55), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), SKN);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
for (let i = 0; i < SKN; i++) skids.setMatrixAt(i, ZERO);
skids.frustumCulled = false;
scene.add(skids);
let skI = 0;
const FLAT = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _y = new THREE.Vector3(0, 1, 0);
export function addSkid(x: number, z: number, h: number): void {
  _q.setFromAxisAngle(_y, h).multiply(FLAT);
  _m.compose(_v.set(x, 0.035, z), _q, _s);
  skids.setMatrixAt(skI, _m);
  skI = (skI + 1) % SKN;
  skids.instanceMatrix.needsUpdate = true;
}
export function clearSkids(): void {
  for (let i = 0; i < SKN; i++) skids.setMatrixAt(i, ZERO);
  skids.instanceMatrix.needsUpdate = true;
}

/* rain: line segments that wrap around the camera */
let rain: THREE.LineSegments | null = null;
export function buildRain(count: number): void {
  if (rain) { scene.remove(rain); rain.geometry.dispose(); }
  const pos = new Float32Array(count * 6), r = mulberry32(5);
  for (let i = 0; i < count; i++) {
    const x = (r() - 0.5) * 140, y = r() * 70, z = (r() - 0.5) * 140;
    pos.set([x, y, z, x + 0.12, y - 1.8, z], i * 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x9fb4ff, transparent: true, opacity: 0.28, depthWrite: false }));
  rain.frustumCulled = false;
  scene.add(rain);
}
export function updateRain(dt: number, cx: number, cz: number): void {
  if (!rain) return;
  const attr = rain.geometry.attributes.position as THREE.BufferAttribute, a = attr.array as Float32Array, fall = 62 * dt;
  for (let i = 0; i < a.length; i += 6) {
    a[i + 1] -= fall; a[i + 4] -= fall;
    if (a[i + 4] < 0) { a[i + 1] += 70; a[i + 4] += 70; }
    const dx = a[i] - cx;
    if (dx > 70) { a[i] -= 140; a[i + 3] -= 140; } else if (dx < -70) { a[i] += 140; a[i + 3] += 140; }
    const dz = a[i + 2] - cz;
    if (dz > 70) { a[i + 2] -= 140; a[i + 5] -= 140; } else if (dz < -70) { a[i + 2] += 140; a[i + 5] += 140; }
  }
  attr.needsUpdate = true;
}
