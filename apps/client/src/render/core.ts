import * as THREE from 'three';
import { $ } from '../dom';

/** Renderer, main scene and camera. Importing this module throws if WebGL is unavailable. */
export const canvas = $<HTMLCanvasElement>('c');
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.outputColorSpace = THREE.SRGBColorSpace;

export const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05071a);
scene.fog = new THREE.FogExp2(0x0a0d24, 0.0052);
export const camera = new THREE.PerspectiveCamera(65, 1, 0.3, 1400);
export const pmrem = new THREE.PMREMGenerator(renderer);

scene.add(new THREE.HemisphereLight(0x3a4a9a, 0x06060c, 0.35));
const moon = new THREE.DirectionalLight(0x8fa2ff, 0.45);
moon.position.set(-80, 160, 60);
scene.add(moon);

export const ANISO = Math.min(8, renderer.capabilities.getMaxAnisotropy());
