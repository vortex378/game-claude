import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { renderer, scene } from './core';

/** Mirror the city into the road, blurred by puddle noise and rain ripples (high quality only). */
const WetShader = {
  name: 'WetRoad',
  uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uNoise: { value: null }, uTime: { value: 0 }, uStrength: { value: 1 } }]),
  vertexShader: `uniform mat4 textureMatrix;varying vec4 vUv;varying vec3 vWorld;
    #include <fog_pars_vertex>
    void main(){vUv=textureMatrix*vec4(position,1.);vec4 wp=modelMatrix*vec4(position,1.);vWorld=wp.xyz;vec4 mvPosition=viewMatrix*wp;gl_Position=projectionMatrix*mvPosition;
    #include <fog_vertex>
    }`,
  fragmentShader: `uniform vec3 color;uniform sampler2D tDiffuse;uniform sampler2D uNoise;uniform float uTime;uniform float uStrength;varying vec4 vUv;varying vec3 vWorld;
    #include <fog_pars_fragment>
    void main(){
      float n=texture2D(uNoise,vWorld.xz*.011).r;float puddle=smoothstep(.5,.64,n);
      vec2 rip=texture2D(uNoise,vWorld.xz*.4+vec2(uTime*.07,uTime*.05)).gg-.5;
      float spread=mix(.06,.008,puddle);vec3 acc=vec3(0.);
      for(int i=0;i<6;i++){float o=(float(i)-2.5)*spread;vec4 uv=vUv;uv.xy+=vec2(rip.x*.01,o+rip.y*mix(.02,.006,puddle))*uv.w;acc+=texture2DProj(tDiffuse,uv).rgb;}
      acc/=6.;vec3 col=acc*color*mix(.3,1.,puddle)*uStrength;
      #ifdef USE_FOG
        float fogFactor=1.-exp(-fogDensity*fogDensity*vFogDepth*vFogDepth);col*=1.-fogFactor;
      #endif
      gl_FragColor=vec4(col,1.);}`,
};

let reflector: Reflector | null = null;

export function setupWetRoad(on: boolean, size: number, puddles: THREE.Texture): void {
  if (reflector) { scene.remove(reflector); reflector.dispose(); reflector = null; }
  if (!on) return;
  const pr = renderer.getPixelRatio();
  reflector = new Reflector(new THREE.PlaneGeometry(size, size), {
    clipBias: 0.003, textureWidth: Math.floor(innerWidth * pr * 0.5), textureHeight: Math.floor(innerHeight * pr * 0.5), color: 0x9aa3c0, shader: WetShader, multisample: 0,
  });
  reflector.rotation.x = -Math.PI / 2;
  reflector.position.y = 0.012;
  const m = reflector.material as THREE.ShaderMaterial;
  m.transparent = true; m.blending = THREE.AdditiveBlending; m.depthWrite = false; m.fog = true;
  m.uniforms.uNoise.value = puddles;
  scene.add(reflector);
}

export function updateWetRoad(time: number): void {
  if (reflector) (reflector.material as THREE.ShaderMaterial).uniforms.uTime.value = time;
}

export function resizeWetRoad(w: number, h: number): void {
  if (!reflector) return;
  const pr = renderer.getPixelRatio();
  reflector.getRenderTarget().setSize(Math.floor(w * pr * 0.5), Math.floor(h * pr * 0.5));
}
