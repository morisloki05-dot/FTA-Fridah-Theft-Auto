const puppeteer = require('puppeteer-core');
const path = require('path');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium', headless: 'new',
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    defaultViewport: { width: 900, height: 500 },
  });
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('ERR', e.message));
  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html'), { waitUntil: 'load' });
  await page.waitForFunction('window.FTA && window.FTA.state === "menu"', { timeout: 90000 });
  await page.evaluate(() => {
    const g = window.FTA;
    g.newGame();
    g.player.spawn(376, 8, 0);
    g.camYaw = 0.6; g.camPitch = -0.1;
    g.world.setTimeOfDay(0.36);
  });
  await wait(1200);
  await page.screenshot({ path: path.resolve(__dirname, 'shots/seam-a.png') });
  await page.evaluate(() => { window.FTA.world.water.visible = false; });
  await wait(600);
  await page.screenshot({ path: path.resolve(__dirname, 'shots/seam-b.png') });
  const info = await page.evaluate(() => {
    const w = window.FTA.world;
    return {
      skyScale: w.sky.scale.toArray(),
      skyPos: w.sky.position.toArray(),
      camPos: window.FTA.camera.position.toArray(),
      far: window.FTA.camera.far,
      fog: [w.scene.fog.near, w.scene.fog.far, w.scene.fog.color.getHexString()],
      children: w.scene.children.length,
    };
  });
  console.log(JSON.stringify(info));
  await browser.close();
})();
