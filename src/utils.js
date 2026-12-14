export const TAU = Math.PI * 2;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));
export const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
export const randInt = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
export const pick = (arr) => arr[(Math.random() * arr.length) | 0];
export const chance = (p) => Math.random() < p;

export function wrapAngle(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

export function angleLerp(a, b, t) {
  return a + wrapAngle(b - a) * t;
}

export function dist2(ax, az, bx, bz) {
  const dx = ax - bx, dz = az - bz;
  return dx * dx + dz * dz;
}

export function dist(ax, az, bx, bz) {
  return Math.sqrt(dist2(ax, az, bx, bz));
}

/** Smoothstep between edges. */
export function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Deterministic-ish 2D value noise, used for textures. */
export function makeNoise(seed = 1) {
  const perm = new Uint8Array(512);
  let s = seed >>> 0;
  const rnd = () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 256; i++) perm[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = (rnd() * (i + 1)) | 0;
    const t = perm[i]; perm[i] = perm[j]; perm[j] = t;
  }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
  const fade = (t) => t * t * (3 - 2 * t);
  const grad = (h, x, y) => {
    switch (h & 3) {
      case 0: return x + y;
      case 1: return -x + y;
      case 2: return x - y;
      default: return -x - y;
    }
  };
  return function noise(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const X = xi & 255, Y = yi & 255;
    const u = fade(xf), v = fade(yf);
    const aa = perm[perm[X] + Y], ab = perm[perm[X] + Y + 1];
    const ba = perm[perm[X + 1] + Y], bb = perm[perm[X + 1] + Y + 1];
    const x1 = lerp(grad(aa, xf, yf), grad(ba, xf - 1, yf), u);
    const x2 = lerp(grad(ab, xf, yf - 1), grad(bb, xf - 1, yf - 1), u);
    return (lerp(x1, x2, v) + 1) * 0.5;
  };
}

/** Uniform grid for static world boxes (buildings, props). */
export class SpatialHash {
  constructor(cell = 16) {
    this.cell = cell;
    this.map = new Map();
    this._scratch = [];
  }

  _k(i, j) {
    return i * 100000 + j;
  }

  insert(box) {
    const c = this.cell;
    const i0 = Math.floor(box.minX / c), i1 = Math.floor(box.maxX / c);
    const j0 = Math.floor(box.minZ / c), j1 = Math.floor(box.maxZ / c);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const k = this._k(i, j);
        let arr = this.map.get(k);
        if (!arr) this.map.set(k, (arr = []));
        arr.push(box);
      }
    }
  }

  /** Returns array of candidate boxes near a circle. Reused buffer: copy if needed. */
  query(x, z, r, out = this._scratch) {
    out.length = 0;
    const c = this.cell;
    const i0 = Math.floor((x - r) / c), i1 = Math.floor((x + r) / c);
    const j0 = Math.floor((z - r) / c), j1 = Math.floor((z + r) / c);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const arr = this.map.get(this._k(i, j));
        if (!arr) continue;
        for (let n = 0; n < arr.length; n++) {
          if (out.indexOf(arr[n]) === -1) out.push(arr[n]);
        }
      }
    }
    return out;
  }
}

/**
 * Resolve a circle against an axis-aligned box.
 * Returns { nx, nz, pen } (normal pointing away from the box) or null.
 */
export function circleVsBox(x, z, r, b) {
  const cx = clamp(x, b.minX, b.maxX);
  const cz = clamp(z, b.minZ, b.maxZ);
  const dx = x - cx, dz = z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 > r * r) return null;
  if (d2 > 1e-8) {
    const d = Math.sqrt(d2);
    return { nx: dx / d, nz: dz / d, pen: r - d };
  }
  // Center is inside the box: push out through the nearest face.
  const l = x - b.minX, rr = b.maxX - x, t = z - b.minZ, bb = b.maxZ - z;
  const m = Math.min(l, rr, t, bb);
  if (m === l) return { nx: -1, nz: 0, pen: l + r };
  if (m === rr) return { nx: 1, nz: 0, pen: rr + r };
  if (m === t) return { nx: 0, nz: -1, pen: t + r };
  return { nx: 0, nz: 1, pen: bb + r };
}

export function pointInBox(x, z, b, pad = 0) {
  return x > b.minX - pad && x < b.maxX + pad && z > b.minZ - pad && z < b.maxZ + pad;
}

/** Ray vs box in XZ plane (slab test). Returns t in [0, maxT] or Infinity. */
export function rayBox(ox, oz, dx, dz, b, maxT) {
  let tmin = 0, tmax = maxT;
  for (let axis = 0; axis < 2; axis++) {
    const o = axis ? oz : ox;
    const d = axis ? dz : dx;
    const mn = axis ? b.minZ : b.minX;
    const mx = axis ? b.maxZ : b.maxX;
    if (Math.abs(d) < 1e-8) {
      if (o < mn || o > mx) return Infinity;
    } else {
      let t1 = (mn - o) / d, t2 = (mx - o) / d;
      if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return Infinity;
    }
  }
  return tmin;
}

/** Simple line-of-sight check against static boxes. */
export function lineOfSight(hash, ax, az, bx, bz, pad = 0) {
  const dx = bx - ax, dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 0.001) return true;
  const steps = Math.min(40, Math.ceil(len / 6));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = ax + dx * t, z = az + dz * t;
    const boxes = hash.query(x, z, pad);
    for (let n = 0; n < boxes.length; n++) {
      const b = boxes[n];
      if (b.noSight) continue;
      if (pointInBox(x, z, b, pad)) return false;
    }
  }
  return true;
}
