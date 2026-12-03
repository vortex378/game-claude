import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { clamp } from '@getaway/sim';
import { pmrem } from './core';
import { MODELS, rigOf, spinWheels } from './cars';

/** Studio scene for the garage: turntable, rim lights, reflective floor. */
export const gScene = new THREE.Scene();
gScene.background = new THREE.Color(0x05060a);
gScene.fog = new THREE.Fog(0x05060a, 14, 40);
export const gCam = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
{
  const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 64), new THREE.MeshStandardMaterial({ color: 0x0a0b10, roughness: 0.18, metalness: 0.6, envMapIntensity: 0.6 }));
  floor.rotation.x = -Math.PI / 2; gScene.add(floor);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.7, 0.08, 64), new THREE.MeshStandardMaterial({ color: 0x14161e, roughness: 0.25, metalness: 0.7 }));
  disc.position.y = 0.04; gScene.add(disc);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(3.66, 0.025, 6, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 1.8, 2.4), toneMapped: false }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.09; gScene.add(ring);
  for (let k = 0; k < 3; k++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(7, 0.06, 0.4), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.1, 1.1, 1.2), toneMapped: false }));
    bar.position.set(0, 5.5, -2 + k * 2); gScene.add(bar);
  }
  const k1 = new THREE.SpotLight(0xffffff, 45, 30, 0.6, 0.5, 1.3); k1.position.set(5, 7, 5); gScene.add(k1);
  const k3 = new THREE.SpotLight(0x22e6ff, 22, 30, 0.7, 0.6, 1.3); k3.position.set(6, 3, -5); gScene.add(k3);
  gScene.add(new THREE.HemisphereLight(0x8090c0, 0x050508, 0.15));
  gScene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
}

let car: THREE.Object3D | null = null;
export let gAngle = 0.6;
export const setGarageAngle = (a: number): void => { gAngle = a; };

export function setGarageCar(next: THREE.Object3D | null): void {
  if (car) gScene.remove(car);
  car = next;
  if (car) { rigOf(car).under.visible = false; gScene.add(car); }
}

export function updateGarage(dt: number, now: number, dragging: boolean): void {
  gAngle += dt * (dragging ? 0 : 0.25);
  if (car) { car.rotation.y = gAngle; spinWheels(car, 0, Math.sin(now / 1600) * 0.3); }
  const portrait = gCam.aspect < 1, W = innerWidth, H = innerHeight;
  const m = car ? MODELS[rigOf(car).id] : undefined;
  // Pull back for long or wide cars so the whole car stays in frame.
  const fitK = m ? clamp(Math.max(m.size.z, m.size.x * 2.2) / 4.1, 1, 1.45) : 1;
  gCam.position.set((portrait ? 9.6 : 7.4) * fitK, (portrait ? 1.9 : 1.55) * fitK, (portrait ? 9.6 : 7.4) * fitK);
  gCam.lookAt(0, 0.55, 0);
  gCam.fov = portrait ? 54 : 30;
  // Landscape: the panel is on the right, so frame the car in the left part of the screen.
  if (portrait) gCam.setViewOffset(W, H * 1.45, 0, H * 0.45, W, H);
  else gCam.setViewOffset(W * 1.12, H * 1.16, W * 0.08, H * 0.02, W, H);
  gCam.updateProjectionMatrix();
}
