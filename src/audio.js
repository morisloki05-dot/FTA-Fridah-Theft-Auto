/**
 * Fully procedural audio: every sound is synthesised at runtime, so the game
 * ships with zero audio assets and no licensing concerns.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.musicOn = true;
    this.musicVol = 0.45;
    this.sfxVol = 0.9;
    this.intensity = 0;
    this._musicTimer = null;
    this._step = 0;
    this._nextNote = 0;
    this.engine = null;
    this.siren = null;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    const ctx = (this.ctx = new C());

    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -14;
    this.comp.ratio.value = 6;
    this.comp.attack.value = 0.004;
    this.comp.release.value = 0.25;
    this.master.connect(this.comp).connect(ctx.destination);

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.musicOn ? this.musicVol : 0;
    this.musicBus.connect(this.master);

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = this.sfxVol;
    this.sfxBus.connect(this.master);

    // Reusable noise buffer.
    const len = ctx.sampleRate * 1.2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    this.ready = true;
    this._startMusic();
  }

  setMusicVolume(v) {
    this.musicVol = v;
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(this.musicOn ? v : 0, this.ctx.currentTime, 0.05);
  }

  setSfxVolume(v) {
    this.sfxVol = v;
    if (this.sfxBus) this.sfxBus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  toggleMusic() {
    this.musicOn = !this.musicOn;
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(this.musicOn ? this.musicVol : 0, this.ctx.currentTime, 0.1);
    return this.musicOn;
  }

  /* ------------------------------------------------------------------ music */

  _startMusic() {
    if (this._musicTimer) return;
    this._nextNote = this.ctx.currentTime + 0.1;
    this._step = 0;
    this._musicTimer = setInterval(() => this._scheduleMusic(), 60);
  }

  stopMusic() {
    if (this._musicTimer) clearInterval(this._musicTimer);
    this._musicTimer = null;
  }

  // A-minor synthwave progression: Am - F - C - G, 4 bars of 4 beats.
  _scheduleMusic() {
    const ctx = this.ctx;
    if (!ctx) return;
    const bpm = 96;
    const beat = 60 / bpm;
    const sixteenth = beat / 4;
    const lookahead = 0.25;

    while (this._nextNote < ctx.currentTime + lookahead) {
      const t = this._nextNote;
      const step = this._step;
      const bar = Math.floor(step / 16) % 4;
      const roots = [55, 43.65, 65.41, 49.0]; // A1, F1, C2, G1
      const root = roots[bar];
      const chord = [
        [220, 261.63, 329.63],
        [174.61, 220, 261.63],
        [261.63, 329.63, 392],
        [196, 246.94, 293.66],
      ][bar];

      const s16 = step % 16;
      const tension = this.intensity;

      // Kick on every beat
      if (s16 % 4 === 0) this._kick(t);
      // Snare on 2 and 4
      if (s16 === 4 || s16 === 12) this._snare(t, 0.5 + tension * 0.3);
      // Hats on offbeats
      if (s16 % 2 === 1) this._hat(t, 0.16 + tension * 0.12);

      // Bass: driving eighths
      if (s16 % 2 === 0) {
        this._bass(t, root * (s16 === 14 ? 2 : 1), sixteenth * 1.7, 0.5);
      }

      // Pad at the top of each bar
      if (s16 === 0) {
        for (const f of chord) this._pad(t, f, beat * 3.6, 0.05 + tension * 0.03);
      }

      // Arpeggio
      const arp = [0, 1, 2, 1];
      const note = chord[s16 % 4 === 3 ? (arp[3]) : (s16 % 3)] * 2;
      if (s16 % 2 === 0) this._pluck(t, note, sixteenth * 1.2, 0.06 + tension * 0.06);

      // Tension layer when wanted
      if (tension > 0.3 && s16 % 8 === 6) this._pluck(t, chord[2] * 4, sixteenth, 0.04);

      this._nextNote += sixteenth;
      this._step = (this._step + 1) % 64;
    }
  }

  _kick(t) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.16);
    g.gain.setValueAtTime(0.9, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    o.connect(g).connect(this.musicBus);
    o.start(t);
    o.stop(t + 0.3);
  }

  _snare(t, v = 0.5) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800;
    bp.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
    src.connect(bp).connect(g).connect(this.musicBus);
    src.start(t);
    src.stop(t + 0.22);
    const o = ctx.createOscillator();
    const og = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(210, t);
    og.gain.setValueAtTime(v * 0.5, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    o.connect(og).connect(this.musicBus);
    o.start(t);
    o.stop(t + 0.14);
  }

  _hat(t, v) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    src.connect(hp).connect(g).connect(this.musicBus);
    src.start(t);
    src.stop(t + 0.06);
  }

  _bass(t, f, dur, v) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, t);
    lp.frequency.exponentialRampToValueAtTime(180, t + dur);
    lp.Q.value = 6;
    o.type = 'sawtooth';
    o2.type = 'square';
    o.frequency.value = f;
    o2.frequency.value = f * 1.005;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(lp);
    o2.connect(lp);
    lp.connect(g).connect(this.musicBus);
    o.start(t); o2.start(t);
    o.stop(t + dur + 0.02); o2.stop(t + dur + 0.02);
  }

  _pad(t, f, dur, v) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1400;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v, t + dur * 0.35);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    lp.connect(g).connect(this.musicBus);
    for (const det of [-8, 0, 7]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = det;
      o.connect(lp);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
  }

  _pluck(t, f, dur, v) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'square';
    o.frequency.value = f;
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3200;
    o.connect(lp).connect(g).connect(this.musicBus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /* -------------------------------------------------------------------- sfx */

  _env(dur, v = 1) {
    const g = this.ctx.createGain();
    const t = this.ctx.currentTime;
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    return g;
  }

  _noise(dur, freq, q, v, type = 'lowpass') {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this._env(dur, v);
    src.connect(f).connect(g).connect(this.sfxBus);
    src.start();
    src.stop(ctx.currentTime + dur + 0.02);
    return { src, f, g };
  }

  gunshot(kind = 'pistol') {
    if (!this.ready) return;
    const heavy = kind === 'smg' ? 0.7 : 1;
    const n = this._noise(0.18, 1200, 0.8, 0.9 * heavy, 'lowpass');
    n.f.frequency.exponentialRampToValueAtTime(180, this.ctx.currentTime + 0.15);
    const o = this.ctx.createOscillator();
    const g = this._env(0.1, 0.5);
    o.type = 'square';
    o.frequency.setValueAtTime(160, this.ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(50, this.ctx.currentTime + 0.09);
    o.connect(g).connect(this.sfxBus);
    o.start(); o.stop(this.ctx.currentTime + 0.11);
  }

  punch() {
    if (!this.ready) return;
    this._noise(0.12, 420, 1.2, 0.7);
    const o = this.ctx.createOscillator();
    const g = this._env(0.12, 0.5);
    o.frequency.setValueAtTime(110, this.ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(45, this.ctx.currentTime + 0.1);
    o.connect(g).connect(this.sfxBus);
    o.start(); o.stop(this.ctx.currentTime + 0.12);
  }

  crash(strength = 1) {
    if (!this.ready) return;
    this._noise(0.35, 700, 0.5, Math.min(1, 0.5 * strength));
    this._noise(0.2, 3000, 0.4, Math.min(0.6, 0.3 * strength), 'highpass');
  }

  horn() {
    if (!this.ready) return;
    const ctx = this.ctx;
    for (const f of [392, 494]) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'square';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.12, ctx.currentTime);
      g.gain.setValueAtTime(0.12, ctx.currentTime + 0.28);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.36);
      o.connect(g).connect(this.sfxBus);
      o.start(); o.stop(ctx.currentTime + 0.38);
    }
  }

  pickup() {
    if (!this.ready) return;
    const ctx = this.ctx;
    [880, 1174, 1568].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const t = ctx.currentTime + i * 0.06;
      o.type = 'triangle';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.18, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      o.connect(g).connect(this.sfxBus);
      o.start(t); o.stop(t + 0.18);
    });
  }

  step() {
    if (!this.ready) return;
    this._noise(0.07, 900, 1, 0.12);
  }

  ui() {
    if (!this.ready) return;
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(660, ctx.currentTime);
    g.gain.setValueAtTime(0.12, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
    o.connect(g).connect(this.sfxBus);
    o.start(); o.stop(ctx.currentTime + 0.09);
  }

  missionPassed() {
    if (!this.ready) return;
    const ctx = this.ctx;
    [523, 659, 784, 1047].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const t = ctx.currentTime + i * 0.13;
      o.type = 'triangle';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.22, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      o.connect(g).connect(this.sfxBus);
      o.start(t); o.stop(t + 0.52);
    });
  }

  wasted() {
    if (!this.ready) return;
    const ctx = this.ctx;
    [330, 262, 196, 131].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const t = ctx.currentTime + i * 0.16;
      o.type = 'sawtooth';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
      o.connect(g).connect(this.sfxBus);
      o.start(t); o.stop(t + 0.62);
    });
  }

  /* ------------------------------------------------------- continuous loops */

  startEngine() {
    if (!this.ready || this.engine) return;
    const ctx = this.ctx;
    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    o1.type = 'sawtooth';
    o2.type = 'square';
    o1.frequency.value = 55;
    o2.frequency.value = 27.5;
    lp.type = 'lowpass';
    lp.frequency.value = 600;
    lp.Q.value = 3;
    g.gain.value = 0;
    o1.connect(lp);
    o2.connect(lp);
    lp.connect(g).connect(this.sfxBus);
    o1.start();
    o2.start();
    this.engine = { o1, o2, g, lp };
  }

  updateEngine(speed01, throttle, on) {
    if (!this.ready) return;
    if (!this.engine) this.startEngine();
    const e = this.engine;
    if (!e) return;
    const t = this.ctx.currentTime;
    const target = on ? 0.09 + throttle * 0.07 : 0;
    e.g.gain.setTargetAtTime(target, t, 0.08);
    const f = 45 + speed01 * 130;
    e.o1.frequency.setTargetAtTime(f, t, 0.05);
    e.o2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
    e.lp.frequency.setTargetAtTime(380 + speed01 * 1200 + throttle * 300, t, 0.06);
  }

  startSiren() {
    if (!this.ready || this.siren) return;
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    o.type = 'square';
    o.frequency.value = 700;
    lfo.type = 'sine';
    lfo.frequency.value = 0.9;
    lfoGain.gain.value = 260;
    lfo.connect(lfoGain).connect(o.frequency);
    g.gain.value = 0;
    o.connect(g).connect(this.sfxBus);
    o.start();
    lfo.start();
    this.siren = { o, g, lfo };
  }

  updateSiren(level, on) {
    if (!this.ready) return;
    if (!this.siren) this.startSiren();
    const s = this.siren;
    if (!s) return;
    const t = this.ctx.currentTime;
    s.g.gain.setTargetAtTime(on ? 0.02 + level * 0.012 : 0, t, 0.3);
  }

  stopSiren() {
    if (this.siren) this.siren.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
  }

  stopAll() {
    if (!this.ctx) return;
    if (this.engine) this.engine.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
    if (this.siren) this.siren.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
  }
}
