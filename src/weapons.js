import * as THREE from 'three';
import { clamp, rand, dist } from './utils.js';

export const WEAPONS = {
  fists: { name: 'Fists', melee: true, damage: 24, range: 2.4, rate: 0.42, ammo: Infinity },
  pistol: { name: 'Pistol', damage: 38, range: 75, rate: 0.3, mag: 12, spread: 0.008, auto: false },
  smg: { name: 'SMG', damage: 17, range: 55, rate: 0.085, mag: 30, spread: 0.03, auto: true },
};

export class Weapons {
  constructor(game) {
    this.game = game;
    this.current = 'fists';
    this.ammo = { pistol: 0, smg: 0 };
    this.cooldown = 0;
    this.reload = 0;
    this.pickups = [];
    this.tracers = [];
    this.effects = [];
    this.mag = { pistol: 0, smg: 0 };
    this._initTracers();
  }

  _initTracers() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.LineBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0 });
      const line = new THREE.Line(geo.clone(), mat);
      line.frustumCulled = false;
      this.game.scene.add(line);
      this.tracers.push({ line, life: 0 });
    }
    this.tracerIdx = 0;
  }

  reset() {
    this.current = 'fists';
    this.ammo = { pistol: 0, smg: 0 };
    this.mag = { pistol: 0, smg: 0 };
    for (const p of this.pickups) this.game.scene.remove(p.group);
    this.pickups.length = 0;
  }

  equip(name) {
    if (name === 'pistol' && this.ammo.pistol <= 0 && this.mag.pistol <= 0) {
      this.game.hud.notify('No pistol ammo', '#ff8a8a');
      return false;
    }
    if (name === 'smg' && this.ammo.smg <= 0 && this.mag.smg <= 0) {
      this.game.hud.notify('No SMG ammo', '#ff8a8a');
      return false;
    }
    this.current = name;
    this.game.player.armed = name !== 'fists';
    this.game.hud.setWeapon(WEAPONS[name].name, this._ammoText());
    this.game.audio.ui();
    return true;
  }

  cycle(dir) {
    const list = ['fists'];
    if (this.ammo.pistol > 0 || this.mag.pistol > 0) list.push('pistol');
    if (this.ammo.smg > 0 || this.mag.smg > 0) list.push('smg');
    let i = list.indexOf(this.current);
    i = (i + dir + list.length) % list.length;
    this.equip(list[i]);
  }

  _ammoText() {
    if (this.current === 'fists') return '';
    return `${this.mag[this.current]}`;
  }

  update(dt, input, camDir, camOrigin) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.reload > 0) {
      this.reload -= dt;
      if (this.reload <= 0) this._finishReload();
    }
    for (const t of this.tracers) {
      if (t.life > 0) {
        t.life -= dt;
        t.line.material.opacity = Math.max(0, t.life * 14);
      }
    }
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.life -= dt;
      e.mesh.scale.setScalar(1 + (1 - e.life / e.maxLife) * 0.8);
      e.mesh.material.opacity = Math.max(0, e.life / e.maxLife);
      if (e.life <= 0) {
        this.game.scene.remove(e.mesh);
        this.effects.splice(i, 1);
      }
    }
    this._updatePickups(dt);

    if (input.hit('weapon1')) this.equip('fists');
    if (input.hit('weapon2')) this.equip('pistol');
    if (input.hit('weapon3')) this.equip('smg');
    if (input.hit('weaponPrev')) this.cycle(1);
    if (input.hit('reload')) this.startReload();

    const w = WEAPONS[this.current];
    if (w.melee) {
      if (input.consumeClick() && this.cooldown <= 0) this.melee();
      return;
    }
    if (this.reload > 0) return;
    const want = w.auto ? input.firing() : input.consumeClick();
    if (want && this.cooldown <= 0) {
      if (this.mag[this.current] > 0) this.fire(camDir, camOrigin);
      else if (this.ammo[this.current] > 0) this.startReload();
      else this.game.audio.ui();
    }
  }

  startReload() {
    if (this.current === 'fists' || this.reload > 0) return;
    const w = WEAPONS[this.current];
    if (this.mag[this.current] >= w.mag) return;
    if (this.ammo[this.current] <= 0) return;
    this.reload = this.current === 'smg' ? 1.7 : 1.1;
    this.game.hud.setWeapon(w.name, '...');
  }

  _finishReload() {
    const w = WEAPONS[this.current];
    const need = w.mag - this.mag[this.current];
    const take = Math.min(need, this.ammo[this.current]);
    this.mag[this.current] += take;
    this.ammo[this.current] -= take;
    this.game.hud.setWeapon(w.name, this._ammoText());
  }

  give(name, amount) {
    if (name === 'pistol' || name === 'smg') {
      this.ammo[name] += amount;
      if (this.mag[name] === 0) {
        const take = Math.min(WEAPONS[name].mag, this.ammo[name]);
        this.mag[name] = take;
        this.ammo[name] -= take;
      }
      this.equip(name);
      this.game.hud.setWeapon(WEAPONS[name].name, this._ammoText());
    }
  }

  melee() {
    const p = this.game.player;
    p.punch();
    this.cooldown = 0.42;
    this.game.audio.punch();
    const fwd = { x: Math.sin(p.facing), z: Math.cos(p.facing) };
    const hitX = p.pos.x + fwd.x * 1.4;
    const hitZ = p.pos.z + fwd.z * 1.4;
    let hitSomething = false;
    for (const ped of this.game.peds.peds) {
      if (ped.state === 2) continue;
      if (dist(ped.x, ped.z, hitX, hitZ) < 1.3) {
        this._damagePed(ped, 30, p.pos.x, p.pos.z);
        hitSomething = true;
        break;
      }
    }
    if (!hitSomething) {
      for (const car of this.game.cars) {
        if (dist(car.pos.x, car.pos.z, hitX, hitZ) < 2.2) {
          car.applyDamage(6);
          this.game.audio.crash(0.4);
          break;
        }
      }
    }
    this.game.police.addHeat(0.35);
  }

  fire(camDir, camOrigin) {
    const w = WEAPONS[this.current];
    this.mag[this.current]--;
    this.cooldown = w.rate;
    this.game.audio.gunshot(this.current);
    this.game.police.addHeat(this.current === 'smg' ? 0.45 : 0.35);
    this.game.police.lastCrime = this.game.time;

    const spread = w.spread;
    const dir = new THREE.Vector3(
      camDir.x + rand(-spread, spread),
      camDir.y + rand(-spread, spread),
      camDir.z + rand(-spread, spread)
    ).normalize();

    const start = new THREE.Vector3(camOrigin.x, camOrigin.y, camOrigin.z);
    const result = this.castRay(start, dir, w.range);

    const muzzle = new THREE.Vector3(
      this.game.player.pos.x + Math.sin(this.game.player.facing) * 0.55,
      1.25,
      this.game.player.pos.z + Math.cos(this.game.player.facing) * 0.55
    );
    this._tracer(muzzle, result.point);

    if (result.type === 'ped') {
      const ped = result.obj;
      const headshot = result.point.y > 1.45;
      this._damagePed(ped, headshot ? w.damage * 2.2 : w.damage, start.x, start.z);
      this._spark(result.point, 0xff4444);
    } else if (result.type === 'car') {
      result.obj.applyDamage(w.damage * 0.5);
      this._spark(result.point, 0xffcc66);
      if (result.obj.driver === 'ai' && this.game.player.car !== result.obj) {
        // Driver panics / cops get angry
        this.game.police.addHeat(0.5);
      }
    } else if (result.type === 'world') {
      this._spark(result.point, 0xdddddd);
    }

    this.game.peds.scare(this.game.player.pos.x, this.game.player.pos.z, 16);
    this.game.hud.setWeapon(w.name, this._ammoText());
  }

  _damagePed(ped, dmg, fx, fz) {
    const killed = this.game.peds.hit(ped, dmg, fx, fz, 1);
    if (ped.type === 'cop') {
      this.game.police.addHeat(killed ? 2.2 : 1.2);
      this.game.police.lastCrime = this.game.time;
    } else {
      this.game.police.addHeat(killed ? 1.6 : 0.7);
      this.game.police.lastCrime = this.game.time;
      if (killed) {
        this.game.stats.kills++;
        this.game.hud.notify('+$' + (50 + Math.floor(rand(0, 50))), '#9be15d');
        this.game.player.money += 50;
      }
    }
    if (killed) this.game.peds.scare(ped.x, ped.z, 14);
  }

  castRay(origin, dir, range) {
    // Find first static obstruction
    let wallDist = range;
    let wallPoint = null;
    const step = 0.7;
    for (let t = 0; t < range; t += step) {
      const x = origin.x + dir.x * t;
      const z = origin.z + dir.z * t;
      if (this.game.world.isBlocked(x, z, 0.15)) {
        wallDist = t;
        wallPoint = new THREE.Vector3(x, origin.y + dir.y * t, z);
        break;
      }
    }

    let best = { type: 'none', dist: wallDist, point: wallPoint || origin.clone().addScaledVector(dir, range) };

    // Pedestrians
    for (const ped of this.game.peds.peds) {
      if (ped.state === 2) continue;
      const cx = ped.x - origin.x, cz = ped.z - origin.z;
      const t = cx * dir.x + cz * dir.z;
      if (t < 0 || t > best.dist) continue;
      const px = origin.x + dir.x * t, pz = origin.z + dir.z * t;
      const perp = Math.hypot(px - ped.x, pz - ped.z);
      const py = origin.y + dir.y * t;
      if (perp < 0.62 && py > 0 && py < 1.85) {
        best = { type: 'ped', obj: ped, dist: t, point: new THREE.Vector3(px, py, pz) };
      }
    }

    // Cars
    for (const car of this.game.cars) {
      if (car === this.game.player.car) continue;
      const cx = car.pos.x - origin.x, cz = car.pos.z - origin.z;
      const t = cx * dir.x + cz * dir.z;
      if (t < 0 || t > best.dist) continue;
      const px = origin.x + dir.x * t, pz = origin.z + dir.z * t;
      const perp = Math.hypot(px - car.pos.x, pz - car.pos.z);
      const py = origin.y + dir.y * t;
      if (perp < 1.6 && py > 0.1 && py < 1.9) {
        best = { type: 'car', obj: car, dist: t, point: new THREE.Vector3(px, py, pz) };
      }
    }

    if (best.type === 'none' && wallPoint) best.type = 'world';
    return best;
  }

  _tracer(a, b) {
    const t = this.tracers[this.tracerIdx];
    this.tracerIdx = (this.tracerIdx + 1) % this.tracers.length;
    const pos = t.line.geometry.attributes.position;
    pos.setXYZ(0, a.x, a.y, a.z);
    pos.setXYZ(1, b.x, b.y, b.z);
    pos.needsUpdate = true;
    t.line.geometry.computeBoundingSphere();
    t.line.material.opacity = 1;
    t.life = 0.07;
  }

  _spark(p, color) {
    const geo = new THREE.SphereGeometry(0.08, 6, 6);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(p);
    this.game.scene.add(mesh);
    this.effects.push({ mesh, life: 0.18, maxLife: 0.18 });
  }

  /* -------------------------------------------------------------- pickups */

  spawnPickup(type, x, z) {
    const colors = { pistol: 0xffd166, smg: 0x9be15d, health: 0x4dff88, armor: 0x4da6ff, money: 0x7bd66a };
    const color = colors[type] || 0xffffff;
    const group = new THREE.Group();
    let mesh;
    if (type === 'health') {
      mesh = new THREE.Group();
      const m1 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.18, 0.18), new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.6 }));
      const m2 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.5, 0.18), new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.6 }));
      mesh.add(m1, m2);
    } else if (type === 'armor') {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.55, 0.2), new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.5 }));
    } else if (type === 'money') {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.06), new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.4 }));
    } else {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.18, 0.2), new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.5 }));
    }
    mesh.position.y = 1.1;
    group.add(mesh);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.6, 0.85, 20),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.12;
    group.add(ring);
    group.position.set(x, 0, z);
    this.game.scene.add(group);
    this.pickups.push({ type, x, z, group, mesh, ring, t: rand(0, 6) });
  }

  _updatePickups(dt) {
    const p = this.game.player;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      pk.t += dt;
      pk.mesh.rotation.y += dt * 2;
      pk.mesh.position.y = 1.1 + Math.sin(pk.t * 2.5) * 0.12;
      pk.ring.scale.setScalar(1 + Math.sin(pk.t * 2) * 0.06);
      if (dist(pk.x, pk.z, p.pos.x, p.pos.z) < 1.8 && !p.inCar) {
        this._collect(pk);
        this.game.scene.remove(pk.group);
        this.pickups.splice(i, 1);
      }
    }
  }

  _collect(pk) {
    const g = this.game;
    g.audio.pickup();
    if (pk.type === 'health') {
      g.player.heal(35);
      g.hud.notify('Health +35', '#4dff88');
    } else if (pk.type === 'armor') {
      g.player.armor = Math.min(100, g.player.armor + 50);
      g.hud.notify('Armor +50', '#4da6ff');
    } else if (pk.type === 'money') {
      g.player.money += 250;
      g.hud.notify('+$250', '#9be15d');
    } else {
      this.give(pk.type, pk.type === 'smg' ? 60 : 24);
      g.hud.notify(pk.type === 'smg' ? 'SMG acquired' : 'Pistol acquired', '#ffd166');
    }
  }
}
