import * as THREE from 'three';
import { clamp, damp, lerp, rand, wrapAngle } from './utils.js';

function box(w, h, d, color) {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.02 })
  );
  m.castShadow = true;
  return m;
}

function capsule(radius, length, color) {
  const m = new THREE.Mesh(
    new THREE.CapsuleGeometry(radius, length, 4, 10),
    new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.01 })
  );
  m.castShadow = true;
  return m;
}

function sphere(radius, color) {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 16, 12),
    new THREE.MeshStandardMaterial({ color, roughness: 0.58, metalness: 0.0 })
  );
  m.castShadow = true;
  return m;
}

export class Player {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.pos = new THREE.Vector3(0, 0, 0);
    this.vel = new THREE.Vector3();
    this.y = 0;
    this.vy = 0;
    this.facing = 0;
    this.health = 100;
    this.maxHealth = 100;
    this.armor = 0;
    this.money = 0;
    this.inCar = false;
    this.car = null;
    this.armed = false;
    this.dead = false;
    this.phase = 0;
    this.punchTimer = 0;
    this.hurtTimer = 0;
    this.stepTimer = 0;
    this.enterCooldown = 0;

    this._buildModel();
  }

  _buildModel() {
    const g = new THREE.Group();
    const skin = 0xc08a63;
    const jacket = 0xc4342f;
    const pants = 0x2b3550;

    this.torso = capsule(0.27, 0.38, jacket);
    this.torso.position.y = 1.16;
    g.add(this.torso);

    this.head = sphere(0.2, skin);
    this.head.position.y = 1.62;
    g.add(this.head);
    const hair = sphere(0.205, 0x241a14);
    hair.scale.set(1.02, 0.58, 1.02);
    hair.position.y = 1.75;
    g.add(hair);

    this.armL = new THREE.Group();
    this.armL.position.set(-0.34, 1.42, 0);
    const armLM = capsule(0.085, 0.4, jacket);
    armLM.position.y = -0.29;
    this.armL.add(armLM);
    g.add(this.armL);

    this.armR = new THREE.Group();
    this.armR.position.set(0.34, 1.42, 0);
    const armRM = capsule(0.085, 0.4, jacket);
    armRM.position.y = -0.29;
    this.armR.add(armRM);
    g.add(this.armR);

    this.legL = new THREE.Group();
    this.legL.position.set(-0.14, 0.86, 0);
    const legLM = capsule(0.105, 0.62, pants);
    legLM.position.y = -0.42;
    this.legL.add(legLM);
    g.add(this.legL);

    this.legR = new THREE.Group();
    this.legR.position.set(0.14, 0.86, 0);
    const legRM = capsule(0.105, 0.62, pants);
    legRM.position.y = -0.42;
    this.legR.add(legRM);
    g.add(this.legR);

    // A simple pistol that appears when armed
    this.gun = new THREE.Group();
    const barrel = box(0.07, 0.1, 0.34, 0x1c1c1e);
    barrel.position.set(0, 0, 0.16);
    this.gun.add(barrel);
    const grip = box(0.08, 0.2, 0.1, 0x111113);
    grip.position.set(0, -0.12, 0.02);
    this.gun.add(grip);
    this.gun.position.set(0.05, -0.5, 0.05);
    this.gun.visible = false;
    this.armR.add(this.gun);

    this.group = g;
    this.group.position.copy(this.pos);
    this.scene.add(g);
  }

  spawn(x, z, rot = 0) {
    this.pos.set(x, 0, z);
    this.vel.set(0, 0, 0);
    this.y = 0;
    this.vy = 0;
    this.facing = rot;
    this.inCar = false;
    this.car = null;
    this.dead = false;
    this.group.position.set(x, 0, z);
    this.group.rotation.y = rot;
    this.group.visible = true;
  }

  update(dt, input, camYaw, game) {
    this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    this.enterCooldown = Math.max(0, this.enterCooldown - dt);

    if (this.inCar) {
      this._updateInCar(dt, input, game);
      return;
    }

    const axes = input.moveAxes();
    const sprint = input.down('sprint') || input.touchSprint;
    const moving = axes.mag > 0.05;

    let tx = 0, tz = 0;
    if (moving) {
      const fwd = { x: Math.sin(camYaw), z: Math.cos(camYaw) };
      const right = { x: fwd.z, z: -fwd.x };
      tx = fwd.x * axes.y + right.x * axes.x;
      tz = fwd.z * axes.y + right.z * axes.x;
      const l = Math.hypot(tx, tz) || 1;
      tx /= l; tz /= l;
    }

    const walkSpeed = axes.mag < 0.55 ? 3.1 : 6.2;
    const speed = (sprint ? 9.6 : walkSpeed) * clamp(axes.mag * 1.4, 0, 1);
    const accel = moving ? 14 : 18;
    this.vel.x = damp(this.vel.x, tx * speed, accel, dt);
    this.vel.z = damp(this.vel.z, tz * speed, accel, dt);

    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    const hit = this.world.resolveCircle(this.pos, 0.45);
    if (hit) {
      this.vel.x *= 0.2;
      this.vel.z *= 0.2;
    }

    // Jump / gravity
    if (input.jumpPressed() && this.y <= 0.001) {
      this.vy = 7.2;
    }
    this.vy -= 22 * dt;
    this.y += this.vy * dt;
    if (this.y < 0) {
      this.y = 0;
      this.vy = 0;
    }

    // Face movement direction (or camera when aiming)
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (hs > 0.4) {
      const target = Math.atan2(this.vel.x, this.vel.z);
      this.facing += wrapAngle(target - this.facing) * Math.min(1, 12 * dt);
    } else if (this.armed) {
      this.facing += wrapAngle(camYaw - this.facing) * Math.min(1, 8 * dt);
    }

    this._animate(dt, hs, sprint);
    this.group.position.set(this.pos.x, this.y, this.pos.z);
    this.group.rotation.y = this.facing;

    // Footsteps
    if (hs > 1 && this.y === 0) {
      this.stepTimer -= dt * (hs / 4);
      if (this.stepTimer <= 0) {
        this.stepTimer = 0.42;
        game.audio.step();
      }
    }
  }

  _updateInCar(dt, input, game) {
    const car = this.car;
    if (!car) return;
    const axes = input.moveAxes();
    const handbrake = input.down('handbrake') ? 1 : 0;
    let throttle = axes.y;
    let steer = -axes.x;
    let brake = 0;
    if (throttle < -0.05 && car.vLong > 1) {
      brake = 1;
      throttle = 0;
    }
    car.update(dt, { throttle, steer, brake, handbrake });

    this.pos.set(car.pos.x, 0, car.pos.z);
    this.facing = car.heading;
    this.group.position.set(car.pos.x, 0.05, car.pos.z);
    this.group.rotation.y = car.heading;
    this.group.visible = false;
  }

  _animate(dt, speed, sprint) {
    this.punchTimer = Math.max(0, this.punchTimer - dt);
    const moving = speed > 0.6;
    if (moving) {
      this.phase += dt * (4 + speed * 1.5);
    } else {
      this.phase = damp(this.phase, Math.round(this.phase / Math.PI) * Math.PI, 8, dt);
    }
    const amp = clamp(speed / 8, 0, 1) * 0.9;
    const s = Math.sin(this.phase);
    const s2 = Math.sin(this.phase + Math.PI);

    if (this.punchTimer > 0) {
      const p = 1 - this.punchTimer / 0.32;
      this.armR.rotation.x = -Math.sin(p * Math.PI) * 1.9;
      this.armL.rotation.x = 0.3;
    } else if (this.armed) {
      this.armR.rotation.x = damp(this.armR.rotation.x, -1.35, 12, dt);
      this.armL.rotation.x = damp(this.armL.rotation.x, -0.5, 12, dt);
      this.armR.rotation.z = damp(this.armR.rotation.z, 0.1, 10, dt);
    } else {
      this.armL.rotation.x = s2 * amp * 0.8;
      this.armR.rotation.x = s * amp * 0.8;
      this.armL.rotation.z = damp(this.armL.rotation.z, 0, 10, dt);
      this.armR.rotation.z = damp(this.armR.rotation.z, 0, 10, dt);
    }
    this.legL.rotation.x = s * amp;
    this.legR.rotation.x = s2 * amp;
    this.gun.visible = this.armed && !this.inCar;
    this.torso.rotation.x = damp(this.torso.rotation.x, moving ? 0.08 : 0, 8, dt);

    // Damage flash
    const hurt = this.hurtTimer > 0 && Math.floor(this.hurtTimer * 20) % 2 === 0;
    this.torso.material.emissive?.setHex(hurt ? 0x660000 : 0x000000);
  }

  punch() {
    this.punchTimer = 0.32;
  }

  nearestCar(cars, maxDist = 3.6) {
    let best = null;
    let bestD = maxDist;
    for (const c of cars) {
      const d = Math.hypot(c.pos.x - this.pos.x, c.pos.z - this.pos.z);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }

  enterCar(car, game) {
    this.inCar = true;
    this.car = car;
    car.driver = 'player';
    this.group.visible = false;
    this.enterCooldown = 0.6;
    game.audio.startEngine();
    if (car.isPolice) {
      game.police.addHeat(2.4);
      game.police.lastCrime = game.time;
    } else if (!car.stolen) {
      car.stolen = true;
      game.police.addHeat(0.9);
      game.police.lastCrime = game.time;
      game.hud.notify('Car stolen', '#ffd166');
    }
    game.hud.setCarName(car.displayName || car.name || car.type);
  }

  exitCar(game) {
    const car = this.car;
    if (!car) return;
    const side = { x: Math.cos(car.heading), z: -Math.sin(car.heading) };
    let px = car.pos.x + side.x * 2.2;
    let pz = car.pos.z + side.z * 2.2;
    if (this.world.isBlocked(px, pz, 0.6)) {
      px = car.pos.x - side.x * 2.2;
      pz = car.pos.z - side.z * 2.2;
    }
    if (this.world.isBlocked(px, pz, 0.6)) {
      px = car.pos.x;
      pz = car.pos.z + 2.6;
    }
    this.pos.set(px, 0, pz);
    this.vel.set(car.vel.x * 0.3, 0, car.vel.z * 0.3);
    this.inCar = false;
    car.driver = null;
    this.car = null;
    this.group.visible = true;
    this.facing = car.heading;
    this.group.position.set(px, 0, pz);
    this.group.rotation.y = this.facing;
    this.enterCooldown = 0.6;
    game.audio.updateEngine(0, 0, false);
    game.hud.setCarName(null);
  }

  damage(amount, fromX, fromZ) {
    if (this.dead) return;
    if (this.armor > 0) {
      const absorbed = Math.min(this.armor, amount * 0.65);
      this.armor -= absorbed;
      amount -= absorbed;
    }
    this.health = Math.max(0, this.health - amount);
    this.hurtTimer = 0.5;
    if (fromX !== undefined) {
      const a = Math.atan2(this.pos.x - fromX, this.pos.z - fromZ);
      this.vel.x += Math.sin(a) * 2.5;
      this.vel.z += Math.cos(a) * 2.5;
    }
  }

  heal(n) {
    this.health = Math.min(this.maxHealth, this.health + n);
  }
}
