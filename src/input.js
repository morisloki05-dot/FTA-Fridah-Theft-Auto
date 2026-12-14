import { clamp } from './utils.js';

const KEYMAP = {
  KeyW: 'fwd', ArrowUp: 'fwd',
  KeyS: 'back', ArrowDown: 'back',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  Space: 'handbrake',
  ShiftLeft: 'sprint', ShiftRight: 'sprint',
  KeyE: 'interact', KeyF: 'interact',
  KeyH: 'horn',
  KeyR: 'reload',
  KeyQ: 'weaponPrev',
  Digit1: 'weapon1', Digit2: 'weapon2', Digit3: 'weapon3',
  Escape: 'pause', KeyP: 'pause',
  KeyM: 'map',
  Tab: 'map',
  KeyC: 'camera',
  Enter: 'confirm',
  KeyJ: 'jump',
};

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.pressed = new Set();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.mouseDown = false;
    this.mousePressed = false;
    this.aiming = false;
    this.locked = false;
    this.touch = { active: false, x: 0, y: 0, mag: 0 };
    this.touchFire = false;
    this.touchSprint = false;
    this.gamepad = null;
    this.sensitivity = 1;
    this.enabled = true;

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab') e.preventDefault();
      if (e.code === 'Space') e.preventDefault();
      const a = KEYMAP[e.code];
      if (!a) return;
      if (!this.keys.has(a)) this.pressed.add(a);
      this.keys.add(a);
    });
    window.addEventListener('keyup', (e) => {
      const a = KEYMAP[e.code];
      if (a) this.keys.delete(a);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseDown = false;
    });

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
    });

    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0) {
        this.mouseDown = true;
        this.mousePressed = true;
      }
      if (e.button === 2) this.aiming = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2) this.aiming = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (this.locked) {
        this.mouseDX += e.movementX;
        this.mouseDY += e.movementY;
      }
    });

    // Drag-to-look fallback when pointer lock is unavailable.
    this._dragging = false;
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') this._dragging = true;
    });
    window.addEventListener('pointerup', () => (this._dragging = false));
    window.addEventListener('pointermove', (e) => {
      if (this._dragging && !this.locked && e.pointerType === 'mouse') {
        this.mouseDX += e.movementX || 0;
        this.mouseDY += e.movementY || 0;
      }
    });

    this._setupTouch();
    window.addEventListener('gamepadconnected', (e) => (this.gamepad = e.gamepad.index));
    window.addEventListener('gamepaddisconnected', () => (this.gamepad = null));
  }

  requestLock() {
    if (this.canvas.requestPointerLock && !this.locked) {
      try {
        const p = this.canvas.requestPointerLock();
        if (p && p.catch) p.catch(() => {});
      } catch (e) { /* ignore */ }
    }
  }

  exitLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  _setupTouch() {
    const stick = document.getElementById('touch-stick');
    const knob = document.getElementById('touch-knob');
    const fire = document.getElementById('btn-fire');
    const sprint = document.getElementById('btn-sprint');
    if (!stick) return;

    let stickId = null;
    const rectOf = () => stick.getBoundingClientRect();
    const moveStick = (e) => {
      const r = rectOf();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      let dx = (e.clientX - cx) / (r.width / 2);
      let dy = (e.clientY - cy) / (r.height / 2);
      const mag = Math.hypot(dx, dy);
      if (mag > 1) { dx /= mag; dy /= mag; }
      this.touch.x = dx;
      this.touch.y = dy;
      this.touch.mag = Math.min(1, mag);
      this.touch.active = true;
      if (knob) knob.style.transform = `translate(${dx * 34}px, ${dy * 34}px)`;
    };
    stick.addEventListener('touchstart', (e) => {
      const t = e.changedTouches[0];
      stickId = t.identifier;
      moveStick(t);
      e.preventDefault();
    }, { passive: false });
    stick.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) if (t.identifier === stickId) moveStick(t);
      e.preventDefault();
    }, { passive: false });
    const end = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === stickId) {
          stickId = null;
          this.touch.x = this.touch.y = this.touch.mag = 0;
          this.touch.active = false;
          if (knob) knob.style.transform = 'translate(0,0)';
        }
      }
    };
    stick.addEventListener('touchend', end);
    stick.addEventListener('touchcancel', end);

    const bind = (el, on, off) => {
      if (!el) return;
      el.addEventListener('touchstart', (e) => { on(); e.preventDefault(); }, { passive: false });
      el.addEventListener('touchend', (e) => { off(); e.preventDefault(); }, { passive: false });
    };
    bind(fire, () => { this.touchFire = true; this.mousePressed = true; this.mouseDown = true; }, () => { this.touchFire = false; this.mouseDown = false; });
    bind(sprint, () => { this.touchSprint = true; }, () => { this.touchSprint = false; });
    const inter = document.getElementById('btn-interact');
    if (inter) inter.addEventListener('touchstart', (e) => { this.pressed.add('interact'); e.preventDefault(); }, { passive: false });
  }

  setTouchVisible(v) {
    document.body.classList.toggle('touch', !!v);
  }

  /** Movement axes in [-1,1], x = strafe, y = forward. */
  moveAxes() {
    let x = 0, y = 0;
    if (this.keys.has('fwd')) y += 1;
    if (this.keys.has('back')) y -= 1;
    if (this.keys.has('right')) x += 1;
    if (this.keys.has('left')) x -= 1;
    if (this.touch.active) {
      x += this.touch.x;
      y += -this.touch.y;
    }
    if (this.gamepad != null && navigator.getGamepads) {
      const gp = navigator.getGamepads()[this.gamepad];
      if (gp) {
        const lx = gp.axes[0], ly = gp.axes[1];
        if (Math.abs(lx) > 0.15) x += lx;
        if (Math.abs(ly) > 0.15) y += -ly;
      }
    }
    const m = Math.hypot(x, y);
    if (m > 1) { x /= m; y /= m; }
    return { x, y, mag: Math.min(1, m) };
  }

  lookAxes() {
    let dx = this.mouseDX * 0.0022 * this.sensitivity;
    let dy = this.mouseDY * 0.0022 * this.sensitivity;
    if (this.gamepad != null && navigator.getGamepads) {
      const gp = navigator.getGamepads()[this.gamepad];
      if (gp) {
        if (Math.abs(gp.axes[2]) > 0.15) dx += gp.axes[2] * 0.05;
        if (Math.abs(gp.axes[3]) > 0.15) dy += gp.axes[3] * 0.035;
      }
    }
    this.mouseDX = 0;
    this.mouseDY = 0;
    return { dx, dy };
  }

  down(a) { return this.keys.has(a); }

  hit(a) {
    if (this.pressed.has(a)) {
      this.pressed.delete(a);
      return true;
    }
    return false;
  }

  consumeClick() {
    if (this.mousePressed) {
      this.mousePressed = false;
      return true;
    }
    return false;
  }

  endFrame() {
    this.pressed.clear();
    this.mousePressed = false;
    this.mouseDX = 0;
    this.mouseDY = 0;
  }

  /** Whether the fire control is held (mouse, touch, gamepad). */
  firing() {
    if (this.mouseDown || this.touchFire) return true;
    if (this.gamepad != null && navigator.getGamepads) {
      const gp = navigator.getGamepads()[this.gamepad];
      if (gp && gp.buttons[7] && gp.buttons[7].value > 0.3) return true;
    }
    return false;
  }

  jumpPressed() {
    return this.hit('jump');
  }

  static get isTouchDevice() {
    return ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
  }

  static clampAxis(v) { return clamp(v, -1, 1); }
}
