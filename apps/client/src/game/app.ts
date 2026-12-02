import * as THREE from 'three';
import {
  angNorm, bountyFor, CAR_IDS, CARS, ChaseSim, clamp, DEFAULT_WORLD, DT, generateBotRun, GetawaySim, getWorld,
  HEAD_START_TICKS, KMH, PAINTS, poseAt, statsOf, TICK_HZ, TIME_LIMIT_TICKS, trackFromInputs, type CarState, type Pose, type SimEvent,
} from '@getaway/sim';
import { $, esc, IS_PHONE, money, REDUCED_MOTION, show } from '../dom';
import { camera, pmrem, renderer, scene } from '../render/core';
import { buildCity } from '../render/city';
import { FacadeMaterial } from '../render/facade';
import { addLightbar, buildCar, loadCar, MODELS, rigOf, spinWheels } from '../render/cars';
import { loadTraffic } from '../render/traffic';
import { addSkid, allParticles, buildRain, clearSkids, smoke, sparkBurst, sparks, spray, updateRain } from '../render/fx';
import { resizeWetRoad, setupWetRoad, updateWetRoad } from '../render/wetroad';
import { setupPost, type Post } from '../render/post';
import { gAngle, gCam, gScene, setGarageAngle, setGarageCar, updateGarage } from '../render/garage';
import { puddleNoise } from '../render/textures';
import { blip, engineSound, noise, sirenTick, startEngine, startSiren, stopEngine, audio } from './audio';
import { connectBackend, type Backend, type BoardRun } from './backend';
import { input } from './input';
import { createMinimap } from './minimap';
import { persist, save } from './save';

const CREDIT_VANTA = 'Vanta GT model: "Car Concept" by Eric Chadwick, Darmstadt Graphics Group, based on a public-domain model by Unity Fan. <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>. Logos removed and simplified.';
const CREDIT_Z = 'Model from the Zuujis free game assets, public domain (CC0).';

const world = getWorld(DEFAULT_WORLD)!;
const paintOf = (id: string): string => save.colors[id] ?? CARS[id].color;
if (!save.quality) save.quality = IS_PHONE ? 'low' : 'high';

/* ---------------- scene setup ---------------- */
await Promise.race([document.fonts.load('italic 700 100px "Chakra Petch"'), new Promise((r) => setTimeout(r, 1500))]).catch(() => undefined);
const city = buildCity(world);
const PUDDLES = puddleNoise();
const minimap = createMinimap(world);

const head = new THREE.SpotLight(0xfff1d8, 140, 80, 0.48, 0.55, 1.2);
head.position.set(0, 0.9, 2.2);
head.target.position.set(0, 0, 24);
const copFlash = new THREE.PointLight(0xff2030, 0, 20, 1.8);
copFlash.position.set(0, 3, 0);
const tailGlow = new THREE.PointLight(0xff1020, 1.2, 7, 2);
tailGlow.position.set(0, 0.6, -3.2);

let post: Post;
function setupQuality(): void {
  const hi = save.quality === 'high';
  post = setupPost(hi);
  buildRain(hi ? 1500 : 600);
  setupWetRoad(hi, 2 * world.half + 80, PUDDLES);
  FacadeMaterial.defines.HQ = hi ? 1 : 0;
  FacadeMaterial.needsUpdate = true;
  resize();
}
function resize(): void {
  const w = innerWidth, h = innerHeight;
  camera.aspect = gCam.aspect = w / h;
  camera.updateProjectionMatrix(); gCam.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  post?.composer.setSize(w, h);
  resizeWetRoad(w, h);
  const scale = h * renderer.getPixelRatio() * 0.55;
  for (const p of allParticles) p.mat.uniforms.uScale.value = scale;
}
addEventListener('resize', resize);

/* ---------------- state ---------------- */
type State = 'loading' | 'menu' | 'garage' | 'starting' | 'countdown' | 'drive' | 'paused' | 'result';
type Mode = 'robber' | 'cop';
interface Target { run: BoardRun; track: Pose[] }

let state: State = 'loading', mode: Mode = 'robber';
let sim: GetawaySim | ChaseSim | null = null, target: Target | null = null;
let acc = 0, countdown = 0, lastCount = -1, attractT = 0, skidAcc = 0, shake = 0, roll = 0, fovNow = 65;
let pausedFrom: State | null = null;
let playerCar: THREE.Group | null = null, ghostCar: THREE.Group | null = null, attractCar: THREE.Group | null = null;
let board: BoardRun[] = [];
const events: SimEvent[] = [];
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
// Menu backdrop: a test driver's run, simulated locally.
const attract = generateBotRun(world, 11)!;

/* ---------------- loading ---------------- */
$('loading').textContent = 'Loading cars and traffic…';
const [, traffic, net] = await Promise.all([
  loadCar(save.car, (e) => { if (e.total) $('loading').textContent = 'Loading your car… ' + Math.round(e.loaded / e.total * 100) + '%'; }),
  loadTraffic(world),
  connectBackend(),
]);
const backend: Backend = net.backend;
traffic.update(0, camera.position);

// Capture the city once into a cube map: reflections for paint, glass and windows.
const cubeRT = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
const cubeCam = new THREE.CubeCamera(1, 1000, cubeRT);
cubeCam.position.set(world.rc(3), 4, world.rc(2) + 20);
scene.add(cubeCam);
FacadeMaterial.uniforms.uEnv.value = null;
FacadeMaterial.defines.HQ = 0;
FacadeMaterial.needsUpdate = true;
cubeCam.update(renderer, scene);
FacadeMaterial.uniforms.uEnv.value = cubeRT.texture;
scene.environment = pmrem.fromCubemap(cubeRT.texture).texture;

/* ---------------- cars ---------------- */
async function ensureCars(ids: string[]): Promise<void> {
  const need = [...new Set(ids)].filter((id) => !MODELS[id]);
  if (!need.length) return;
  show('busy', true);
  await Promise.all(need.map((id) => loadCar(id)));
  show('busy', false);
}
function setPlayerCar(cop: boolean): void {
  if (playerCar) scene.remove(playerCar);
  playerCar = buildCar(save.car, paintOf(save.car));
  if (cop) addLightbar(playerCar);
  playerCar.add(head, head.target, tailGlow);
  if (cop) playerCar.add(copFlash);
  scene.add(playerCar);
}
function setGhost(run: BoardRun | null): void {
  if (ghostCar) scene.remove(ghostCar);
  ghostCar = run ? buildCar(CARS[run.car] ? run.car : 'vanta', run.color || '#ff3b1f', { ghost: true }) : null;
  if (ghostCar) scene.add(ghostCar);
}
const placeCar = (car: THREE.Object3D, p: Pose): void => { car.position.set(p.x, 0, p.z); car.rotation.y = p.h; };

/* ---------------- HUD helpers ---------------- */
function msg(text: string, sub: string, color = 'var(--pink)'): void {
  $('msg').innerHTML = `<div class="m" style="--c:${color}">${esc(text)}</div>${sub ? `<span class="s">${esc(sub)}</span>` : ''}`;
}
function toast(text: string): void {
  const d = document.createElement('div');
  d.className = 'toast'; d.textContent = text;
  $('hud').appendChild(d);
  setTimeout(() => d.remove(), 850);
}
function flash(): void {
  const d = document.createElement('div');
  d.className = 'hitflash';
  $('fxLayer').appendChild(d);
  setTimeout(() => d.remove(), 400);
}
const label = (r: BoardRun): string => (r.mine ? 'your getaway' : r.bot ? `${r.driver} (test driver)` : r.driver);

/* ---------------- run flow ---------------- */
async function startRun(m: Mode, runId?: string): Promise<void> {
  if (state === 'starting') return;
  const prev = state;
  state = 'starting';
  try {
    let tgt: Target | null = null;
    if (m === 'cop') {
      if (!runId) throw new Error('No getaway to chase yet.');
      const { run: fresh, inputs } = await backend.runInputs(runId);
      const track = trackFromInputs(world, fresh.car, inputs);
      if (!track) throw new Error('That getaway was recorded in another version of the game.');
      tgt = { run: fresh, track };
    }
    await ensureCars([save.car, ...(tgt && CARS[tgt.run.car] ? [tgt.run.car] : [])]);
    mode = m; target = tgt;
    sim = m === 'cop' ? new ChaseSim(world, statsOf(save.car), tgt!.track) : new GetawaySim(world, statsOf(save.car));
    acc = 0; countdown = 2.4; lastCount = -1; events.length = 0;
    setPlayerCar(m === 'cop');
    setGhost(tgt?.run ?? null);
    if (attractCar) attractCar.visible = false;
    clearSkids();
    post.render.scene = scene; post.render.camera = camera;
    camera.clearViewOffset();
    show('menu', false); show('sheet', false); show('garage', false); show('hud', true);
    $('target').hidden = m !== 'cop';
    $('tLabel').textContent = m === 'cop' ? 'Escapes in' : 'Time';
    const z = $('zones');
    z.classList.toggle('show', !save.seenControls);
    if (!save.seenControls) setTimeout(() => z.classList.remove('show'), 4500);
    save.seenControls = true; persist();
    placeCar(playerCar!, sim.car);
    snapCamera(sim.car);
    state = 'countdown';
    audio(); startEngine();
    if (m === 'cop') startSiren();
  } catch (e) {
    state = prev === 'result' ? 'result' : 'menu';
    sheet(`<div class="card"><h1 style="font-size:40px">Not now</h1><div class="sub">${esc((e as Error).message)}</div><div class="acts"><button class="btn g" data-act="menu">Menu</button></div></div>`);
  }
}

const sheet = (html: string): void => { $('sheet').innerHTML = html; show('sheet', true); };

function finish(): void {
  if (!sim?.result) return;
  state = 'result';
  stopEngine();
  $('drift').classList.remove('on');
  show('hud', false);
  const s = sim, secs = (s.tick / TICK_HZ).toFixed(1);
  if (s instanceof GetawaySim && s.result === 'escaped') {
    blip(400, 1200, 0.5, 0.08);
    sheet(`<div class="card" style="--c:var(--green)"><h1>Escaped</h1><div class="stat2"><div><b>${secs}s</b><span>Getaway time</span></div><div><b id="rRank">…</b><span>Most Wanted rank</span></div></div>
      <div class="sub" id="rSub">Saving your getaway…</div><div class="acts"><button class="btn c" data-act="chaseMine" id="rChase" disabled>Chase your own getaway</button><div class="row2"><button class="btn p" data-act="rob">Drive again</button><button class="btn g" data-act="menu">Menu</button></div></div></div>`);
    backend.submitRun(save.car, paintOf(save.car), s.inputs).then(({ run, rank }) => {
      $('rRank').textContent = '#' + rank;
      $('rSub').textContent = `Your run is on the Most Wanted board with a ${money(run.bounty)} bounty. Every cop it escapes raises it${backend.online ? ' and pays you' : ''}.`;
      const b = $<HTMLButtonElement>('rChase');
      b.disabled = false; b.dataset.id = run.id;
    }).catch((e: Error) => {
      $('rRank').textContent = '-';
      $('rSub').innerHTML = `<span class="err">${esc(e.message)}</span>`;
    });
  } else if (s instanceof GetawaySim) {
    noise(0.4, 0.2, 300);
    sheet(`<div class="card"><h1>Too slow</h1><div class="sub">Police sealed the city after ${TIME_LIMIT_TICKS / TICK_HZ} seconds. Find a faster way to the exit in the top-right corner.</div><div class="acts"><button class="btn p" data-act="rob">Try again</button><button class="btn g" data-act="menu">Menu</button></div></div>`);
  } else if (target) {
    const run = target.run, busted = s.result === 'busted';
    if (busted) blip(600, 1500, 0.6, 0.09); else noise(0.5, 0.15, 200);
    sheet(busted
      ? `<div class="card" style="--c:var(--cyan)"><h1>Busted</h1><div class="stat2"><div><b id="rPay">…</b><span>Bounty paid</span></div><div><b>${secs}s</b><span>Catch time</span></div></div><div class="sub" id="rSub">You caught ${esc(label(run))}.</div>
        <div class="acts"><button class="btn c" data-act="next">Next target</button><div class="row2"><button class="btn p" data-act="rob">Drive a getaway</button><button class="btn g" data-act="menu">Menu</button></div></div></div>`
      : `<div class="card"><h1>They got away</h1><div class="stat2"><div><b id="rBounty">…</b><span>New bounty</span></div><div><b id="rEsc">…</b><span>Cops escaped</span></div></div><div class="sub" id="rSub">${esc(run.mine ? 'Your getaway' : run.driver)} reached the exit. Cut through a plaza or drift the corners to close the gap.</div>
        <div class="acts"><button class="btn c" data-act="again">Chase again</button><div class="row2"><button class="btn g" data-act="next">Next target</button><button class="btn g" data-act="menu">Menu</button></div></div></div>`);
    backend.submitChase(run.id, save.car, s.inputs).then((r) => {
      if (busted) {
        $('rPay').textContent = r.payout ? '+' + money(r.payout) : '$0';
        if (!r.counted) $('rSub').textContent += run.mine ? ' Chasing your own getaway is practice, so no bounty.' : ' You already collected this bounty.';
      } else {
        $('rBounty').textContent = money(r.bounty);
        $('rEsc').textContent = String(r.escapes);
      }
    }).catch((e: Error) => {
      $('rSub').innerHTML += `<div class="err">${esc(e.message)}</div>`;
    });
  }
}

function pickTarget(except?: BoardRun): BoardRun | undefined {
  const l = board.filter((r) => !r.mine).sort((a, b) => b.bounty - a.bounty);
  return l.find((r) => r.id !== except?.id) ?? l[0] ?? board[0];
}

/* ---------------- menus ---------------- */
$('sheet').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (!b || (b as HTMLButtonElement).disabled) return;
  const a = b.dataset.act;
  if (a === 'menu') toMenu();
  else if (a === 'rob') void startRun('robber');
  else if (a === 'again') void startRun('cop', target?.run.id);
  else if (a === 'next') void refreshBoard().then(() => startRun('cop', pickTarget(target?.run)?.id));
  else if (a === 'chaseMine') void startRun('cop', b.dataset.id);
  else if (a === 'resume') { show('sheet', false); state = pausedFrom ?? 'drive'; pausedFrom = null; }
  else if (a === 'quit') { stopEngine(); toMenu(); }
  else if (a === 'q') { save.quality = b.dataset.v as 'low' | 'high'; persist(); setupQuality(); openSettings(); }
  else if (a === 'snd') { save.sound = !save.sound; persist(); openSettings(); }
  else if (a === 'close') show('sheet', false);
});
$('pauseBtn').addEventListener('click', () => {
  if (state !== 'drive' && state !== 'countdown') return;
  pausedFrom = state; state = 'paused'; input.clear();
  sheet(`<div class="card"><h1 style="font-size:44px">Paused</h1><div class="acts"><button class="btn p" data-act="resume">Resume</button><button class="btn g" data-act="quit">Quit to menu</button></div></div>`);
});
function openSettings(): void {
  sheet(`<div class="card"><h1 style="font-size:40px;--c:var(--cyan)">Settings</h1><div style="margin-top:14px">
    <div class="set"><span>Graphics<small>High adds wet-road reflections, window reflections and a sharper image. Low runs smoother on older phones.</small></span><div class="seg"><button data-act="q" data-v="low" aria-pressed="${save.quality === 'low'}">Low</button><button data-act="q" data-v="high" aria-pressed="${save.quality === 'high'}">High</button></div></div>
    <div class="set"><span>Sound</span><div class="seg"><button data-act="snd" aria-pressed="${save.sound}">${save.sound ? 'On' : 'Off'}</button></div></div>
    <div class="set"><span>Controls<small>Hold the left or right half of the screen to steer. Hold both to brake, or brake while steering to drift. Drifts and near misses fill Nitro.</small></span></div>
    <div class="set"><span>Profile<small>${backend.online ? `Online as ${esc(backend.profile.name)}.` : 'Offline: runs are saved on this device.'}</small></span></div>
    <div class="set"><span>Credits<small>${CREDIT_VANTA.replace(/<[^>]+>/g, '')}<br>Blue Hour, Longnote, Windshift, Broadside, Quickstep, Skipjack and the traffic cars: Zuujis free game assets, public domain (CC0).</small></span></div>
    </div><div class="acts"><button class="btn g" data-act="close">Done</button></div></div>`);
}
$('setBtn').addEventListener('click', openSettings);
$('robBtn').addEventListener('click', () => void startRun('robber'));
$('copBtn').addEventListener('click', () => void startRun('cop', pickTarget()?.id));
$('garageBtn').addEventListener('click', openGarage);
$('wlist').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
  if (b?.dataset.id) void startRun('cop', b.dataset.id);
});

async function refreshBoard(): Promise<void> {
  try { board = await backend.board(); } catch (e) { console.warn('board failed', e); }
}

function toMenu(): void {
  state = 'menu';
  show('hud', false); show('sheet', false); show('garage', false); show('menu', true);
  post.render.scene = scene; post.render.camera = camera;
  if (playerCar) playerCar.visible = false;
  if (ghostCar) ghostCar.visible = false;
  if (attractCar) { scene.remove(attractCar); attractCar = null; }
  void loadCar(save.car).then(() => {
    if (state !== 'menu') return;
    if (attractCar) scene.remove(attractCar);
    attractCar = buildCar(save.car, paintOf(save.car));
    scene.add(attractCar);
  });
  renderMenu();
  void refreshBoard().then(renderMenu);
}

function renderMenu(): void {
  $('cash').textContent = money(backend.profile.cash);
  const s = CARS[save.car];
  $('carName').textContent = s.name;
  $('carCls').textContent = 'Class ' + s.cls + ', your car';
  $('carSw').style.background = paintOf(save.car);
  const chip = $('netChip');
  chip.hidden = backend.online;
  chip.classList.add('off');
  $('note').textContent = backend.online
    ? `Online as ${backend.profile.name}. Every run is verified by the server.`
    : net.error ?? 'Offline: runs are saved on this device. "Test driver" runs are practice targets.';
  const list = board.slice(0, 3);
  $('wlist').innerHTML = list.length
    ? list.map((r, i) => `<button class="wrow${r.mine ? ' mine' : ''}" data-id="${esc(r.id)}"><span class="rank">${i + 1}</span><span class="who"><b>${esc(r.mine ? 'Your getaway' : r.driver)}</b><span>${r.bot ? 'Test driver, ' : ''}${esc((CARS[r.car] ?? CARS.vanta).name)}, ${(r.ticks / TICK_HZ).toFixed(1)}s, ${r.escapes} escaped</span></span><span class="bounty">${money(r.bounty)}</span><span class="go">Chase</span></button>`).join('')
    : '<div class="note" style="padding:8px">Loading the board…</div>';
}

/* ---------------- garage ---------------- */
let gIdx = 0, gReq = 0, gDrag: { x: number; a: number } | null = null;
function openGarage(): void {
  state = 'garage';
  gIdx = CAR_IDS.indexOf(save.car);
  show('menu', false); show('garage', true);
  post.render.scene = gScene; post.render.camera = gCam;
  void showGarageCar();
}
async function showGarageCar(): Promise<void> {
  const id = CAR_IDS[gIdx], req = ++gReq, s = CARS[id];
  $('gName').innerHTML = `${esc(s.name)}<i>${s.cls}</i>`;
  $('gDesc').textContent = MODELS[id] ? s.desc : 'Loading…';
  $('gCount').textContent = `${gIdx + 1} / ${CAR_IDS.length}`;
  const row = (l: string, v: number) => `<div class="stat"><span>${l}</span><i><b style="width:${Math.round(clamp((v - 0.8) / 0.4, 0, 1) * 100)}%"></b></i><em>${Math.round(v * 100)}</em></div>`;
  $('gStats').innerHTML = row('Top speed', s.stats.speed) + row('Handling', s.stats.handling) + row('Acceleration', s.stats.nitro);
  const pal = [s.color, ...PAINTS.filter((c) => c !== s.color)].slice(0, 8);
  $('gPaints').innerHTML = pal.map((c) => `<button style="background:${c}" data-c="${c}" aria-label="Paint ${c}" aria-pressed="${paintOf(id) === c}"></button>`).join('');
  $('gPick').textContent = id === save.car ? 'Selected' : 'Drive this car';
  $('gCredit').innerHTML = s.credit === 'vanta' ? CREDIT_VANTA : CREDIT_Z;
  await loadCar(id);
  if (req !== gReq) return;
  setGarageCar(buildCar(id, paintOf(id)));
  $('gDesc').textContent = s.desc;
}
$('gBack').addEventListener('click', () => toMenu());
$('gPrev').addEventListener('click', () => { gIdx = (gIdx + CAR_IDS.length - 1) % CAR_IDS.length; void showGarageCar(); });
$('gNext').addEventListener('click', () => { gIdx = (gIdx + 1) % CAR_IDS.length; void showGarageCar(); });
$('gPaints').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-c]');
  if (!b) return;
  const id = CAR_IDS[gIdx];
  save.colors[id] = b.dataset.c!; persist();
  void showGarageCar();
});
$('gPick').addEventListener('click', () => { save.car = CAR_IDS[gIdx]; persist(); $('gPick').textContent = 'Selected'; blip(500, 900, 0.15, 0.06); });

/* ---------------- touch ---------------- */
const app = $('app');
app.addEventListener('pointerdown', (e) => {
  if ((e.target as HTMLElement).closest('button,a')) return;
  if (state === 'garage') { gDrag = { x: e.clientX, a: gAngle }; return; }
  if (state !== 'drive' && state !== 'countdown') return;
  input.pointerDown(e.pointerId, e.clientX);
});
app.addEventListener('pointermove', (e) => {
  if (state === 'garage' && gDrag) { setGarageAngle(gDrag.a + (e.clientX - gDrag.x) * 0.01); return; }
  input.pointerMove(e.pointerId, e.clientX);
});
const up = (e: PointerEvent) => { input.pointerUp(e.pointerId); gDrag = null; };
app.addEventListener('pointerup', up);
app.addEventListener('pointercancel', up);
$('nitroBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); input.tapNitro(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden && (state === 'drive' || state === 'countdown')) $('pauseBtn').click();
});

/* ---------------- camera ---------------- */
function snapCamera(c: Pose): void {
  const f = new THREE.Vector3(Math.sin(c.h), 0, Math.cos(c.h));
  camPos.set(c.x, 0, c.z).addScaledVector(f, -8).setY(3);
  camLook.set(c.x, 1, c.z).addScaledVector(f, 8);
  camera.position.copy(camPos);
  camera.lookAt(camLook);
}
const bigSolids = world.solids.filter((b) => b.x1 - b.x0 > 20);
function followCamera(c: CarState, dt: number): void {
  const f = new THREE.Vector3(Math.sin(c.h), 0, Math.cos(c.h)), portrait = camera.aspect < 1, back = portrait ? 8.6 : 7.4, upY = portrait ? 3.3 : 2.6;
  const vdir = Math.hypot(c.vx, c.vz) > 3 ? new THREE.Vector3(c.vx, 0, c.vz).normalize() : f;
  const mixd = f.clone().multiplyScalar(0.6).add(vdir.clone().multiplyScalar(0.4)).normalize();
  const want = new THREE.Vector3(c.x, 0, c.z).addScaledVector(mixd, -back).setY(upY);
  camPos.lerp(want, 1 - Math.exp(-dt * 8));
  // keep the camera out of buildings
  let safe = 1;
  for (let k = 1; k <= 10; k++) {
    const u = k / 10, px = c.x + (camPos.x - c.x) * u, pz = c.z + (camPos.z - c.z) * u;
    if (bigSolids.some((b) => px > b.x0 - 1 && px < b.x1 + 1 && pz > b.z0 - 1 && pz < b.z1 + 1)) { safe = (k - 1) / 10; break; }
  }
  if (safe < 1) {
    camPos.x = c.x + (camPos.x - c.x) * safe; camPos.z = c.z + (camPos.z - c.z) * safe;
    camPos.y = Math.max(camPos.y, upY + 2.5 * (1 - safe));
  }
  camLook.lerp(new THREE.Vector3(c.x, 1.1, c.z).addScaledVector(f, portrait ? 10 : 8), 1 - Math.exp(-dt * 10));
  camera.position.copy(camPos);
  const fast = Math.max(0, (c.speed - 45) / 30);
  if (shake > 0 || fast > 0) {
    const s = shake + fast * 0.06;
    camera.position.x += (Math.random() - 0.5) * s; camera.position.y += (Math.random() - 0.5) * s;
    shake = Math.max(0, shake - dt * 3);
  }
  camera.lookAt(camLook);
  roll += ((c.drift ? -c.steerS * 0.06 : -c.steerS * 0.025) - roll) * Math.min(1, dt * 5);
  camera.rotateZ(roll);
  const base = portrait ? 72 : 60, boost = c.boostT > 0 ? 16 : 0, tgt = base + Math.min(1.3, c.speed / 50) * 14 + boost;
  fovNow += (tgt - fovNow) * Math.min(1, dt * 4);
  camera.fov = fovNow;
  camera.updateProjectionMatrix();
}

/* ---------------- car animation and effects ---------------- */
const _w = new THREE.Vector3();
function animateCar(car: THREE.Object3D, c: CarState, dt: number): void {
  const u = rigOf(car);
  spinWheels(car, c.speed * dt, -c.steerS * 0.42);
  car.rotation.z = -c.steerS * Math.min(1, c.speed / 40) * 0.035 * (c.drift ? 1.8 : 1);
  const boost = c.boostT > 0;
  for (const f of u.flames) { f.visible = boost; if (boost) f.scale.set(1, 0.8 + Math.random() * 0.5, 1); }
}
const rearWheelWorld = (car: THREE.Object3D, side: number) => car.localToWorld(_w.copy(rigOf(car).rear[side > 0 ? 0 : 1]));
function effects(car: THREE.Object3D, c: CarState, dt: number): void {
  const hi = save.quality === 'high';
  const slip = Math.abs(angNorm(Math.atan2(c.vx, c.vz) - c.h)), drift = c.drift && c.speed > 18, sliding = c.speed > 20 && slip > 0.25;
  if (drift || sliding) {
    skidAcc += dt;
    const mark = skidAcc > 0.03;
    if (mark) skidAcc = 0;
    for (const s of [1, -1]) {
      const w = rearWheelWorld(car, s).clone();
      if (Math.random() < (hi ? 0.9 : 0.45)) smoke.spawn(w.x, 0.4, w.z, (Math.random() - 0.5) * 2, 1 + Math.random(), (Math.random() - 0.5) * 2, 1.6, 1.2, 3.2, 0.45);
      if (mark) addSkid(w.x, w.z, c.h);
    }
  }
  if (c.speed > 25 && Math.random() < (hi ? 0.8 : 0.35)) for (const s of [1, -1]) {
    const w = rearWheelWorld(car, s).clone();
    spray.spawn(w.x, 0.25, w.z, -c.vx * 0.1 + (Math.random() - 0.5) * 2, 0.8 + Math.random(), -c.vz * 0.1 + (Math.random() - 0.5) * 2, 0.4, 0.35, 0.5, 0.3);
  }
}

/* ---------------- main loop ---------------- */
let last = performance.now();
function ghostPose(tickF: number): Pose | null {
  return target ? poseAt(target.track, tickF) : null;
}

function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  let blurTarget = 0;
  if (state === 'countdown' && sim) {
    countdown -= dt;
    const n = Math.ceil(countdown / 0.8);
    if (n !== lastCount && n > 0) {
      lastCount = n;
      msg(String(n), mode === 'cop' && target ? `Chasing ${label(target.run)} for ${money(target.run.bounty)}` : 'Reach the green exit', mode === 'cop' ? 'var(--cyan)' : 'var(--pink)');
      blip(500, 500, 0.12, 0.06);
    }
    if (countdown <= 0) {
      state = 'drive';
      msg('Go', mode === 'cop' ? 'They have a 2 second head start' : 'Drift the corners, skim traffic for Nitro', 'var(--green)');
      blip(900, 900, 0.2, 0.07);
    }
    followCamera(sim.car, dt);
    traffic.update(0, camera.position);
    const g = ghostPose(0);
    minimap.draw(sim.car, g, mode === 'cop');
    engineSound(0, false, false);
    if (ghostCar && g) placeCar(ghostCar, g);
  } else if (state === 'drive' && sim && playerCar) {
    acc += dt;
    while (acc >= DT && !sim.result) { sim.step(input.read(), events); acc -= DT; }
    const c = sim.car, t = sim.tick / TICK_HZ;
    placeCar(playerCar, c);
    animateCar(playerCar, c, dt);
    effects(playerCar, c, dt);
    followCamera(c, dt);
    traffic.update(t, camera.position);
    engineSound(c.speed, c.boostT > 0, c.drift);
    for (const e of events) {
      if (e === 'crash') { shake = 0.9; flash(); noise(0.35, 0.35, 500); toast('Crash'); sparkBurst(c.x, c.z, 30); }
      else if (e === 'wall') { shake = 0.5; noise(0.2, 0.2, 700); sparkBurst(c.x, c.z, 20); }
      else if (e === 'scrape') { if (Math.random() < 0.3) sparkBurst(c.x, c.z, 4); }
      else if (e === 'near') { toast('Near miss, Nitro +25%'); blip(700, 1100, 0.15, 0.05); }
      else if (e === 'boost') { blip(200, 900, 0.6, 0.06); toast('Nitro'); }
    }
    events.length = 0;
    const drifting = c.driftT > 0.35;
    $('drift').classList.toggle('on', drifting);
    if (drifting) $('drift').textContent = 'Drift ' + c.driftT.toFixed(1) + 's, Nitro filling';
    let g: Pose | null = null;
    if (sim instanceof ChaseSim && ghostCar && target) {
      g = ghostPose(sim.tick + acc / DT);
      placeCar(ghostCar, g!);
      spinWheels(ghostCar, 40 * dt * 0.42, 0);
      const d = Math.hypot(c.x - g!.x, c.z - g!.z);
      $('tgtDist').textContent = Math.round(d) + ' m';
      $('tgtSub').textContent = sim.tick < HEAD_START_TICKS ? 'Wait for it…' : d < 25 ? 'Almost there!' : 'Target ahead';
      $('tVal').textContent = Math.max(0, (sim.targetTicks - sim.tick) / TICK_HZ).toFixed(1);
      const on = Math.floor(t * 6) % 2;
      const bar = rigOf(playerCar).bar;
      if (bar) { bar[0].visible = !!on; bar[1].visible = !on; }
      copFlash.color.set(on ? 0xff2030 : 0x2050ff);
      copFlash.intensity = 8;
      sirenTick(t);
    } else $('tVal').textContent = t.toFixed(1);
    $('spd').textContent = String(Math.round(c.speed * KMH));
    $('nitroFill').style.width = Math.round(c.nitro * 100) + '%';
    $('nitroBtn').classList.toggle('ready', c.nitro >= 1);
    minimap.draw(c, g, mode === 'cop');
    blurTarget = clamp((c.speed - 40) / 30, 0, 1) * 0.55 + (c.boostT > 0 ? 0.6 : 0);
    if (sim.result) finish();
  } else if (state === 'menu') {
    attractT += dt * (REDUCED_MOTION ? 0.25 : 1);
    const tt = (attractT * TICK_HZ) % attract.ticks, g = poseAt(attract.track, tt);
    if (attractCar) { placeCar(attractCar, g); spinWheels(attractCar, 40 * dt * 0.42, 0); }
    const ang = attractT * 0.25, d = 8 + Math.sin(attractT * 0.3) * 2;
    camera.position.set(g.x + Math.sin(g.h + ang) * d, 1.7 + Math.sin(attractT * 0.4) * 0.4, g.z + Math.cos(g.h + ang) * d);
    camera.lookAt(g.x, 0.7, g.z);
    if (camera.aspect < 1) camera.setViewOffset(innerWidth, innerHeight * 1.6, 0, innerHeight * 0.45, innerWidth, innerHeight); else camera.clearViewOffset();
    camera.fov = camera.aspect < 1 ? 66 : 46;
    camera.updateProjectionMatrix();
    traffic.update(attractT, camera.position);
    if (Math.random() < 0.6) spray.spawn(g.x - Math.sin(g.h) * 2.3, 0.3, g.z - Math.cos(g.h) * 2.3, (Math.random() - 0.5) * 2, 1.5, (Math.random() - 0.5) * 2, 0.5, 0.4, 0.6, 0.3);
  } else if (state === 'garage') {
    updateGarage(dt, now, gDrag !== null);
  }
  const inGarage = state === 'garage';
  post.bloom.strength = inGarage ? 0.25 : (save.quality === 'high' ? 0.75 : 0.6);
  renderer.toneMappingExposure = inGarage ? 0.62 : 1.1;
  const fx = post.fx.uniforms;
  fx.uBlur.value += (blurTarget - fx.uBlur.value) * Math.min(1, dt * 5);
  fx.uTime.value = now / 1000;
  updateWetRoad(now / 1000);
  FacadeMaterial.uniforms.uTime.value = now / 1000;
  city.update(now, dt);
  if (!inGarage) {
    updateRain(dt, camera.position.x, camera.position.z);
    smoke.update(dt, -0.6); sparks.update(dt, 18); spray.update(dt, 6);
  }
  post.composer.render();
}

/* ---------------- boot ---------------- */
setupQuality();
toMenu();
$('loading').remove();
requestAnimationFrame(frame);

/** Test hook (read-only snapshot) used by the automated browser tests. */
(window as unknown as { __getaway: unknown }).__getaway = {
  get state() { return state; },
  get sim() { return sim; },
  get board() { return board; },
  get online() { return backend.online; },
  get trafficDrawn() { return traffic.drawn; },
  bountyFor,
};
