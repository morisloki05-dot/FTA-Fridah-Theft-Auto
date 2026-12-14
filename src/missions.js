import * as THREE from 'three';
import { dist, clamp, rand } from './utils.js';

/**
 * Mission chain. Each mission is a list of declarative steps which the engine
 * evaluates every frame.
 */
export function buildMissions(game) {
  const garage = game.world.landmarks.garage;
  const docks = game.world.landmarks.docks;
  const park = game.world.landmarks.park;
  const plaza = game.world.landmarks.plaza;

  return [
    {
      id: 'welcome',
      name: 'Welcome to Fridah',
      brief: 'Grab some wheels and meet me at the lock-up.',
      reward: 500,
      start: { x: game.spawnPoint.x + 6, z: game.spawnPoint.z - 4 },
      steps: [
        { type: 'getcar', text: 'Steal any car' },
        { type: 'goto', pos: garage, radius: 8, text: 'Drive the car to the lock-up', requiresCar: true },
      ],
    },
    {
      id: 'delivery',
      name: 'Express Delivery',
      brief: 'Four drops, one car, no excuses. Clock is ticking.',
      reward: 1200,
      start: garage,
      timeLimit: 110,
      steps: [
        { type: 'getcar', text: 'Get in a car' },
        { type: 'goto', pos: { x: plaza.x + 40, z: plaza.z - 60 }, radius: 9, text: 'Drop 1 of 4', requiresCar: true },
        { type: 'goto', pos: { x: docks.x - 30, z: docks.z - 20 }, radius: 9, text: 'Drop 2 of 4', requiresCar: true },
        { type: 'goto', pos: { x: park.x - 30, z: park.z + 30 }, radius: 9, text: 'Drop 3 of 4', requiresCar: true },
        { type: 'goto', pos: { x: garage.x + 50, z: garage.z - 40 }, radius: 9, text: 'Drop 4 of 4', requiresCar: true },
      ],
    },
    {
      id: 'witness',
      name: 'No Witnesses',
      brief: 'Somebody saw too much. Deal with it, then lose the heat.',
      reward: 1800,
      start: park,
      timeLimit: 200,
      steps: [
        { type: 'goto', pos: { x: park.x + 70, z: park.z - 40 }, radius: 10, text: 'Find the witness' },
        { type: 'kill', spawn: 'witness', text: 'Take out the witness' },
        { type: 'escape', text: 'Lose the cops' },
      ],
      onStart: (g) => g.weapons.give('pistol', 12),
    },
    {
      id: 'heat',
      name: 'Heat',
      brief: 'The cops want you. Make them regret it.',
      reward: 3000,
      start: plaza,
      steps: [
        { type: 'survive', duration: 100, text: 'Survive the police for 100 seconds' },
      ],
      onStart: (g) => {
        g.police.addHeat(3.2);
        g.police.lastCrime = g.time;
      },
    },
    {
      id: 'score',
      name: 'The Big Score',
      brief: 'That green sports car at the docks. Bring it to the lock-up. Quietly.',
      reward: 7500,
      start: docks,
      steps: [
        { type: 'stealcar', text: 'Steal the green sports car', carSpec: { x: docks.x + 18, z: docks.z + 12, rot: 0.6 } },
        { type: 'goto', pos: garage, radius: 8, text: 'Deliver it to the lock-up', requiresCar: true },
      ],
      onStart: (g) => {
        g.police.addHeat(1.6);
        g.police.lastCrime = g.time;
      },
    },
  ];
}

export class Missions {
  constructor(game) {
    this.game = game;
    this.list = buildMissions(game);
    this.index = 0;
    this.active = null;
    this.step = 0;
    this.timer = 0;
    this.stepTimer = 0;
    this.target = null;
    this.carTarget = null;
    this.beam = this._makeBeam();
    this.markerPos = new THREE.Vector3();
    this.hasMarker = false;
    this.passed = false;
    this.finished = false;
    this._t = 0;
  }

  _makeBeam() {
    const g = new THREE.Group();
    // Soft light shaft drawn as a camera-facing billboard.
    const c = document.createElement('canvas');
    c.width = 128; c.height = 256;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(128, 256);
    for (let y = 0; y < 256; y++) {
      const v = 1 - y / 256;              // bright at the bottom
      const fall = Math.pow(v, 1.6);
      for (let x = 0; x < 128; x++) {
        const u = x / 128;
        const edge = Math.sin(u * Math.PI); // soft sides
        const a = Math.pow(edge, 1.8) * fall * 120;
        const i = (y * 128 + x) * 4;
        img.data[i] = 255; img.data[i + 1] = 226; img.data[i + 2] = 150;
        img.data[i + 3] = a;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;

    const mat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, opacity: 0.7, depthWrite: false,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
    });
    const shaft = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 7.5), mat);
    shaft.position.y = 3.7;
    shaft.renderOrder = 2;
    g.add(shaft);
    this.shaft = shaft;
    this.diamondMat = new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.95 });
    const diamond = new THREE.Mesh(new THREE.OctahedronGeometry(0.75, 0), this.diamondMat);
    diamond.position.y = 3.4;
    diamond.renderOrder = 3;
    g.add(diamond);
    this.diamond = diamond;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.7, 2.2, 28),
      new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.2;
    ring.renderOrder = 2;
    g.add(ring);
    g.visible = false;
    this.game.scene.add(g);
    this.beamMat = mat;
    return g;
  }

  get currentMission() {
    return this.active;
  }

  reset() {
    this.index = 0;
    this.active = null;
    this.step = 0;
    this.finished = false;
    this.beam.visible = false;
    this._cleanupTargets();
  }

  _cleanupTargets() {
    if (this.carTarget) {
      this.carTarget.missionCar = false;
      this.carTarget = null;
    }
    if (this.target) {
      const i = this.game.peds.peds.indexOf(this.target);
      if (i >= 0) this.game.peds.peds.splice(i, 1);
      this.target = null;
    }
  }

  available() {
    return !this.active && !this.finished && this.index < this.list.length;
  }

  startMission() {
    if (!this.available()) return;
    const m = this.list[this.index];
    this.active = m;
    this.step = 0;
    this.timer = m.timeLimit || 0;
    this.hasMarker = false;
    this._wasWanted = false;
    this._surviveTimer = 0;
    this._cleanupTargets();
    if (m.onStart) m.onStart(this.game);
    this.game.hud.setObjective(m.name, m.steps[0].text);
    this.game.hud.notify(`Mission: ${m.name}`, '#ffd166');
    this.game.hud.hidePrompt();
    this.game.audio.ui();
    this._enterStep();
  }

  _enterStep() {
    const m = this.active;
    if (!m) return;
    const s = m.steps[this.step];
    if (!s) return;
    if (s.type === 'kill' && s.spawn === 'witness') {
      const prev = m.steps[this.step - 1];
      const base = prev && prev.pos ? prev.pos : { x: 0, z: 0 };
      const near = { x: base.x + rand(-12, 12), z: base.z + rand(-12, 12) };
      const ped = this.game.peds.spawn(near.x, near.z, { hp: 100, color: 0xd9d9d9 });
      if (ped) {
        ped.type = 'witness';
        ped.isTarget = true;
        this.target = ped;
      }
    }
    if (s.type === 'stealcar') {
      const car = this.game.spawnCar('sports', 0x2fa84f, s.carSpec.x, s.carSpec.z, s.carSpec.rot, { mission: true });
      this.carTarget = car;
      car.stolen = true;
    }
  }

  _stepPos(offset = 0) {
    const s = this.active ? this.active.steps[this.step + offset] : null;
    if (!s) return { x: 0, z: 0 };
    if (s.pos) return s.pos;
    if (s.type === 'kill' && this.target) return { x: this.target.x, z: this.target.z };
    if (s.type === 'stealcar' && this.carTarget) return { x: this.carTarget.pos.x, z: this.carTarget.pos.z };
    if (s.type === 'kill' && this.active) {
      // Witness spawn area
      return this.active.steps[this.step - 1]?.pos || { x: 0, z: 0 };
    }
    return { x: this.game.player.pos.x, z: this.game.player.pos.z };
  }

  update(dt) {
    this._t += dt;
    const cam = this.game.camera;
    if (this.diamond) {
      this.diamond.rotation.y += dt * 1.6;
      this.diamond.position.y = 3.4 + Math.sin(this._t * 2) * 0.3;
    }
    if (this.shaft && cam) {
      this.shaft.rotation.y = Math.atan2(
        cam.position.x - this.beam.position.x,
        cam.position.z - this.beam.position.z
      );
    }

    if (!this.active) {
      // Idle marker at the next mission start
      if (this.available()) {
        const m = this.list[this.index];
        this.markerPos.set(m.start.x, 0, m.start.z);
        this.hasMarker = true;
        this.beam.visible = true;
        this.beam.position.copy(this.markerPos);
        const d = dist(this.game.player.pos.x, this.game.player.pos.z, m.start.x, m.start.z);
        if (d < 6 && !this.game.player.inCar) {
          this.game.hud.showPrompt(`[E] Start mission: ${m.name}`);
          if (this.game.input.hit('interact')) this.startMission();
        } else {
          this.game.hud.hidePrompt();
        }
      } else if (this.finished) {
        this.hasMarker = false;
        this.beam.visible = false;
      }
      return;
    }

    const m = this.active;
    const s = m.steps[this.step];
    this.game.hud.hidePrompt();

    // Timer
    if (this.timer > 0) {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.fail('Out of time');
        return;
      }
    }

    // Marker
    const pos = this._stepPos();
    const showMarker = ['goto', 'kill', 'stealcar'].includes(s.type) && (s.type !== 'kill' || this.target);
    this.hasMarker = !!showMarker;
    this.beam.visible = !!showMarker;
    if (showMarker) {
      this.markerPos.set(pos.x, 0, pos.z);
      this.beam.position.copy(this.markerPos);
    }

    let done = false;
    switch (s.type) {
      case 'getcar':
        done = this.game.player.inCar;
        break;
      case 'goto': {
        const p = this.game.player;
        if (s.requiresCar && !p.inCar) break;
        done = dist(p.pos.x, p.pos.z, pos.x, pos.z) < s.radius;
        break;
      }
      case 'kill': {
        if (!this.target) { done = true; break; }
        done = this.target.state === 2;
        break;
      }
      case 'stealcar':
        done = this.game.player.car === this.carTarget;
        break;
      case 'escape':
        if (this.game.police.stars > 0) this._wasWanted = true;
        done = this._wasWanted && this.game.police.stars === 0;
        break;
      case 'survive':
        done = this.timer <= 0 || this._surviveTimer >= s.duration;
        if (!this._surviveTimer) this._surviveTimer = 0;
        this._surviveTimer += dt;
        this.game.hud.setObjective(m.name, `${s.text} (${Math.max(0, Math.ceil(s.duration - this._surviveTimer))}s)`);
        break;
      default:
        done = true;
    }

    // HUD countdown
    if (this.timer > 0 && s.type !== 'survive') {
      this.game.hud.setObjective(m.name, `${s.text}  ·  ${Math.ceil(this.timer)}s`);
    }

    if (done) {
      this.step++;
      this._surviveTimer = 0;
      if (this.step >= m.steps.length) {
        this.complete();
      } else {
        const ns = m.steps[this.step];
        this.game.hud.setObjective(m.name, ns.text);
        this.game.audio.ui();
        this._enterStep();
      }
    }
  }

  complete() {
    const m = this.active;
    if (!m) return;
    this.game.player.money += m.reward;
    this.game.stats.missions++;
    this.game.audio.missionPassed();
    this.game.hud.missionPassed(m.name, m.reward);
    this.game.police.clearWanted();
    this._cleanupTargets();
    this.active = null;
    this.step = 0;
    this.index++;
    this.beam.visible = false;
    this.hasMarker = false;
    if (this.index >= this.list.length) {
      this.finished = true;
      this.game.hud.notify('All missions complete. The city is yours.', '#ffd166');
      this.game.stats.won = true;
    }
    this.game.save();
  }

  fail(reason) {
    if (!this.active) return;
    this.game.hud.notify(`Mission failed: ${reason}`, '#ff6b6b');
    this.game.audio.wasted();
    this.game.police.clearWanted();
    this._cleanupTargets();
    this.active = null;
    this.step = 0;
    this.beam.visible = false;
    this.hasMarker = false;
    this.game.hud.setObjective('', '');
  }
}
