// Browser smoke test (landscape phone): menu, chest opening, garage upgrades,
// story screen, a story race to its result, a Most Wanted getaway and chase.
// Fails on any console error. Usage: node e2e/smoke.cjs <url> <screenshot dir> [high|low]
const { chromium } = require('playwright');
const path = require('path');

(async () => {
  const [url, out, quality = 'high'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await (await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const shot = (n) => page.screenshot({ path: path.join(out, n + '.png') });
  const g = (fn) => page.evaluate(fn);
  const waitState = (s) => page.waitForFunction((s) => window.__getaway && window.__getaway.state === s, s, { timeout: 180000 });

  await page.addInitScript((q) => { if (!localStorage.getItem('getaway-save-v2')) localStorage.setItem('getaway-save-v2', JSON.stringify({ quality: q, seenControls: true })); }, quality);
  await page.goto(url + (url.includes('?') ? '&' : '?') + 'e2e');
  await waitState('menu');
  await page.waitForTimeout(2500);
  await shot('01-menu');

  // chest
  const coins0 = await g(() => window.__getaway.career.coins);
  await page.click('[data-chest]', { force: true });
  await page.waitForTimeout(400);
  await shot('02-chest');
  for (let i = 0; i < 3; i++) { await page.click('.big-chest', { force: true }); await page.waitForTimeout(260); }
  await page.waitForTimeout(500);
  await shot('03-chest-burst');
  await page.waitForTimeout(1600);
  await shot('04-chest-rewards');
  await page.click('#chestFx .btn', { force: true });
  const coins1 = await g(() => window.__getaway.career.coins);
  console.log('chest coins', coins0, '->', coins1);

  // garage: buy an engine upgrade
  await page.click('#garageBtn');
  await waitState('garage');
  await page.waitForTimeout(1200);
  await shot('05-garage');
  await page.click('[data-up="engine"]');
  const lvl = await g(() => window.__getaway.career.upgrades.skipjack.engine);
  console.log('engine level', lvl, 'coins', await g(() => window.__getaway.career.coins));
  for (let k = 0; k < 8; k++) await page.click('#gNext');
  await page.waitForTimeout(1200);
  await shot('06-garage-legend');
  await page.click('[data-tab="paint"]');
  await page.waitForTimeout(300);
  await shot('07-garage-paint');
  await page.click('#gBack');

  // story
  await page.click('#careerBtn');
  await waitState('career');
  await page.waitForTimeout(500);
  await shot('08-story');
  await page.click('[data-ev="c1e0"]');
  await page.waitForTimeout(400);
  await shot('09-event');
  await page.click('[data-act="play"]');
  await waitState('drive');
  await page.waitForTimeout(2500);
  await shot('10-race');
  await page.touchscreen.tap(780, 300).catch(() => {});
  await page.keyboard.down('ArrowLeft'); await page.keyboard.down('Space');
  await page.waitForTimeout(900);
  await shot('11-race-drift');
  await page.keyboard.up('ArrowLeft'); await page.keyboard.up('Space');
  console.log('race', JSON.stringify(await g(() => ({ tick: window.__getaway.sim.tick, speed: +window.__getaway.sim.car.speed.toFixed(1), traffic: window.__getaway.trafficDrawn }))));
  await g(() => window.__getaway.e2eFinish());
  await page.waitForTimeout(600);
  await shot('12-result');
  await page.click('[data-act="menu"]');
  await waitState('menu');

  // Most Wanted chase
  await page.click('#copBtn');
  await waitState('drive');
  await page.waitForTimeout(3000);
  await shot('13-chase');
  console.log('errors', JSON.stringify(errors));
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
