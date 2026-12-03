// Drives into a building, a tree and the edge barrier and screenshots the contact,
// to check that what you hit is exactly what you see. Usage: node e2e/collide.cjs <url> <dir>
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const [url, out] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 844, height: 390 } })).newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => localStorage.setItem('nightshift-save-v1', JSON.stringify({ quality: 'high', seenControls: true })));
  await p.goto(url + '?e2e');
  await p.waitForFunction(() => window.__getaway && window.__getaway.state === 'home', null, { timeout: 180000 });
  await p.click('[data-nav="getaway"]', { force: true });
  await p.waitForSelector('[data-act="rob"]');
  await p.click('[data-act="rob"]', { force: true });
  await p.waitForFunction(() => window.__getaway.state === 'drive', null, { timeout: 60000 });
  const cases = await p.evaluate(() => {
    const w = window.__getaway.world, lot = w.lots.find((l) => l.ring >= 2), tree = w.trees[40];
    return [
      { name: 'building', x: lot.x, z: lot.z - lot.d / 2 - 6, h: 0, face: lot.z - lot.d / 2 },
      { name: 'tree', x: tree.x, z: tree.z - 6, h: 0, face: tree.z - 0.35 },
      { name: 'barrier', x: w.rc(2), z: -w.half + 7, h: Math.PI, face: -w.half },
    ];
  });
  for (const c of cases) {
    await p.evaluate((c) => window.__getaway.e2eTeleport(c.x, c.z, c.h), c);
    await p.waitForTimeout(7000);
    const s = await p.evaluate(() => ({ x: window.__getaway.sim.car.x, z: window.__getaway.sim.car.z, speed: window.__getaway.sim.car.speed }));
    // front of the car body = centre + 1.25 m axle offset + 1.0 m radius along heading
    const front = c.h === 0 ? s.z + 2.25 : s.z - 2.25;
    console.log(c.name, 'car centre z', s.z.toFixed(2), 'front', front.toFixed(2), 'face', c.face.toFixed(2), 'gap', Math.abs(front - c.face).toFixed(2), 'speed', s.speed.toFixed(1));
    await p.screenshot({ path: path.join(out, 'hit-' + c.name + '.png') });
  }
  console.log('errors', JSON.stringify(errors));
  await b.close();
})();
