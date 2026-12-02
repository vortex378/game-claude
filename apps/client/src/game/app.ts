import * as THREE from 'three';
import {
  angNorm, BASIC_PAINTS, bountyFor, CAR_IDS, CARS, ChaseSim, CHAPTERS, CHEST_SLOTS, CHESTS, chestFor, clamp, damageFrom, DEFAULT_WORLD, DT,
  generateBotRun, GetawaySim, getWorld, HEAD_START_TICKS, KMH, MAX_LEVEL, openChest, payoutFor, poseAt, rating, repairCost, rivalStats,
  SHOP_PRICES, starsFor, statsOf, TICK_HZ, TIME_LIMIT_TICKS, trackFromInputs, tunedStats, UPGRADE_KEYS, UPGRADES, upgradeCost,
  type BotRun, type CarState, type CarStats, type ChestKind, type Pose, type SimEvent, type StoryEvent, type UpgradeKey,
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
import { chestIcon, playChestOpening } from '../ui/chestFx';
import { audio, blip, engineSound, noise, sirenTick, startEngine, startSiren, stopEngine } from './audio';
import { connectBackend, type Backend, type BoardRun } from './backend';
import { input } from './input';
import { createMinimap } from './minimap';
import { conditionOf, persist, save, upgradesOf } from './save';

const CREDIT_VANTA = 'Vanta GT model: "Car Concept" by Eric Chadwick, Darmstadt Graphics Group, based on a public-domain model by Unity Fan. <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>. Logos removed and simplified.';
const CREDIT_Z = 'Model from the Zuujis free game assets, public domain (CC0).';
const CREDIT_PROC = 'Prototype body built in code. A fictional car inspired by a real racing legend.';

const world = getWorld(DEFAULT_WORLD)!;
const career = save.career;
const paintOf = (id: string): string => save.colors[id] ?? CARS[id].color;
const myStats = (id: string): CarStats => tunedStats(id, upgradesOf(id), conditionOf(id));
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
/** Soft key light riding above and behind your car so it never disappears into the night. */
const carKey = new THREE.PointLight(0xc8d8ff, 6, 14, 1.4);
carKey.position.set(0, 4, -3);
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
type State = 'loading' | 'menu' | 'career' | 'garage' | 'starting' | 'countdown' | 'drive' | 'paused' | 'result';
/** What the current race is. */
type Race =
  | { type: 'getaway' }
  | { type: 'chase'; run: BoardRun; track: Pose[] }
  | { type: 'story'; ev: StoryEvent; rival: BotRun };

let state: State = 'loading';
let race: Race | null = null, sim: GetawaySim | ChaseSim | null = null;
let acc = 0, countdown = 0, lastCount = -1, attractT = 0, skidAcc = 0, shake = 0, roll = 0, fovNow = 65;
let pausedFrom: State | null = null;
let playerCar: THREE.Group | null = null, ghostCar: THREE.Group | null = null, attractCar: THREE.Group | null = null;
let board: BoardRun[] = [];
const events: SimEvent[] = [];
/** Everything that happened this race (for damage and style coins). */
const tally = { events: [] as SimEvent[], near: 0, drift: 0, crashes: 0 };
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
const attract = generateBotRun(world, 11)!;
const rivals = new Map<string, BotRun>();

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
const sheet = (html: string): void => { $('sheet').innerHTML = html; show('sheet', true); };
const stars = (n: number): string => `<span class="stars">${[0, 1, 2].map((i) => `<i class="star${i < n ? ' on' : ''}"></i>`).join('')}</span>`;
const label = (r: BoardRun): string => (r.mine ? 'your getaway' : r.bot ? `${r.driver} (test driver)` : r.driver);
const secs = (ticks: number): string => (ticks / TICK_HZ).toFixed(1) + 's';
function syncWallet(): void {
  $('coins').textContent = career.coins.toLocaleString('en-US');
  $('tokens').textContent = String(career.tokens);
  document.querySelectorAll('.coinsMirror').forEach((el) => { el.textContent = career.coins.toLocaleString('en-US'); });
  document.querySelectorAll('.tokensMirror').forEach((el) => { el.textContent = String(career.tokens); });
}

/* ---------------- story progress ---------------- */
const evStars = (id: string): number => career.stars[id] ?? 0;
const chapterDone = (n: number): boolean => CHAPTERS[n - 1].events.every((e) => evStars(e.id) > 0);
const chapterOpen = (n: number): boolean => n === 1 || chapterDone(n - 1);
function nextEvent(): StoryEvent | null {
  for (const c of CHAPTERS) for (const e of c.events) if (evStars(e.id) === 0) return chapterOpen(c.n) ? e : null;
  return null;
}
function rivalFor(ev: StoryEvent): BotRun {
  let r = rivals.get(ev.id);
  if (!r) {
    r = generateBotRun(world, ev.seed, { carId: ev.rivalCar, stats: rivalStats(ev), skill: ev.rivalSkill })!;
    rivals.set(ev.id, r);
  }
  return r;
}
function addChest(kind: ChestKind): boolean {
  if (career.chests.length >= CHEST_SLOTS) return false;
  career.chests.push({ id: ++career.chestSeq, kind });
  return true;
}

/* ---------------- races ---------------- */
async function startRace(next: { type: 'getaway' } | { type: 'chase'; runId?: string } | { type: 'story'; ev: StoryEvent }): Promise<void> {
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
    race = r;
    // Story races use your upgraded (and possibly damaged) car. Most Wanted uses stock cars, so the board is pure skill.
    const stats = r.type === 'story' ? myStats(save.car) : statsOf(save.car);
    const cop = r.type === 'chase' || (r.type === 'story' && r.ev.kind === 'pursuit');
    const target = r.type === 'chase' ? r.track : r.type === 'story' && r.ev.kind === 'pursuit' ? r.rival.track : null;
    sim = target ? new ChaseSim(world, stats, target) : new GetawaySim(world, stats);
    acc = 0; countdown = 2.4; lastCount = -1; events.length = 0;
    tally.events.length = 0; tally.near = 0; tally.drift = 0; tally.crashes = 0;
    setPlayerCar(cop);
    setGhost(ghostId, r.type === 'chase' ? r.run.color : '#ff3b1f');
    if (attractCar) attractCar.visible = false;
    clearSkids();
    post.render.scene = scene; post.render.camera = camera;
    camera.clearViewOffset();
    for (const id of ['menu', 'sheet', 'garage', 'career']) show(id, false);
    show('hud', true);
    $('target').hidden = !ghostId;
    $('tLabel').textContent = cop ? 'Escapes in' : 'Time';
    const goal = r.type === 'story' && r.ev.kind !== 'pursuit';
    $('goal').hidden = !goal;
    if (goal && r.type === 'story') { $('goalLabel').textContent = r.ev.kind === 'sprint' ? `${r.ev.rival} finishes` : 'Beat'; $('goalVal').textContent = secs(r.rival.ticks); }
    $('dmgBar').style.width = (r.type === 'story' ? conditionOf(save.car) : 100) + '%';
    placeCar(playerCar!, sim.car);
    snapCamera(sim.car);
    state = 'countdown';
    audio(); startEngine();
    if (cop) startSiren();
  } catch (e) {
    state = prev === 'result' ? 'result' : 'menu';
    sheet(`<div class="card"><h1 style="font-size:40px">Not now</h1><div class="sub">${esc((e as Error).message)}</div><div class="acts"><button class="btn g" data-act="menu">Menu</button></div></div>`);
  }
}

/** Story races can also end early: the rival got there first, or the clock ran out. */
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
    sheet(`<div class="card" style="--c:var(--green)"><h1>Escaped</h1><div class="stat2" style="justify-content:center"><div><b>${secs(s.tick)}</b><span>Getaway time</span></div><div><b id="rRank">…</b><span>Most Wanted rank</span></div></div>
      <div class="sub" id="rSub">Saving your getaway…</div><div class="acts"><div class="row2"><button class="btn c" data-act="chaseMine" id="rChase" disabled>Chase your own getaway</button><button class="btn p" data-act="rob">Drive again</button><button class="btn g" data-act="menu">Menu</button></div></div></div>`);
    backend.submitRun(save.car, paintOf(save.car), s.inputs).then(({ run, rank }) => {
      $('rRank').textContent = '#' + rank;
      $('rSub').textContent = `Your run is on the Most Wanted board with a ${money(run.bounty)} bounty. Every cop it escapes raises it${backend.online ? ' and pays you' : ''}.`;
      const b = $<HTMLButtonElement>('rChase');
      b.disabled = false; b.dataset.id = run.id;
    }).catch((e: Error) => { $('rRank').textContent = '-'; $('rSub').innerHTML = `<span class="err">${esc(e.message)}</span>`; });
  } else if (race.type === 'getaway') {
    noise(0.4, 0.2, 300);
    sheet(`<div class="card"><h1>Too slow</h1><div class="sub">Police sealed the city after ${TIME_LIMIT_TICKS / TICK_HZ} seconds. The exit is on the east edge.</div><div class="acts"><div class="row2"><button class="btn p" data-act="rob">Try again</button><button class="btn g" data-act="menu">Menu</button></div></div></div>`);
  } else if (race.type === 'chase') {
    const run = race.run, busted = s.result === 'busted';
    if (busted) blip(600, 1500, 0.6, 0.09); else noise(0.5, 0.15, 200);
    sheet(busted
      ? `<div class="card" style="--c:var(--cyan)"><h1>Busted</h1><div class="stat2" style="justify-content:center"><div><b id="rPay">…</b><span>Bounty paid</span></div><div><b>${secs(s.tick)}</b><span>Catch time</span></div></div><div class="sub" id="rSub">You caught ${esc(label(run))}.</div>
        <div class="acts"><div class="row2"><button class="btn c" data-act="next">Next target</button><button class="btn g" data-act="menu">Menu</button></div></div></div>`
      : `<div class="card"><h1>They got away</h1><div class="stat2" style="justify-content:center"><div><b id="rBounty">…</b><span>New bounty</span></div><div><b id="rEsc">…</b><span>Cops escaped</span></div></div><div class="sub" id="rSub">${esc(run.mine ? 'Your getaway' : run.driver)} reached the exit. Cut through a plaza or drift the corners to close the gap.</div>
        <div class="acts"><div class="row2"><button class="btn c" data-act="again">Chase again</button><button class="btn g" data-act="next">Next target</button><button class="btn g" data-act="menu">Menu</button></div></div></div>`);
    backend.submitChase(run.id, save.car, s.inputs).then((r) => {
      if (busted) {
        $('rPay').textContent = r.payout ? '+' + money(r.payout) : '$0';
        if (!r.counted) $('rSub').textContent += run.mine ? ' Chasing your own getaway is practice, so no bounty.' : ' You already collected this bounty.';
        if (r.payout && backend.online) { career.coins += r.payout; persist(); }
      } else { $('rBounty').textContent = money(r.bounty); $('rEsc').textContent = String(r.escapes); }
    }).catch((e: Error) => { $('rSub').innerHTML += `<div class="err">${esc(e.message)}</div>`; });
  }
}

function finishStory(ev: StoryEvent, rival: BotRun, forcedLoss: boolean): void {
  const s = sim!;
  let won = false, margin = 0;
  if (ev.kind === 'pursuit' && s instanceof ChaseSim) { won = s.result === 'busted'; margin = s.targetTicks - s.tick; }
  else if (s instanceof GetawaySim) { won = !forcedLoss && s.result === 'escaped' && s.tick <= rival.ticks; margin = rival.ticks - s.tick; }
  const st = starsFor(ev.kind, won, margin), prev = evStars(ev.id), wasDone = chapterDone(ev.chapter);
  const pay = payoutFor(ev, st, prev, { nearMisses: tally.near, driftSeconds: tally.drift, crashes: tally.crashes });
  career.coins += pay.total;
  if (st > prev) career.stars[ev.id] = st;
  const dmg = damageFrom(tally.events, upgradesOf(save.car).armor);
  career.condition[save.car] = Math.max(0, conditionOf(save.car) - dmg);
  const nowDone = !wasDone && chapterDone(ev.chapter);
  let unlocked: string | null = null;
  if (nowDone) {
    const legend = CHAPTERS[ev.chapter - 1].legend;
    if (!career.owned.includes(legend)) { career.owned.push(legend); unlocked = legend; }
  }
  const chest = chestFor(st, nowDone, ev.chapter === CHAPTERS.length);
  const chestAdded = chest ? addChest(chest) : false;
  persist();
  if (won) blip(500, 1400, 0.6, 0.09); else noise(0.5, 0.15, 200);
  const title = won ? (ev.kind === 'pursuit' ? 'Busted' : 'You win') : ev.kind === 'pursuit' ? 'They got away' : ev.kind === 'sprint' ? `${ev.rival} wins` : 'Too slow';
  const line = ev.kind === 'pursuit'
    ? (won ? `Caught ${ev.rival} with ${secs(margin)} to spare.` : `${ev.rival} escaped.`)
    : (won ? `${secs(s.tick)}, ${secs(margin)} ahead of ${ev.kind === 'sprint' ? ev.rival : 'the target'}.` : `${ev.rival}: ${secs(rival.ticks)}.`);
  const next = nextEvent();
  const cond = conditionOf(save.car);
  sheet(`<div class="card wide" style="--c:${won ? 'var(--green)' : 'var(--pink)'}">
    <div><div class="note">Chapter ${ev.chapter} · ${esc(ev.title)}</div><h1>${esc(title)}</h1><div style="margin:10px 0">${stars(st)}</div><div class="sub">${esc(line)}</div>
      ${unlocked ? `<div class="got" style="color:var(--gold)"><b>Legend unlocked: ${esc(CARS[unlocked].name)}</b></div>` : ''}
      ${chest ? `<div class="got">${chestIcon(chest)}<span>${chestAdded ? CHESTS[chest].name + ' earned' : 'Chest slots full: open one to make room'}</span></div>` : ''}
      ${dmg > 0 ? `<div class="sub">Damage taken: ${dmg}%. Car condition ${cond}%.</div>` : ''}</div>
    <div><div class="pay">
      <div><span>${won ? 'Race reward' : 'Consolation'}</span><b>+${pay.base}</b></div>
      ${pay.stars ? `<div><span>Star bonus</span><b>+${pay.stars}</b></div>` : ''}
      ${pay.style ? `<div><span>Style (near misses, drifts)</span><b>+${pay.style}</b></div>` : ''}
      ${pay.firstClear ? `<div><span>New best</span><b>+${pay.firstClear}</b></div>` : ''}
      <div class="tot"><span>Coins</span><b>+${pay.total}</b></div></div>
      <div class="acts">
        ${cond < 70 ? `<button class="btn y" data-act="repair">Repair car (${repairCost(save.car, cond)} coins)</button>` : ''}
        <div class="row2"><button class="btn ${won ? 'g' : 'p'}" data-act="retry" data-ev="${ev.id}">Retry</button>${next && next.id !== ev.id ? `<button class="btn ${won ? 'p' : 'g'}" data-act="play" data-ev="${next.id}">Next race</button>` : ''}</div>
        <div class="row2"><button class="btn g" data-act="story">Story</button><button class="btn g" data-act="garage">Garage</button><button class="btn g" data-act="menu">Menu</button></div>
      </div></div></div>`);
}

function pickTarget(except?: BoardRun): BoardRun | undefined {
  const l = board.filter((r) => !r.mine).sort((a, b) => b.bounty - a.bounty);
  return l.find((r) => r.id !== except?.id) ?? l[0] ?? board[0];
}

/* ---------------- sheet actions ---------------- */
const eventById = (id: string | undefined): StoryEvent | undefined => CHAPTERS.flatMap((c) => c.events).find((e) => e.id === id);
$('sheet').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (!b || (b as HTMLButtonElement).disabled) return;
  const a = b.dataset.act, ev = eventById(b.dataset.ev);
  if (a === 'menu') toMenu();
  else if (a === 'rob') void startRace({ type: 'getaway' });
  else if (a === 'again' && race?.type === 'chase') void startRace({ type: 'chase', runId: race.run.id });
  else if (a === 'next') void refreshBoard().then(() => startRace({ type: 'chase', runId: pickTarget(race?.type === 'chase' ? race.run : undefined)?.id }));
  else if (a === 'chaseMine') void startRace({ type: 'chase', runId: b.dataset.id });
  else if ((a === 'retry' || a === 'play') && ev) void startRace({ type: 'story', ev });
  else if (a === 'story') openCareer();
  else if (a === 'garage') openGarage();
  else if (a === 'repair') { repairCar(save.car); finishStoryRefreshRepair(b); }
  else if (a === 'resume') { show('sheet', false); state = pausedFrom ?? 'drive'; pausedFrom = null; }
  else if (a === 'quit') { stopEngine(); toMenu(); }
  else if (a === 'q') { save.quality = b.dataset.v as 'low' | 'high'; persist(); setupQuality(); openSettings(); }
  else if (a === 'snd') { save.sound = !save.sound; persist(); openSettings(); }
  else if (a === 'close') show('sheet', false);
});
function finishStoryRefreshRepair(b: HTMLElement): void {
  b.textContent = conditionOf(save.car) >= 100 ? 'Repaired' : 'Not enough coins';
  (b as HTMLButtonElement).disabled = true;
}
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
  sheet(`<div class="card" style="max-width:360px"><h1 style="font-size:44px">Paused</h1><div class="acts"><button class="btn p" data-act="resume">Resume</button><button class="btn g" data-act="quit">Quit to menu</button></div></div>`);
});
function openSettings(): void {
  sheet(`<div class="card" style="max-width:560px;text-align:left"><h1 style="font-size:36px;--c:var(--cyan);text-align:center">Settings</h1><div style="margin-top:10px">
    <div class="set"><span>Graphics<small>High adds wet-road reflections, window reflections and a sharper image. Low runs smoother on older phones.</small></span><div class="seg"><button data-act="q" data-v="low" aria-pressed="${save.quality === 'low'}">Low</button><button data-act="q" data-v="high" aria-pressed="${save.quality === 'high'}">High</button></div></div>
    <div class="set"><span>Sound</span><div class="seg"><button data-act="snd" aria-pressed="${save.sound}">${save.sound ? 'On' : 'Off'}</button></div></div>
    <div class="set"><span>Controls<small>Left thumb: steer. Right thumb: brake, and Nitro. Brake while steering to drift. Drifts and near misses fill Nitro.</small></span></div>
    <div class="set"><span>Profile<small>${backend.online ? `Online as ${esc(backend.profile.name)}.` : 'Offline: Most Wanted runs are saved on this device.'} Story progress is saved on this device.</small></span></div>
    <div class="set"><span>Credits<small>${CREDIT_VANTA.replace(/<[^>]+>/g, '')} Blue Hour, Longnote, Windshift, Broadside, Quickstep, Skipjack and the traffic cars: Zuujis free game assets, public domain (CC0). Story legends are fictional cars inspired by real racing history.</small></span></div>
    </div><div class="acts"><button class="btn g" data-act="close">Done</button></div></div>`);
}

/* ---------------- menu ---------------- */
$('setBtn').addEventListener('click', openSettings);
$('robBtn').addEventListener('click', () => void startRace({ type: 'getaway' }));
$('copBtn').addEventListener('click', () => void startRace({ type: 'chase', runId: pickTarget()?.id }));
$('careerBtn').addEventListener('click', openCareer);
$('garageBtn').addEventListener('click', openGarage);
$('chests').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-chest]');
  if (b) void openChestSlot(Number(b.dataset.chest));
});

async function openChestSlot(id: number): Promise<void> {
  const i = career.chests.findIndex((c) => c.id === id);
  if (i < 0) return;
  const { kind } = career.chests[i];
  const rewards = openChest(kind, id * 7919 + 13, career.paints);
  career.chests.splice(i, 1);
  for (const r of rewards) {
    if (r.kind === 'coins') career.coins += r.amount;
    else if (r.kind === 'token') career.tokens += r.amount;
    else career.paints.push(r.color);
  }
  persist();
  await playChestOpening(kind, rewards);
  renderMenu();
}

async function refreshBoard(): Promise<void> {
  try { board = await backend.board(); } catch (e) { console.warn('board failed', e); }
}

function toMenu(): void {
  state = 'menu';
  for (const id of ['hud', 'sheet', 'garage', 'career']) show(id, false);
  show('menu', true);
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
  void refreshBoard();
}

function renderMenu(): void {
  syncWallet();
  const s = CARS[save.car];
  $('carName').textContent = s.name;
  $('carCls').textContent = `Class ${s.cls} · Rating ${rating(myStats(save.car))} · ${conditionOf(save.car)}% condition`;
  $('carSw').style.background = paintOf(save.car);
  $('netChip').hidden = backend.online;
  $('netChip').classList.add('off');
  const nx = nextEvent();
  $('careerSub').textContent = nx ? `Chapter ${nx.chapter}: ${CHAPTERS[nx.chapter - 1].title}` : 'All legends won';
  const slots = [];
  for (let i = 0; i < CHEST_SLOTS; i++) {
    const c = career.chests[i];
    slots.push(c ? `<button class="slot full" data-chest="${c.id}" aria-label="Open ${CHESTS[c.kind].name}">${chestIcon(c.kind)}<span>OPEN</span></button>` : '<div class="slot">Empty</div>');
  }
  $('chests').innerHTML = slots.join('');
}

/* ---------------- story screen ---------------- */
$('cBack').addEventListener('click', () => toMenu());
function openCareer(): void {
  state = 'career';
  for (const id of ['menu', 'sheet', 'garage']) show(id, false);
  show('career', true);
  syncWallet();
  post.render.scene = scene; post.render.camera = camera;
  const kindName = { sprint: 'Sprint', timeattack: 'Time attack', pursuit: 'Pursuit' };
  $('chapters').innerHTML = CHAPTERS.map((c) => {
    const open = chapterOpen(c.n), done = chapterDone(c.n), legend = CARS[c.legend];
    let canPlay = open;
    const evs = c.events.map((e) => {
      const st = evStars(e.id), playable = canPlay;
      if (st === 0) canPlay = false;
      return `<button class="ev" data-ev="${e.id}" ${playable ? '' : 'disabled'}><b>${kindName[e.kind]}: ${esc(e.title)}</b>${st ? stars(st) : `<small>${e.reward}</small>`}</button>`;
    }).join('');
    return `<div class="chap${open ? '' : ' lock'}">${done ? '<span class="done">WON</span>' : ''}
      <div class="num">CHAPTER ${c.n} · LEGEND #${11 - c.n}</div><h2>${esc(c.title)}</h2>
      <div class="legend">Prize: ${esc(legend.name)} (class ${legend.cls})</div>
      <p>${esc(c.story)}</p>${evs}</div>`;
  }).join('');
  const nx = nextEvent();
  if (nx) $('chapters').children[nx.chapter - 1]?.scrollIntoView({ inline: 'start', block: 'nearest' });
}
$('chapters').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-ev]');
  const ev = eventById(b?.dataset.ev);
  if (!b || b.disabled || !ev) return;
  const c = CHAPTERS[ev.chapter - 1], mine = rating(myStats(save.car)), theirs = rating(rivalStats(ev)), cond = conditionOf(save.car);
  sheet(`<div class="card wide"><div><div class="note">Chapter ${c.n} · ${esc(c.title)}</div><h1 style="font-size:34px">${esc(ev.title)}</h1><p class="story">${esc(ev.brief)}</p>
      <div class="stat2"><div><b>${mine}</b><span>Your rating</span></div><div><b>${theirs}</b><span>${esc(ev.rival)}'s rating</span></div></div>
      ${mine < theirs - 15 ? '<div class="sub" style="color:var(--amber)">Your car is outclassed. Upgrade it in the garage, or drive a cleaner line.</div>' : ''}
      ${cond < 100 ? `<div class="sub">Your car is at ${cond}% condition, which costs you speed.</div>` : ''}</div>
    <div><div class="note">Rewards</div><div class="pay"><div><span>1 star</span><b>${ev.reward}</b></div><div><span>3 stars</span><b>${ev.reward + Math.round(ev.reward * 0.5)}+</b></div><div><span>Best ever</span>${stars(evStars(ev.id))}</div></div>
      <div class="acts"><button class="btn p" data-act="play" data-ev="${ev.id}">Race in ${esc(CARS[save.car].name)}</button>
      <div class="row2">${cond < 100 ? `<button class="btn y" data-act="repair">Repair (${repairCost(save.car, cond)})</button>` : ''}<button class="btn g" data-act="garage">Garage</button><button class="btn g" data-act="close">Back</button></div></div></div></div>`);
});

/* ---------------- garage ---------------- */
let gIdx = 0, gReq = 0, gTab: 'tune' | 'paint' | 'info' = 'tune', gDrag: { x: number; a: number } | null = null;
function openGarage(): void {
  state = 'garage';
  gIdx = CAR_IDS.indexOf(save.car);
  for (const id of ['menu', 'sheet', 'career']) show(id, false);
  show('garage', true);
  post.render.scene = gScene; post.render.camera = gCam;
  void showGarageCar();
}
const owned = (id: string): boolean => career.owned.includes(id);
function renderGaragePanel(): void {
  syncWallet();
  const id = CAR_IDS[gIdx], s = CARS[id], mine = owned(id), up = upgradesOf(id), st = myStats(id);
  document.querySelectorAll<HTMLElement>('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === gTab)));
  let body = '';
  if (gTab === 'tune') {
    body = `<div class="rating"><span>Rating</span><b>${rating(st)}</b></div>` + UPGRADE_KEYS.map((k) => {
      const lvl = up[k], cost = upgradeCost(id, k, lvl);
      const pips = Array.from({ length: MAX_LEVEL }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('');
      const buy = !mine ? '' : cost === null ? '<button disabled>MAX</button>'
        : `<button data-up="${k}" ${career.coins < cost ? 'disabled' : ''}>${cost.toLocaleString('en-US')}</button>${career.tokens > 0 ? `<button class="tk" data-tok="${k}">Use token</button>` : ''}`;
      return `<div class="up"><b>${UPGRADES[k].name}</b><div class="buy">${buy}</div><div class="pips">${pips}</div><small>${UPGRADES[k].desc}</small></div>`;
    }).join('');
  } else if (gTab === 'paint') {
    const sw = (c: string) => `<button style="background:${c}" data-c="${c}" aria-label="Paint ${c}" aria-pressed="${paintOf(id) === c}"></button>`;
    body = `<div class="paints">${[s.color, ...BASIC_PAINTS.filter((c) => c !== s.color)].map(sw).join('')}
      <h3>Rare paints from chests</h3>${career.paints.length ? career.paints.map(sw).join('') : '<span class="note">Open chests to find rare colours.</span>'}</div>`;
  } else {
    const row = (l: string, v: number) => `<div class="stat"><span>${l}</span><i><b style="width:${Math.round(clamp((v - 0.8) / 0.55, 0, 1) * 100)}%"></b></i><em>${Math.round(v * 100)}</em></div>`;
    body = `<p class="desc">${esc(s.desc)}</p>${row('Top speed', st.speed)}${row('Handling', st.handling)}${row('Acceleration', st.nitro)}
      <p class="credit">${s.credit === 'vanta' ? CREDIT_VANTA : s.credit === 'zuujis' ? CREDIT_Z : CREDIT_PROC}</p>`;
  }
  $('gBody').innerHTML = body;
  const cond = conditionOf(id);
  let foot = mine ? `<div class="cond"><span>Condition</span><i><b style="width:${cond}%"></b></i><span>${cond}%</span></div>` : '';
  if (mine && cond < 100) foot += `<button class="btn y" data-repair ${career.coins < repairCost(id, cond) ? 'disabled' : ''}>Repair for ${repairCost(id, cond).toLocaleString('en-US')}</button>`;
  if (mine) foot += `<button class="btn p" data-pick ${id === save.car ? 'disabled' : ''}>${id === save.car ? 'Driving this car' : 'Drive this car'}</button>`;
  else if (s.chapter) foot += `<button class="btn g" disabled>Win Story chapter ${s.chapter} to unlock</button>`;
  else foot += `<button class="btn y" data-buy ${career.coins < (SHOP_PRICES[id] ?? 0) ? 'disabled' : ''}>Buy for ${(SHOP_PRICES[id] ?? 0).toLocaleString('en-US')}</button>`;
  $('gFoot').innerHTML = foot;
}
async function showGarageCar(): Promise<void> {
  const id = CAR_IDS[gIdx], req = ++gReq, s = CARS[id];
  $('gName').textContent = s.name;
  $('gTag').textContent = `Class ${s.cls}${s.chapter ? ` · Story legend #${11 - s.chapter}` : ''} · ${gIdx + 1}/${CAR_IDS.length}`;
  renderGaragePanel();
  await loadCar(id);
  if (req !== gReq) return;
  setGarageCar(buildCar(id, paintOf(id)));
}
$('gBack').addEventListener('click', () => toMenu());
$('gPrev').addEventListener('click', () => { gIdx = (gIdx + CAR_IDS.length - 1) % CAR_IDS.length; void showGarageCar(); });
$('gNext').addEventListener('click', () => { gIdx = (gIdx + 1) % CAR_IDS.length; void showGarageCar(); });
document.querySelector('.tabs')!.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]');
  if (b) { gTab = b.dataset.tab as typeof gTab; renderGaragePanel(); }
});
$('garage').addEventListener('click', (e) => {
  const t = e.target as HTMLElement, id = CAR_IDS[gIdx];
  const up = t.closest<HTMLButtonElement>('[data-up]'), tok = t.closest<HTMLElement>('[data-tok]'), c = t.closest<HTMLElement>('[data-c]');
  if (up && !up.disabled) {
    const k = up.dataset.up as UpgradeKey, cost = upgradeCost(id, k, upgradesOf(id)[k]);
    if (cost !== null && career.coins >= cost) { career.coins -= cost; upgradesOf(id)[k]++; persist(); blip(400, 1000, 0.25, 0.07); }
  } else if (tok) {
    const k = tok.dataset.tok as UpgradeKey;
    if (career.tokens > 0 && upgradesOf(id)[k] < MAX_LEVEL) { career.tokens--; upgradesOf(id)[k]++; persist(); blip(500, 1300, 0.25, 0.07); }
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
  if (state !== 'garage' || (e.target as HTMLElement).closest('button,a,.g-panel')) return;
  gDrag = { x: e.clientX, a: gAngle };
});
app.addEventListener('pointermove', (e) => { if (state === 'garage' && gDrag) setGarageAngle(gDrag.a + (e.clientX - gDrag.x) * 0.01); });
const up = () => { gDrag = null; };
app.addEventListener('pointerup', up);
app.addEventListener('pointercancel', up);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && (state === 'drive' || state === 'countdown')) $('pauseBtn').click();
});

/* ---------------- camera ---------------- */
function snapCamera(c: Pose): void {
  const f = new THREE.Vector3(Math.sin(c.h), 0, Math.cos(c.h));
  camPos.set(c.x, 0, c.z).addScaledVector(f, -5.6).setY(1.95);
  camLook.set(c.x, 0.95, c.z).addScaledVector(f, 6.5);
  camera.position.copy(camPos);
  camera.lookAt(camLook);
}
const bigSolids = world.solids.filter((b) => b.x1 - b.x0 > 20);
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
    if (bigSolids.some((b) => px > b.x0 - 1 && px < b.x1 + 1 && pz > b.z0 - 1 && pz < b.z1 + 1)) { safe = (k - 1) / 10; break; }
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
const ghostTrack = (): Pose[] | null => (race?.type === 'chase' ? race.track : race?.type === 'story' && race.ev.kind !== 'timeattack' ? race.rival.track : null);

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
      msg(String(n), sub, race.type === 'chase' || (race.type === 'story' && race.ev.kind === 'pursuit') ? 'var(--cyan)' : 'var(--pink)');
      blip(500, 500, 0.12, 0.06);
    }
    if (countdown <= 0) {
      state = 'drive';
      msg('Go', sim instanceof ChaseSim ? 'They have a 2 second head start' : 'Drift the corners, skim traffic for Nitro', 'var(--green)');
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
    engineSound(c.speed, c.boostT > 0, c.drift);
    for (const e of events) {
      tally.events.push(e);
      if (e === 'crash') { tally.crashes++; shake = 0.9; flash(); noise(0.35, 0.35, 500); toast('Crash'); sparkBurst(c.x, c.z, 30); }
      else if (e === 'wall') { shake = 0.5; noise(0.2, 0.2, 700); sparkBurst(c.x, c.z, 20); }
      else if (e === 'scrape') { if (Math.random() < 0.3) sparkBurst(c.x, c.z, 4); }
      else if (e === 'near') { tally.near++; toast('Near miss, Nitro +25%'); blip(700, 1100, 0.15, 0.05); }
      else if (e === 'boost') { blip(200, 900, 0.6, 0.06); toast('Nitro'); }
    }
    events.length = 0;
    if (race?.type === 'story') $('dmgBar').style.width = Math.max(0, conditionOf(save.car) - damageFrom(tally.events, upgradesOf(save.car).armor)) + '%';
    const drifting = c.driftT > 0.35;
    $('drift').classList.toggle('on', drifting);
    if (drifting) $('drift').textContent = 'Drift ' + c.driftT.toFixed(1) + 's, Nitro filling';
    let g: Pose | null = null;
    if (gt && ghostCar) {
      g = poseAt(gt, sim.tick + acc / DT);
      placeCar(ghostCar, g);
      spinWheels(ghostCar, 40 * dt * 0.42, 0);
      const d = Math.hypot(c.x - g.x, c.z - g.z);
      $('tgtDist').textContent = Math.round(d) + ' m';
      if (sim instanceof ChaseSim) $('tgtSub').textContent = sim.tick < HEAD_START_TICKS ? 'Wait for it…' : d < 25 ? 'Almost there!' : 'Target ahead';
      else $('tgtSub').textContent = race?.type === 'story' ? race.ev.rival : '';
    }
    if (sim instanceof ChaseSim) {
      $('tVal').textContent = Math.max(0, (sim.targetTicks - sim.tick) / TICK_HZ).toFixed(1);
      const on = Math.floor(t * 6) % 2, bar = rigOf(playerCar).bar;
      if (bar) { bar[0].visible = !!on; bar[1].visible = !on; }
      copFlash.color.set(on ? 0xff2030 : 0x2050ff);
      copFlash.intensity = 8;
      sirenTick(t);
    } else $('tVal').textContent = t.toFixed(1);
    $('spd').textContent = String(Math.round(Math.hypot(c.vx, c.vz) * KMH));
    $('nitroFill').style.height = Math.round(c.nitro * 100) + '%';
    $('nitroBtn').classList.toggle('ready', c.nitro >= 1);
    minimap.draw(c, g, sim instanceof ChaseSim);
    blurTarget = clamp((c.speed - 40) / 30, 0, 1) * 0.55 + (c.boostT > 0 ? 0.6 : 0);
    if (sim.result) finish();
    else if (storyLost()) finish(true);
  } else if (state === 'menu' || state === 'career') {
    attractT += dt * (REDUCED_MOTION ? 0.25 : 1);
    const tt = (attractT * TICK_HZ) % attract.ticks, g = poseAt(attract.track, tt);
    if (attractCar) { attractCar.visible = true; placeCar(attractCar, g); spinWheels(attractCar, 40 * dt * 0.42, 0); }
    const ang = attractT * 0.25, d = 7 + Math.sin(attractT * 0.3) * 1.5;
    camera.position.set(g.x + Math.sin(g.h + ang) * d, 1.5 + Math.sin(attractT * 0.4) * 0.3, g.z + Math.cos(g.h + ang) * d);
    camera.lookAt(g.x, 0.7, g.z);
    // landscape: put the car in the gap between the menu columns
    if (camera.aspect >= 1) camera.setViewOffset(innerWidth * 1.25, innerHeight, innerWidth * 0.05, innerHeight * 0.02, innerWidth, innerHeight);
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
toMenu();
$('loading').remove();
requestAnimationFrame(frame);

/** Test hook (read-only snapshot plus a story shortcut) used by the automated browser tests. */
(window as unknown as { __getaway: unknown }).__getaway = {
  get state() { return state; },
  get sim() { return sim; },
  get board() { return board; },
  get online() { return backend.online; },
  get trafficDrawn() { return traffic.drawn; },
  get career() { return career; },
  bountyFor,
  /** Only with ?e2e in the URL: end the current race as a loss, so tests can reach the result screen quickly. */
  e2eFinish: new URLSearchParams(location.search).has('e2e') ? () => { if (state === 'drive') finish(true); } : undefined,
  /** Only with ?e2e: move your car (to test collisions against what is drawn). */
  e2eTeleport: new URLSearchParams(location.search).has('e2e') ? (x: number, z: number, h: number) => { if (sim) Object.assign(sim.car, { x, z, h, vx: 0, vz: 0, speed: 0 }); } : undefined,
  world,
};
