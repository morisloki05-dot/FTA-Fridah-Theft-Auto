import * as THREE from 'three';
import { World, CITY } from './world.js';
import { Player } from './player.js';
import { PedManager, Police, Car, VEHICLES, randomVehicleType, vehicleColor } from './entities.js';
import { Weapons } from './weapons.js';
import { Missions } from './missions.js';
import { HUD } from './hud.js';
import { Input } from './input.js';
import { AudioEngine } from './audio.js';
import { clamp, damp, rand, randInt, pick, chance, dist, wrapAngle } from './utils.js';

const SAVE_KEY = 'fta_save_v1';

class Game {
  constructor() {
    this.canvas = document.getElementById('game');
    this.settings = {
      sensitivity: 1,
      music: 0.45,
      sfx: 0.9,
      quality: localStorage.getItem('fta_quality') || 'medium',
    };
    this.state = 'boot';
    this.time = 0;
    this.cars = [];
    this.vehicles = VEHICLES;
    this.stats = { kills: 0, missions: 0, won: false };
    this.camYaw = -Math.PI / 2;
    this.camPitch = 0.22;
    this.camDist = 6.2;
    this.camMode = 0;
    this.shake = 0;
    this.lookIdle = 0;
    this.spawnPoint = { x: 368, z: 10 };
    this.lastFrame = performance.now();
    this._fpsAcc = 0;
    this._fpsCount = 0;
  }

  async boot() {
    const bar = document.querySelector('#loadbar i');
    const txt = document.getElementById('loadtext');
    const step = async (pct, label) => {
      if (bar) bar.style.width = pct + '%';
      if (txt) txt.textContent = label;
      await new Promise((r) => setTimeout(r, 40));
    };

    await step(8, 'Starting engine…');
    this._initRenderer();
    await step(22, 'Paving roads…');

    this.world = new World(this.scene, this.settings.quality);
    this.world.landmarks = {
      garage: { x: this.world.roadCoord(7), z: this.world.roadCoord(6) },
      docks: { x: this.world.roadCoord(9), z: this.world.roadCoord(9) },
      park: { x: this.world.roadCoord(3), z: this.world.roadCoord(3) },
      plaza: { x: this.world.roadCoord(5), z: this.world.roadCoord(5) },
      dealership: { x: this.world.roadCoord(5) + 6.4, z: this.world.roadCoord(5) - 30 },
    };
    await step(48, 'Raising buildings…');

    this.player = new Player(this.scene, this.world);
    this.peds = new PedManager(this.scene, this.world, 90);
    this.police = new Police(this);
    this.weapons = new Weapons(this);
    this.missions = new Missions(this);
    this.audio = new AudioEngine();
    this.audio.setMusicVolume(this.settings.music);
    this.audio.setSfxVolume(this.settings.sfx);
    this.input = new Input(this.canvas);
    this.input.sensitivity = this.settings.sensitivity;
    this.hud = new HUD(this);
    this.hud.syncSettings();
    await step(70, 'Hiring pedestrians…');

    this._populate();
    await step(88, 'Warming up the radio…');

    this.world.setTimeOfDay(0.695);
    this.player.spawn(this.spawnPoint.x, this.spawnPoint.z, -Math.PI / 2);
    this.hud.updateContinueButton();

    window.addEventListener('resize', () => this._onResize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'play') this.pause();
    });
    this.canvas.addEventListener('click', () => {
      if (this.state === 'play') this.input.requestLock();
    });
    window.addEventListener('keydown', () => this.audio.init(), { once: true });
    this.canvas.addEventListener('pointerdown', () => this.audio.init(), { once: true });

    if (Input.isTouchDevice) {
      document.body.classList.add('touch');
    }

    await step(100, 'Ready');
    document.getElementById('loading').classList.add('hidden');
    this.toMenu();
    this.renderer.setAnimationLoop(() => this._frame());
  }

  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: this.settings.quality !== 'low',
      powerPreference: 'high-performance',
    });
    const dpr = window.devicePixelRatio || 1;
    const cap = this.settings.quality === 'high' ? 2.5 : this.settings.quality === 'medium' ? 1.75 : 1;
    this.renderer.setPixelRatio(Math.min(dpr, cap));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = this.settings.quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.3, 2600);
    this.camera.position.set(0, 5, -10);
  }

  _onResize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  /* ---------------------------------------------------------------- spawns */

  _populate() {
    // Showroom row by the downtown plaza: four supercars and two limousines
    const lane = this.world.roadCoord(5) + 6.4;
    const showroom = [
      { type: 'supercar', color: 0xffc21e, x: lane, z: -11.5, rot: 0 },
      { type: 'supercar', color: 0xd21f2c, x: lane, z: -18, rot: 0 },
      { type: 'supercar', color: 0x8fe03a, x: lane, z: -24.5, rot: 0 },
      { type: 'supercar', color: 0x22c7d6, x: lane, z: -31, rot: 0 },
      { type: 'limo', color: 0x101014, x: lane, z: -41.5, rot: 0 },
      { type: 'limo', color: 0xece9e2, x: lane, z: -50.5, rot: 0 },
    ];
    for (const d of showroom) {
      const car = this.spawnCar(d.type, d.color, d.x, d.z, d.rot);
      car.home = { x: d.x, z: d.z, rot: d.rot };
    }

    // Weighted mix of parked traffic (hatches, sedans and vans are common;
    // supercars, limos and buses are rare).
    for (let i = 0; i < 34; i++) {
      const spot = this.world.randomCarSpot();
      if (showroom.some((d) => Math.hypot(d.x - spot.x, d.z - spot.z) < 7)) continue;
      const t = randomVehicleType();
      this.spawnCar(t, vehicleColor(t), spot.x, spot.z, spot.rot);
    }
    for (let i = 0; i < 50; i++) {
      const s = this.world.randomPedSpot();
      this.peds.spawn(s.x, s.z);
    }
    // A little traffic
    for (let i = 0; i < 7; i++) {
      const p = this.world.randomRoadPoint(60, this.player ? this.player.pos.x : 0, this.player ? this.player.pos.z : 0);
      const t = randomVehicleType();
      const car = this.spawnCar(t, vehicleColor(t), p.x, p.z, rand(0, Math.PI * 2));
      car.ai = 'traffic';
      car.driver = 'ai';
    }
    // Pickups at landmarks
    const lm = this.world.landmarks;
    this.weapons.spawnPickup('pistol', lm.garage.x + 3, lm.garage.z + 3);
    this.weapons.spawnPickup('smg', lm.docks.x - 4, lm.docks.z + 4);
    this.weapons.spawnPickup('health', lm.park.x + 3, lm.park.z - 3);
    this.weapons.spawnPickup('armor', lm.plaza.x - 4, lm.plaza.z - 4);
    this.weapons.spawnPickup('money', this.spawnPoint.x - 12, this.spawnPoint.z + 6);
    this.weapons.spawnPickup('health', this.spawnPoint.x + 4, this.spawnPoint.z - 6);
  }

  spawnCar(type, color, x, z, rot, opts = {}) {
    const car = new Car(this.scene, this.world, type, color, x, z, rot);
    car.onImpact = (v) => {
      this.audio.crash(clamp(v / 20, 0.2, 1));
      if (car === this.player.car) this.shake = Math.max(this.shake, clamp(v / 25, 0, 1));
    };
    car.onDestroyed = (c) => this._destroyCar(c);
    if (opts.mission) car.missionCar = true;
    if (opts.ai) car.ai = opts.ai;
    this.cars.push(car);
    return car;
  }

  removeCar(car) {
    const i = this.cars.indexOf(car);
    if (i >= 0) this.cars.splice(i, 1);
    if (this.player.car === car) {
      this.player.car = null;
      this.player.inCar = false;
      this.player.group.visible = true;
    }
    car.dispose();
  }

  _destroyCar(car) {
    this.audio.crash(1);
    if (car === this.player.car) {
      this.player.exitCar(this);
      this.damagePlayer(45, car.pos.x, car.pos.z);
    }
    this.removeCar(car);
  }

  /* ------------------------------------------------------------------ loop */

  _frame() {
    const now = performance.now();
    let dt = (now - this.lastFrame) / 1000;
    this.lastFrame = now;
    if (dt > 0.08) dt = 0.08;
    if (dt <= 0) dt = 0.016;

    if (this.state === 'play') this._update(dt);
    else if (this.state === 'menu') this._menuCamera(dt);
    this._updateCamera(dt);
    this.renderer.render(this.scene, this.camera);
    this.input.endFrame();
  }

  _menuCamera(dt) {
    this.menuT = (this.menuT || 0) + dt;
    const r = 150;
    const a = this.menuT * 0.06;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    this.camera.position.set(x, 55 + Math.sin(this.menuT * 0.2) * 8, z);
    this.camera.lookAt(0, 8, 0);
    this.world.update(dt, this.camera, { x: 0, z: 0 });
    this.world.advanceTime(dt, 1 / 420);
  }

  _update(dt) {
    this.time += dt;
    const input = this.input;
    const p = this.player;

    // Look
    const look = input.lookAxes();
    if (look.dx || look.dy) this.lookIdle = 0;
    else this.lookIdle += dt;
    this.camYaw += look.dx;
    this.camPitch = clamp(this.camPitch + look.dy, -0.35, 1.1);

    if (p.inCar && p.car) {
      const speed = p.car.speed;
      if (this.lookIdle > 0.9 && speed > 3) {
        this.camYaw = angleDamp(this.camYaw, p.car.heading, 2.2, dt);
      }
      this.camPitch = damp(this.camPitch, 0.24, 1.5, dt);
    }

    // Camera toggle
    if (input.hit('camera')) this.camMode = (this.camMode + 1) % 3;

    // Enter / exit
    if (input.hit('interact') && p.enterCooldown <= 0) {
      if (p.inCar) {
        p.exitCar(this);
      } else {
        const car = p.nearestCar(this.cars, 3.8);
        if (car) {
          if (car.driver === 'ai' && car.ai === 'cop') {
            this.police.addHeat(2.4);
          }
          if (car.ai === 'cop') {
            const idx = this.police.cars.indexOf(car);
            if (idx >= 0) this.police.cars.splice(idx, 1);
          }
          car.ai = null;
          p.enterCar(car, this);
        }
      }
    }

    // Horn
    if (p.inCar && input.hit('horn')) this.audio.horn();

    // Player + car
    p.update(dt, input, this.camYaw, this);

    // Weapons
    const camDir = new THREE.Vector3(0, 0, 1).applyQuaternion(this.camera.quaternion);
    const origin = this.camera.position.clone().addScaledVector(camDir, 1.2);
    this.weapons.update(dt, input, camDir, origin);

    // AI traffic
    for (const car of this.cars) {
      if (car === p.car) continue;
      if (car.ai === 'traffic') this._updateTraffic(car, dt);
    }

    // Physics collisions between cars
    this._carCollisions(dt);
    this._carVsPeds(dt);

    // Peds & police
    this.peds.update(dt, p, this.time);
    this.police.update(dt, p);
    this.missions.update(dt);

    // World
    this.world.advanceTime(dt, 1 / 360);
    this.world.update(dt, this.camera, p.pos);

    // Audio
    const car = p.car;
    if (car) {
      this.audio.updateEngine(clamp(car.speed / 55, 0, 1), clamp(input.moveAxes().y, 0, 1), true);
    } else {
      this.audio.updateEngine(0, 0, false);
    }
    this.audio.intensity = clamp(this.police.stars / 5, 0, 1);
    if (this.police.stars > 0) this.audio.updateSiren(this.police.stars, true);

    // Population management
    this._maintainPopulation(dt);

    // HUD
    this.hud.update(dt);
    this.shake = Math.max(0, this.shake - dt * 2);

    // Death
    if (p.health <= 0 && this.state === 'play') this.wasted();
  }

  _updateTraffic(car, dt) {
    if (!car.aiTarget || dist(car.pos.x, car.pos.z, car.aiTarget.x, car.aiTarget.z) < 8) {
      const cell = CITY.cell;
      const i = Math.round((car.pos.x + CITY.half) / cell);
      const j = Math.round((car.pos.z + CITY.half) / cell);
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      const d = pick(dirs);
      const ni = clamp(i + d[0], 0, CITY.n - 1);
      const nj = clamp(j + d[1], 0, CITY.n - 1);
      car.aiTarget = { x: this.world.roadCoord(ni), z: this.world.roadCoord(nj) };
      car.aiTarget = { x: this.world.roadCoord(ni), z: this.world.roadCoord(nj) };
    }
    const t = car.aiTarget;
    const desired = Math.atan2(t.x - car.pos.x, t.z - car.pos.z);
    let diff = wrapAngle(desired - car.heading);
    const probe = 8 + car.speed * 0.5;
    const fx = car.pos.x + Math.sin(car.heading) * probe;
    const fz = car.pos.z + Math.cos(car.heading) * probe;
    if (this.world.isBlocked(fx, fz, 1.3)) diff += 0.6;
    car.update(dt, {
      throttle: car.speed < 14 ? 0.55 : 0,
      steer: clamp(diff * 2, -1, 1),
      brake: 0,
      handbrake: 0,
    });
  }

  _carCollisions(dt) {
    const cars = this.cars;
    for (let i = 0; i < cars.length; i++) {
      const a = cars[i];
      for (let j = i + 1; j < cars.length; j++) {
        const b = cars[j];
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const d2 = dx * dx + dz * dz;
        const minD = Math.max(2.6, (a.spec.wid + b.spec.wid) / 2 + 0.7);
        if (d2 > minD * minD || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d, nz = dz / d;
        const pen = (minD - d) * 0.5;
        a.pos.x -= nx * pen; a.pos.z -= nz * pen;
        b.pos.x += nx * pen; b.pos.z += nz * pen;
        const rel = (b.vel.x - a.vel.x) * nx + (b.vel.z - a.vel.z) * nz;
        if (rel < 0) {
          const imp = rel * 0.55;
          a.vel.x += nx * imp; a.vel.z += nz * imp;
          b.vel.x -= nx * imp; b.vel.z -= nz * imp;
          if (-rel > 6) {
            a.applyDamage(-rel * 1.2);
            b.applyDamage(-rel * 1.2);
            this.audio.crash(clamp(-rel / 25, 0.2, 1));
            if (a === this.player.car || b === this.player.car) this.shake = 0.5;
          }
        }
        a.group.position.set(a.pos.x, 0, a.pos.z);
        b.group.position.set(b.pos.x, 0, b.pos.z);
      }
    }
  }

  _carVsPeds(dt) {
    for (const car of this.cars) {
      const speed = car.speed;
      if (speed < 4) continue;
      for (const ped of this.peds.peds) {
        if (ped.state === 2) continue;
        const d = dist(ped.x, ped.z, car.pos.x, car.pos.z);
        if (d < 2.1) {
          const killed = this.peds.hit(ped, 120, car.pos.x, car.pos.z, clamp(speed / 12, 0.6, 2.2));
          this.audio.crash(0.6);
          if (car === this.player.car) {
            this.shake = 0.35;
            this.police.addHeat(killed ? 2.2 : 1.2);
            this.police.lastCrime = this.time;
            if (killed) {
              this.stats.kills++;
              this.hud.notify('Hit and run', '#ff8a5b');
            }
          }
          if (ped.type === 'cop' && killed && car === this.player.car) this.police.addHeat(1.5);
        }
      }
    }
  }

  _maintainPopulation(dt) {
    this._popTimer = (this._popTimer || 0) - dt;
    if (this._popTimer > 0) return;
    this._popTimer = 0.6;
    const p = this.player;
    // Recycle distant cars
    for (const car of this.cars) {
      if (car === p.car || car.missionCar) continue;
      if (car.ai === 'cop') continue;
      if (car.home) continue;   // showroom cars stay put
      if (dist(car.pos.x, car.pos.z, p.pos.x, p.pos.z) > 340) {
        const spot = this.world.randomCarSpot(120, p.pos.x, p.pos.z);
        car.place(spot.x, spot.z, spot.rot || 0);
        car.health = 100;
        car.bodyMat.color.setRGB(1, 1, 1);
      }
    }
    // Keep pedestrians around the player
    let near = 0;
    for (const ped of this.peds.peds) {
      if (ped.state === 2) continue;
      if (dist(ped.x, ped.z, p.pos.x, p.pos.z) < 110) near++;
    }
    if (near < 22) {
      const s = this.world.randomPedSpot(30, p.pos.x, p.pos.z);
      if (!this.world.isBlocked(s.x, s.z, 0.5)) this.peds.spawn(s.x, s.z);
    }
  }

  /* ---------------------------------------------------------------- camera */

  _updateCamera(dt) {
    if (this.state === 'menu' || this.state === 'boot') return;
    const p = this.player;
    const target = new THREE.Vector3(p.pos.x, p.inCar ? 1.5 : 1.55, p.pos.z);

    const dists = p.inCar ? [9.5, 13, 6.5] : [6.2, 9, 3.6];
    const wantDist = dists[this.camMode] || 6.2;

    const cp = Math.cos(this.camPitch);
    const dir = new THREE.Vector3(
      Math.sin(this.camYaw) * cp,
      -Math.sin(this.camPitch),
      Math.cos(this.camYaw) * cp
    );

    // Camera collision: shorten if a building is in the way
    let d = wantDist;
    for (let s = 0.3; s < wantDist; s += 0.25) {
      const x = target.x - dir.x * s;
      const z = target.z - dir.z * s;
      if (this.world.isBlocked(x, z, 0.55)) {
        d = Math.max(1.4, s - 0.55);
        break;
      }
    }

    const desired = target.clone().addScaledVector(dir, -d);
    desired.y = Math.max(desired.y, 0.7);

    // If the camera still ends up inside geometry, pull it towards the player.
    for (let guard = 0; guard < 8; guard++) {
      if (!this.world.isBlocked(desired.x, desired.z, 0.5)) break;
      desired.lerp(target, 0.22);
      desired.y = Math.max(desired.y, 0.8);
    }

    const lambda = p.inCar ? 14 : 16;
    this.camera.position.x = damp(this.camera.position.x, desired.x, lambda, dt);
    this.camera.position.y = damp(this.camera.position.y, desired.y, lambda, dt);
    this.camera.position.z = damp(this.camera.position.z, desired.z, lambda, dt);

    if (this.shake > 0) {
      const s = this.shake * 0.35;
      this.camera.position.x += rand(-s, s);
      this.camera.position.y += rand(-s, s);
    }

    const lookAt = target.clone().addScaledVector(dir, 6);
    if (this.state === 'wasted' || this.state === 'busted') {
      this.camera.lookAt(target.x, 1.2, target.z);
      this.camYaw += dt * 0.3;
    } else {
      this.camera.lookAt(lookAt);
    }
    this.world.followShadow(target.x, target.z);
  }

  /* ------------------------------------------------------------ game flow */

  toMenu() {
    this.state = 'menu';
    this.hud.hideAllScreens();
    this.hud.hide();
    this.hud.showScreen('menu');
    this.hud.updateContinueButton?.();
    document.getElementById('btn-continue').disabled = !localStorage.getItem(SAVE_KEY);
    this.audio.stopAll();
    this.audio.stopSiren();
    this.input.exitLock();
    if (this.player) {
      this.player.spawn(this.spawnPoint.x, this.spawnPoint.z, -Math.PI / 2);
      this.player.group.visible = false;
    }
    this.hud.setCarName(null);
    this.menuT = 0;
  }

  newGame() {
    this.audio.init();
    this.audio.ui();
    this.state = 'play';
    this.hud.hideAllScreens();
    this.hud.show();
    this.hud.showScreen(null);

    this.time = 0;
    this.player.spawn(this.spawnPoint.x, this.spawnPoint.z, -Math.PI / 2);
    this.player.group.visible = true;
    this.hud.setCarName(null);
    this.player.health = 100;
    this.player.armor = 0;
    this.player.money = 0;
    this.player.armed = false;
    this.stats = { kills: 0, missions: 0, won: false };
    this.missions.reset();
    this.police.clearWanted();
    this.weapons.reset();
    this.camYaw = -Math.PI / 2;
    this.camPitch = 0.22;
    this.world.setTimeOfDay(0.695);
    this._respawnCars();
    this.input.requestLock();
    this.hud.notify('Welcome to Fridah City', '#ffd166');
    this.hud.setObjective('', '');
  }

  _respawnCars() {
    // Clear mission cars and place everything back
    for (const car of [...this.cars]) {
      if (car.missionCar) this.removeCar(car);
    }
    // Showroom cars return to their parking bays between games
    for (const car of this.cars) {
      if (!car.home) continue;
      car.place(car.home.x, car.home.z, car.home.rot);
      car.health = 100;
      car.stolen = false;
      car.driver = null;
      car.bodyMat.color.setRGB(1, 1, 1);
    }
  }

  pause() {
    if (this.state !== 'play') return;
    this.state = 'pause';
    this.settingsFrom = 'pause';
    document.getElementById('pause-info').textContent =
      `Money $${this.player.money.toLocaleString()} · Missions ${this.stats.missions}/${this.missions.list.length}`;
    this.hud.showScreen('pause');
    this.input.exitLock();
    this.audio.stopAll();
  }

  resume() {
    if (this.state !== 'pause') return;
    this.state = 'play';
    this.hud.hideAllScreens();
    this.hud.hideScreen('settings');
    this.input.requestLock();
    this.lastFrame = performance.now();
  }

  wasted() {
    if (this.state !== 'play') return;
    this.state = 'wasted';
    this.player.health = 0;
    this.audio.wasted();
    this.audio.stopAll();
    this.input.exitLock();
    if (this.player.inCar) this.player.exitCar(this);
    if (this.missions.active) this.missions.fail('You were wasted');
    this.hud.showScreen('wasted');
  }

  busted() {
    if (this.state !== 'play') return;
    this.state = 'busted';
    this.audio.wasted();
    this.audio.stopAll();
    this.input.exitLock();
    if (this.player.inCar) this.player.exitCar(this);
    if (this.missions.active) this.missions.fail('You got busted');
    this.hud.showScreen('busted');
  }

  respawn() {
    const fee = Math.min(this.player.money, 100);
    this.player.money -= fee;
    this.player.health = 100;
    this.player.armor = 0;
    this.weapons.reset();
    this.player.armed = false;
    this.police.clearWanted();
    const lm = this.world.landmarks.park;
    this.player.spawn(lm.x + 4, lm.z + 4, 0);
    this.hud.hideAllScreens();
    this.state = 'play';
    this.lastFrame = performance.now();
    this.input.requestLock();
    this.hud.notify('Hospital bill: $' + fee, '#ff8a8a');
  }

  bail() {
    const fee = Math.min(this.player.money, 200);
    this.player.money -= fee;
    this.player.health = 100;
    this.player.armor = 0;
    this.weapons.reset();
    this.player.armed = false;
    this.police.clearWanted();
    const lm = this.world.landmarks.plaza;
    this.player.spawn(lm.x + 4, lm.z + 4, 0);
    this.hud.hideAllScreens();
    this.state = 'play';
    this.lastFrame = performance.now();
    this.input.requestLock();
    this.hud.notify('Bail paid: $' + fee, '#ff8a8a');
  }

  damagePlayer(amount, fx, fz) {
    this.player.damage(amount, fx, fz);
    this.shake = Math.max(this.shake, 0.25);
  }

  /* ------------------------------------------------------------- save/load */

  save() {
    if (!this.player || this.state === 'menu') return;
    const data = {
      v: 1,
      money: this.player.money,
      health: this.player.health,
      armor: this.player.armor,
      x: this.player.pos.x,
      z: this.player.pos.z,
      missionIndex: this.missions.index,
      timeOfDay: this.world.timeOfDay,
      stats: this.stats,
      ammo: this.weapons.ammo,
      savedAt: Date.now(),
    };
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    } catch (e) { /* storage full */ }
  }

  loadGame() {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return this.newGame();
    let d;
    try { d = JSON.parse(raw); } catch (e) { return this.newGame(); }
    this.newGame();
    this.player.money = d.money ?? 0;
    this.player.health = clamp(d.health ?? 100, 25, 100);
    this.player.armor = d.armor ?? 0;
    this.player.pos.set(d.x ?? 0, 0, d.z ?? 0);
    this.player.group.position.set(d.x ?? 0, 0, d.z ?? 0);
    this.missions.index = clamp(d.missionIndex ?? 0, 0, this.missions.list.length);
    if (this.missions.index >= this.missions.list.length) this.missions.finished = true;
    this.world.setTimeOfDay(d.timeOfDay ?? 0.4);
    this.stats = d.stats || this.stats;
    if (d.ammo) {
      this.weapons.ammo = { ...this.weapons.ammo, ...d.ammo };
    }
    this.hud.notify('Save loaded', '#9be15d');
  }
}

function angleDamp(a, b, lambda, dt) {
  return a + wrapAngle(b - a) * (1 - Math.exp(-lambda * dt));
}

const game = new Game();
window.FTA = game;
game.boot().catch((err) => {
  console.error(err);
  const t = document.getElementById('toast-error');
  if (t) {
    t.style.display = 'block';
    t.textContent = 'Startup error: ' + err.message;
  }
});

window.addEventListener('keydown', (e) => {
  if (!window.FTA || !window.FTA.hud) return;
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (game.state === 'play') game.pause();
    else if (game.state === 'pause') game.resume();
  }
  if (e.code === 'KeyM') {
    game.hud.mapBig = !game.hud.mapBig;
  }
});
