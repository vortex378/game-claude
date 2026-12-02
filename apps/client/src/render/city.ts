import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, type World } from '@getaway/sim';
import { scene } from './core';
import { bldBox, FacadeMaterial } from './facade';
import { asphaltTextures, billboardCanvas, GLOW, shopTex, signTex, VGRAD } from './textures';

export interface City {
  asphalt: ReturnType<typeof asphaltTextures>;
  /** Per-frame animation: blinking roof lights, traffic-light cycle, billboards. */
  update(now: number, dt: number): void;
}

/** UVs for the shop-front band: scaled along each wall, blank on top and bottom. */
function bandUV(w: number, h: number, d: number, x: number, z: number, y0: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv as THREE.BufferAttribute, dims = [d, d, 0, 0, w, w];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v;
    if (f === 2 || f === 3) uv.setXY(i, 0, 0); else uv.setX(i, uv.getX(i) * dims[f] / 40);
  }
  g.translate(x, y0 + h / 2, z);
  return g;
}

const emissive = (r: number, g: number, b: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), toneMapped: false });

/** Builds the whole city: roads, markings, buildings, signs, lamps, traffic lights and exit gate. */
export function buildCity(world: World): City {
  const { rc, nb, road, block, half, plazas, exit } = world;
  const r = mulberry32(4242);
  const blds: THREE.BufferGeometry[] = [], bands: THREE.BufferGeometry[] = [], roofs: THREE.BufferGeometry[] = [], tanks: THREE.BufferGeometry[] = [], ledges: THREE.BufferGeometry[] = [];
  const trees: [number, number, number][] = world.trees.map((t) => [t.x, t.z, t.s]);
  const crowns: [number, number, number, number, number][] = [];
  const blinkers: THREE.Mesh[] = [];
  const billboardSpots: { x: number; z: number; w: number; d: number; h: number }[] = [];
  const billboards: THREE.CanvasTexture[] = [];
  const asphalt = asphaltTextures();

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), new THREE.MeshStandardMaterial({
    color: 0xffffff, map: asphalt.map, normalMap: asphalt.normal, normalScale: new THREE.Vector2(0.6, 0.6), roughnessMap: asphalt.rough, roughness: 1, metalness: 0.15, envMapIntensity: 0.5,
  }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  // lane lines and crossings
  const lines: THREE.BufferGeometry[] = [], stripes: THREE.BufferGeometry[] = [];
  for (let i = 0; i <= nb; i++) for (let j = 0; j < nb; j++) {
    const a = rc(j) + road / 2 + 2, b = rc(j + 1) - road / 2 - 2;
    for (let s = a; s < b; s += 6) {
      const p = new THREE.PlaneGeometry(0.28, 3); p.rotateX(-Math.PI / 2); p.translate(rc(i), 0.02, s + 1.5); lines.push(p);
      const q = new THREE.PlaneGeometry(3, 0.28); q.rotateX(-Math.PI / 2); q.translate(s + 1.5, 0.02, rc(i)); lines.push(q);
    }
  }
  for (let i = 0; i <= nb; i++) for (let j = 0; j <= nb; j++) {
    const x = rc(i), z = rc(j);
    for (let k = -3; k <= 3; k++) for (const sgn of [1, -1]) {
      const a = new THREE.PlaneGeometry(1.1, 3.6); a.rotateX(-Math.PI / 2); a.translate(x + k * 2.2, 0.021, z + sgn * (road / 2 - 2.2)); stripes.push(a);
      const b = new THREE.PlaneGeometry(3.6, 1.1); b.rotateX(-Math.PI / 2); b.translate(x + sgn * (road / 2 - 2.2), 0.021, z + k * 2.2); stripes.push(b);
    }
  }
  scene.add(new THREE.Mesh(mergeGeometries(lines), new THREE.MeshStandardMaterial({ color: 0xc9b75a, roughness: 0.5, emissive: 0x2a2610 })));
  scene.add(new THREE.Mesh(mergeGeometries(stripes), new THREE.MeshStandardMaterial({ color: 0x6a707c, roughness: 0.7, transparent: true, opacity: 0.6 })));

  const walks: THREE.BufferGeometry[] = [], curbs: THREE.BufferGeometry[] = [], plazaG: THREE.BufferGeometry[] = [];
  const signSpots: { x: number; z: number; w: number; d: number; h: number }[] = [];
  const center = (nb - 1) / 2;
  for (let i = 0; i < nb; i++) for (let j = 0; j < nb; j++) {
    const x0 = rc(i) + road / 2, x1 = rc(i + 1) - road / 2, z0 = rc(j) + road / 2, z1 = rc(j + 1) - road / 2, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    if (plazas.has(i + ',' + j)) {
      const p = new THREE.BoxGeometry(block, 0.06, block); p.translate(cx, 0.03, cz); plazaG.push(p);
      const fountain = new THREE.Mesh(new THREE.CylinderGeometry(6, 6.4, 1.4, 32), new THREE.MeshStandardMaterial({ color: 0x2a3048, roughness: 0.4, metalness: 0.3 }));
      fountain.position.set(cx, 0.7, cz); scene.add(fountain);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(6.1, 0.16, 6, 48), emissive(0.3, 1.6, 2));
      ring.rotation.x = Math.PI / 2; ring.position.set(cx, 1.45, cz); scene.add(ring);
      const water = new THREE.Mesh(new THREE.CircleGeometry(5.6, 32), new THREE.MeshStandardMaterial({ color: 0x0a2a3a, roughness: 0.05, metalness: 0.8 }));
      water.rotation.x = -Math.PI / 2; water.position.set(cx, 1.35, cz); scene.add(water);
      continue;
    }
    const s = new THREE.BoxGeometry(block, 0.28, block); s.translate(cx, 0.14, cz); walks.push(s);
    for (const [w, d, x, z] of [[block, 0.5, cx, z0 + 0.25], [block, 0.5, cx, z1 - 0.25], [0.5, block, x0 + 0.25, cz], [0.5, block, x1 - 0.25, cz]]) {
      const c = new THREE.BoxGeometry(w, 0.32, d); c.translate(x, 0.16, z); curbs.push(c);
    }
    // Districts: glass towers downtown, offices around them, brick and flats at the edge.
    // Plots come from the shared world, so what you see is exactly what you can hit.
    const blockLots = world.lots.filter((l) => l.x > x0 && l.x < x1 && l.z > z0 && l.z < z1);
    for (const lot of blockLots) {
      const { seed, w, d, x, z, ring } = lot, lots = blockLots.length;
      let style: number, h: number;
      if (ring < 1) { style = r() < 0.7 ? 0 : 1; h = (lots === 1 ? 90 : 60) + r() * 90; }
      else if (ring < 2) { style = r() < 0.35 ? 0 : (r() < 0.7 ? 1 : 2); h = 30 + r() * 55; }
      else { style = r() < 0.55 ? 2 : 3; h = 12 + r() * 28; }
      if (h > 45) {
        // podium + tower + optional setback
        const ph = 9 + Math.floor(r() * 3) * 3.5;
        blds.push(bldBox(w, ph, d, x, 0, z, seed + 0.5, style === 0 ? 1 : style));
        const tw = w * (0.62 + r() * 0.2), td = d * (0.62 + r() * 0.2), ox = (r() - 0.5) * (w - tw) * 0.6, oz = (r() - 0.5) * (d - td) * 0.6;
        if (h > 100 && r() < 0.7) {
          const h1 = h * 0.62;
          blds.push(bldBox(tw, h1 - ph, td, x + ox, ph, z + oz, seed, style));
          const tw2 = tw * 0.72, td2 = td * 0.72;
          blds.push(bldBox(tw2, h - h1, td2, x + ox, h1, z + oz, seed + 0.25, style));
          crowns.push([tw2, td2, x + ox, h, z + oz]);
        } else {
          blds.push(bldBox(tw, h - ph, td, x + ox, ph, z + oz, seed, style));
          crowns.push([tw, td, x + ox, h, z + oz]);
        }
        bands.push(bandUV(w + 0.3, 4.6, d + 0.3, x, z, 0.28));
        if (r() < 0.6) {
          const ant = new THREE.CylinderGeometry(0.18, 0.25, 10 + r() * 14, 6), ah = ant.parameters.height;
          ant.translate(x + ox, h + ah / 2, z + oz); roofs.push(ant);
          const l = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 6), emissive(3, 0.2, 0.2));
          l.position.set(x + ox, h + ah + 0.3, z + oz); l.userData.blink = r() * 6; scene.add(l); blinkers.push(l);
        }
      } else {
        blds.push(bldBox(w, h, d, x, 0, z, seed, style));
        bands.push(bandUV(w + 0.3, 4.6, d + 0.3, x, z, 0.28));
        const ac = new THREE.BoxGeometry(w * 0.3, 1.8, d * 0.28); ac.translate(x + w * 0.15, h + 0.9, z - d * 0.12); roofs.push(ac);
        if (style >= 2 && r() < 0.7) {
          const tk = new THREE.CylinderGeometry(1.6, 1.6, 3, 12); tk.translate(x - w * 0.22, h + 3.6, z + d * 0.2); tanks.push(tk);
          const lg = new THREE.BoxGeometry(2.6, 2.1, 2.6); lg.translate(x - w * 0.22, h + 1.05, z + d * 0.2); roofs.push(lg);
        }
        const rim = new THREE.BoxGeometry(w + 0.4, 0.8, d + 0.4); rim.translate(x, h + 0.4, z); roofs.push(rim);
        // floor ledges every two storeys give the walls depth and shadow lines
        const fh = style === 1 ? 3.7 : style === 2 ? 3.05 : 3.25;
        for (let y = fh * 2 + 0.05; y < h - 2; y += fh * 2) {
          const l = new THREE.BoxGeometry(w + 0.5, 0.28, d + 0.5); l.translate(x, y, z); ledges.push(l);
        }
        const cor = new THREE.BoxGeometry(w + 0.9, 0.5, d + 0.9); cor.translate(x, h - 0.25, z); ledges.push(cor);
      }
      if (r() < 0.4) signSpots.push({ x, z, w, d, h: Math.min(h, 40) });
      if (billboardSpots.length < 4 && h > 45 && h < 120 && r() < 0.3) billboardSpots.push({ x, z, w, d, h: Math.min(h, 60) });
    }
  }
  // skyline beyond the playable city
  for (let k = 0; k < 90; k++) {
    const ang = k / 90 * Math.PI * 2 + r() * 0.05, dist = half + 80 + r() * 200, w = 20 + r() * 32, h = 40 + r() * 190;
    blds.push(bldBox(w, h, w, Math.cos(ang) * dist, 0, Math.sin(ang) * dist, r() * 100, r() < 0.5 ? 0 : (r() < 0.6 ? 1 : 2)));
  }
  scene.add(new THREE.Mesh(mergeGeometries(blds), FacadeMaterial));
  if (ledges.length) scene.add(new THREE.Mesh(mergeGeometries(ledges), new THREE.MeshStandardMaterial({ color: 0x6d6a66, roughness: 0.8, metalness: 0.05 })));
  // trees: trunk + two foliage lobes, instanced
  {
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.18, 2.6, 6).translate(0, 1.3, 0), new THREE.MeshStandardMaterial({ color: 0x2a2018, roughness: 0.9 }), trees.length);
    const leafG = mergeGeometries([new THREE.IcosahedronGeometry(1.5, 1).translate(0, 3.6, 0), new THREE.IcosahedronGeometry(1.1, 1).translate(0.5, 4.6, 0.2)]);
    const leaves = new THREE.InstancedMesh(leafG, new THREE.MeshStandardMaterial({ color: 0x1e3a22, roughness: 0.95, emissive: 0x08140a, flatShading: true }), trees.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
    trees.forEach(([x, z, s], i) => {
      q.setFromAxisAngle(Y, (x * 13 + z * 7) % 6.28);
      m.compose(v.set(x, 0.28, z), q, sc.set(s, s, s));
      trunk.setMatrixAt(i, m); leaves.setMatrixAt(i, m);
    });
    scene.add(trunk, leaves);
  }

  // glowing crowns on towers
  const crownG: THREE.BufferGeometry[] = [];
  for (const [w, d, x, h, z] of crowns) for (const [cw, cd, ox, oz] of [[w + 0.3, 0.3, 0, d / 2], [w + 0.3, 0.3, 0, -d / 2], [0.3, d + 0.3, w / 2, 0], [0.3, d + 0.3, -w / 2, 0]]) {
    const b = new THREE.BoxGeometry(cw, 0.35, cd); b.translate(x + ox, h - 0.2, z + oz); crownG.push(b);
  }
  if (crownG.length) scene.add(new THREE.Mesh(mergeGeometries(crownG), emissive(0.55, 1.5, 2.1)));
  const st = shopTex();
  scene.add(new THREE.Mesh(mergeGeometries(bands), new THREE.MeshStandardMaterial({ color: 0x111318, map: st, emissive: 0xffffff, emissiveMap: st, emissiveIntensity: 1.25, roughness: 0.3 })));
  if (roofs.length) scene.add(new THREE.Mesh(mergeGeometries(roofs), new THREE.MeshStandardMaterial({ color: 0x2a2f3c, roughness: 0.75, metalness: 0.2 })));
  if (tanks.length) scene.add(new THREE.Mesh(mergeGeometries(tanks), new THREE.MeshStandardMaterial({ color: 0x4a3a2a, roughness: 0.85 })));
  scene.add(new THREE.Mesh(mergeGeometries(walks), new THREE.MeshStandardMaterial({ color: 0x262a38, roughness: 0.7, normalMap: asphalt.normal, normalScale: new THREE.Vector2(0.3, 0.3) })));
  scene.add(new THREE.Mesh(mergeGeometries(curbs), new THREE.MeshStandardMaterial({ color: 0x4a4f5e, roughness: 0.6 })));
  scene.add(new THREE.Mesh(mergeGeometries(plazaG), new THREE.MeshStandardMaterial({ color: 0x10241f, roughness: 0.8 })));

  // neon shop signs
  const words: [string, string][] = [['RAMEN', '#ff2e88'], ['MOTEL', '#22e6ff'], ['24H', '#ffb020'], ['CLUB', '#b45cff'], ['NOODLE', '#3dff9a'], ['HOTEL', '#ff2e88'], ['ARCADE', '#22e6ff'], ['BAR', '#ffb020'], ['KARAOKE', '#ff2e88'], ['TAXI', '#ffd23f']];
  const cache = new Map<string, THREE.CanvasTexture>();
  signSpots.slice(0, 30).forEach((p, i) => {
    const [wd, col] = words[i % words.length];
    let t = cache.get(wd);
    if (!t) { t = signTex(wd, col); cache.set(wd, t); }
    const m = new THREE.Mesh(new THREE.PlaneGeometry(12, 3.8), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false, color: new THREE.Color(1.5, 1.5, 1.5), blending: THREE.AdditiveBlending }));
    const side = i % 4, y = 6.5 + (i * 3 % Math.max(4, p.h - 10));
    if (side === 0) m.position.set(p.x, y, p.z + p.d / 2 + 0.35);
    else if (side === 1) { m.position.set(p.x, y, p.z - p.d / 2 - 0.35); m.rotation.y = Math.PI; }
    else if (side === 2) { m.position.set(p.x + p.w / 2 + 0.35, y, p.z); m.rotation.y = Math.PI / 2; }
    else { m.position.set(p.x - p.w / 2 - 0.35, y, p.z); m.rotation.y = -Math.PI / 2; }
    scene.add(m);
  });
  // animated billboards
  billboardSpots.forEach((b, i) => {
    const t = new THREE.CanvasTexture(billboardCanvas(i, 0));
    t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(26, 13), new THREE.MeshBasicMaterial({ map: t, toneMapped: false, color: new THREE.Color(1.1, 1.1, 1.1) }));
    m.position.set(b.x, b.h + 8, b.z + b.d / 2 - 1);
    if (i % 2) { m.rotation.y = Math.PI; m.position.z = b.z - b.d / 2 + 1; }
    const frame = new THREE.Mesh(new THREE.BoxGeometry(27, 14, 0.6), new THREE.MeshStandardMaterial({ color: 0x14161e, roughness: 0.6 }));
    frame.position.copy(m.position); frame.rotation.copy(m.rotation); frame.translateZ(-0.4);
    scene.add(frame, m);
    billboards.push(t);
  });

  // street lamps (instanced), with light cones and pools on the road
  const poleG = new THREE.CylinderGeometry(0.16, 0.22, 9, 8), armG = new THREE.BoxGeometry(0.18, 0.18, 3), headG = new THREE.BoxGeometry(0.9, 0.25, 1.6);
  const n = (nb + 1) * (nb + 1) * 2, poleM = new THREE.MeshStandardMaterial({ color: 0x1b1f2e, roughness: 0.5, metalness: 0.6 });
  const poles = new THREE.InstancedMesh(poleG, poleM, n), arms = new THREE.InstancedMesh(armG, poleM, n);
  const heads = new THREE.InstancedMesh(headG, emissive(2.8, 1.9, 1.0), n);
  const cones = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.6, 5, 9, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0xffb46a, map: VGRAD, alphaMap: VGRAD, transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }), n);
  const pools: THREE.BufferGeometry[] = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0);
  let k = 0;
  for (const { x, z, sgn } of world.lamps) {
    const ax = x - sgn * 1.6, az = z - sgn * 1.6;
    q.setFromAxisAngle(Y, sgn > 0 ? Math.PI * 1.25 : Math.PI * 0.25);
    m4.compose(v.set(x, 4.5, z), q, one); poles.setMatrixAt(k, m4);
    m4.compose(v.set((x + ax) / 2, 8.9, (z + az) / 2), q, one); arms.setMatrixAt(k, m4);
    m4.compose(v.set(ax, 8.8, az), q, one); heads.setMatrixAt(k, m4);
    m4.compose(v.set(ax, 4.3, az), q, one); cones.setMatrixAt(k, m4);
    const pool = new THREE.PlaneGeometry(13, 13); pool.rotateX(-Math.PI / 2); pool.translate(ax, 0.04, az); pools.push(pool);
    k++;
  }
  scene.add(poles, arms, heads, cones);
  scene.add(new THREE.Mesh(mergeGeometries(pools), new THREE.MeshBasicMaterial({ map: GLOW, color: 0x7a5228, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));

  // traffic lights at every crossing (cycling; decorative for now)
  const tlPole: THREE.BufferGeometry[] = [], tlBox: THREE.BufferGeometry[] = [], tlPos: [number, number][] = [];
  for (const { x, z } of world.signals) {
    const p = new THREE.CylinderGeometry(0.13, 0.16, 6.4, 6); p.translate(x, 3.2, z); tlPole.push(p);
    const bx = new THREE.BoxGeometry(0.55, 1.5, 0.5); bx.translate(x, 5.7, z); tlBox.push(bx);
    tlPos.push([x, z]);
  }
  scene.add(new THREE.Mesh(mergeGeometries(tlPole), poleM), new THREE.Mesh(mergeGeometries(tlBox), new THREE.MeshStandardMaterial({ color: 0x111216, roughness: 0.5 })));
  const lampG = new THREE.SphereGeometry(0.17, 8, 6);
  const tlColors = [new THREE.Color(3, 0.15, 0.1), new THREE.Color(3, 1.6, 0.1), new THREE.Color(0.2, 3, 0.8)];
  const trafficLights = tlColors.map((col, ci) => {
    const im = new THREE.InstancedMesh(lampG, new THREE.MeshBasicMaterial({ color: col, toneMapped: false }), tlPos.length * 2);
    tlPos.forEach(([x, z], k2) => { for (const s of [0, 1]) { m4.makeTranslation(s ? x + 0.28 : x, 6.15 - ci * 0.45, s ? z : z - 0.26); im.setMatrixAt(k2 * 2 + s, m4); } });
    scene.add(im);
    return im;
  });

  // exit gate and arrows
  const gate = new THREE.Group(), gm = emissive(0.5, 3, 1.4);
  const p1 = new THREE.Mesh(new THREE.BoxGeometry(1.2, 12, 1.2), gm); p1.position.set(0, 6, -road / 2);
  const p2 = p1.clone(); p2.position.z = road / 2;
  const beam = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, road + 1.2), gm); beam.position.y = 12;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(10, 3.2), new THREE.MeshBasicMaterial({ map: signTex('EXIT', '#3dff9a'), transparent: true, toneMapped: false, color: new THREE.Color(1.5, 1.5, 1.5), side: THREE.DoubleSide }));
  sign.position.set(-0.8, 14.8, 0); sign.rotation.y = -Math.PI / 2;
  gate.add(p1, p2, beam, sign); gate.position.set(exit.x, 0, exit.z); scene.add(gate);
  const arrowM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 2, 1), toneMapped: false, transparent: true, opacity: 0.8 });
  for (let a = 0; a < 4; a++) {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0); sh.lineTo(-3, 3); sh.lineTo(-1.8, 3); sh.lineTo(1.2, 0); sh.lineTo(-1.8, -3); sh.lineTo(-3, -3); sh.lineTo(0, 0);
    const ar = new THREE.Mesh(new THREE.ShapeGeometry(sh), arrowM);
    ar.rotation.x = -Math.PI / 2; ar.position.set(half - 30 + a * 8, 0.05, exit.z); scene.add(ar);
  }

  // concrete barriers along the city edge, exactly where the physics walls are,
  // with reflective red and white chevrons so they read at night
  {
    const body: THREE.BufferGeometry[] = [], strips: THREE.BufferGeometry[] = [];
    for (const wb of world.walls) {
      const w = wb.x1 - wb.x0, d = wb.z1 - wb.z0, cx = (wb.x0 + wb.x1) / 2, cz = (wb.z0 + wb.z1) / 2;
      body.push(new THREE.BoxGeometry(w, 1.1, d).translate(cx, 0.55, cz));
      const along = w > d ? w : d;
      for (let k = 0; k < along; k += 4) {
        const sx = w > d ? wb.x0 + k + 1 : cx, sz = w > d ? cz : wb.z0 + k + 1;
        strips.push(new THREE.BoxGeometry(w > d ? 2 : w + 0.04, 0.22, w > d ? d + 0.04 : 2).translate(sx, 0.78, sz));
      }
    }
    scene.add(new THREE.Mesh(mergeGeometries(body), new THREE.MeshStandardMaterial({ color: 0x8c8d93, roughness: 0.85 })));
    scene.add(new THREE.Mesh(mergeGeometries(strips), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.12, 0.12), toneMapped: false })));
  }

  let bbT = 0;
  return {
    asphalt,
    update(now, dt) {
      for (const b of blinkers) b.visible = Math.floor(now / 700 + b.userData.blink) % 3 !== 0;
      const ph = Math.floor(now / 4000) % 3;
      trafficLights.forEach((im, ci) => { im.visible = ci === 2 - ph || (ph === 1 && ci === 1); });
      bbT += dt;
      if (bbT > 0.12) { bbT = 0; billboards.forEach((t, i) => { billboardCanvas(i, now / 1000); t.needsUpdate = true; }); }
    },
  };
}
