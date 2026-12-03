import * as THREE from 'three';
import {
  angNorm, BASIC_PAINTS, bountyFor, CAR_IDS, carLevel, CARS, ChaseSim, CHAPTERS, CHEST_SLOTS, CHESTS, chestFor, clamp, damageFrom,
  DEFAULT_WORLD, DT, generateBotRun, GetawaySim, getWorld, HEAD_START_TICKS, KMH, LEGEND_IDS, MAX_LEVEL, openChest, payoutFor, poseAt,
  rating, repairCost, rivalStats, SHOP_PRICES, starsFor, statsOf, statValues, TICK_HZ, TIME_LIMIT_TICKS, trackFromInputs, tunedStats,
  UPGRADE_KEYS, UPGRADES, upgradeCost,
  type BotRun, type CarState, type CarStats, type ChestKind, type Pose, type Reward, type SimEvent, type StoryEvent, type UpgradeKey,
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
import { buildSky } from '../render/sky';
import { carThumb, SILHOUETTE } from '../render/thumbs';
import { playChestOpening } from '../ui/chestFx';
import { audio, blip, engineSound, noise, sirenTick, startEngine, startSiren, stopEngine } from './audio';
import { connectBackend, type Backend, type BoardRun } from './backend';
import { input } from './input';
import { createMinimap } from './minimap';
import { conditionOf, persist, save, totalParts, upgradesOf } from './save';

const CREDIT_VANTA = 'Vanta GT model: "Car Concept" by Eric Chadwick, Darmstadt Graphics Group, based on a public-domain model by Unity Fan. <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>. Logos removed and simplified.';
const CREDIT_Z = 'Model from the Zuujis free game assets, public domain (CC0).';
const CREDIT_PROC = 'Prototype body built in code: a fictional car inspired by a real racing legend.';

const world = getWorld(DEFAULT_WORLD)!;
const career = save.career;
const paintOf = (id: string): string => save.colors[id] ?? CARS[id].color;
const myStats = (id: string): CarStats => tunedStats(id, upgradesOf(id), conditionOf(id));
const thumb = (id: string): string => carThumb(id, paintOf(id)) ?? SILHOUETTE;
const pad2 = (n: number): string => String(n).padStart(2, '0');
if (!save.quality) save.quality = IS_PHONE ? 'low' : 'high';

/* ---------------- scene setup ---------------- */
await Promise.race([document.fonts.load('italic 700 100px "Chakra Petch"'), new Promise((r) => setTimeout(r, 1500))]).catch(() => undefined);
const city = buildCity(world);
const updateSky = buildSky();
const PUDDLES = puddleNoise();
const minimap = createMinimap(world);

const head = new THREE.SpotLight(0xfff1d8, 140, 80, 0.48, 0.55, 1.2);
head.position.set(0, 0.9, 2.2);
head.target.position.set(0, 0, 24);
const copFlash = new THREE.PointLight(0xff2030, 0, 20, 1.8);
copFlash.position.set(0, 3, 0);
const tailGlow = new THREE.PointLight(0xff1020, 1.2, 7, 2);
tailGlow.position.set(0, 0.6, -3.2);
/** Soft key light riding above and behind your car so it never disappears into the night. */
const carKey = new THREE.PointLight(0xc8d8ff, 6, 14, 1.4);
carKey.position.set(0, 4, -3);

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
  if (state === 'home') renderHome();
}
addEventListener('resize', resize);

/* ---------------- state ---------------- */
type State = 'loading' | 'home' | 'garage' | 'starting' | 'countdown' | 'drive' | 'paused' | 'result';
type Race =
  | { type: 'getaway' }
  | { type: 'chase'; run: BoardRun; track: Pose[] }
  | { type: 'story'; ev: StoryEvent; rival: BotRun };

let state: State = 'loading';
let race: Race | null = null, sim: GetawaySim | ChaseSim | null = null;
let acc = 0, countdown = 0, lastCount = -1, attractT = 0, skidAcc = 0, shake = 0, roll = 0, fovNow = 60;
let pausedFrom: State | null = null;
let playerCar: THREE.Group | null = null, ghostCar: THREE.Group | null = null, attractCar: THREE.Group | null = null;
let board: BoardRun[] = [];
const events: SimEvent[] = [];
/** Everything that happened this race (for damage and style coins). */
const tally = { events: [] as SimEvent[], near: 0, drift: 0, crashes: 0 };
const combo = { n: 0, t: 0, lastDriftSec: 0 };
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
const attract = generateBotRun(world, 11)!;
const rivals = new Map<string, BotRun>();
const startExit = Math.hypot(world.exit.x - world.start.x, world.exit.z - world.start.z);

/* ---------------- loading ---------------- */
$('loadMsg').textContent = 'Loading cars and traffic…';
const [, traffic, net] = await Promise.all([
  loadCar(save.car, (e) => { if (e.total) $('loadMsg').textContent = 'Loading your car… ' + Math.round(e.loaded / e.total * 100) + '%'; }),
  loadTraffic(world),
  connectBackend(),
]);
const backend: Backend = net.backend;
traffic.update(0, camera.position);
LEGEND_IDS.forEach((id) => void loadCar(id)); // built in code, instant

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
  playerCar.add(head, head.target, tailGlow, carKey);
  if (cop) playerCar.add(copFlash);
  scene.add(playerCar);
}
function setGhost(carId: string | null, color: string): void {
  if (ghostCar) scene.remove(ghostCar);
  ghostCar = carId ? buildCar(CARS[carId] ? carId : 'vanta', color, { ghost: true }) : null;
  if (ghostCar) scene.add(ghostCar);
}
/** Kerb height under a point: sidewalks are 28 cm up, roads and plazas at ground level. */
function groundAt(x: number, z: number): number {
  const { rc, road, block, nb, plazas } = world, pitch = block + road;
  const i = Math.floor((x - rc(0) - road / 2) / pitch), j = Math.floor((z - rc(0) - road / 2) / pitch);
  if (i < 0 || j < 0 || i >= nb || j >= nb || plazas.has(i + ',' + j)) return 0;
  const lx = x - (rc(i) + road / 2), lz = z - (rc(j) + road / 2);
  return lx > 0.2 && lx < block - 0.2 && lz > 0.2 && lz < block - 0.2 ? 0.28 : 0;
}
const placeCar = (car: THREE.Object3D, p: Pose): void => {
  const y = groundAt(p.x, p.z), u = car.userData as { gy?: number };
  u.gy = u.gy === undefined ? y : u.gy + (y - u.gy) * 0.35;
  car.position.set(p.x, u.gy, p.z);
  car.rotation.y = p.h;
};

/* ---------------- small UI helpers ---------------- */
function msg(text: string, sub: string, color = 'var(--cyan)'): void {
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
const sheet = (html: string): void => { $('sheet').innerHTML = html; show('sheet', true); };
const stars = (n: number): string => `<span class="stars">${[0, 1, 2].map((i) => `<i class="star${i < n ? ' on' : ''}"></i>`).join('')}</span>`;
const segBar = (n: number, of: number, next = 0): string => `<div class="seg-bar">${Array.from({ length: of }, (_, i) => `<i class="${i < n ? 'on' : i < n + next ? 'next' : ''}"></i>`).join('')}</div>`;
const label = (r: BoardRun): string => (r.mine ? 'your getaway' : r.bot ? `${r.driver} (test driver)` : r.driver);
const secs = (ticks: number): string => (ticks / TICK_HZ).toFixed(1) + 's';
const clock = (ticks: number): string => { const s = ticks / TICK_HZ, m = Math.floor(s / 60); return `${pad2(m)}:${(s - m * 60).toFixed(3).padStart(6, '0')}`; };
/** "VANTA GT" -> "VANTA <em>GT</em>" (last word in cyan, like the poster art). */
const titleName = (name: string): string => { const w = esc(name.toUpperCase()).split(' '); return w.length > 1 ? `${w.slice(0, -1).join(' ')} <em>${w[w.length - 1]}</em>` : w[0]; };
function syncWallet(): void {
  document.querySelectorAll('.coinsV').forEach((el) => { el.textContent = career.coins.toLocaleString('en-US'); });
  document.querySelectorAll('.partsV').forEach((el) => { el.textContent = String(totalParts()); });
  const n = career.chests.length;
  $('chestCount').textContent = String(n);
  $('chestCount').hidden = n === 0;
}

/* ---------------- story progress ---------------- */
const evStars = (id: string): number => career.stars[id] ?? 0;
const chapterDone = (n: number): boolean => CHAPTERS[n - 1].events.every((e) => evStars(e.id) > 0);
const chapterOpen = (n: number): boolean => n === 1 || chapterDone(n - 1);
const eventById = (id: string | undefined): StoryEvent | undefined => CHAPTERS.flatMap((c) => c.events).find((e) => e.id === id);
function nextEvent(): StoryEvent | null {
  for (const c of CHAPTERS) for (const e of c.events) if (evStars(e.id) === 0) return chapterOpen(c.n) ? e : null;
  return null;
}
/** First event of a chapter you have not won yet (or the last one, to replay). */
function chapterNext(n: number): StoryEvent {
  const evs = CHAPTERS[n - 1].events;
  return evs.find((e) => evStars(e.id) === 0) ?? evs[evs.length - 1];
}
const eventPlayable = (ev: StoryEvent): boolean => {
  if (!chapterOpen(ev.chapter)) return false;
  const evs = CHAPTERS[ev.chapter - 1].events, i = evs.indexOf(ev);
  return evs.slice(0, i).every((e) => evStars(e.id) > 0);
};
function rivalFor(ev: StoryEvent): BotRun {
  let r = rivals.get(ev.id);
  if (!r) {
    r = generateBotRun(world, ev.seed, { carId: ev.rivalCar, stats: rivalStats(ev), skill: ev.rivalSkill })!;
    rivals.set(ev.id, r);
  }
  return r;
}
function addChest(kind: ChestKind): number | null {
  if (career.chests.length >= CHEST_SLOTS) return null;
  career.chests.push({ id: ++career.chestSeq, kind });
  return career.chestSeq;
}
function applyRewards(rewards: Reward[]): void {
  for (const r of rewards) {
    if (r.kind === 'coins') career.coins += r.amount;
    else if (r.kind === 'part') career.parts[r.key] += r.amount;
    else career.paints.push(r.color);
  }
}
async function openChestById(id: number): Promise<Reward[] | null> {
  const i = career.chests.findIndex((c) => c.id === id);
  if (i < 0) return null;
  const { kind } = career.chests[i];
  const rewards = openChest(kind, id * 7919 + 13, career.paints);
  career.chests.splice(i, 1);
  applyRewards(rewards);
  persist();
  await playChestOpening(kind, rewards);
  syncWallet();
  return rewards;
}

/* ---------------- races ---------------- */
type Next = { type: 'getaway' } | { type: 'chase'; runId?: string } | { type: 'story'; ev: StoryEvent };
let lastRace: Next | null = null;
async function startRace(next: Next): Promise<void> {
  if (state === 'starting') return;
  const prev = state;
  state = 'starting';
  try {
    let r: Race;
    if (next.type === 'chase') {
      if (!next.runId) throw new Error('No getaway to chase yet.');
      const { run, inputs } = await backend.runInputs(next.runId);
      const track = trackFromInputs(world, run.car, inputs);
      if (!track) throw new Error('That getaway was recorded in another version of the game.');
      r = { type: 'chase', run, track };
    } else if (next.type === 'story') r = { type: 'story', ev: next.ev, rival: rivalFor(next.ev) };
    else r = { type: 'getaway' };
    const ghostId = r.type === 'chase' ? r.run.car : r.type === 'story' && r.ev.kind !== 'timeattack' ? r.ev.rivalCar : null;
    await ensureCars([save.car, ...(ghostId ? [ghostId] : [])]);
    race = r; lastRace = next;
    // Story races use your upgraded (and possibly damaged) car. Most Wanted uses stock cars, so the board is pure skill.
    const stats = r.type === 'story' ? myStats(save.car) : statsOf(save.car);
    const cop = r.type === 'chase' || (r.type === 'story' && r.ev.kind === 'pursuit');
    const target = r.type === 'chase' ? r.track : r.type === 'story' && r.ev.kind === 'pursuit' ? r.rival.track : null;
    sim = target ? new ChaseSim(world, stats, target) : new GetawaySim(world, stats);
    acc = 0; countdown = 2.4; lastCount = -1; events.length = 0;
    tally.events.length = 0; tally.near = 0; tally.drift = 0; tally.crashes = 0;
    combo.n = 0; combo.t = 0; combo.lastDriftSec = 0;
    setPlayerCar(cop);
    setGhost(ghostId, r.type === 'chase' ? r.run.color : '#ff3b1f');
    if (attractCar) attractCar.visible = false;
    clearSkids();
    post.render.scene = scene; post.render.camera = camera;
    camera.clearViewOffset();
    for (const id of ['home', 'sheet', 'garage', 'result']) show(id, false);
    show('hud', true);
    // HUD layout per race type
    const story = r.type === 'story' ? r.ev : null;
    $('hTitle').textContent = story ? `CH ${pad2(story.chapter)} • ${story.title}` : r.type === 'chase' ? `CHASE • ${money(r.run.bounty)} BOUNTY` : 'GETAWAY • MOST WANTED';
    $('tLabel').textContent = cop ? 'ESCAPES IN' : 'TIME';
    $('goal').hidden = !(story && story.kind !== 'pursuit');
    if (story && story.kind !== 'pursuit') { $('goalLabel').textContent = story.kind === 'sprint' ? story.rival.toUpperCase() : 'BEAT'; $('goalVal').textContent = secs(r.type === 'story' ? r.rival.ticks : 0); }
    $('pos').hidden = !(story && story.kind === 'sprint');
    $('posOf').textContent = '2';
    $('target').hidden = !cop;
    $('trkRival').hidden = !ghostId;
    $('combo').hidden = true;
    $('dmgBar').style.width = (story ? conditionOf(save.car) : 100) + '%';
    placeCar(playerCar!, sim.car);
    snapCamera(sim.car);
    state = 'countdown';
    audio(); startEngine();
    if (cop) startSiren();
  } catch (e) {
    state = prev === 'result' ? 'result' : 'home';
    sheet(`<div class="card" style="max-width:420px"><h1>Not now</h1><div class="sub">${esc((e as Error).message)}</div><div class="acts"><button class="btn g" data-act="home">Home</button></div></div>`);
  }
}

/** Story sprints and time attacks end as soon as the rival's time has passed. */
function storyLost(): boolean {
  if (race?.type !== 'story' || !(sim instanceof GetawaySim) || sim.result) return false;
  return sim.tick > race.rival.ticks;
}

function finish(forcedLoss = false): void {
  if (!sim || !race) return;
  state = 'result';
  stopEngine();
  input.clear();
  $('drift').classList.remove('on');
  show('hud', false);
  if (race.type === 'story') return finishStory(race.ev, race.rival, forcedLoss);
  const s = sim;
  if (race.type === 'getaway' && s instanceof GetawaySim && s.result === 'escaped') {
    blip(400, 1200, 0.5, 0.08);
    sheet(`<div class="card" style="max-width:520px"><h1 style="color:var(--green)">Escaped</h1><div class="sub"><b>${secs(s.tick)}</b> · Most Wanted rank <b id="rRank">…</b></div>
      <div class="sub" id="rSub">Saving your getaway…</div><div class="acts"><div class="row2"><button class="btn c" data-act="chaseMine" id="rChase" disabled>Chase your own getaway</button><button class="btn o" data-act="rob">Drive again</button><button class="btn g" data-act="home">Home</button></div></div></div>`);
    backend.submitRun(save.car, paintOf(save.car), s.inputs).then(({ run, rank }) => {
      $('rRank').textContent = '#' + rank;
      $('rSub').textContent = `Your run is on the Most Wanted board with a ${money(run.bounty)} bounty. Every cop it escapes raises it${backend.online ? ' and pays you' : ''}.`;
      const b = $<HTMLButtonElement>('rChase');
      b.disabled = false; b.dataset.id = run.id;
    }).catch((e: Error) => { $('rRank').textContent = '-'; $('rSub').innerHTML = `<span class="err">${esc(e.message)}</span>`; });
  } else if (race.type === 'getaway') {
    noise(0.4, 0.2, 300);
    sheet(`<div class="card" style="max-width:520px"><h1>Too slow</h1><div class="sub">Police sealed the city after ${TIME_LIMIT_TICKS / TICK_HZ} seconds. The exit is on the east edge, follow the green arrow on the map.</div><div class="acts"><div class="row2"><button class="btn o" data-act="rob">Try again</button><button class="btn g" data-act="home">Home</button></div></div></div>`);
  } else if (race.type === 'chase') {
    const run = race.run, busted = s.result === 'busted';
    if (busted) blip(600, 1500, 0.6, 0.09); else noise(0.5, 0.15, 200);
    sheet(busted
      ? `<div class="card" style="max-width:520px"><h1 style="color:var(--cyan)">Busted</h1><div class="sub">You caught ${esc(label(run))} in ${secs(s.tick)}. Bounty: <b id="rPay">…</b></div><div class="sub" id="rSub"></div>
        <div class="acts"><div class="row2"><button class="btn c" data-act="next">Next target</button><button class="btn g" data-act="home">Home</button></div></div></div>`
      : `<div class="card" style="max-width:520px"><h1>They got away</h1><div class="sub">${esc(run.mine ? 'Your getaway' : run.driver)} reached the exit. New bounty <b id="rBounty">…</b>, <b id="rEsc">…</b> cops escaped.</div><div class="sub" id="rSub">Cut through a plaza or drift the corners to close the gap.</div>
        <div class="acts"><div class="row2"><button class="btn o" data-act="again">Chase again</button><button class="btn c" data-act="next">Next target</button><button class="btn g" data-act="home">Home</button></div></div></div>`);
    backend.submitChase(run.id, save.car, s.inputs).then((r) => {
      if (busted) {
        $('rPay').textContent = r.payout ? '+' + money(r.payout) : '$0';
        if (!r.counted) $('rSub').textContent = run.mine ? 'Chasing your own getaway is practice, so no bounty.' : 'You already collected this bounty.';
        if (r.payout && backend.online) { career.coins += r.payout; persist(); }
      } else { $('rBounty').textContent = money(r.bounty); $('rEsc').textContent = String(r.escapes); }
    }).catch((e: Error) => { $('rSub').innerHTML = `<div class="err">${esc(e.message)}</div>`; });
  }
}

interface StoryResult { ev: StoryEvent; won: boolean; st: number; ticks: number; margin: number; pay: ReturnType<typeof payoutFor>; dmg: number; chest: ChestKind | null; chestId: number | null; unlocked: string | null; chestRewards: Reward[] | null }
let lastResult: StoryResult | null = null;

function finishStory(ev: StoryEvent, rival: BotRun, forcedLoss: boolean): void {
  const s = sim!;
  let won = false, margin = 0;
  if (ev.kind === 'pursuit' && s instanceof ChaseSim) { won = s.result === 'busted'; margin = s.targetTicks - s.tick; }
  else if (s instanceof GetawaySim) { won = !forcedLoss && s.result === 'escaped' && s.tick <= rival.ticks; margin = rival.ticks - s.tick; }
  const st = starsFor(ev.kind, won, margin), prev = evStars(ev.id), wasDone = chapterDone(ev.chapter);
  const pay = payoutFor(ev, st, prev, { nearMisses: tally.near, driftSeconds: tally.drift, crashes: tally.crashes });
  career.coins += pay.total;
  if (st > prev) career.stars[ev.id] = st;
  const dmg = damageFrom(tally.events);
  career.condition[save.car] = Math.max(0, conditionOf(save.car) - dmg);
  const nowDone = !wasDone && chapterDone(ev.chapter);
  let unlocked: string | null = null;
  if (nowDone) {
    const legend = CHAPTERS[ev.chapter - 1].legend;
    if (!career.owned.includes(legend)) { career.owned.push(legend); unlocked = legend; }
  }
  const chest = chestFor(st, nowDone, ev.chapter === CHAPTERS.length);
  const chestId = chest ? addChest(chest) : null;
  persist();
  if (won) blip(500, 1400, 0.6, 0.09); else noise(0.5, 0.15, 200);
  lastResult = { ev, won, st, ticks: s.tick, margin, pay, dmg, chest, chestId, unlocked, chestRewards: null };
  renderResult();
}

function renderResult(): void {
  const R = lastResult!;
  const { ev, won } = R, c = CHAPTERS[ev.chapter - 1];
  const done = c.events.filter((e) => evStars(e.id) > 0).length, nx = nextEvent();
  const head = ev.kind === 'pursuit' ? (won ? 'BUSTED' : 'ESCAPED') : won ? 'RACE WON' : 'RACE LOST';
  const place = ev.kind === 'sprint' ? (won ? '1ST PLACE' : '2ND PLACE') : ev.kind === 'timeattack' ? (won ? 'TARGET BEATEN' : 'TOO SLOW') : won ? 'TARGET CAUGHT' : 'TARGET LOST';
  const marginTxt = ev.kind === 'pursuit' ? (won ? `${secs(R.margin)} TO SPARE` : 'GOT AWAY') : `${R.margin >= 0 ? '+' : '−'}${(Math.abs(R.margin) / TICK_HZ).toFixed(2)}s`;
  const cond = conditionOf(save.car), chestOpen = R.chestId !== null && !career.chests.some((x) => x.id === R.chestId);
  const partsLine = R.chestRewards
    ? R.chestRewards.map((r) => r.kind === 'part' ? `${UPGRADES[r.key].part} x${r.amount}` : r.kind === 'coins' ? `+${r.amount} coins` : 'Rare paint').join(' · ')
    : '';
  $('result').innerHTML = `
    <div class="rs-head"><div class="ev">${esc(ev.title.toUpperCase())}</div>
      <div class="laurel"><h1 class="${won ? '' : 'lost'}">${head}</h1></div>
      <div class="place${won ? '' : ' lost'}">${place}</div>
      <div class="tm">TIME <b>${clock(R.ticks)}</b> &nbsp;|&nbsp; ${ev.kind === 'pursuit' ? '' : 'MARGIN '}<b>${marginTxt}</b></div>
      <div style="margin-top:6px">${stars(R.st)}</div></div>
    <div class="rs-car"><b>${titleName(CARS[save.car].name)}</b><small>LV ${carLevel(upgradesOf(save.car))} · PR ${rating(myStats(save.car))} · Condition ${cond}%${R.dmg ? ` (−${R.dmg}%)` : ''}</small>${segBar(Math.round(cond / 10), 10)}</div>
    ${R.chest && R.chestId !== null && !chestOpen ? `<div class="rs-mid"><div class="bigchest" style="--c:${CHESTS[R.chest].color}"><i class="base"></i><i class="lid"></i><span class="lbl">${CHESTS[R.chest].name.toUpperCase()}</span></div></div>` : ''}
    <div class="rs-sum"><h2>REWARD SUMMARY</h2>
      <div class="k">RACING REWARDS</div>
      <div class="rs-line"><span class="coin"></span><div><b>+${R.pay.total.toLocaleString('en-US')} COINS</b><small>${won ? 'Race' : 'Consolation'} ${R.pay.base}${R.pay.stars ? ` · stars ${R.pay.stars}` : ''}${R.pay.style ? ` · style ${R.pay.style}` : ''}${R.pay.firstClear ? ` · best ${R.pay.firstClear}` : ''}</small></div></div>
      ${R.chest ? `<div class="rs-line chest"><span class="mini-chest"></span><div><small>${R.chestId === null ? 'CHEST SLOTS FULL' : 'REWARD'}</small><b>${R.chestId === null ? 'Open a chest at home' : '1 ' + CHESTS[R.chest].name.toUpperCase()}</b></div></div>` : ''}
      ${R.chestRewards ? `<div class="rs-line"><i class="gear"></i><div><small>FROM CHEST</small><b style="font-size:13px">${esc(partsLine)}</b></div></div>` : ''}
      ${R.unlocked ? `<div class="rs-line chest" style="border-color:var(--orange)"><img src="${thumb(R.unlocked)}" alt="" style="width:70px;height:32px;object-fit:contain"><div><small>LEGEND UNLOCKED</small><b>${esc(CARS[R.unlocked].name.toUpperCase())}</b></div></div>` : ''}
      <div class="k">CHAPTER PROGRESS</div>
      <div><div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700"><span>CHAPTER ${ev.chapter} — ${esc(c.title.toUpperCase())}</span><span>${done}/${c.events.length}</span></div>${segBar(done, c.events.length)}
      <div class="owned-note" style="margin-top:4px">${nx ? `NEXT: ${esc(nx.title.toUpperCase())} (CHAPTER ${nx.chapter})` : 'ALL LEGENDS WON'}</div></div>
    </div>
    <div class="rs-links"><button class="btn g" data-act="home">HOME</button><button class="btn g" data-act="garage">GARAGE</button>${cond < 70 ? `<button class="btn g" data-act="repair">REPAIR ${repairCost(save.car, cond)}</button>` : ''}</div>
    <div class="rs-acts">
      ${R.chestId !== null && !chestOpen ? '<button class="btn o" data-act="openChest"><span class="mini-chest"></span>OPEN CHEST &#187;</button>' : ''}
      ${won && nx ? `<button class="btn c" data-act="play" data-ev="${nx.id}">CONTINUE &#187;</button>` : `<button class="btn ${R.chestId !== null && !chestOpen ? 'c' : 'o'}" data-act="play" data-ev="${ev.id}">RETRY &#187;</button>`}
    </div>`;
  show('result', true);
}

function pickTarget(except?: BoardRun): BoardRun | undefined {
  const l = board.filter((r) => !r.mine).sort((a, b) => b.bounty - a.bounty);
  return l.find((r) => r.id !== except?.id) ?? l[0] ?? board[0];
}

/* ---------------- actions (sheets and result) ---------------- */
async function onAction(b: HTMLElement): Promise<void> {
  const a = b.dataset.act, ev = eventById(b.dataset.ev);
  if (a === 'home') toHome();
  else if (a === 'rob') void startRace({ type: 'getaway' });
  else if (a === 'again' && race?.type === 'chase') void startRace({ type: 'chase', runId: race.run.id });
  else if (a === 'next') { await refreshBoard(); void startRace({ type: 'chase', runId: pickTarget(race?.type === 'chase' ? race.run : undefined)?.id }); }
  else if (a === 'chaseMine' || a === 'chaseRun') void startRace({ type: 'chase', runId: b.dataset.id });
  else if (a === 'play' && ev) void startRace({ type: 'story', ev });
  else if (a === 'garage') openGarage();
  else if (a === 'repair') { repairCar(save.car); if (state === 'result' && lastResult) renderResult(); else show('sheet', false); }
  else if (a === 'openChest' && lastResult?.chestId) {
    const rw = await openChestById(lastResult.chestId);
    if (rw) { lastResult.chestRewards = rw; renderResult(); }
  }
  else if (a === 'resume') { show('sheet', false); state = pausedFrom ?? 'drive'; pausedFrom = null; }
  else if (a === 'quit') { stopEngine(); toHome(); }
  else if (a === 'q') { save.quality = b.dataset.v as 'low' | 'high'; persist(); setupQuality(); openSettings(); }
  else if (a === 'snd') { save.sound = !save.sound; persist(); openSettings(); }
  else if (a === 'close') show('sheet', false);
}
for (const id of ['sheet', 'result']) $(id).addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (b && !(b as HTMLButtonElement).disabled) void onAction(b);
});
function repairCar(id: string): boolean {
  const cost = repairCost(id, conditionOf(id));
  if (cost <= 0 || career.coins < cost) return false;
  career.coins -= cost;
  career.condition[id] = 100;
  persist();
  blip(500, 900, 0.2, 0.06);
  return true;
}

$('pauseBtn').addEventListener('click', () => {
  if (state !== 'drive' && state !== 'countdown') return;
  pausedFrom = state; state = 'paused'; input.clear();
  sheet(`<div class="card" style="max-width:340px"><h1>Paused</h1><div class="acts"><button class="btn o" data-act="resume">Resume</button><button class="btn g" data-act="quit">Quit to home</button></div></div>`);
});
function openSettings(): void {
  sheet(`<div class="card" style="max-width:560px;text-align:left"><h1 style="text-align:center">Settings</h1><div style="margin-top:10px">
    <div class="set"><span>Graphics<small>High adds wet-road reflections, window reflections and a sharper image. Low runs smoother on older phones.</small></span><div class="seg"><button data-act="q" data-v="low" aria-pressed="${save.quality === 'low'}">Low</button><button data-act="q" data-v="high" aria-pressed="${save.quality === 'high'}">High</button></div></div>
    <div class="set"><span>Sound</span><div class="seg"><button data-act="snd" aria-pressed="${save.sound}">${save.sound ? 'On' : 'Off'}</button></div></div>
    <div class="set"><span>Controls<small>Left thumb: steer. Right thumb: brake and Nitro. Brake while steering to drift; hold brake when stopped to reverse. Drifts and near misses fill Nitro and build your combo.</small></span></div>
    <div class="set"><span>Profile<small>${backend.online ? `Online as ${esc(backend.profile.name)}.` : 'Offline: Most Wanted runs are saved on this device.'} Story progress is saved on this device.</small></span></div>
    <div class="set"><span>Credits<small>${CREDIT_VANTA.replace(/<[^>]+>/g, '')} Blue Hour, Longnote, Windshift, Broadside, Quickstep, Skipjack and the traffic cars: Zuujis free game assets, public domain (CC0). Story legends are fictional cars inspired by real racing history.</small></span></div>
    </div><div class="acts"><button class="btn g" data-act="close">Done</button></div></div>`);
}

/* ---------------- navigation ---------------- */
$('setBtn').addEventListener('click', openSettings);
$('chestBtn').addEventListener('click', () => { const c = career.chests[0]; if (c) void openChestById(c.id).then(() => renderHome()); });
document.querySelectorAll<HTMLElement>('[data-nav]').forEach((b) => b.addEventListener('click', () => {
  const n = b.dataset.nav;
  if (n === 'garage') openGarage();
  else if (n === 'getaway') openMostWanted('getaway');
  else if (n === 'chase') openMostWanted('chase');
  else toHome();
}));

async function refreshBoard(): Promise<void> {
  try { board = await backend.board(); } catch (e) { console.warn('board failed', e); }
}
async function openMostWanted(kind: 'getaway' | 'chase'): Promise<void> {
  await refreshBoard();
  const rows = (list: BoardRun[], chase: boolean) => list.map((r, i) => `<div class="brow${r.mine ? ' mine' : ''}"><span class="r">${i + 1}</span><div><b>${esc(r.mine ? 'Your getaway' : r.driver)}</b><small>${r.bot ? 'Test driver · ' : ''}${esc((CARS[r.car] ?? CARS.vanta).name)} · ${secs(r.ticks)} · ${r.escapes} escaped</small></div><span class="bounty"><i class="coin sm"></i>${r.bounty.toLocaleString('en-US')}</span>${chase ? `<button class="btn c" style="padding:5px 12px;font-size:13px" data-act="chaseRun" data-id="${esc(r.id)}">CHASE</button>` : '<span></span>'}</div>`).join('');
  if (kind === 'getaway') {
    const mine = board.filter((r) => r.mine);
    sheet(`<div class="card wide"><div><h1>Getaway</h1><p class="sub">Escape the city before the roadblocks close. Your run goes on the Most Wanted board, and every cop it escapes raises its bounty${backend.online ? ' and pays you' : ''}.</p><p class="owned-note">Most Wanted uses stock cars: pure driving skill.</p>
      <div class="acts"><button class="btn o" data-act="rob">START GETAWAY &#187;</button><button class="btn g" data-act="close">Back</button></div></div>
      <div><div class="k" style="font-size:12px;font-weight:700;color:var(--muted)">YOUR GETAWAYS</div><div class="board">${mine.length ? rows(mine, true) : '<div class="owned-note">None yet. Your best runs show up here.</div>'}</div></div></div>`);
  } else {
    sheet(`<div class="card" style="max-width:640px;text-align:left"><h1>Chase</h1><p class="sub">Catch a recorded getaway before it reaches the exit and collect its bounty.</p><div class="board">${rows(board.slice(0, 8), true)}</div><div class="acts"><button class="btn g" data-act="close">Back</button></div></div>`);
  }
}

/* ---------------- home: story map ---------------- */
let selChapter = (nextEvent() ?? CHAPTERS[CHAPTERS.length - 1].events[0]).chapter, selEvent: string | null = null;
/** Node positions on screen (fractions), winding up the coast like the poster. */
const NODES: [number, number][] = [[0.41, 0.66], [0.455, 0.53], [0.51, 0.45], [0.565, 0.37], [0.625, 0.42], [0.68, 0.32], [0.74, 0.22], [0.805, 0.28], [0.87, 0.21], [0.94, 0.28]];

function toHome(): void {
  state = 'home';
  for (const id of ['hud', 'sheet', 'garage', 'result']) show(id, false);
  show('home', true);
  post.render.scene = scene; post.render.camera = camera;
  if (playerCar) playerCar.visible = false;
  if (ghostCar) ghostCar.visible = false;
  if (attractCar) { scene.remove(attractCar); attractCar = null; }
  const nx = nextEvent();
  if (nx) selChapter = nx.chapter;
  selEvent = null;
  void loadCar(save.car).then(() => {
    if (state !== 'home') return;
    if (attractCar) scene.remove(attractCar);
    attractCar = buildCar(save.car, paintOf(save.car));
    scene.add(attractCar);
  });
  renderHome();
  void refreshBoard();
}

function renderHome(): void {
  syncWallet();
  const W = innerWidth, H = innerHeight, cur = nextEvent()?.chapter ?? 0;
  // path through the nodes (Catmull-Rom as cubic Beziers)
  const P = NODES.map(([x, y]) => [x * W, y * H]);
  let d = `M${P[0][0]},${P[0][1]}`, doneD = d;
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)];
    const seg = ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
    d += seg;
    if (i + 1 < (cur || 11)) doneD += seg;
  }
  const svg = $('mapSvg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = `<path d="${d}" fill="none" stroke="rgba(220,230,255,.45)" stroke-width="2.5" stroke-dasharray="1 0"/>
    <path d="${doneD}" fill="none" stroke="#33e1ff" stroke-width="3.5" style="filter:drop-shadow(0 0 6px #33e1ff)"/>`;
  $('mapNodes').innerHTML = CHAPTERS.map((c, i) => {
    const cls = chapterDone(c.n) ? 'done' : c.n === cur ? 'cur' : chapterOpen(c.n) ? '' : 'lock';
    return `<button class="node ${cls}${c.n === selChapter ? ' sel' : ''}" style="left:${NODES[i][0] * 100}%;top:${NODES[i][1] * 100}%" data-ch="${c.n}" aria-label="Chapter ${c.n}">${pad2(c.n)}</button>`;
  }).join('') + (() => {
    const c = CHAPTERS[selChapter - 1], [x, y] = NODES[selChapter - 1];
    const panelRight = $('chapPanel').getBoundingClientRect().right || 262;
    const left = clamp(x * W, panelRight + 82, W - 82), top = y * H - 30;
    return `<div class="callout" style="left:${left}px;top:${top}px"><div class="t1">CHAPTER ${pad2(c.n)}</div><div class="t2">${esc(c.title)}</div><img src="${thumb(c.legend)}" alt=""><span class="ribbon">${career.owned.includes(c.legend) ? 'LEGEND OWNED' : 'LEGENDARY CAR'}</span></div>`;
  })();
  // chapter panel
  const c = CHAPTERS[selChapter - 1], open = chapterOpen(c.n), done = c.events.filter((e) => evStars(e.id) > 0).length;
  const ev = eventById(selEvent ?? undefined) ?? chapterNext(c.n), owned = career.owned.includes(c.legend);
  const mine = rating(myStats(save.car)), theirs = rating(rivalStats(ev)), cond = conditionOf(save.car);
  const kind = { sprint: 'SPRINT', timeattack: 'TIME', pursuit: 'PURSUIT' };
  $('chapPanel').innerHTML = `<div class="k">CHAPTER ${pad2(c.n)} · LEGEND #${11 - c.n}</div><h2>${esc(c.title)}</h2>
    <p class="story">${esc(c.story)}</p>
    <div class="rp"><span>RACE PROGRESS</span><span>${done}/${c.events.length}</span></div>${segBar(done, c.events.length)}
    <div class="evs">${c.events.map((e) => `<button data-ev="${e.id}" aria-pressed="${e.id === ev.id}" ${eventPlayable(e) ? '' : 'disabled'}>${kind[e.kind]}<br>${evStars(e.id) ? stars(evStars(e.id)) : e.reward}</button>`).join('')}</div>
    ${open ? `<div class="owned-note">${esc(ev.brief)} Your PR <b style="color:#fff">${mine}</b> vs ${esc(ev.rival)} <b style="color:${mine < theirs - 15 ? 'var(--orange)' : '#fff'}">${theirs}</b>${cond < 100 ? ` · car ${cond}%` : ''}</div>` : '<div class="owned-note">Win the previous chapter to unlock.</div>'}
    <div class="legend-card${owned ? ' owned' : ''}"><img src="${thumb(c.legend)}" alt="${esc(CARS[c.legend].name)}"><span class="ribbon">${owned ? 'OWNED · ' : ''}${esc(CARS[c.legend].name.toUpperCase())}</span></div>`;
  // story bar
  const won = CHAPTERS.filter((x) => chapterDone(x.n)).length;
  $('storyBar').innerHTML = `<div class="sp"><div><span>STORY PROGRESS</span><span>${won}/10</span></div>${segBar(won, 10)}</div>
    <div class="lu"><small>LEGENDS UNLOCK</small><div class="row">${LEGEND_IDS.map((id) => `<img src="${thumb(id)}" class="${career.owned.includes(id) ? 'on' : ''}" alt="${esc(CARS[id].name)}" title="${esc(CARS[id].name)}">`).join('')}</div></div>`;
  const rb = $<HTMLButtonElement>('raceBtn');
  rb.disabled = !open || !eventPlayable(ev);
  rb.dataset.ev = ev.id;
}
$('mapNodes').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-ch]');
  if (b) { selChapter = Number(b.dataset.ch); selEvent = null; renderHome(); }
});
$('chapPanel').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-ev]');
  if (b && !b.disabled) { selEvent = b.dataset.ev!; renderHome(); }
});
$('raceBtn').addEventListener('click', () => { const ev = eventById($('raceBtn').dataset.ev); if (ev) void startRace({ type: 'story', ev }); });

/* ---------------- garage ---------------- */
let gIdx = 0, gReq = 0, gDrag: { x: number; a: number } | null = null;
const owned = (id: string): boolean => career.owned.includes(id);
function openGarage(): void {
  state = 'garage';
  gIdx = CAR_IDS.indexOf(save.car);
  for (const id of ['home', 'sheet', 'result']) show(id, false);
  show('garage', true);
  $('garage').classList.remove('preview');
  post.render.scene = gScene; post.render.camera = gCam;
  void showGarageCar();
  // fetch the street cars in the background so the list fills with pictures
  void (async () => { for (const id of CAR_IDS) { if (state !== 'garage') return; if (!MODELS[id]) { await loadCar(id); if (state === 'garage') renderCarList(); } } })();
}
function renderCarList(): void {
  $('carsOwned').textContent = `CARS ${career.owned.length} / ${CAR_IDS.length}`;
  $('carList').innerHTML = CAR_IDS.map((id, i) => `<button class="cl${i === gIdx ? ' sel' : ''}${owned(id) ? '' : ' lock'}${id === save.car ? ' cur' : ''}" data-car="${i}"><span class="n">${pad2(i + 1)}</span><img src="${thumb(id)}" alt=""><b>${esc(CARS[id].name)}</b></button>`).join('');
}
function renderGaragePanel(): void {
  syncWallet();
  renderCarList();
  const id = CAR_IDS[gIdx], s = CARS[id], mine = owned(id), up = upgradesOf(id), st = myStats(id), v = statValues(st);
  $('gName').innerHTML = titleName(s.name);
  $('gTags').innerHTML = `<span>${s.cls}</span><span>LV ${carLevel(up)}</span><span class="pr">PR ${rating(st)}</span>${s.chapter ? `<span>LEGEND #${11 - s.chapter}</span>` : ''}`;
  const icons: Record<UpgradeKey, string> = {
    power: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 2L4 14h6l-1 8 9-12h-6z"/></svg>',
    handling: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M3.5 10h6M14.5 10h6M12 14.5V21"/></svg>',
    nitro: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M10 2h4v3h-4zM9 6h6l1 3v11a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V9z"/></svg>',
  };
  const rows = UPGRADE_KEYS.map((k) => {
    const lvl = up[k], cost = upgradeCost(id, k, lvl), nextUp = { ...up, [k]: Math.min(MAX_LEVEL, lvl + 1) };
    const nv = statValues(tunedStats(id, nextUp, conditionOf(id)))[k];
    const act = !mine ? '' : cost === null ? '<div class="act"><button disabled>MAX</button></div>'
      : `<div class="act"><span class="cost"><i class="coin sm" style="margin:0"></i>${cost.toLocaleString('en-US')}</span><button data-up="${k}" ${career.coins < cost ? 'disabled' : ''}>UPGRADE</button>${career.parts[k] > 0 ? `<button class="part" data-part="${k}">PART x${career.parts[k]}</button>` : ''}</div>`;
    return `<div class="pr-row">${icons[k]}<div class="nm">${UPGRADES[k].name.toUpperCase()}<small>LV ${lvl}${lvl < MAX_LEVEL ? ` <em>» ${lvl + 1}</em>` : ''}</small></div>${act}${segBar(lvl, MAX_LEVEL, mine && lvl < MAX_LEVEL ? 1 : 0)}<div class="val">${v[k]}${lvl < MAX_LEVEL && mine ? ` <em>» ${nv}</em>` : ''}</div></div>`;
  }).join('');
  let foot = '';
  if (mine && id !== save.car) foot = '<button class="btn o" data-pick style="width:100%">DRIVE THIS CAR</button>';
  else if (!mine && s.chapter) foot = `<div class="owned-note">Win Story chapter ${s.chapter} to unlock this legend.</div>`;
  else if (!mine) foot = `<button class="btn o" data-buy style="width:100%" ${career.coins < (SHOP_PRICES[id] ?? 0) ? 'disabled' : ''}>BUY · ${(SHOP_PRICES[id] ?? 0).toLocaleString('en-US')} COINS</button>`;
  $('perf').innerHTML = `<h3>PERFORMANCE</h3>${rows}${foot}<p class="credit">${esc(s.desc)} ${s.credit === 'vanta' ? CREDIT_VANTA : s.credit === 'zuujis' ? CREDIT_Z : CREDIT_PROC}</p>`;
  const cond = conditionOf(id), rc = repairCost(id, cond);
  $('condCard').innerHTML = `<div class="l"><div><span>CONDITION</span><b>${cond}%</b></div>${segBar(Math.round(cond / 10), 10)}</div>${mine && cond < 100 ? `<button class="rep" data-repair ${career.coins < rc ? 'disabled' : ''}>REPAIR<span><i class="coin sm" style="margin:0"></i>${rc.toLocaleString('en-US')}</span></button>` : ''}`;
  const sw = (c: string) => `<button style="background:${c}" data-c="${c}" aria-label="Paint ${c}" aria-pressed="${paintOf(id) === c}"></button>`;
  $('paintCard').innerHTML = `<small>CUSTOM PAINT</small><div class="sw">${[s.color, ...BASIC_PAINTS.filter((c) => c !== s.color), ...career.paints].map(sw).join('')}</div>`;
}
async function showGarageCar(): Promise<void> {
  const id = CAR_IDS[gIdx], req = ++gReq;
  renderGaragePanel();
  await loadCar(id);
  if (req !== gReq) return;
  setGarageCar(buildCar(id, paintOf(id)));
  renderCarList();
}
$('gBack').addEventListener('click', () => {
  if ($('garage').classList.contains('preview')) { $('garage').classList.remove('preview'); return; }
  toHome();
});
$('previewBtn').addEventListener('click', () => $('garage').classList.add('preview'));
$('carList').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-car]');
  if (b) { gIdx = Number(b.dataset.car); void showGarageCar(); }
});
$('garage').addEventListener('click', (e) => {
  const t = e.target as HTMLElement, id = CAR_IDS[gIdx];
  const up = t.closest<HTMLButtonElement>('[data-up]'), part = t.closest<HTMLElement>('[data-part]'), c = t.closest<HTMLElement>('[data-c]');
  if (up && !up.disabled) {
    const k = up.dataset.up as UpgradeKey, cost = upgradeCost(id, k, upgradesOf(id)[k]);
    if (cost !== null && career.coins >= cost) { career.coins -= cost; upgradesOf(id)[k]++; persist(); blip(400, 1000, 0.25, 0.07); }
  } else if (part) {
    const k = part.dataset.part as UpgradeKey;
    if (career.parts[k] > 0 && upgradesOf(id)[k] < MAX_LEVEL) { career.parts[k]--; upgradesOf(id)[k]++; persist(); blip(500, 1300, 0.25, 0.07); }
  } else if (c) { save.colors[id] = c.dataset.c!; persist(); void showGarageCar(); return; }
  else if (t.closest('[data-repair]')) repairCar(id);
  else if (t.closest('[data-pick]')) { save.car = id; persist(); blip(500, 900, 0.15, 0.06); }
  else if (t.closest('[data-buy]')) {
    const price = SHOP_PRICES[id] ?? 0;
    if (career.coins >= price && !owned(id)) { career.coins -= price; career.owned.push(id); save.car = id; persist(); blip(400, 1400, 0.5, 0.08); }
  } else return;
  renderGaragePanel();
});

/* ---------------- touch ---------------- */
input.bind($('stL'), $('stR'), $('brk'), $('nitroBtn'));
const app = $('app');
app.addEventListener('pointerdown', (e) => {
  if (state !== 'garage' || (e.target as HTMLElement).closest('button,a,.perf,.car-list,.g-bottom')) return;
  gDrag = { x: e.clientX, a: gAngle };
});
app.addEventListener('pointermove', (e) => { if (state === 'garage' && gDrag) setGarageAngle(gDrag.a + (e.clientX - gDrag.x) * 0.01); });
const up = () => { gDrag = null; };
app.addEventListener('pointerup', up);
app.addEventListener('pointercancel', up);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && (state === 'drive' || state === 'countdown')) $('pauseBtn').click();
});

/* ---------------- HUD: arc speedometer ---------------- */
const SEGS = 24;
{
  const cx = 110, cy = 92, r0 = 70, r1 = 84, a0 = 160, a1 = 20, parts: string[] = [];
  for (let i = 0; i < SEGS; i++) {
    const s = a0 - (a0 - a1) * (i / SEGS) - 0.6, e = a0 - (a0 - a1) * ((i + 1) / SEGS) + 0.6, rad = Math.PI / 180;
    const p = (r: number, a: number) => `${(cx + r * Math.cos(a * rad)).toFixed(1)},${(cy - r * Math.sin(a * rad)).toFixed(1)}`;
    parts.push(`<polygon class="seg${i >= SEGS - 5 ? ' hotz' : ''}" points="${p(r0, s)} ${p(r1, s)} ${p(r1, e)} ${p(r0, e)}"/>`);
  }
  $('spdArc').innerHTML = parts.join('');
}
const speedSegs = Array.from($('spdArc').querySelectorAll<SVGElement>('.seg'));
let litSegs = -1;
function updateSpeedo(v: number): void {
  const n = Math.round(clamp(v / 74, 0, 1) * SEGS);
  if (n === litSegs) return;
  litSegs = n;
  speedSegs.forEach((el, i) => { el.classList.toggle('on', i < n); el.classList.toggle('hot', i >= SEGS - 5); });
}

/* ---------------- camera ---------------- */
function snapCamera(c: Pose): void {
  const f = new THREE.Vector3(Math.sin(c.h), 0, Math.cos(c.h));
  camPos.set(c.x, 0, c.z).addScaledVector(f, -5.6).setY(1.95);
  camLook.set(c.x, 0.95, c.z).addScaledVector(f, 6.5);
  camera.position.copy(camPos);
  camera.lookAt(camLook);
}
const bigSolids = world.solids.filter((b) => b.x1 - b.x0 > 8 && b.z1 - b.z0 > 8);
function followCamera(c: CarState, dt: number): void {
  const f = new THREE.Vector3(Math.sin(c.h), 0, Math.cos(c.h)), portrait = camera.aspect < 1, back = portrait ? 8.6 : 5.6, upY = portrait ? 3.3 : 1.95;
  const vdir = Math.hypot(c.vx, c.vz) > 3 ? new THREE.Vector3(c.vx, 0, c.vz).normalize() : f;
  const mixd = f.clone().multiplyScalar(0.75).add(vdir.clone().multiplyScalar(0.25)).normalize();
  const want = new THREE.Vector3(c.x, 0, c.z).addScaledVector(mixd, -back).setY(upY);
  camPos.lerp(want, 1 - Math.exp(-dt * 8));
  // keep the camera out of buildings
  let safe = 1;
  for (let k = 1; k <= 10; k++) {
    const u = k / 10, px = c.x + (camPos.x - c.x) * u, pz = c.z + (camPos.z - c.z) * u;
    if (bigSolids.some((b) => px > b.x0 - 0.5 && px < b.x1 + 0.5 && pz > b.z0 - 0.5 && pz < b.z1 + 0.5)) { safe = (k - 1) / 10; break; }
  }
  if (safe < 1) {
    camPos.x = c.x + (camPos.x - c.x) * safe; camPos.z = c.z + (camPos.z - c.z) * safe;
    camPos.y = Math.max(camPos.y, upY + 2.5 * (1 - safe));
  }
  camLook.lerp(new THREE.Vector3(c.x, 0.95, c.z).addScaledVector(f, portrait ? 10 : 6.5), 1 - Math.exp(-dt * 10));
  camera.position.copy(camPos);
  const fast = Math.max(0, (c.speed - 45) / 30) * 0.5;
  if (shake > 0 || fast > 0) {
    const s = shake + fast * 0.06;
    camera.position.x += (Math.random() - 0.5) * s; camera.position.y += (Math.random() - 0.5) * s;
    shake = Math.max(0, shake - dt * 3);
  }
  camera.lookAt(camLook);
  roll += ((c.drift ? -c.steerS * 0.06 : -c.steerS * 0.025) - roll) * Math.min(1, dt * 5);
  camera.rotateZ(roll);
  const base = portrait ? 72 : 52, boost = c.boostT > 0 ? 9 : 0, tgt = base + Math.min(1.3, Math.abs(c.speed) / 50) * 8 + boost;
  fovNow += (tgt - fovNow) * Math.min(1, dt * 4);
  camera.fov = fovNow;
  camera.updateProjectionMatrix();
}

/* ---------------- car animation and effects ---------------- */
const _w = new THREE.Vector3();
function animateCar(car: THREE.Object3D, c: CarState, dt: number): void {
  const u = rigOf(car);
  spinWheels(car, c.speed * dt, -c.steerS * 0.42);
  car.rotation.z = -c.steerS * Math.min(1, Math.abs(c.speed) / 40) * 0.035 * (c.drift ? 1.8 : 1);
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
function bumpCombo(): void {
  combo.n++; combo.t = 3;
  $('combo').hidden = false;
  $('comboN').textContent = String(combo.n);
  $('comboC').textContent = String(Math.round(tally.near * 15 + tally.drift * 10));
}

/* ---------------- main loop ---------------- */
let last = performance.now();
const ghostTrack = (): Pose[] | null => (race?.type === 'chase' ? race.track : race?.type === 'story' && race.ev.kind !== 'timeattack' ? race.rival.track : null);
const progressOf = (p: { x: number; z: number }): number => clamp(1 - Math.hypot(world.exit.x - p.x, world.exit.z - p.z) / startExit, 0, 1);

function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  let blurTarget = 0;
  const gt = ghostTrack();
  if (state === 'countdown' && sim && race) {
    countdown -= dt;
    const n = Math.ceil(countdown / 0.8);
    if (n !== lastCount && n > 0) {
      lastCount = n;
      const sub = race.type === 'chase' ? `Chasing ${label(race.run)} for ${money(race.run.bounty)}` : race.type === 'story' ? race.ev.brief : 'Reach the green exit';
      msg(String(n), sub, race.type === 'chase' || (race.type === 'story' && race.ev.kind === 'pursuit') ? 'var(--cyan)' : 'var(--orange)');
      blip(500, 500, 0.12, 0.06);
    }
    if (countdown <= 0) {
      state = 'drive';
      msg('GO', sim instanceof ChaseSim ? 'They have a 2 second head start' : 'Drift the corners, skim traffic for Nitro', 'var(--green)');
      blip(900, 900, 0.2, 0.07);
    }
    followCamera(sim.car, dt);
    traffic.update(0, camera.position);
    const g = gt ? poseAt(gt, 0) : null;
    minimap.draw(sim.car, g, sim instanceof ChaseSim);
    engineSound(0, false, false);
    if (ghostCar && g) placeCar(ghostCar, g);
  } else if (state === 'drive' && sim && playerCar) {
    acc += dt;
    while (acc >= DT && !sim.result) {
      sim.step(input.read(), events);
      acc -= DT;
      if (sim.car.drift && sim.car.speed > 25) tally.drift += DT;
      if (storyLost()) break;
    }
    const c = sim.car, t = sim.tick / TICK_HZ;
    placeCar(playerCar, c);
    animateCar(playerCar, c, dt);
    effects(playerCar, c, dt);
    followCamera(c, dt);
    traffic.update(t, camera.position);
    engineSound(Math.abs(c.speed), c.boostT > 0, c.drift);
    for (const e of events) {
      tally.events.push(e);
      if (e === 'crash') { tally.crashes++; shake = 0.9; flash(); noise(0.35, 0.35, 500); toast('CRASH'); sparkBurst(c.x, c.z, 30); combo.n = 0; combo.t = 0; $('combo').hidden = true; }
      else if (e === 'wall') { shake = 0.5; noise(0.2, 0.2, 700); sparkBurst(c.x, c.z, 20); }
      else if (e === 'scrape') { if (Math.random() < 0.3) sparkBurst(c.x, c.z, 4); }
      else if (e === 'near') { tally.near++; toast('NEAR MISS · NITRO +25%'); blip(700, 1100, 0.15, 0.05); bumpCombo(); }
      else if (e === 'boost') { blip(200, 900, 0.6, 0.06); toast('NITRO'); }
    }
    events.length = 0;
    const driftSec = Math.floor(c.driftT);
    if (driftSec > combo.lastDriftSec && driftSec >= 1) bumpCombo();
    combo.lastDriftSec = driftSec;
    if (combo.t > 0) { combo.t -= dt; if (combo.t <= 0) { combo.n = 0; $('combo').hidden = true; } }
    if (race?.type === 'story') $('dmgBar').style.width = Math.max(0, conditionOf(save.car) - damageFrom(tally.events)) + '%';
    const drifting = c.driftT > 0.35;
    $('drift').classList.toggle('on', drifting);
    if (drifting) $('drift').textContent = 'DRIFT ' + c.driftT.toFixed(1) + 's';
    let g: Pose | null = null;
    if (gt && ghostCar) {
      g = poseAt(gt, sim.tick + acc / DT);
      placeCar(ghostCar, g);
      spinWheels(ghostCar, 40 * dt * 0.42, 0);
      const d = Math.hypot(c.x - g.x, c.z - g.z);
      $('tgtDist').textContent = Math.round(d) + ' m';
      $('tgtSub').textContent = sim instanceof ChaseSim ? (sim.tick < HEAD_START_TICKS ? 'Wait for it…' : d < 25 ? 'Almost there!' : 'Target ahead') : '';
    }
    // progress rail and position
    const pm = progressOf(c), pr = g ? progressOf(g) : 0;
    $('trkFill').style.width = pm * 100 + '%';
    $('trkMe').style.left = pm * 100 + '%';
    if (g) $('trkRival').style.left = pr * 100 + '%';
    if (race?.type === 'story' && race.ev.kind === 'sprint') $('posN').textContent = pm >= pr ? '1' : '2';
    if (sim instanceof ChaseSim) {
      $('tVal').textContent = Math.max(0, (sim.targetTicks - sim.tick) / TICK_HZ).toFixed(1);
      const on = Math.floor(t * 6) % 2, bar = rigOf(playerCar).bar;
      if (bar) { bar[0].visible = !!on; bar[1].visible = !on; }
      copFlash.color.set(on ? 0xff2030 : 0x2050ff);
      copFlash.intensity = 8;
      sirenTick(t);
    } else $('tVal').textContent = t.toFixed(1);
    const v = Math.hypot(c.vx, c.vz);
    $('spd').textContent = String(Math.round(v * KMH));
    updateSpeedo(v);
    $('nitroBtn').style.setProperty('--p', String(Math.round(c.nitro * 100)));
    $('nitroBtn').classList.toggle('ready', c.nitro >= 1);
    minimap.draw(c, g, sim instanceof ChaseSim);
    blurTarget = clamp((c.speed - 40) / 30, 0, 1) * 0.55 + (c.boostT > 0 ? 0.6 : 0);
    if (sim.result) finish();
    else if (storyLost()) finish(true);
  } else if (state === 'home') {
    attractT += dt * (REDUCED_MOTION ? 0.25 : 1);
    const tt = (attractT * TICK_HZ) % attract.ticks, g = poseAt(attract.track, tt);
    if (attractCar) { attractCar.visible = true; placeCar(attractCar, g); spinWheels(attractCar, 40 * dt * 0.42, 0); }
    const ang = attractT * 0.2, d = 6.5 + Math.sin(attractT * 0.3) * 1.2;
    camera.position.set(g.x + Math.sin(g.h + ang) * d, 1.4 + Math.sin(attractT * 0.4) * 0.25, g.z + Math.cos(g.h + ang) * d);
    camera.lookAt(g.x, 0.8, g.z);
    // the car sits bottom-right, like the poster, leaving room for the map
    if (camera.aspect >= 1) camera.setViewOffset(innerWidth * 1.5, innerHeight * 1.3, 0, 0, innerWidth, innerHeight);
    else camera.clearViewOffset();
    camera.fov = 40;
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
  updateSky(now / 1000);
  if (!inGarage) {
    updateRain(dt, camera.position.x, camera.position.z);
    smoke.update(dt, -0.6); sparks.update(dt, 18); spray.update(dt, 6);
  }
  post.composer.render();
}

/* ---------------- boot ---------------- */
setupQuality();
toHome();
$('loading').remove();
requestAnimationFrame(frame);

/** Test hook (read-only snapshot plus e2e-only shortcuts) used by the automated browser tests. */
const E2E = new URLSearchParams(location.search).has('e2e');
(window as unknown as { __getaway: unknown }).__getaway = {
  get state() { return state; },
  get sim() { return sim; },
  get board() { return board; },
  get online() { return backend.online; },
  get trafficDrawn() { return traffic.drawn; },
  get career() { return career; },
  bountyFor,
  world,
  /** Only with ?e2e: end the current race as a loss, so tests can reach the result screen quickly. */
  e2eFinish: E2E ? () => { if (state === 'drive') finish(true); } : undefined,
  /** Only with ?e2e: end the current story race as a win by the given margin in ticks. */
  e2eWin: E2E ? (margin = 200) => {
    if (state !== 'drive' || race?.type !== 'story' || !sim) return;
    if (sim instanceof GetawaySim) { sim.result = 'escaped'; sim.tick = Math.max(1, race.rival.ticks - margin); } else { sim.result = 'busted'; }
    finish();
  } : undefined,
  /** Only with ?e2e: move your car (to test collisions against what is drawn). */
  e2eTeleport: E2E ? (x: number, z: number, h: number) => { if (sim) Object.assign(sim.car, { x, z, h, vx: 0, vz: 0, speed: 0 }); } : undefined,
};
