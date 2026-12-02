import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { camera, renderer, scene } from './core';

/** Speed blur, chromatic aberration, vignette and film grain. */
const FxShader = {
  uniforms: { tDiffuse: { value: null }, uBlur: { value: 0 }, uCA: { value: 0.002 }, uVig: { value: 0.85 }, uTime: { value: 0 } },
  vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform sampler2D tDiffuse;uniform float uBlur,uCA,uVig,uTime;varying vec2 vUv;
    float rnd(vec2 c){return fract(sin(dot(c,vec2(12.9898,78.233)))*43758.5453);}
    void main(){vec2 dir=vUv-vec2(.5,.42);float d=length(dir);vec3 col=vec3(0.);float tot=0.;
      for(int i=0;i<8;i++){float t=float(i)/7.;float w=1.-t*.55;col+=texture2D(tDiffuse,vUv-dir*uBlur*t*.07*smoothstep(.22,.62,d)).rgb*w;tot+=w;}col/=tot;
      vec2 off=dir*uCA*(1.+uBlur*2.)*smoothstep(.15,.5,d);col.r=mix(col.r,texture2D(tDiffuse,vUv+off).r,.7);col.b=mix(col.b,texture2D(tDiffuse,vUv-off).b,.7);
      col*=mix(1.,smoothstep(1.05,.28,d),uVig);col+=(rnd(vUv*vec2(1231.,737.)+fract(uTime))-.5)*.022;gl_FragColor=vec4(col,1.);}`,
};

export interface Post { composer: EffectComposer; render: RenderPass; bloom: UnrealBloomPass; fx: ShaderPass }
let post: Post | null = null;

export function setupPost(hi: boolean): Post {
  renderer.setPixelRatio(Math.min(devicePixelRatio, hi ? 1.6 : 1));
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  const rt = new THREE.WebGLRenderTarget(w * renderer.getPixelRatio(), h * renderer.getPixelRatio(), { type: THREE.HalfFloatType, samples: hi ? 4 : 0 });
  const prevScene = post?.render.scene ?? scene, prevCam = post?.render.camera ?? camera;
  post?.composer.dispose();
  const composer = new EffectComposer(renderer, rt);
  const render = new RenderPass(prevScene, prevCam);
  composer.addPass(render);
  const bloom = new UnrealBloomPass(new THREE.Vector2(w * (hi ? 0.5 : 0.35), h * (hi ? 0.5 : 0.35)), hi ? 0.75 : 0.6, 0.5, 0.9);
  composer.addPass(bloom);
  const fx = new ShaderPass(FxShader);
  composer.addPass(fx);
  composer.addPass(new OutputPass());
  composer.setSize(w, h);
  post = { composer, render, bloom, fx };
  return post;
}
