const puppeteer = require('puppeteer-core');
const path = require('path');
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: 'new',
    args: ['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'], defaultViewport: { width: 1280, height: 720 } });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('file://' + path.resolve('dist/FTA-Fridah-Theft-Auto.html'), { waitUntil: 'load' });
  await page.waitForFunction('window.FTA && window.FTA.state === "menu"', { timeout: 90000 });
  await page.evaluate(() => { window.FTA.newGame(); for (let i=0;i<120;i++) window.FTA._update(1/60); });
  await page.screenshot({ path: 'test/shots/standalone.png' });
  console.log('standalone ok, errors:', errs.length ? errs : 'none');
  await browser.close();
})();
