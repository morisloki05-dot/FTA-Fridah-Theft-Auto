import { clamp } from './utils.js';

const $ = (id) => document.getElementById(id);

export class HUD {
  constructor(game) {
    this.game = game;
    this.hud = $('hud');
    this.moneyEl = $('money');
    this.starsEl = $('wanted');
    this.objEl = $('objective');
    this.promptEl = $('prompt');
    this.notesEl = $('notifications');
    this.crossEl = $('crosshair');
    this.healthBar = document.querySelector('.bar.health i');
    this.armorBar = document.querySelector('.bar.armor i');
    this.weaponName = document.querySelector('#weapon .wname');
    this.weaponAmmo = document.querySelector('#weapon .wammo');
    this.carName = $('car-name');
    this.clock = $('clock');
    this.mm = $('minimap');
    this.mmCtx = this.mm.getContext('2d');
    this._money = -1;
    this._stars = -1;
    this.mapBig = false;

    this.stars = [];
    for (let i = 0; i < 5; i++) {
      const s = document.createElement('div');
      s.className = 'star';
      s.textContent = '★';
      this.starsEl.appendChild(s);
      this.stars.push(s);
    }

    this._bind();
  }

  _bind() {
    const on = (id, fn) => {
      const el = $(id);
      if (el) el.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
    };
    const g = this.game;
    on('btn-new', () => g.newGame());
    on('btn-continue', () => g.loadGame());
    on('btn-help', () => this.showScreen('help'));
    on('btn-help-back', () => this.showScreen(g.state === 'menu' ? 'menu' : null));
    on('btn-settings', () => this.showScreen('settings'));
    on('btn-settings-back', () => this.showScreen(g.settingsFrom || 'menu'));
    on('btn-resume', () => g.resume());
    on('btn-save', () => { g.save(); this.notify('Game saved', '#9be15d'); });
    on('btn-pause-settings', () => { g.settingsFrom = 'pause'; this.showScreen('settings'); });
    on('btn-quit', () => g.toMenu());
    on('btn-respawn', () => g.respawn());
    on('btn-bail', () => g.bail());
    on('btn-passed-ok', () => this.hideScreen('passed'));

    const sens = $('sens'), music = $('music'), sfx = $('sfx'), quality = $('quality');
    sens?.addEventListener('input', () => {
      const v = parseFloat(sens.value);
      $('sens-val').textContent = v.toFixed(1);
      this.game.input.sensitivity = v;
      this.game.settings.sensitivity = v;
    });
    music?.addEventListener('input', () => {
      const v = parseFloat(music.value);
      $('music-val').textContent = Math.round(v * 100) + '%';
      this.game.audio.setMusicVolume(v);
      this.game.settings.music = v;
    });
    sfx?.addEventListener('input', () => {
      const v = parseFloat(sfx.value);
      $('sfx-val').textContent = Math.round(v * 100) + '%';
      this.game.audio.setSfxVolume(v);
      this.game.settings.sfx = v;
    });
    quality?.addEventListener('change', () => {
      this.game.settings.quality = quality.value;
      localStorage.setItem('fta_quality', quality.value);
      this.notify('Quality saved — reload to apply', '#ffd166');
    });
  }

  syncSettings() {
    const s = this.game.settings;
    const sens = $('sens'), music = $('music'), sfx = $('sfx'), quality = $('quality');
    if (sens) { sens.value = s.sensitivity; $('sens-val').textContent = Number(s.sensitivity).toFixed(1); }
    if (music) { music.value = s.music; $('music-val').textContent = Math.round(s.music * 100) + '%'; }
    if (sfx) { sfx.value = s.sfx; $('sfx-val').textContent = Math.round(s.sfx * 100) + '%'; }
    if (quality) quality.value = s.quality;
  }

  showScreen(id) {
    for (const el of document.querySelectorAll('.screen')) {
      if (el.id === id) el.classList.remove('hidden');
      else el.classList.add('hidden');
    }
  }

  hideScreen(id) {
    const el = $(id);
    if (el) el.classList.add('hidden');
  }

  hideAllScreens() {
    for (const el of document.querySelectorAll('.screen')) el.classList.add('hidden');
  }

  show() { this.hud.classList.add('on'); }
  hide() { this.hud.classList.remove('on'); }

  notify(text, color = '#ffffff') {
    const el = document.createElement('div');
    el.className = 'note';
    el.textContent = text;
    el.style.color = color;
    this.notesEl.appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity .4s, transform .4s';
      el.style.opacity = '0';
      el.style.transform = 'translateY(-8px)';
      setTimeout(() => el.remove(), 450);
    }, 1900);
    while (this.notesEl.children.length > 4) this.notesEl.firstChild.remove();
  }

  setObjective(name, text) {
    if (!name || !text) {
      this.objEl.classList.remove('on');
      return;
    }
    this.objEl.querySelector('.obj-name').textContent = name;
    this.objEl.querySelector('.obj-text').textContent = text;
    this.objEl.classList.add('on');
  }

  showPrompt(text) {
    if (this.promptEl.textContent !== text) this.promptEl.textContent = text;
    this.promptEl.classList.add('on');
  }

  hidePrompt() { this.promptEl.classList.remove('on'); }

  updateContinueButton() {
    const btn = document.getElementById('btn-continue');
    if (btn) btn.disabled = !localStorage.getItem('fta_save_v1');
  }

  setWeapon(name, ammo) {
    this.weaponName.textContent = name;
    this.weaponAmmo.textContent = ammo || '';
  }

  setCarName(name) {
    if (!this.carName) return;
    this.carName.textContent = name ? name.toUpperCase() : '';
  }

  missionPassed(name, reward) {
    $('passed-sub').textContent = `${name} — $${reward.toLocaleString()} earned`;
    this.showScreen('passed');
    setTimeout(() => this.hideScreen('passed'), 4200);
  }

  update(dt) {
    const g = this.game;
    const p = g.player;

    // Money
    if (p.money !== this._money) {
      const up = p.money > this._money;
      this._money = p.money;
      this.moneyEl.textContent = '$' + p.money.toLocaleString();
      if (up) {
        this.moneyEl.classList.remove('bump');
        void this.moneyEl.offsetWidth;
        this.moneyEl.classList.add('bump');
      }
    }

    // Vitals
    this.healthBar.style.width = clamp(p.health, 0, 100) + '%';
    this.armorBar.style.width = clamp(p.armor, 0, 100) + '%';

    // Stars
    const stars = g.police.stars;
    if (stars !== this._stars) {
      this._stars = stars;
      this.stars.forEach((s, i) => {
        s.classList.toggle('on', i < stars);
        s.classList.toggle('flash', i < stars && i === stars - 1);
      });
    }

    // Crosshair
    this.crossEl.classList.toggle('on', p.armed && !p.inCar && g.state === 'play');

    // Clock
    const t = g.world.timeOfDay;
    const hh = Math.floor(t * 24);
    const mm = Math.floor((t * 24 - hh) * 60);
    this.clock.textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;

    this._drawMinimap(g);
  }

  _drawMinimap(g) {
    const ctx = this.mmCtx;
    const S = this.mm.width;
    const p = g.player;
    const yaw = g.camYaw;
    const range = this.mapBig ? 210 : 120;
    const scale = S / (range * 2);

    ctx.save();
    ctx.clearRect(0, 0, S, S);
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S / 2 - 3, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#0b2f42';
    ctx.fillRect(0, 0, S, S);

    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.rotate(yaw + Math.PI);
    ctx.scale(scale, scale);
    ctx.translate(-p.pos.x, -p.pos.z);
    const R = g.world.mapRadius;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(g.world.mapCanvas, -R, -R, R * 2, R * 2);

    // Vehicles
    ctx.fillStyle = 'rgba(230,235,245,0.85)';
    for (const car of g.cars) {
      if (car === p.car) continue;
      ctx.beginPath();
      ctx.arc(car.pos.x, car.pos.z, car.isPolice ? 4.5 : 3, 0, Math.PI * 2);
      ctx.fill();
      if (car.isPolice) {
        ctx.fillStyle = (Math.sin(g.time * 12) > 0) ? '#ff3355' : '#3a7bff';
      }
    }

    // Pickups
    ctx.fillStyle = '#5cff9d';
    for (const pk of g.weapons.pickups) {
      ctx.beginPath();
      ctx.arc(pk.x, pk.z, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Mission marker (clamped to the rim)
    const missions = g.missions;
    if (missions.hasMarker) {
      const c = Math.cos(yaw + Math.PI), s = Math.sin(yaw + Math.PI);
      const dx = (missions.markerPos.x - p.pos.x) * scale;
      const dz = (missions.markerPos.z - p.pos.z) * scale;
      let sx = S / 2 + (dx * c - dz * s);
      let sy = S / 2 + (dx * s + dz * c);
      const maxR = S / 2 - 16;
      const ox = sx - S / 2, oy = sy - S / 2;
      const od = Math.hypot(ox, oy);
      if (od > maxR) {
        sx = S / 2 + (ox / od) * maxR;
        sy = S / 2 + (oy / od) * maxR;
      }
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#ffd166';
      ctx.shadowColor = '#ffd166';
      ctx.shadowBlur = 12;
      ctx.fillRect(-7, -7, 14, 14);
      ctx.restore();
    }

    // Player arrow
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,.8)';
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(9, 10);
    ctx.lineTo(0, 5);
    ctx.lineTo(-9, 10);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.restore();
  }
}
