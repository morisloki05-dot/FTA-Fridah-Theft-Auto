const puppeteer = require('puppeteer-core');
const path = require('path');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: 'new',
    args: ['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--force-device-scale-factor=1'],
    defaultViewport: { width: 1600, height: 900 } });
  const page = await browser.newPage();
  await page.goto('file://' + path.resolve('index.html'), { waitUntil: 'load' });
  await page.waitForFunction('window.FTA && window.FTA.state === "menu"', { timeout: 90000 });
  const tick = (n) => page.evaluate((f) => { for (let i=0;i<f;i++) window.FTA._update(1/60); }, n);

  await page.evaluate(() => window.FTA.newGame());
  // 1. Sunset over the bay
  await page.evaluate(() => {
    const g = window.FTA;
    g.player.spawn(372, -40, -Math.PI/2);
    g.camYaw = -Math.PI/2 + 0.25; g.camPitch = 0.1;
    g.world.setTimeOfDay(0.74);
    g.hud.notify('Welcome to Fridah City', '#ffd166');
  });
  await tick(90);
  await page.screenshot({ path: 'docs/screenshots/01-sunset.jpg', type: 'jpeg', quality: 88 });

  // 2. Downtown drive
  await page.evaluate(() => {
    const g = window.FTA;
    g.player.spawn(g.world.roadCoord(5), g.world.roadCoord(3), 0);
    const car = g.spawnCar('sports', 0xd42a2a, g.player.pos.x, g.player.pos.z + 3, 0);
    g.player.enterCar(car, g);
    g.camYaw = 0.0; g.camPitch = 0.16;
    g.world.setTimeOfDay(0.42);
    g.police.clearWanted();
  });
  await tick(60);
  await page.evaluate(() => { window.FTA.input.keys.add('fwd'); });
  await tick(120);
  await page.evaluate(() => { window.FTA.input.keys.delete('fwd'); });
  await tick(20);
  await page.screenshot({ path: 'docs/screenshots/02-downtown.jpg', type: 'jpeg', quality: 88 });

  // 3. Night chase
  await page.evaluate(() => {
    const g = window.FTA;
    g.world.setTimeOfDay(0.06);
    g.police.addHeat(4.4); g.police.lastCrime = g.time;
  });
  await tick(240);
  await page.screenshot({ path: 'docs/screenshots/03-chase.jpg', type: 'jpeg', quality: 88 });

  // 4. Mission marker at dusk, on foot
  await page.evaluate(() => {
    const g = window.FTA;
    g.police.clearWanted();
    const m = g.missions.list[0];
    g.player.spawn(m.start.x - 3, m.start.z - 6, 0.4);
    g.camYaw = 0.1; g.camPitch = 0.12;
    g.world.setTimeOfDay(0.715);
    g.weapons.give('pistol', 24);
  });
  await tick(90);
  await page.screenshot({ path: 'docs/screenshots/04-marker.jpg', type: 'jpeg', quality: 88 });
  await browser.close();
})();
