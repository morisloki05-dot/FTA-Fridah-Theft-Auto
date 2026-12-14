const puppeteer = require('puppeteer-core');
const path = require('path');

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium', headless: 'new',
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    defaultViewport: { width: 1100, height: 620 },
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html'), { waitUntil: 'load' });
  await page.waitForFunction('window.FTA && window.FTA.state === "menu"', { timeout: 90000 });

  const tick = (n = 30) => page.evaluate((frames) => {
    for (let i = 0; i < frames; i++) window.FTA._update(1 / 60);
  }, n);

  await page.evaluate(() => window.FTA.newGame());
  await tick(10);

  // --- Mission 1: start ---
  await page.evaluate(() => {
    const g = window.FTA;
    const m = g.missions.list[0];
    g.player.spawn(m.start.x + 1, m.start.z + 1, 0);
  });
  await tick(3);
  const prompt = await page.evaluate(() => document.getElementById('prompt').textContent);
  await page.evaluate(() => window.FTA.missions.startMission());
  await tick(3);
  const step0 = await page.evaluate(() => ({ active: window.FTA.missions.active?.name, step: window.FTA.missions.step }));

  // --- Get in a car -> step advances ---
  await page.evaluate(() => {
    const g = window.FTA;
    const car = g.spawnCar('sedan', 0x22aa55, g.player.pos.x + 2, g.player.pos.z, 0);
    g.player.enterCar(car, g);
  });
  await tick(20);
  const step1 = await page.evaluate(() => ({ step: window.FTA.missions.step, obj: document.querySelector('#objective .obj-text').textContent }));

  // --- Drive to the garage -> mission passed ---
  await page.evaluate(() => {
    const g = window.FTA;
    const lm = g.world.landmarks.garage;
    g.player.car.pos.set(lm.x, 0, lm.z);
    g.player.pos.set(lm.x, 0, lm.z);
  });
  await tick(30);
  const done = await page.evaluate(() => ({
    index: window.FTA.missions.index,
    active: window.FTA.missions.active?.name ?? null,
    money: window.FTA.player.money,
    passed: !document.getElementById('passed').classList.contains('hidden'),
    stars: window.FTA.police.stars,
  }));

  // --- Save & reload ---
  await page.evaluate(() => window.FTA.save());
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction('window.FTA && window.FTA.state === "menu"', { timeout: 90000 });
  const continueEnabled = await page.evaluate(() => !document.getElementById('btn-continue').disabled);
  await page.evaluate(() => window.FTA.loadGame());
  await tick(10);
  const loaded = await page.evaluate(() => ({ money: window.FTA.player.money, index: window.FTA.missions.index, state: window.FTA.state }));

  // --- Combat ---
  await page.evaluate(() => {
    const g = window.FTA;
    g.player.spawn(g.world.roadCoord(5), g.world.roadCoord(5), 0);
    g.weapons.give('pistol', 30);
    g.police.clearWanted();
  });
  await tick(5);
  const shot = await page.evaluate(() => {
    const g = window.FTA;
    const p = g.player;
    const ped = g.peds.spawn(p.pos.x + Math.sin(p.facing) * 8, p.pos.z + Math.cos(p.facing) * 8, { hp: 60 });
    const before = g.stats.kills;
    const dir = { x: Math.sin(p.facing), y: -0.05, z: Math.cos(p.facing) };
    const origin = { x: p.pos.x, y: 1.4, z: p.pos.z };
    for (let i = 0; i < 3; i++) { g.weapons.cooldown = 0; g.weapons.fire(dir, origin); }
    return { pedState: ped.state, kills: g.stats.kills - before, stars: g.police.stars, ammo: g.weapons.mag.pistol };
  });

  // --- Police escalation & escape ---
  const police = await page.evaluate(() => {
    const g = window.FTA;
    g.police.addHeat(4.2);
    for (let i = 0; i < 600; i++) g._update(1 / 60);
    return { stars: g.police.stars, cars: g.police.cars.length, foot: g.police.footCops.length, health: Math.round(g.player.health) };
  });

  // --- Drive into a building: no tunnelling ---
  const crash = await page.evaluate(() => {
    const g = window.FTA;
    g.police.clearWanted();
    const car = g.spawnCar('sports', 0xff0000, g.world.roadCoord(5), g.world.roadCoord(5), 0);
    g.player.enterCar(car, g);
    car.vel.set(0, 0, 40);
    for (let i = 0; i < 240; i++) { car.update(1 / 60, { throttle: 1, steer: 0, brake: 0, handbrake: 0 }); }
    return { x: car.pos.x.toFixed(1), z: car.pos.z.toFixed(1), health: Math.round(car.health), blocked: g.world.isBlocked(car.pos.x, car.pos.z, 0.5) };
  });

  console.log(JSON.stringify({ prompt, step0, step1, done, continueEnabled, loaded, shot, police, crash, errors }, null, 1));
  await browser.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
