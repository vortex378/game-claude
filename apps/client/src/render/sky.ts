import * as THREE from 'three';
import { scene } from './core';
import { GLOW } from './textures';

/**
 * Night sky: deep blue zenith, a warm light-polluted horizon, stars that
 * twinkle, a distant mountain ridge and a moon. Not affected by fog.
 */
export function buildSky(): (t: number) => void {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vDir;void main(){vDir=normalize(position);vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position=p.xyww;}`,
    fragmentShader: `uniform float uTime;varying vec3 vDir;
      float h(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
      float n(float x){float i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(h(vec2(i,1.)),h(vec2(i+1.,1.)),f);}
      void main(){
        vec3 d=normalize(vDir);float y=d.y,az=atan(d.z,d.x);
        vec3 zen=vec3(.006,.009,.03),mid=vec3(.025,.03,.085),hor=vec3(.05,.05,.13);
        vec3 col=mix(hor,mid,smoothstep(-.02,.18,y));col=mix(col,zen,smoothstep(.18,.7,y));
        col+=vec3(.35,.14,.1)*exp(-max(y,0.)*12.)*.35;
        // stars
        vec2 g=vec2(az*120.,y*120.);vec2 c=floor(g);float s=h(c);
        if(s>.985&&y>.06){vec2 f=fract(g)-.5;float tw=.6+.4*sin(uTime*2.+s*90.);col+=vec3(.8,.85,1.)*smoothstep(.12,0.,length(f))*tw*smoothstep(.06,.3,y);}
        // distant ridge silhouette
        float ridge=.03+.035*n(az*6.)+.02*n(az*17.+3.)+.008*n(az*45.);
        if(y<ridge)col=vec3(.012,.013,.035)+vec3(.05,.025,.04)*smoothstep(ridge-.015,ridge,y);
        gl_FragColor=vec4(col,1.);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: new THREE.Color(2.2, 2.2, 2.6), fog: false, depthWrite: false, toneMapped: false }));
  moon.scale.set(70, 70, 1);
  moon.position.set(-420, 380, 600);
  scene.add(moon);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(11, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.6, 1.8), fog: false, toneMapped: false }));
  disc.position.copy(moon.position);
  disc.lookAt(0, 0, 0);
  scene.add(disc);
  return (t) => { mat.uniforms.uTime.value = t; sky.position.set(0, 0, 0); };
}
