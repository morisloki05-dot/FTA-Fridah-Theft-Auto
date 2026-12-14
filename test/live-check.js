const puppeteer = require('puppeteer-core');
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--window-size=1280,720'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1280, height: 720 });
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await p.goto('https://morisloki05-dot.github.io/FTA-Fridah-Theft-Auto/', { waitUntil: 'networkidle2', timeout: 60000 });
  await new Promise(r => setTimeout(r, 2500));
  const info = await p.evaluate(() => ({ fta: !!window.FTA, state: window.FTA && FTA.state, ver: window.FTA && FTA.VERSION }));
  console.log('live page:', JSON.stringify(info));
  await p.screenshot({ path: '/home/ubuntu/fta/docs/screenshots/05-live-pages.jpg', quality: 85, type: 'jpeg' });
  console.log('errors:', errs.length ? errs.slice(0,5) : 'none');
  await b.close();
})();
