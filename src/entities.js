import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, lerp, damp, rand, randInt, pick, chance, wrapAngle, dist, dist2, circleVsBox } from './utils.js';

/* ------------------------------------------------------------------- models */

function coloredBox(w, h, d, x, y, z, color) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

const CAR_SPECS = {
  sedan: { len: 4.4, wid: 1.86, height: 1.45, accel: 11, top: 30, grip: 6.2, mass: 1 },
  sports: { len: 4.2, wid: 1.95, height: 1.15, accel: 16, top: 40, grip: 7.4, mass: 0.9 },
  van: { len: 5.2, wid: 2.0, height: 2.15, accel: 8, top: 24, grip: 5.0, mass: 1.35 },
  taxi: { len: 4.4, wid: 1.86, height: 1.45, accel: 11.5, top: 30, grip: 6.4, mass: 1 },
  police: { len: 4.6, wid: 1.9, height: 1.5, accel: 15, top: 36, grip: 7.0, mass: 1.05 },
};

function carBodyGeometry(type, color) {
  const s = CAR_SPECS[type] || CAR_SPECS.sedan;
  const L = s.len, W = s.wid;
  const parts = [];
  const bodyColor = color;
  const glass = 0x16202b;
  const trim = 0x1b1b1e;

  if (type === 'van') {
    parts.push(coloredBox(W, 1.15, L, 0, 0.86, 0, bodyColor));
    parts.push(coloredBox(W - 0.1, 0.85, L * 0.72, 0, 1.86, -0.12, bodyColor));
    parts.push(coloredBox(W - 0.22, 0.62, 0.1, 0, 1.9, L * 0.24, glass));
    parts.push(coloredBox(0.1, 0.55, L * 0.34, W / 2 - 0.04, 1.86, -0.3, glass));
    parts.push(coloredBox(0.1, 0.55, L * 0.34, -W / 2 + 0.04, 1.86, -0.3, glass));
    parts.push(coloredBox(W - 0.12, 0.45, 0.1, 0, 1.86, -L / 2 + 0.07, glass));
  } else {
    const sports = type === 'sports';
    const bodyH = sports ? 0.5 : 0.58;
    const bodyY = sports ? 0.63 : 0.72;
    const bodyTop = bodyY + bodyH / 2;
    const cabinH = sports ? 0.52 : 0.64;
    const cabinLen = L * (sports ? 0.4 : 0.46);
    const cabinZ = sports ? -0.25 : -0.2;
    const cabinY = bodyTop + cabinH / 2 - 0.02;
    const cw = W - 0.2;

    parts.push(coloredBox(W, bodyH, L, 0, bodyY, 0, bodyColor));
    parts.push(coloredBox(cw, cabinH, cabinLen, 0, cabinY, cabinZ, bodyColor));
    // Glass on all four sides, inset a touch
    parts.push(coloredBox(cw - 0.14, cabinH - 0.16, 0.06, 0, cabinY + 0.02, cabinZ + cabinLen / 2 - 0.01, glass));
    parts.push(coloredBox(cw - 0.14, cabinH - 0.16, 0.06, 0, cabinY + 0.02, cabinZ - cabinLen / 2 + 0.01, glass));
    parts.push(coloredBox(0.06, cabinH - 0.18, cabinLen * 0.82, cw / 2 - 0.01, cabinY + 0.02, cabinZ, glass));
    parts.push(coloredBox(0.06, cabinH - 0.18, cabinLen * 0.82, -cw / 2 + 0.01, cabinY + 0.02, cabinZ, glass));
    // Roof
    parts.push(coloredBox(cw - 0.06, 0.06, cabinLen - 0.06, 0, cabinY + cabinH / 2, cabinZ, bodyColor));
    // Bonnet / boot details
    parts.push(coloredBox(W - 0.24, 0.1, L * 0.2, 0, bodyTop + 0.02, L * 0.36, bodyColor));
  }

  // Bumpers
  parts.push(coloredBox(W + 0.04, 0.22, 0.18, 0, 0.52, L / 2 - 0.02, trim));
  parts.push(coloredBox(W + 0.04, 0.22, 0.18, 0, 0.52, -L / 2 + 0.02, trim));
  // Headlights / tail lights
  parts.push(coloredBox(0.42, 0.16, 0.08, W / 2 - 0.34, 0.78, L / 2, 0xfff2cc));
  parts.push(coloredBox(0.42, 0.16, 0.08, -W / 2 + 0.34, 0.78, L / 2, 0xfff2cc));
  parts.push(coloredBox(0.4, 0.14, 0.08, W / 2 - 0.32, 0.78, -L / 2, 0xff2a2a));
  parts.push(coloredBox(0.4, 0.14, 0.08, -W / 2 + 0.32, 0.78, -L / 2, 0xff2a2a));
  // Wing mirrors
  parts.push(coloredBox(0.18, 0.1, 0.12, W / 2 + 0.04, 1.12, L * 0.08, trim));
  parts.push(coloredBox(0.18, 0.1, 0.12, -W / 2 - 0.04, 1.12, L * 0.08, trim));

  if (type === 'taxi') {
    parts.push(coloredBox(0.7, 0.28, 0.32, 0, 1.62, -0.1, 0x222222));
    parts.push(coloredBox(0.66, 0.2, 0.06, 0, 1.62, 0.08, 0xffe066));
  }
  if (type === 'police') {
    parts.push(coloredBox(1.3, 0.16, 0.36, 0, 1.6, -0.1, 0x111111));
    parts.push(coloredBox(W * 0.45, 0.3, L * 0.55, 0, 1.0, -0.1, 0xffffff));
  }
  return mergeGeometries(parts);
}

function wheelGeometry() {
  const g = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 10);
  g.rotateZ(Math.PI / 2);
  return g;
}

let WHEEL_GEO = null;
let WHEEL_MAT = null;
let PED_GEO = null;

function pedGeometry() {
  if (PED_GEO) return PED_GEO;
  const parts = [
    coloredBox(0.17, 0.82, 0.19, -0.13, 0.41, 0, 0x2b3048),
    coloredBox(0.17, 0.82, 0.19, 0.13, 0.41, 0, 0x2b3048),
    coloredBox(0.46, 0.62, 0.28, 0, 1.12, 0, 0xffffff),
    coloredBox(0.14, 0.58, 0.16, -0.3, 1.12, 0, 0xffffff),
    coloredBox(0.14, 0.58, 0.16, 0.3, 1.12, 0, 0xffffff),
    coloredBox(0.25, 0.27, 0.25, 0, 1.58, 0, 0xc99a76),
  ];
  PED_GEO = mergeGeometries(parts);
  return PED_GEO;
}

export const CAR_COLORS = [
  0xb02a2a, 0x1e3f8a, 0xdedede, 0x222222, 0x2f6b3a, 0x8a6a1e,
  0x6a2f6b, 0x2e7f8a, 0xc9a24a, 0x7a7a7a, 0x3d3d8a, 0xd06a2a,
];

/* ---------------------------------------------------------------------- car */

export class Car {
  constructor(scene, world, type = 'sedan', color = 0xb02a2a, x = 0, z = 0, rot = 0) {
    this.world = world;
    this.type = type;
    this.spec = CAR_SPECS[type] || CAR_SPECS.sedan;
    this.color = color;
    this.pos = new THREE.Vector3(x, 0, z);
    this.heading = rot;
    this.vel = new THREE.Vector3();
    this.vLong = 0;
    this.vLat = 0;
    this.health = 100;
    this.driver = null;      // 'player' | 'ai' | null
    this.ai = null;          // ai state object
    this.wheelsAngle = 0;
    this.wheelSpin = 0;
    this.isPolice = type === 'police';
    this.stolen = false;
    this.sirenPhase = 0;

    if (!WHEEL_GEO) WHEEL_GEO = wheelGeometry();
    if (!WHEEL_MAT) WHEEL_MAT = new THREE.MeshLambertMaterial({ color: 0x151515 });

    this.group = new THREE.Group();
    const bodyGeo = carBodyGeometry(type, color);
    this.bodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.body = new THREE.Mesh(bodyGeo, this.bodyMat);
    this.body.castShadow = true;
    this.body.receiveShadow = true;
    this.group.add(this.body);

    const axle = this.spec.len * 0.32;
    const wg = WHEEL_GEO;
    this.frontWheels = new THREE.Group();
    this.rearWheels = new THREE.Group();
    for (const sx of [-1, 1]) {
      const wf = new THREE.Mesh(wg, WHEEL_MAT);
      wf.position.set(sx * (this.spec.wid / 2 + 0.02), 0.37, axle);
      wf.castShadow = true;
      this.frontWheels.add(wf);
      const wr = new THREE.Mesh(wg, WHEEL_MAT);
      wr.position.set(sx * (this.spec.wid / 2 + 0.02), 0.37, -axle);
      wr.castShadow = true;
      this.rearWheels.add(wr);
    }
    this.group.add(this.frontWheels, this.rearWheels);

    if (this.isPolice) {
      this.lightBarMat = new THREE.MeshLambertMaterial({ color: 0xff0000, emissive: 0xff0000, emissiveIntensity: 2 });
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.14, 0.3), this.lightBarMat);
      bar.position.set(0, 1.7, -0.1);
      this.group.add(bar);
    }

    this.group.position.copy(this.pos);
    this.group.rotation.y = this.heading;
    scene.add(this.group);
    this.scene = scene;
  }

  get speed() {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  get forward() {
    return { x: Math.sin(this.heading), z: Math.cos(this.heading) };
  }

  /** Update physics. input = {throttle, steer, brake, handbrake} */
  update(dt, input) {
    const s = this.spec;
    const throttle = input ? input.throttle : 0;
    const steer = input ? input.steer : 0;
    const brake = input ? input.brake : 0;
    const handbrake = input ? input.handbrake : 0;

    const f = this.forward;
    const r = { x: f.z, z: -f.x };
    this.vLong = this.vel.x * f.x + this.vel.z * f.z;
    this.vLat = this.vel.x * r.x + this.vel.z * r.z;

    // Engine / brakes
    if (throttle > 0) {
      if (this.vLong < -0.5) this.vLong += 22 * dt; // braking from reverse
      else this.vLong += throttle * s.accel * (1 - clamp(Math.abs(this.vLong) / s.top, 0, 0.92)) * dt;
    } else if (throttle < 0) {
      if (this.vLong > 0.5) this.vLong -= 22 * dt;
      else this.vLong += throttle * s.accel * 0.6 * dt;
    }
    if (brake) this.vLong -= Math.sign(this.vLong) * Math.min(Math.abs(this.vLong), 18 * dt);

    // Drag
    this.vLong *= Math.exp(-(0.14 + (handbrake ? 1.5 : 0)) * dt);
    if (Math.abs(this.vLong) < 0.15 && !throttle) this.vLong = 0;

    // Lateral grip: low grip => drift
    const grip = handbrake ? 1.2 : s.grip;
    this.vLat *= Math.exp(-grip * dt);

    // Steering
    const speedRatio = clamp(Math.abs(this.vLong) / s.top, 0, 1);
    const steerRate = 2.5 * (1 - speedRatio * 0.55);
    this.heading += steer * steerRate * Math.sign(this.vLong || 1) * clamp(Math.abs(this.vLong) / 7, 0, 1) * dt;
    this.heading = wrapAngle(this.heading);

    // Recompose velocity
    const nf = this.forward;
    const nr = { x: nf.z, z: -nf.x };
    this.vel.x = nf.x * this.vLong + nr.x * this.vLat;
    this.vel.z = nf.z * this.vLong + nr.z * this.vLat;

    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    // Collision with static world (3 sample circles along the body)
    let impact = 0;
    for (const off of [s.len * 0.32, 0, -s.len * 0.32]) {
      const cx = this.pos.x + nf.x * off;
      const cz = this.pos.z + nf.z * off;
      const tmp = { x: cx, z: cz };
      const hit = this.world.resolveCircle(tmp, 1.05);
      if (hit) {
        this.pos.x += tmp.x - cx;
        this.pos.z += tmp.z - cz;
        const vn = this.vel.x * hit.nx + this.vel.z * hit.nz;
        if (vn < 0) {
          impact = Math.max(impact, -vn);
          this.vel.x -= hit.nx * vn * 1.25;
          this.vel.z -= hit.nz * vn * 1.25;
          this.vLong *= 0.55;
        }
      }
    }
    if (impact > 5) {
      this.applyDamage((impact - 5) * 1.6);
      if (this.onImpact) this.onImpact(impact);
    }

    // Visuals
    this.group.position.set(this.pos.x, 0, this.pos.z);
    this.group.rotation.y = this.heading;
    this.wheelsAngle = damp(this.wheelsAngle, steer * 0.42, 10, dt);
    this.frontWheels.rotation.y = this.wheelsAngle;
    this.wheelSpin += this.vLong * dt * 2.4;
    this.frontWheels.rotation.x = this.wheelSpin;
    this.rearWheels.rotation.x = this.wheelSpin;

    // Damage tint
    if (this.health < 60) {
      const d = 1 - clamp(this.health / 100, 0, 1);
      this.bodyMat.color.setRGB(1 - d * 0.5, 1 - d * 0.55, 1 - d * 0.55);
    }

    if (this.isPolice && this.lightBarMat) {
      this.sirenPhase += dt * 6;
      const on = Math.sin(this.sirenPhase) > 0;
      this.lightBarMat.color.setHex(on ? 0xff2222 : 0x2244ff);
      this.lightBarMat.emissive.setHex(on ? 0xff2222 : 0x2244ff);
    }
  }

  applyDamage(d) {
    this.health = Math.max(0, this.health - d);
    if (this.health <= 0 && this.onDestroyed) this.onDestroyed(this);
  }

  place(x, z, rot) {
    this.pos.set(x, 0, z);
    this.heading = rot;
    this.vel.set(0, 0, 0);
    this.vLong = this.vLat = 0;
    this.group.position.set(x, 0, z);
    this.group.rotation.y = rot;
  }

  dispose() {
    this.scene.remove(this.group);
    this.body.geometry.dispose();
    this.bodyMat.dispose();
  }
}

/* ---------------------------------------------------------------- pedestrians */

const PED_STATES = { WALK: 0, FLEE: 1, DEAD: 2 };

export class PedManager {
  constructor(scene, world, max = 80) {
    this.scene = scene;
    this.world = world;
    this.max = max;
    this.peds = [];
    this.mesh = new THREE.InstancedMesh(
      pedGeometry(),
      new THREE.MeshLambertMaterial({ vertexColors: true }),
      max
    );
    this.mesh.castShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3(1, 1, 1);
    this._e = new THREE.Euler();
    this.shirtColors = [0xd94f4f, 0x4f7fd9, 0xe8e2d0, 0x3aa66b, 0xd9b24f, 0x8a4fd9, 0x2f2f38, 0xe07a3a, 0x5fc4d9];
  }

  spawn(x, z, opts = {}) {
    if (this.peds.length >= this.max) return null;
    const ped = {
      id: this.peds.length + Math.random(),
      x, z,
      dir: rand(0, Math.PI * 2),
      speed: rand(1.1, 1.9),
      state: PED_STATES.WALK,
      hp: opts.hp ?? 60,
      type: opts.type || 'civ',
      color: new THREE.Color(opts.color || pick(this.shirtColors)),
      timer: rand(2, 8),
      phase: rand(0, 10),
      vy: 0, y: 0,
      deadTimer: 0,
      fleeing: 0,
      target: null,
    };
    this.peds.push(ped);
    this.mesh.count = this.peds.length;
    this.mesh.setColorAt(this.peds.length - 1, ped.color);
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    return ped;
  }

  /** Make nearby pedestrians panic. */
  scare(x, z, radius = 22) {
    const r2 = radius * radius;
    for (const p of this.peds) {
      if (p.state === PED_STATES.DEAD) continue;
      if (dist2(p.x, p.z, x, z) < r2) {
        p.state = PED_STATES.FLEE;
        p.fleeing = rand(3, 6);
        p.dir = Math.atan2(p.x - x, p.z - z);
      }
    }
  }

  hit(ped, dmg, fromX, fromZ, power = 1) {
    if (ped.state === PED_STATES.DEAD) return false;
    ped.hp -= dmg;
    if (ped.hp <= 0) {
      ped.state = PED_STATES.DEAD;
      ped.deadTimer = 0;
      ped.vy = 2.2 * power;
      ped.y = 0.05;
      const a = Math.atan2(ped.x - fromX, ped.z - fromZ);
      ped.knock = { x: Math.sin(a) * 3 * power, z: Math.cos(a) * 3 * power };
      return true;
    }
    ped.state = PED_STATES.FLEE;
    ped.fleeing = 6;
    ped.dir = Math.atan2(ped.x - fromX, ped.z - fromZ);
    return false;
  }

  update(dt, player, time) {
    const px = player.pos.x, pz = player.pos.z;
    for (let i = 0; i < this.peds.length; i++) {
      const p = this.peds[i];
      if (p.state === PED_STATES.DEAD) {
        p.deadTimer += dt;
        if (p.y > 0 || p.vy !== 0) {
          p.vy -= 14 * dt;
          p.y += p.vy * dt;
          if (p.y < 0) { p.y = 0; p.vy = 0; }
        }
        if (p.knock) {
          p.x += p.knock.x * dt;
          p.z += p.knock.z * dt;
          p.knock.x *= Math.exp(-6 * dt);
          p.knock.z *= Math.exp(-6 * dt);
          this.world.resolveCircle(p, 0.4);
        }
        this._writeMatrix(i, p, 0, true);
        continue;
      }

      p.phase += dt;
      if (p.state === PED_STATES.FLEE) {
        p.fleeing -= dt;
        p.speed = 4.2;
        if (p.fleeing <= 0) {
          p.state = PED_STATES.WALK;
          p.speed = rand(1.1, 1.9);
        }
      } else {
        p.timer -= dt;
        if (p.timer <= 0) {
          p.timer = rand(3, 9);
          p.dir += rand(-1.2, 1.2);
        }
        // Wander back onto the pavement
        if (this.world.isBlocked(p.x + Math.sin(p.dir) * 1.2, p.z + Math.cos(p.dir) * 1.2, 0.35)) {
          p.dir += Math.PI * rand(0.5, 1.5);
        }
      }

      // React to the player
      const d = dist(p.x, p.z, px, pz);
      if (d < 9 && (player.armed || player.inCar)) {
        if (p.state !== PED_STATES.FLEE && chance(0.02)) {
          p.state = PED_STATES.FLEE;
          p.fleeing = rand(2, 4);
          p.dir = Math.atan2(p.x - px, p.z - pz);
        }
      }

      const nx = p.x + Math.sin(p.dir) * p.speed * dt;
      const nz = p.z + Math.cos(p.dir) * p.speed * dt;
      const tmp = { x: nx, z: nz };
      const hit = this.world.resolveCircle(tmp, 0.38);
      p.x = tmp.x;
      p.z = tmp.z;
      if (hit) p.dir += Math.PI * rand(0.6, 1.4);

      // Keep them on land
      p.x = clamp(p.x, -400, 400);
      p.z = clamp(p.z, -400, 400);

      const bob = Math.abs(Math.sin(p.phase * (p.speed * 3.2))) * 0.06;
      this._writeMatrix(i, p, bob, false);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  _writeMatrix(i, p, bob, dead) {
    this._p.set(p.x, (p.y || 0) + bob, p.z);
    if (dead) {
      this._e.set(-Math.PI / 2, p.dir, 0);
    } else {
      this._e.set(0, p.dir + Math.PI, 0);
    }
    this._q.setFromEuler(this._e);
    this._m.compose(this._p, this._q, this._s);
    this.mesh.setMatrixAt(i, this._m);
  }

  clear() {
    this.peds.length = 0;
    this.mesh.count = 0;
  }
}

/* -------------------------------------------------------------------- police */

export class Police {
  constructor(game) {
    this.game = game;
    this.stars = 0;
    this.heat = 0;
    this.cooldown = 0;
    this.cars = [];
    this.footCops = [];
    this.spawnTimer = 0;
    this.shotTimer = 0;
    this.bustedTimer = 0;
    this.lastCrime = 0;
  }

  addHeat(amount) {
    if (this.game.state !== 'play') return;
    this.heat = clamp(this.heat + amount, 0, 5.9);
    this.cooldown = 0;
    const newStars = Math.min(5, Math.ceil(this.heat - 0.05));
    if (newStars > this.stars) {
      this.stars = newStars;
      this.game.hud.notify(`Wanted level ${this.stars}`, '#ff5a5a');
      this.game.audio.updateSiren(this.stars, true);
    }
  }

  clearWanted() {
    this.heat = 0;
    this.stars = 0;
    this.cooldown = 0;
    this.bustedTimer = 0;
    this.despawnAll();
    this.game.audio.stopSiren();
  }

  despawnAll() {
    for (const c of this.cars) {
      this.game.removeCar(c);
    }
    this.cars.length = 0;
    for (const p of this.footCops) {
      const idx = this.game.peds.peds.indexOf(p);
      if (idx >= 0) this.game.peds.peds.splice(idx, 1);
    }
    this.footCops.length = 0;
  }

  update(dt, player) {
    if (this.game.state !== 'play') return;
    if (this.stars === 0) {
      this.heat = Math.max(0, this.heat - dt * 0.4);
      return;
    }

    const px = player.pos.x, pz = player.pos.z;

    // Cooling off when out of sight
    const anyNear = this.cars.some((c) => dist(c.pos.x, c.pos.z, px, pz) < 90);
    const footNear = this.footCops.some((p) => dist(p.x, p.z, px, pz) < 40);
    const seen = anyNear || footNear;
    if (!seen && this.game.time - this.lastCrime > 6) {
      this.heat = Math.max(0, this.heat - dt * 0.22);
      if (this.heat <= 0.02) {
        this.stars = 0;
        this.despawnAll();
        this.game.audio.stopSiren();
        this.game.hud.notify('You lost the cops', '#7fe08a');
        return;
      }
    }
    const targetStars = Math.min(5, Math.ceil(this.heat - 0.05));
    if (targetStars !== this.stars) this.stars = targetStars;

    // Spawn police cars
    const wantCars = this.stars === 0 ? 0 : Math.min(6, this.stars);
    this.spawnTimer -= dt;
    if (this.cars.length < wantCars && this.spawnTimer <= 0) {
      this.spawnTimer = 1.8 - this.stars * 0.15;
      const p = this.world().randomRoadPoint(70, px, pz);
      const car = this.game.spawnCar('police', 0x1a2b4a, p.x, p.z, rand(0, Math.PI * 2), { ai: 'cop' });
      car.driver = 'ai';
      this.cars.push(car);
      this.game.audio.startSiren();
    }

    // Spawn foot cops at 3+ stars
    const wantFoot = this.stars >= 3 ? (this.stars - 2) * 2 : 0;
    if (this.footCops.length < wantFoot) {
      const p = this.world().randomPedSpot(18, px, pz);
      const cop = this.game.peds.spawn(p.x, p.z, { type: 'cop', color: 0x2b4a8a, hp: 100 });
      if (cop) {
        cop.type = 'cop';
        this.footCops.push(cop);
      }
    }

    // AI driving
    for (const car of this.cars) {
      const d = dist(car.pos.x, car.pos.z, px, pz);
      if (d > 160) {
        const p = this.world().randomRoadPoint(70, px, pz);
        car.place(p.x, p.z, rand(0, Math.PI * 2));
        continue;
      }
      this._driveTo(car, px, pz, dt, d);
      if (d < 7 && player.inCar) this._ram(car, player);
    }

    // Foot cops shoot
    this.shotTimer -= dt;
    for (const cop of this.footCops) {
      if (cop.state === PED_STATES.DEAD) continue;
      const d = dist(cop.x, cop.z, px, pz);
      if (d > 45) {
        // Teleport lagging cops closer
        if (d > 70) {
          const p = this.world().randomPedSpot(20, px, pz);
          cop.x = p.x; cop.z = p.z;
        }
        continue;
      }
      cop.dir = Math.atan2(px - cop.x, pz - cop.z);
      cop.state = PED_STATES.WALK;
      cop.speed = d > 14 ? 2.6 : 0;
      if (this.shotTimer <= 0 && d < 30 && this.game.world.isBlocked === this.game.world.isBlocked) {
        const los = !this.game.world.isBlocked((cop.x + px) / 2, (cop.z + pz) / 2, 0.5);
        if (los) {
          this.shotTimer = clamp(1.6 - this.stars * 0.15, 0.6, 1.6);
          this.game.damagePlayer(rand(3, 7) + this.stars, cop.x, cop.z);
          this.game.audio.gunshot('pistol');
        }
      }
    }

    // Busted check: standing still near cops
    if (!player.inCar && this.footCops.some((c) => c.state !== PED_STATES.DEAD && dist(c.x, c.z, px, pz) < 5)) {
      this.bustedTimer += dt;
      if (this.bustedTimer > 3.5) {
        this.bustedTimer = 0;
        this.game.busted();
      }
    } else {
      this.bustedTimer = Math.max(0, this.bustedTimer - dt);
    }
  }

  world() {
    return this.game.world;
  }

  _driveTo(car, tx, tz, dt, d) {
    const desired = Math.atan2(tx - car.pos.x, tz - car.pos.z);
    let diff = wrapAngle(desired - car.heading);
    // Simple obstacle avoidance: probe ahead
    const probe = 9 + car.speed * 0.4;
    const fx = car.pos.x + Math.sin(car.heading) * probe;
    const fz = car.pos.z + Math.cos(car.heading) * probe;
    if (this.game.world.isBlocked(fx, fz, 1.4)) {
      const leftFree = !this.game.world.isBlocked(
        car.pos.x + Math.sin(car.heading + 1.1) * probe,
        car.pos.z + Math.cos(car.heading + 1.1) * probe, 1.4);
      diff += leftFree ? 1.3 : -1.3;
    }
    const steer = clamp(diff * 1.8, -1, 1);
    const targetSpeed = d < 14 ? 12 : 26;
    const throttle = car.speed < targetSpeed ? 1 : -0.2;
    car.update(dt, { throttle, steer, brake: 0, handbrake: 0 });
  }

  _ram(car, player) {
    const pc = player.car;
    if (!pc) return;
    const dx = pc.pos.x - car.pos.x, dz = pc.pos.z - car.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    car.vel.x += (dx / d) * 6;
    car.vel.z += (dz / d) * 6;
    car.applyDamage(8);
  }
}
