// Browser smoke test: boots the built game at phone size, visits every screen,
// drives a getaway and starts a chase, and fails on any console error.
// Usage: node e2e/smoke.cjs <url> <screenshot dir> [high|low]
const { chromium } = require('playwright');
const path = require('path');

(async () => {
  const [url, out, quality = 'high'] = process.argv.slice(2);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await (await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1 })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const shot = (n) => page.screenshot({ path: path.join(out, n + '.png') });
  const g = (expr) => page.evaluate(expr);

  await page.addInitScript((q) => localStorage.setItem('getaway-save-v1', JSON.stringify({ quality: q, seenControls: true })), quality);
  await page.goto(url);
  await page.waitForFunction(() => window.__getaway && window.__getaway.state === 'menu', null, { timeout: 180000 });
  await page.waitForFunction(() => window.__getaway.board.length > 0, null, { timeout: 30000 });
  await page.waitForTimeout(2500);
  await shot('1-menu');
  console.log('online', await g(() => window.__getaway.online), 'board', await g(() => window.__getaway.board.length));

  // garage: all cars
  await page.click('#garageBtn');
  for (let k = 0; k < 7; k++) {
    await page.waitForFunction(() => !/Loading/.test(document.querySelector('#gDesc').textContent), null, { timeout: 120000 });
    await page.waitForTimeout(800);
    await shot('2-garage-' + k);
    await page.click('#gNext');
  }
  await page.click('#gBack');
  await page.waitForTimeout(500);

  // getaway: hold accelerate (automatic) and steer a little
  await page.click('#robBtn');
  await page.waitForFunction(() => window.__getaway.state === 'drive', null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  await shot('3-drive');
  await page.keyboard.down('ArrowRight'); await page.keyboard.down('Space');
  await page.waitForTimeout(900);
  await shot('4-drift');
  await page.keyboard.up('ArrowRight'); await page.keyboard.up('Space');
  const s = await g(() => ({ tick: window.__getaway.sim.tick, speed: window.__getaway.sim.car.speed, traffic: window.__getaway.trafficDrawn }));
  console.log('getaway', JSON.stringify(s));
  await page.click('#pauseBtn');
  await page.waitForTimeout(300);
  await shot('5-pause');
  await page.click('[data-act="quit"]');
  await page.waitForTimeout(600);

  // chase the top getaway
  await page.click('#copBtn');
  await page.waitForFunction(() => window.__getaway.state === 'drive', null, { timeout: 60000 });
  await page.waitForTimeout(3500);
  await shot('6-chase');
  console.log('chase tick', await g(() => window.__getaway.sim.tick));

  console.log('errors', JSON.stringify(errors));
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
