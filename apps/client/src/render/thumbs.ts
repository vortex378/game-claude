import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildCar, MODELS } from './cars';

/**
 * Small car pictures for the garage list, story map and reward screens,
 * rendered from the real 3D models on a separate tiny renderer (so the game's
 * renderer state is never disturbed). Cached per car and paint.
 */
let r: THREE.WebGLRenderer | null = null, scene: THREE.Scene, cam: THREE.PerspectiveCamera;
const cache = new Map<string, string>();

function setup(): void {
  const canvas = document.createElement('canvas');
  canvas.width = 320; canvas.height = 150;
  r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.setSize(320, 150, false);
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 0.9;
  r.outputColorSpace = THREE.SRGBColorSpace;
  scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(4, 6, 5); scene.add(key);
  const rim = new THREE.DirectionalLight(0x66ddff, 1.6); rim.position.set(-5, 3, -4); scene.add(rim);
  cam = new THREE.PerspectiveCamera(24, 320 / 150, 0.1, 100);
}

/** Data URL of the car, or null if its model is not loaded yet. */
export function carThumb(id: string, color: string): string | null {
  if (!MODELS[id]) return null;
  const k = id + color;
  const hit = cache.get(k);
  if (hit) return hit;
  try {
    if (!r) setup();
    const car = buildCar(id, color), m = MODELS[id];
    car.rotation.y = -0.75;
    scene.add(car);
    const len = Math.max(m.size.z, m.size.x * 2);
    cam.position.set(len * 1.18, len * 0.36, len * 1.18);
    cam.lookAt(0, 0.55, 0);
    r!.render(scene, cam);
    const url = r!.domElement.toDataURL('image/png');
    scene.remove(car);
    cache.set(k, url);
    return url;
  } catch {
    return null;
  }
}

/** Placeholder silhouette (inline SVG) for cars not loaded yet. */
export const SILHOUETTE = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 60"><path d="M10 44c0-6 6-9 14-11l22-9c10-4 22-6 36-6 14 0 26 4 36 11l14 4c8 2 14 5 14 11v4H10z" fill="#3a4560"/><circle cx="42" cy="47" r="9" fill="#1a2030"/><circle cx="122" cy="47" r="9" fill="#1a2030"/></svg>');
