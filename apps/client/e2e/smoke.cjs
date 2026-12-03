// Browser smoke test (landscape phone): home story map, chest, garage upgrade and parts,
// a story race to a won result with chest opening, and a Most Wanted chase.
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
  const g = (fn, arg) => page.evaluate(fn, arg);
  const waitState = (s) => page.waitForFunction((s) => window.__getaway && window.__getaway.state === s, s, { timeout: 180000 });
  const click = (sel) => page.click(sel, { force: true });

  await page.addInitScript((q) => { if (!localStorage.getItem('nightshift-save-v1')) localStorage.setItem('nightshift-save-v1', JSON.stringify({ quality: q, seenControls: true })); }, quality);
  await page.goto(url + (url.includes('?') ? '&' : '?') + 'e2e');
  await waitState('home');
  await page.waitForTimeout(2500);
  await shot('01-home');

  // chest from the top bar
  await click('#chestBtn');
  await page.waitForTimeout(400);
  for (let i = 0; i < 3; i++) { await click('.big-chest'); await page.waitForTimeout(260); }
  await page.waitForTimeout(2200);
  await shot('02-chest-rewards');
  await click('#chestFx .btn');
  console.log('after chest', JSON.stringify(await g(() => ({ coins: window.__getaway.career.coins, parts: window.__getaway.career.parts }))));

  // garage
  await click('[data-nav="garage"]');
  await waitState('garage');
  await page.waitForTimeout(2500);
  await shot('03-garage');
  await click('[data-up="power"]');
  await click('[data-part="handling"]');
  console.log('upgrades', JSON.stringify(await g(() => window.__getaway.career.upgrades.skipjack)));
  await g(() => document.querySelector('[data-car="16"]').click());
  await page.waitForTimeout(1500);
  await shot('04-garage-legend');
  await click('#gBack');
  await waitState('home');

  // story race -> win -> result -> open chest
  await click('#raceBtn');
  await waitState('drive');
  await page.waitForTimeout(2500);
  await shot('05-race');
  await page.keyboard.down('ArrowLeft'); await page.keyboard.down('Space');
  await page.waitForTimeout(1200);
  await shot('06-race-drift');
  await page.keyboard.up('ArrowLeft'); await page.keyboard.up('Space');
  await g(() => window.__getaway.e2eWin(260));
  await page.waitForTimeout(700);
  await shot('07-result');
  if (await page.$('[data-act="openChest"]')) {
    await click('[data-act="openChest"]');
    await page.waitForTimeout(300);
    for (let i = 0; i < 3; i++) { await click('.big-chest'); await page.waitForTimeout(260); }
    await page.waitForTimeout(2200);
    await shot('08-result-chest');
    await click('#chestFx .btn');
    await page.waitForTimeout(400);
    await shot('09-result-after');
  }
  console.log('stars', JSON.stringify(await g(() => window.__getaway.career.stars)));
  await click('[data-act="home"]');
  await waitState('home');
  await page.waitForTimeout(800);
  await shot('10-home-after');

  // Most Wanted chase
  await click('[data-nav="chase"]');
  await page.waitForTimeout(800);
  await shot('11-chase-board');
  await click('[data-act="chaseRun"]');
  await waitState('drive');
  await page.waitForTimeout(3000);
  await shot('12-chase');
  console.log('errors', JSON.stringify(errors));
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
