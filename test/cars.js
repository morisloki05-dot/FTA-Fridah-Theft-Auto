/**
 * Vehicle roster test.
 * Spawns one of every class in a showroom lineup on a platform out at sea,
 * checks the registry, HUD naming and the showroom cars, then saves a numbered
 * 3/4 front view of the whole lineup to docs/screenshots/06-cars.jpg.
 */
const puppeteer = require('puppeteer-core');
const path = require('path');
const fs = require('fs');

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    headless: 'new',
    args: [
      '--no-sandbox', '--disable-setuid-sandbox', '--use-gl=angle',
      '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--disable-gpu-sandbox', '--window-size=1600,900',
      '--autoplay-policy=no-user-gesture-required',
    ],
    defaultViewport: { width: 1600, height: 900 },
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
  page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));

  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html'), { waitUntil: 'load' });
  await page.waitForFunction('window.FTA && window.FTA.state === "menu"', { timeout: 90000 });
  await page.evaluate(() => window.FTA.newGame());
  await new Promise((r) => setTimeout(r, 600));

  // --- HUD name while driving ------------------------------------------------
  const hud = await page.evaluate(() => {
    const g = window.FTA;
    const car = g.spawnCar('supercar', 0xffc21e, g.player.pos.x + 2, g.player.pos.z, 0);
    g.player.enterCar(car, g);
    const inside = document.getElementById('car-name').textContent;
    const style = getComputedStyle(document.getElementById('car-name'));
    g.player.exitCar(g);
    const outside = document.getElementById('car-name').textContent;
    g.removeCar(car);
    return { inside, outside, name: car.displayName, transform: style.textTransform, size: style.fontSize };
  });

  // --- Registry + showroom ---------------------------------------------------
  const registry = await page.evaluate(() => {
    const g = window.FTA;
    const ids = Object.keys(g.vehicles);
    const plaza = g.world.landmarks.plaza;
    const showroom = g.cars.filter((c) => c.home);
    const near = showroom.filter((c) => Math.hypot(c.pos.x - plaza.x, c.pos.z - plaza.z) < 90);
    return {
      classes: ids.length,
      ids,
      names: ids.map((id) => g.vehicles[id].name),
      archetypes: ids.map((id) => g.vehicles[id].archetype),
      weights: ids.reduce((s, id) => s + g.vehicles[id].weight, 0),
      showroom: showroom.map((c) => c.type),
      showroomNearPlaza: near.length,
      parkedSupercars: near.filter((c) => c.type === 'supercar').length,
      parkedLimos: near.filter((c) => c.type === 'limo').length,
    };
  });

  // --- Lineup on a platform out at sea --------------------------------------
  const lineup = await page.evaluate(() => {
    const g = window.FTA;
    g.state = 'boot';                 // freeze the camera + simulation
    g.hud.hide();
    g.missions.beam.visible = false;
    for (const c of g.cars) c.group.visible = false;
    g.peds.mesh.visible = false;
    g.player.group.visible = false;

    // Platform: clone the ocean plane (avoids needing the THREE namespace)
    const deck = g.world.water.clone();
    deck.material = deck.material.clone();
    deck.material.map = null;
    deck.material.transparent = false;
    deck.material.color.setHex(0x5a5e66);
    deck.material.roughness = 0.95;
    deck.material.metalness = 0;
    deck.position.set(0, 0.02, -520);
    deck.scale.set(0.03, 0.011, 1);
    deck.receiveShadow = true;
    g.scene.add(deck);

    // Two rows of seven, shorter cars in front
    const rows = [
      { z: -512, offset: 0, ids: ['hatch', 'sedan', 'coupe', 'muscle', 'sports', 'supercar', 'suv'] },
      { z: -525, offset: -3.2, ids: ['pickup', 'van', 'bus', 'limo', 'taxi', 'police', 'truck'] },
    ];
    const showcase = {
      hatch: 0x2e7f8a, sedan: 0xdedede, coupe: 0xc41e3a, muscle: 0xd2601e,
      sports: 0xf0c020, supercar: 0x8fe03a, suv: 0x141414, pickup: 0xb02a2a,
      van: 0xece9e2, bus: 0xd8a020, limo: 0x101014, taxi: 0xf2c81e,
      police: 0x1a2b4a, truck: 0xece9e2,
    };
    const cars = [];
    for (const row of rows) {
      let total = 1.5 * (row.ids.length - 1);
      for (const id of row.ids) total += g.vehicles[id].spec.len;
      let x = -total / 2 + (row.offset || 0);
      for (const id of row.ids) {
        const spec = g.vehicles[id].spec;
        const cx = x + spec.len / 2;
        const car = g.spawnCar(id, showcase[id], cx, row.z, 0.34);
        car.group.position.y = 0.03;
        car.group.visible = true;
        cars.push({
          id,
          name: car.displayName,
          archetype: g.vehicles[id].archetype,
          x: +cx.toFixed(2),
          z: row.z,
          len: spec.len,
          height: spec.height,
          wheelR: spec.wheelR,
          meshes: car.group.children.length,
        });
        x += spec.len + 1.5;
      }
    }

    g.world.setTimeOfDay(0.5);
    g.camera.position.set(4, 3.8, -490);
    g.camera.lookAt(-1, 1.4, -518);
    g.camera.fov = 68;
    g.camera.updateProjectionMatrix();
    g.camera.updateMatrixWorld();
    g.world.followShadow(0, -520);
    g.world.update(0.016, g.camera, { x: 0, z: -520 });

    // Numbered badges over each car, plus a legend strip
    const overlay = document.createElement('div');
    overlay.id = 'car-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:30;';
    document.body.appendChild(overlay);
    const W = window.innerWidth, H = window.innerHeight;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      const v = g.camera.position.clone();
      v.set(c.x, c.height + 0.35, c.z);
      v.project(g.camera);
      const sx = (v.x * 0.5 + 0.5) * W;
      const sy = (-v.y * 0.5 + 0.5) * H;
      const el = document.createElement('div');
      el.textContent = String(i + 1);
      el.style.cssText = `position:absolute;left:${sx.toFixed(0)}px;top:${sy.toFixed(0)}px;transform:translate(-50%,-50%);` +
        'width:22px;height:22px;border-radius:50%;background:rgba(6,10,16,.82);border:1.5px solid #ffd166;' +
        'color:#ffe9a8;font:700 12px/19px system-ui,sans-serif;text-align:center;box-shadow:0 2px 6px rgba(0,0,0,.6);';
      overlay.appendChild(el);
    }

    const legend = document.createElement('div');
    legend.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:104px;z-index:31;' +
      'background:linear-gradient(to top,rgba(3,6,11,.97) 40%,rgba(3,6,11,.55));' +
      'display:grid;grid-template-columns:repeat(7,1fr);grid-template-rows:1fr 1fr;gap:0 18px;' +
      'padding:12px 26px;box-sizing:border-box;font-family:system-ui,-apple-system,sans-serif;color:#e8eef7;';
    cars.forEach((c, i) => {
      const el = document.createElement('div');
      el.style.cssText = 'display:flex;align-items:center;gap:8px;border-top:1px solid rgba(255,255,255,.08);';
      el.innerHTML = `<span style="color:#ffd166;font-weight:700;font-size:12px;min-width:18px">${String(i + 1).padStart(2, '0')}</span>` +
        `<span><b style="display:block;font-size:12px;letter-spacing:1px">${c.name.toUpperCase()}</b>` +
        `<span style="font-size:10px;color:#8fa2b8;letter-spacing:.5px">${c.archetype}</span></span>`;
      legend.appendChild(el);
    });
    document.body.appendChild(legend);

    return { count: cars.length, cars };
  });

  await new Promise((r) => setTimeout(r, 900));
  const outDir = path.resolve(__dirname, '..', 'docs', 'screenshots');
  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, '06-cars.jpg');
  await page.screenshot({ path: out, type: 'jpeg', quality: 92 });

  const perf = await page.evaluate(() => ({
    calls: window.FTA.renderer.info.render.calls,
    tris: window.FTA.renderer.info.render.triangles,
  }));

  console.log(JSON.stringify({ hud, registry, lineup, perf, errors }, null, 1));
  await browser.close();
  if (errors.length) process.exitCode = 1;
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
