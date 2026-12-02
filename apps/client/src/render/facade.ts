import * as THREE from 'three';

/**
 * Building facades with interior mapping: every lit window shows a room with
 * depth (back wall, side walls, floor, ceiling lamp, furniture, blinds, TV glow)
 * by ray-casting a box behind the glass in the fragment shader. Distant windows
 * fade to a flat average so they do not shimmer. HQ adds reflections of the city
 * from a captured cube map.
 *
 * Per-building data rides in the aInfo attribute: x = seed, y = style
 * (0 glass tower, 1 office, 2 residential, 3 brick).
 */
export const FacadeMaterial = new THREE.ShaderMaterial({
  uniforms:THREE.UniformsUtils.merge([THREE.UniformsLib.fog,{uEnv:{value:null},uTime:{value:0}}]),
  fog:true,defines:{HQ:1},
  vertexShader:`attribute vec2 aInfo;varying vec3 vW;varying vec3 vN;varying vec2 vInfo;
    #include <fog_pars_vertex>
    void main(){vec4 wp=modelMatrix*vec4(position,1.);vW=wp.xyz;vN=normalize(mat3(modelMatrix)*normal);vInfo=aInfo;vec4 mvPosition=viewMatrix*wp;gl_Position=projectionMatrix*mvPosition;
    #include <fog_vertex>
    }`,
  fragmentShader:`uniform samplerCube uEnv;uniform float uTime;varying vec3 vW;varying vec3 vN;varying vec2 vInfo;
    #include <fog_pars_fragment>
    float hh(vec2 p,float k){p=mod(p,251.);vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)+k);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
    float h1(vec2 p){return hh(p,.0);}
    float h2(vec2 p){return hh(p,.37);}
    float h3(vec2 p){return hh(p,.71);}
    void main(){
      vec3 N=normalize(vN);float seed=floor(vInfo.x*4.+.5)*.25,style=floor(vInfo.y+.5);vec3 V=normalize(vW-cameraPosition);vec3 col;
      if(N.y>.5){col=vec3(.018,.02,.028)+vec3(.02,.012,.006)*h1(floor(vW.xz*.25));}
      else{
        vec3 T=normalize(cross(vec3(0.,1.,0.),N));float u=dot(vW,T),v=vW.y;
        float cw,fh,wx,wy0,wy1;vec3 wall;float litP;
        if(style<.5){cw=1.55;fh=3.9;wx=.035;wy0=.24;wy1=.02;wall=vec3(.025,.035,.05);litP=.38;}
        else if(style<1.5){cw=2.6;fh=3.7;wx=.16;wy0=.24;wy1=.1;wall=vec3(.12,.12,.13);litP=.36;}
        else if(style<2.5){cw=3.1;fh=3.05;wx=.24;wy0=.3;wy1=.16;wall=vec3(.15,.13,.115);litP=.46;}
        else{cw=2.3;fh=3.25;wx=.28;wy0=.32;wy1=.2;wall=vec3(.19,.075,.055);litP=.5;}
        wall*=.75+.5*h1(vec2(seed,3.1));
        // per-building paint: concrete, cream, terracotta, sage, slate
        float pick=h2(vec2(seed,9.7));
        vec3 tint=pick<.2?vec3(1.):pick<.4?vec3(1.25,1.12,.9):pick<.6?vec3(1.35,.85,.7):pick<.8?vec3(.9,1.15,.95):vec3(.85,.95,1.25);
        if(style>.5)wall*=tint;
        vec2 g=vec2(u/cw,v/fh),cell=floor(g),f=fract(g),cid=floor(cell+vec2(seed*37.,seed*13.)+.5);
        float street=exp(-max(v-4.,0.)/9.);
        vec3 amb=vec3(.045,.055,.095)+vec3(1.,.58,.3)*street*.45;
        bool win=f.x>wx&&f.x<1.-wx&&f.y>wy0&&f.y<1.-wy1&&v>5.2;
        vec3 R=reflect(V,N);float fr=.04+.55*pow(1.-max(dot(-V,N),0.),5.);
        #if HQ
          vec3 env=textureCube(uEnv,R,3.5).rgb;
        #else
          vec3 env=vec3(.03,.04,.08);
        #endif
        if(!win){
          float slab=(f.y<wy0*.4)?.65:1.;float pan=.9+.1*step(.5,fract(cell.x*.5+cell.y*.37));
          col=wall*slab*pan*amb*2.4;
          if(style<.5)col=col*.6+env*fr*.7;
          if(f.x<wx*.5||f.x>1.-wx*.5)col*=.7;
        }else{
          float rx=h1(cid),ry=h2(cid),rz=h3(cid);float lit=step(rx,litP);float tv=step(.92,ry)*(1.-lit);
          vec3 lc=mix(vec3(1.,.7,.4),vec3(.78,.88,1.),step(.68,rz));
          float W=cw,H=fh,D=3.2+rz*3.5;vec3 p=vec3(f.x*W,f.y*H,0.);
          vec3 d=vec3(dot(V,T),V.y,dot(V,N));
          float tx=d.x>0.?(W-p.x)/d.x:-p.x/min(d.x,-1e-4);
          float ty=d.y>0.?(H-p.y)/d.y:-p.y/min(d.y,-1e-4);
          float tz=D/max(-d.z,1e-4);
          float t=min(tx,min(ty,tz));vec3 hp=p+d*t;
          vec3 base=mix(vec3(.62,.56,.5),vec3(.5,.54,.6),ry);float lamp;vec3 rc;
          if(t==tz){rc=base;if(hp.y<.95&&hp.x>W*.15&&hp.x<W*.85)rc*=.4;if(hp.y>H*.45&&hp.y<H*.75&&abs(hp.x-W*(.3+.4*rz))<.4)rc=mix(rc,vec3(.3,.22,.15),.55);lamp=.75;}
          else if(t==tx){rc=base*.78;lamp=.55;}
          else if(d.y>0.){rc=vec3(.9);float dc=length(vec2(hp.x-W*.5,hp.z+D*.55));lamp=.4+.9*exp(-dc*dc*.35);}
          else{rc=base*.3;lamp=.4;}
          vec3 inside=rc*lc*lamp*lit*1.45*(1.-clamp(t/(D*2.5),0.,1.)*.35)
            +tv*vec3(.25,.4,.95)*(.55+.45*sin(uTime*6.+rx*40.))*.5*rc
            +rc*.012;
          float blind=step(1.-ry*.75,f.y)*step(.4,rz);
          inside=mix(inside,lc*lit*.36+vec3(.008),blind);
          float far=smoothstep(70.,190.,length(vW-cameraPosition));
          inside=mix(inside,lc*lit*.62+tv*vec3(.08,.12,.3)+vec3(.012),far);
          col=inside+env*fr*(style<.5?.9:.55);
        }
      }
      #ifdef USE_FOG
        float fogFactor=1.-exp(-fogDensity*fogDensity*vFogDepth*vFogDepth);col=mix(col,fogColor,fogFactor);
      #endif
      gl_FragColor=vec4(col,1.);
    }`
});

/** A box building with its seed and style baked into aInfo. */
export function bldBox(w: number, h: number, d: number, x: number, y0: number, z: number, seed: number, style: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y0 + h / 2, z);
  g.deleteAttribute('uv');
  const n = g.attributes.position.count, a = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { a[i * 2] = seed; a[i * 2 + 1] = style; }
  g.setAttribute('aInfo', new THREE.BufferAttribute(a, 2));
  return g;
}
