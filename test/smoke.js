const puppeteer = require('puppeteer-core');
const path = require('path');
const fs = require('fs');

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    headless: 'new',
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--disable-gpu-sandbox',
      '--window-size=1280,720',
      '--autoplay-policy=no-user-gesture-required',
    ],
    defaultViewport: { width: 1280, height: 720 },
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`);
    else console.log('[console]', m.text());
  });
  page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));

  const url = 'file://' + path.resolve(__dirname, '..', 'index.html');
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });

  await page.waitForFunction('window.FTA && (window.FTA.state === "menu" || window.FTA.state === "play")', { timeout: 90000 });
  console.log('state:', await page.evaluate(() => window.FTA.state));

  await new Promise((r) => setTimeout(r, 1200));
  fs.mkdirSync(path.resolve(__dirname, 'shots'), { recursive: true });
  await page.screenshot({ path: path.resolve(__dirname, 'shots/01-menu.png') });

  await page.evaluate(() => window.FTA.newGame());
  await new Promise((r) => setTimeout(r, 1500));
  await page.screenshot({ path: path.resolve(__dirname, 'shots/02-play.png') });

  const info = await page.evaluate(() => {
    const g = window.FTA;
    return {
      state: g.state,
      pos: [g.player.pos.x.toFixed(1), g.player.pos.z.toFixed(1)],
      cars: g.cars.length,
      peds: g.peds.peds.length,
      drawCalls: g.renderer.info.render.calls,
      triangles: g.renderer.info.render.triangles,
      health: g.player.health,
    };
  });
  console.log('info:', JSON.stringify(info));

  // Walk forward for a second
  await page.keyboard.down('KeyW');
  await new Promise((r) => setTimeout(r, 1200));
  await page.keyboard.up('KeyW');
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: path.resolve(__dirname, 'shots/03-walk.png') });

  const pos2 = await page.evaluate(() => [window.FTA.player.pos.x.toFixed(1), window.FTA.player.pos.z.toFixed(1)]);
  console.log('pos after walk:', pos2);

  console.log('--- errors ---');
  console.log(errors.slice(0, 40).join('\n') || 'none');

  await browser.close();
})().catch((e) => {
  console.error('TEST FAILED', e);
  process.exit(1);
});
