const puppeteer = require('puppeteer-core');
const path = require('path');
const fs = require('fs');

const shot = (page, name) => page.screenshot({ path: path.resolve(__dirname, 'shots', name) });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    headless: 'new',
    args: [
      '--no-sandbox', '--disable-setuid-sandbox', '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader', '--disable-gpu-sandbox',
      '--window-size=1280,720', '--autoplay-policy=no-user-gesture-required',
    ],
    defaultViewport: { width: 1280, height: 720 },
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
  page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message + '\n' + e.stack));

  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html'), { waitUntil: 'load' });
  await page.waitForFunction('window.FTA && window.FTA.state === "menu"', { timeout: 90000 });
  await page.evaluate(() => window.FTA.newGame());
  await wait(1200);
  fs.mkdirSync(path.resolve(__dirname, 'shots'), { recursive: true });
  await shot(page, 's1-spawn.png');

  // Downtown view
  await page.evaluate(() => {
    const g = window.FTA;
    g.player.spawn(g.world.roadCoord(5), g.world.roadCoord(4), 0);
    g.camYaw = 0; g.camPitch = 0.15;
  });
  await wait(900);
  await shot(page, 's2-downtown.png');

  // Steal a car and drive
  const carInfo = await page.evaluate(() => {
    const g = window.FTA;
    const car = g.spawnCar('sports', 0xc41e3a, g.player.pos.x + 2, g.player.pos.z, 0);
    g.player.enterCar(car, g);
    g.police.clearWanted();
    g.camYaw = 0;
    return { type: car.type, x: car.pos.x, z: car.pos.z };
  });
  console.log('car', carInfo);
  await page.keyboard.down('KeyW');
  await wait(2200);
  await shot(page, 's3-driving.png');
  await page.keyboard.up('KeyW');
  await wait(400);
  const drive = await page.evaluate(() => {
    const g = window.FTA;
    return { speed: g.player.car ? g.player.car.speed.toFixed(1) : null, health: g.player.car?.health, pos: [g.player.pos.x.toFixed(0), g.player.pos.z.toFixed(0)] };
  });
  console.log('drive', JSON.stringify(drive));

  // Wanted level + cops
  await page.evaluate(() => {
    const g = window.FTA;
    g.police.addHeat(4.5);
    g.police.lastCrime = g.time;
    g.world.setTimeOfDay(0.12);
  });
  await wait(3500);
  await shot(page, 's4-police.png');
  const police = await page.evaluate(() => ({ stars: window.FTA.police.stars, cars: window.FTA.police.cars.length, foot: window.FTA.police.footCops.length }));
  console.log('police', JSON.stringify(police));

  // On foot with weapon
  await page.evaluate(() => {
    const g = window.FTA;
    g.player.exitCar(g);
    g.weapons.give('pistol', 24);
    g.world.setTimeOfDay(0.45);
    g.camPitch = 0.1;
  });
  await wait(600);
  await page.mouse.click(640, 360);
  await wait(250);
  await shot(page, 's5-shooting.png');

  // Mission marker
  await page.evaluate(() => {
    const g = window.FTA;
    g.police.clearWanted();
    const m = g.missions.list[0];
    g.player.spawn(m.start.x + 2, m.start.z + 2, 0);
    g.world.setTimeOfDay(0.36);
  });
  await wait(900);
  await shot(page, 's6-marker.png');
  const prompt = await page.evaluate(() => document.getElementById('prompt').textContent);
  console.log('prompt:', prompt);

  await page.evaluate(() => window.FTA.missions.startMission());
  await wait(500);
  await page.evaluate(() => {
    const g = window.FTA;
    const car = g.spawnCar('sedan', 0x2266cc, g.player.pos.x + 2, g.player.pos.z, 0);
    g.player.enterCar(car, g);
  });
  await wait(900);
  await shot(page, 's7-mission.png');
  const mis = await page.evaluate(() => ({ active: window.FTA.missions.active?.name, step: window.FTA.missions.step, obj: document.querySelector('#objective .obj-text').textContent }));
  console.log('mission', JSON.stringify(mis));

  // Night
  await page.evaluate(() => window.FTA.world.setTimeOfDay(0.05));
  await wait(800);
  await shot(page, 's8-night.png');

  console.log('--- errors ---');
  console.log(errors.slice(0, 30).join('\n') || 'none');
  const perf = await page.evaluate(() => ({ calls: window.FTA.renderer.info.render.calls, tris: window.FTA.renderer.info.render.triangles }));
  console.log('perf', JSON.stringify(perf));
  await browser.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
