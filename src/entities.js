import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, lerp, damp, rand, randInt, pick, chance, wrapAngle, dist, dist2, circleVsBox } from './utils.js';

/* ------------------------------------------------------------------- models */

const GLASS = 0x121a24;
const TRIM = 0x1b1b1e;
const CHROME = 0xc3c8d0;
const HEADLIGHT = 0xfff2cc;
const TAILLIGHT = 0xff2a2a;
const AMBER = 0xffa21e;

/** Bake a flat colour into a geometry so many parts can be merged into one mesh. */
function paint(g, color) {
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

function coloredBox(w, h, d, x, y, z, color) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return paint(g, color);
}

/**
 * A box whose top face can be narrowed (topW), shortened (topD) and shifted
 * front/back. Used for wedges, raked windscreens and tapered cabins.
 */
function shapedBox(w, h, d, x, y, z, color, o = {}) {
  const g = new THREE.BoxGeometry(w, h, d);
  const topW = o.topW ?? 1;
  const topD = o.topD ?? 1;
  const front = o.front ?? 0;
  const back = o.back ?? 0;
  if (topW !== 1 || topD !== 1 || front !== 0 || back !== 0) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) <= 0) continue;
      p.setX(i, p.getX(i) * topW);
      const pz = p.getZ(i);
      p.setZ(i, pz * topD + (pz > 0 ? front : back));
    }
    p.needsUpdate = true;
    g.computeVertexNormals();
  }
  g.translate(x, y, z);
  return paint(g, color);
}

function coloredCylX(r, len, x, y, z, color, seg = 12) {
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.rotateZ(Math.PI / 2);
  g.translate(x, y, z);
  return paint(g, color);
}

function coloredCylZ(r, len, x, y, z, color, seg = 8) {
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return paint(g, color);
}

function coloredCapsule(r, len, x, y, z, color, caps = 3, seg = 10) {
  const g = new THREE.CapsuleGeometry(r, len, caps, seg);
  g.translate(x, y, z);
  return paint(g, color);
}

function addBumpers(parts, s, g, o = {}) {
  const L = s.len, W = s.wid;
  const y = o.y ?? g + 0.12;
  const h = o.h ?? 0.24;
  const d = o.d ?? 0.2;
  const color = o.color ?? TRIM;
  parts.push(coloredBox(W + 0.06, h, d, 0, y, L / 2 - d / 2 + 0.02, color));
  parts.push(coloredBox(W + 0.06, h, d, 0, y, -L / 2 + d / 2 - 0.02, color));
}

function addLights(parts, s, belt, o = {}) {
  const L = s.len, W = s.wid;
  const y = o.y ?? belt - 0.16;
  const hw = o.hw ?? 0.4;
  const hh = o.hh ?? 0.16;
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(hw, hh, 0.08, sx * (W / 2 - hw / 2 - 0.1), y, L / 2 + 0.005, HEADLIGHT));
    parts.push(coloredBox(hw * 0.92, hh * 0.85, 0.08, sx * (W / 2 - hw * 0.46 - 0.1), y, -L / 2 - 0.005, TAILLIGHT));
  }
  parts.push(coloredBox(W * (o.grilleW ?? 0.44), o.grilleH ?? 0.16, 0.06, 0, y - 0.02, L / 2 + 0.012, o.grille ?? TRIM));
  if (o.plate !== false) parts.push(coloredBox(o.plateW ?? 0.44, 0.13, 0.04, 0, y - 0.24, L / 2 + 0.02, 0xe8e8e8));
}

function addMirrors(parts, s, belt, z) {
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(0.2, 0.11, 0.13, sx * (s.wid / 2 + 0.07), belt + 0.1, z, TRIM));
  }
}

/**
 * Greenhouse: a body-coloured tapered shell with inset glass panels on all
 * four sides, an optional B-pillar split and a roof cap.
 */
function addCabin(parts, o) {
  const { z, len, wid, y0, h, color } = o;
  const topD = o.topD ?? 0.84;
  const front = o.front ?? -0.16;
  const back = o.back ?? 0.16;
  const roofW = o.roofW ?? 0.94;
  parts.push(shapedBox(wid, h, len, 0, y0 + h / 2, z, color, { topD, front, back }));
  // Roof cap
  parts.push(coloredBox(wid * roofW, 0.06, len * topD * 0.98, 0, y0 + h + 0.015, z + (front + back) / 2, color));
  const gh = h * (o.glassH ?? 0.62);
  const gy = y0 + h * 0.52;
  // Windscreen and rear window sit flush on the raked faces
  parts.push(shapedBox(wid * 0.76, h * 0.58, 0.06, 0, y0 + h * 0.53, z + len / 2 + 0.03, GLASS, { front }));
  parts.push(shapedBox(wid * 0.72, h * 0.54, 0.06, 0, y0 + h * 0.53, z - len / 2 - 0.03, GLASS, { back }));
  // Side glass, following the same roofline
  for (const sx of [-1, 1]) {
    parts.push(shapedBox(0.06, gh, len * 0.8, sx * (wid / 2 - 0.01), gy, z, GLASS, {
      topD, front: front * 0.9, back: back * 0.9,
    }));
  }
  // Optional B-pillars / window dividers
  if (o.pillars) {
    for (const f of o.pillars) {
      for (const sx of [-1, 1]) {
        parts.push(coloredBox(0.09, gh + 0.04, 0.13, sx * (wid / 2 + 0.005), gy, z + f * len * 0.8, color));
      }
    }
  }
}

/* --------------------------------------------------------- individual cars */

function buildHatch(s, color) {
  const parts = [];
  const L = s.len, W = s.wid;
  const g = s.wheelR * 0.8;
  const bodyH = 0.66;
  const belt = g + bodyH;

  parts.push(shapedBox(W, bodyH, L, 0, g + bodyH / 2, 0, color, { front: -0.16, back: 0.02 }));
  // Short, high cabin with a near-vertical hatch
  addCabin(parts, {
    z: -0.32, len: L * 0.64, wid: W - 0.12, y0: belt - 0.02,
    h: s.height - belt - 0.04, color, topD: 0.9, front: -0.3, back: 0.02,
    glassH: 0.66, roofW: 0.9, pillars: [-0.05],
  });
  // Side rubbing strip
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(0.03, 0.08, L * 0.66, sx * (W / 2 + 0.005), g + 0.26, 0, TRIM));
  }
  addBumpers(parts, s, g, { y: g + 0.14, h: 0.26 });
  addLights(parts, s, belt, { hw: 0.3, hh: 0.2, y: belt - 0.2, grilleW: 0.34, grilleH: 0.18 });
  addMirrors(parts, s, belt, 0.55);
  // Tailgate handle
  parts.push(coloredBox(0.5, 0.05, 0.04, 0, belt + 0.02, -L / 2 - 0.01, CHROME));
  return parts;
}

function addTaxiKit(parts, s, color) {
  const top = s.height;
  const W = s.wid;
  // Roof sign
  parts.push(coloredBox(0.74, 0.3, 0.34, 0, top + 0.13, -0.3, TRIM));
  parts.push(coloredBox(0.66, 0.18, 0.05, 0, top + 0.13, -0.12, 0xffe066));
  parts.push(coloredBox(0.5, 0.1, 0.36, 0, top + 0.31, -0.3, 0xffe066));
  // Chequered band along the flanks
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      parts.push(coloredBox(0.025, 0.13, 0.36, sx * (W / 2 + 0.006), 0.64, -1.3 + i * 0.66, i % 2 ? 0x111111 : 0xffe066));
    }
  }
}

function addPoliceKit(parts, s, color, belt) {
  const W = s.wid;
  // White doors with a dark stripe
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(0.03, 0.36, 1.6, sx * (W / 2 + 0.006), belt - 0.21, 0.05, 0xf2f2f2));
    parts.push(coloredBox(0.035, 0.1, 1.6, sx * (W / 2 + 0.009), belt - 0.37, 0.05, 0x1a2b4a));
  }
  // Push bar
  parts.push(coloredBox(1.15, 0.12, 0.12, 0, 0.62, s.len / 2 + 0.16, TRIM));
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(0.1, 0.6, 0.1, sx * 0.44, 0.58, s.len / 2 + 0.16, TRIM));
  }
}

function buildSedan(s, color, o = {}) {
  const parts = [];
  const L = s.len, W = s.wid;
  const g = s.wheelR * 0.8;
  const bodyH = 0.66;
  const belt = g + bodyH;

  parts.push(shapedBox(W, bodyH, L, 0, g + bodyH / 2, 0, color, { front: -0.18, back: -0.05 }));
  // Bonnet and boot creases
  parts.push(coloredBox(W - 0.26, 0.05, L * 0.2, 0, belt + 0.02, L * 0.33, color));
  parts.push(coloredBox(W - 0.3, 0.04, L * 0.15, 0, belt + 0.015, -L * 0.35, color));
  addCabin(parts, {
    z: -0.32, len: L * 0.48, wid: W - 0.14, y0: belt - 0.02,
    h: s.height - belt - 0.04, color, topD: 0.82, front: -0.26, back: 0.28,
    glassH: 0.64, pillars: [0.04],
  });
  // Chrome beltline
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(0.03, 0.04, L * 0.6, sx * (W / 2 + 0.005), belt - 0.14, 0, CHROME));
  }
  addBumpers(parts, s, g, { y: g + 0.13, h: 0.24 });
  addLights(parts, s, belt);
  addMirrors(parts, s, belt, 0.6);
  if (o.taxi) addTaxiKit(parts, s, color);
  if (o.police) addPoliceKit(parts, s, color, belt);
  return parts;
}

function buildCoupe(s, color) {
  const parts = [];
  const L = s.len, W = s.wid;
  const g = s.wheelR * 0.8;
  const bodyH = 0.6;
  const belt = g + bodyH;

  parts.push(shapedBox(W, bodyH, L, 0, g + bodyH / 2, 0, color, { front: -0.26, back: -0.1 }));
  // Long doors, fastback roofline
  addCabin(parts, {
    z: -0.42, len: L * 0.44, wid: W - 0.14, y0: belt - 0.02,
    h: s.height - belt - 0.04, color, topD: 0.62, front: -0.34, back: 0.55,
    glassH: 0.6, roofW: 0.9,
  });
  // Shoulder line
  parts.push(coloredBox(W - 0.2, 0.05, L * 0.24, 0, belt + 0.02, L * 0.34, color));
  // Ducktail
  parts.push(coloredBox(W * 0.94, 0.09, 0.28, 0, belt + 0.03, -L / 2 + 0.18, color));
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(0.03, 0.06, L * 0.58, sx * (W / 2 + 0.005), g + 0.18, 0, TRIM));
    parts.push(coloredBox(0.06, 0.16, L * 0.5, sx * (W / 2 - 0.02), g + 0.05, 0, TRIM));
  }
  addBumpers(parts, s, g, { y: g + 0.12, h: 0.22 });
  addLights(parts, s, belt, { hw: 0.44, hh: 0.12, grilleW: 0.5, grilleH: 0.12 });
  addMirrors(parts, s, belt, 0.52);
  return parts;
}

function buildMuscle(s, color) {
  const parts = [];
  const L = s.len, W = s.wid;
  const g = s.wheelR * 0.8;
  const bodyH = 0.62;
  const belt = g + bodyH;

  parts.push(shapedBox(W, bodyH, L, 0, g + bodyH / 2, 0, color, { front: -0.22, back: -0.08 }));
  // Very long bonnet with a scoop
  parts.push(coloredBox(0.72, 0.16, 0.95, 0, belt + 0.07, L * 0.3, TRIM));
  parts.push(coloredBox(0.5, 0.06, 0.5, 0, belt + 0.17, L * 0.3 + 0.1, 0x0c0c0c));
  // Chopped, fastback cabin set well back
  addCabin(parts, {
    z: -0.58, len: L * 0.36, wid: W - 0.16, y0: belt - 0.02,
    h: s.height - belt - 0.04, color, topD: 0.66, front: -0.16, back: 0.42,
    glassH: 0.58, roofW: 0.9,
  });
  // Ducktail spoiler
  parts.push(coloredBox(W * 0.98, 0.09, 0.34, 0, belt + 0.03, -L / 2 + 0.22, color));
  // Side exhausts
  for (const sx of [-1, 1]) {
    parts.push(coloredCylZ(0.055, 1.1, sx * (W / 2 + 0.02), 0.38, -L * 0.28, CHROME, 8));
  }
  // Wide rear haunches
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(0.07, 0.34, 1.35, sx * (W / 2 + 0.01), g + 0.3, -L * 0.32, color));
  }
  addBumpers(parts, s, g, { y: g + 0.13, h: 0.22 });
  addLights(parts, s, belt, { hw: 0.34, hh: 0.16, grilleW: 0.56, grilleH: 0.2 });
  addMirrors(parts, s, belt, 0.45);
  return parts;
}

function buildSports(s, color) {
  const parts = [];
  const L = s.len, W = s.wid;
  const g = s.wheelR * 0.8;
  const bodyH = 0.48;
  const belt = g + bodyH;

  // Long, low wedge nose
  parts.push(shapedBox(W, bodyH, L, 0, g + bodyH / 2, 0, color, { front: -0.62, back: -0.14 }));
  addCabin(parts, {
    z: -0.2, len: L * 0.38, wid: W - 0.16, y0: belt - 0.02,
    h: s.height - belt - 0.04, color, topD: 0.55, front: -0.36, back: 0.34,
    glassH: 0.55, roofW: 0.88,
  });
  // Bonnet vents
  parts.push(coloredBox(0.7, 0.03, 0.5, 0, belt + 0.01, L * 0.32, TRIM));
  // Rear spoiler lip
  parts.push(coloredBox(W * 0.9, 0.06, 0.3, 0, belt + 0.04, -L / 2 + 0.18, color));
  // Front splitter and side skirts
  parts.push(coloredBox(W * 0.96, 0.07, 0.36, 0, g - 0.02, L / 2 - 0.12, TRIM));
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(0.07, 0.1, L * 0.52, sx * (W / 2 + 0.005), g + 0.02, 0, TRIM));
  }
  addBumpers(parts, s, g, { y: g + 0.1, h: 0.18 });
  addLights(parts, s, belt, { hw: 0.46, hh: 0.1, grilleW: 0.5, grilleH: 0.12 });
  addMirrors(parts, s, belt, 0.55);
  return parts;
}

function buildSupercar(s, color) {
  const parts = [];
  const L = s.len, W = s.wid;
  const g = s.wheelR * 0.8;
  const bodyH = 0.42;
  const belt = g + bodyH;

  // Razor-flat wedge body
  parts.push(shapedBox(W, bodyH, L, 0, g + bodyH / 2, 0, color, { front: -0.85, back: -0.3 }));
  addCabin(parts, {
    z: -0.22, len: L * 0.32, wid: W - 0.2, y0: belt - 0.02,
    h: s.height - belt - 0.04, color, topD: 0.45, front: -0.42, back: 0.36,
    glassH: 0.55, roofW: 0.86,
  });
  // Side air intakes ahead of the rear wheels
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(0.05, 0.2, 0.8, sx * (W / 2 + 0.005), belt - 0.16, -0.7, TRIM));
    parts.push(coloredBox(0.05, 0.05, 0.8, sx * (W / 2 + 0.01), belt - 0.05, -0.7, CHROME));
    parts.push(coloredBox(0.08, 0.09, L * 0.4, sx * (W / 2 - 0.01), g + 0.04, 0.1, TRIM));
  }
  // Rear wing on twin struts
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(0.08, 0.34, 0.2, sx * 0.68, belt + 0.2, -L / 2 + 0.42, TRIM));
  }
  parts.push(coloredBox(W * 0.92, 0.06, 0.46, 0, belt + 0.38, -L / 2 + 0.44, color));
  parts.push(coloredBox(W * 0.92, 0.03, 0.1, 0, belt + 0.42, -L / 2 + 0.22, TRIM));
  // Diffuser and splitter
  parts.push(coloredBox(W * 0.86, 0.16, 0.3, 0, g - 0.02, -L / 2 + 0.16, TRIM));
  parts.push(coloredBox(W * 0.94, 0.05, 0.42, 0, g - 0.03, L / 2 - 0.14, TRIM));
  addLights(parts, s, belt, { hw: 0.44, hh: 0.08, grilleW: 0.56, grilleH: 0.08, plate: false });
  addMirrors(parts, s, belt, 0.5);
  return parts;
}

function buildSuv(s, color) {
  const parts = [];
  const L = s.len, W = s.wid;
  const g = s.wheelR * 0.8;
  const bodyH = 0.86;
  const belt = g + bodyH;

  parts.push(shapedBox(W, bodyH, L, 0, g + bodyH / 2, 0, color, { front: -0.1, back: -0.04 }));
  addCabin(parts, {
    z: -0.1, len: L * 0.66, wid: W - 0.12, y0: belt - 0.02,
    h: s.height - belt - 0.04, color, topD: 0.94, front: -0.08, back: 0.03,
    glassH: 0.75, roofW: 0.95, pillars: [-0.22, 0.22],
  });
  // Roof rails
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(0.08, 0.08, L * 0.52, sx * (W / 2 - 0.22), s.height + 0.03, -0.1, TRIM));
  }
  // Chunky bumpers, skid plates and cladding
  addBumpers(parts, s, g, { y: g + 0.18, h: 0.36, d: 0.28 });
  parts.push(coloredBox(W * 0.7, 0.05, 0.2, 0, g + 0.02, L / 2 - 0.02, CHROME));
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(0.06, 0.24, L * 0.72, sx * (W / 2 + 0.005), g + 0.18, 0, TRIM));
    for (const z of [s.axleF, s.axleR]) {
      parts.push(coloredBox(0.08, 0.34, 1.15, sx * (W / 2 + 0.02), g + 0.32, z, TRIM));
    }
  }
  // Tailgate spare-wheel hump
  parts.push(coloredBox(0.62, 0.62, 0.14, 0, belt + 0.1, -L / 2 - 0.03, color));
  addLights(parts, s, belt, { hw: 0.3, hh: 0.26, y: belt - 0.26, grilleW: 0.34, grilleH: 0.22 });
  addMirrors(parts, s, belt, 0.7);
  return parts;
}

function buildPickup(s, color) {
  const parts = [];
  const L = s.len, W = s.wid;
  const g = s.wheelR * 0.8;
  const bodyH = 0.6;
  const belt = g + bodyH;

  parts.push(shapedBox(W, bodyH, L, 0, g + bodyH / 2, 0, color, { front: -0.2, back: -0.02 }));
  // Raised bonnet
  parts.push(coloredBox(W - 0.22, 0.12, 1.15, 0, belt + 0.06, L * 0.36, color));
  parts.push(coloredBox(W - 0.5, 0.03, 0.9, 0, belt + 0.13, L * 0.36, TRIM));
  // Cab
  addCabin(parts, {
    z: 0.52, len: L * 0.32, wid: W - 0.12, y0: belt - 0.02,
    h: s.height - belt - 0.12, color, topD: 0.92, front: -0.12, back: 0.02,
    glassH: 0.68, roofW: 0.95,
  });
  // Open bed: floor, side walls, tailgate
  const bedZ = -1.55, bedLen = 2.35, wallH = 0.56;
  parts.push(coloredBox(W - 0.28, 0.05, bedLen, 0, belt + 0.02, bedZ, TRIM));
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(0.14, wallH, bedLen, sx * (W / 2 - 0.07), belt + wallH / 2, bedZ, color));
    parts.push(coloredBox(0.16, 0.05, bedLen, sx * (W / 2 - 0.07), belt + wallH + 0.02, bedZ, CHROME));
  }
  parts.push(coloredBox(W, wallH, 0.12, 0, belt + wallH / 2, -L / 2 + 0.07, color));
  parts.push(coloredBox(W * 0.5, 0.06, 0.04, 0, belt + wallH - 0.06, -L / 2 - 0.005, CHROME));
  // Step bars
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(0.12, 0.08, L * 0.3, sx * (W / 2 + 0.04), g + 0.08, 0.35, TRIM));
  }
  addBumpers(parts, s, g, { y: g + 0.16, h: 0.3, d: 0.24 });
  addLights(parts, s, belt, { hw: 0.3, hh: 0.22, y: belt - 0.2, grilleW: 0.5, grilleH: 0.2 });
  addMirrors(parts, s, belt, 0.9);
  return parts;
}

function buildVan(s, color) {
  const parts = [];
  const L = s.len, W = s.wid;
  const g = s.wheelR * 0.8;
  const top = s.height - 0.1;

  // One tall slab with a raked nose
  parts.push(shapedBox(W, top - g, L, 0, g + (top - g) / 2, 0, color, { front: -0.55 }));
  // Windscreen
  parts.push(shapedBox(W - 0.26, 0.62, 0.07, 0, 1.72, L / 2 - 0.28, GLASS, { front: -0.32 }));
  // Cab side windows
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(0.06, 0.5, 0.95, sx * (W / 2 - 0.005), 1.7, 1.5, GLASS));
  }
  // Rear door windows + seams
  parts.push(coloredBox(W - 0.4, 0.42, 0.06, 0, 1.72, -L / 2 - 0.01, GLASS));
  parts.push(coloredBox(0.05, top - g - 0.2, 0.05, 0, 1.0, -L / 2 - 0.015, TRIM));
  // Roof ribs
  for (const z of [-1.4, -0.2, 1.0]) {
    parts.push(coloredBox(W - 0.2, 0.04, 0.09, 0, top + 0.01, z, color));
  }
  // Side rubbing strip
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(0.03, 0.12, L * 0.9, sx * (W / 2 + 0.005), g + 0.35, 0, TRIM));
  }
  addBumpers(parts, s, g, { y: g + 0.16, h: 0.3, d: 0.22 });
  addLights(parts, s, g + 0.95, { hw: 0.34, hh: 0.2, grilleW: 0.4, grilleH: 0.2 });
  addMirrors(parts, s, 1.45, 1.9);
  return parts;
}

function buildBus(s, color) {
  const parts = [];
  const L = s.len, W = s.wid;
  const g = s.wheelR * 0.8;
  const top = s.height - 0.16;

  parts.push(shapedBox(W, top - g, L, 0, g + (top - g) / 2, 0, color, { front: -0.5 }));
  // Long side window strip
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(0.05, 0.62, L - 2.1, sx * (W / 2 - 0.005), 2.32, -0.15, GLASS));
  }
  // Window pillars
  const n = Math.floor((L - 2.1) / 1.45);
  for (let i = 0; i <= n; i++) {
    const z = -L / 2 + 1.0 + i * ((L - 2.0) / n);
    for (const sx of [-1, 1]) {
      parts.push(coloredBox(0.07, 0.68, 0.1, sx * (W / 2 + 0.005), 2.32, z, color));
    }
  }
  // Huge raked windscreen and destination sign
  parts.push(shapedBox(W - 0.24, 1.05, 0.07, 0, 2.18, L / 2 - 0.22, GLASS, { front: -0.3 }));
  parts.push(coloredBox(W - 0.5, 0.26, 0.06, 0, 2.86, L / 2 - 0.32, 0xffb21e));
  parts.push(coloredBox(W - 0.6, 0.1, 0.07, 0, 2.86, L / 2 - 0.31, 0x1b1b1e));
  // Passenger door on the kerb side
  parts.push(coloredBox(0.04, 1.85, 0.95, W / 2 + 0.008, 1.28, 2.55, TRIM));
  parts.push(coloredBox(0.05, 0.5, 0.8, W / 2 + 0.012, 1.9, 2.55, GLASS));
  // Roof air-conditioning pod
  parts.push(coloredBox(1.25, 0.22, 2.1, 0, s.height + 0.05, -0.4, 0xd9d9d9));
  // Skirt, bumpers, lamps
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(0.04, 0.28, L - 1.2, sx * (W / 2 + 0.005), g + 0.18, 0, TRIM));
  }
  addBumpers(parts, s, g, { y: g + 0.2, h: 0.34, d: 0.26 });
  addLights(parts, s, 0.98, { hw: 0.42, hh: 0.24, y: 0.95 });
  addMirrors(parts, s, 2.3, L / 2 - 0.9);
  return parts;
}

function buildLimo(s, color) {
  const parts = [];
  const L = s.len, W = s.wid;
  const g = s.wheelR * 0.8;
  const bodyH = 0.66;
  const belt = g + bodyH;

  parts.push(shapedBox(W, bodyH, L, 0, g + bodyH / 2, 0, color, { front: -0.16, back: -0.04 }));
  // Very long, flat passenger cabin with extra windows
  addCabin(parts, {
    z: -0.5, len: L * 0.52, wid: W - 0.14, y0: belt - 0.02,
    h: s.height - belt - 0.04, color, topD: 0.94, front: -0.18, back: 0.18,
    glassH: 0.6, pillars: [-0.5, 0.0, 0.5], roofW: 0.95,
  });
  // Chrome waistline and roofline
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(0.03, 0.05, L * 0.86, sx * (W / 2 + 0.005), belt - 0.16, 0, CHROME));
    parts.push(coloredBox(0.03, 0.04, L * 0.5, sx * (W / 2 + 0.005), s.height - 0.05, -0.35, CHROME));
  }
  // Boot lid and bonnet
  parts.push(coloredBox(W - 0.3, 0.05, L * 0.16, 0, belt + 0.02, -L * 0.4, color));
  parts.push(coloredBox(W - 0.3, 0.05, L * 0.18, 0, belt + 0.02, L * 0.36, color));
  addBumpers(parts, s, g, { y: g + 0.13, h: 0.24 });
  addLights(parts, s, belt, { hw: 0.44, hh: 0.12, grilleW: 0.5, grilleH: 0.12 });
  addMirrors(parts, s, belt, 1.0);
  // Little roof antenna
  parts.push(coloredCylZ(0.02, 0.3, 0, s.height + 0.14, -L * 0.18, CHROME, 5));
  return parts;
}

function buildTruck(s, color) {
  const parts = [];
  const L = s.len, W = s.wid;
  const g = s.wheelR * 0.8;
  const cabTop = 2.35;
  const boxTop = s.height;

  // Chassis rails
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(0.16, 0.22, L - 0.5, sx * 0.72, g, 0, TRIM));
  }
  // Cab with a raked windscreen
  parts.push(shapedBox(W, cabTop - g, 1.75, 0, g + (cabTop - g) / 2, L / 2 - 0.9, color, { front: -0.34 }));
  parts.push(shapedBox(W - 0.3, 0.8, 0.08, 0, 1.8, L / 2 - 0.12, GLASS, { front: -0.3 }));
  for (const sx of [-1, 1]) {
    parts.push(coloredBox(0.06, 0.55, 1.0, sx * (W / 2 - 0.005), 1.78, L / 2 - 0.85, GLASS));
  }
  // Cargo box
  parts.push(coloredBox(W, boxTop - 0.55, 5.0, 0, 0.55 + (boxTop - 0.55) / 2, -1.25, 0xe8e6e0));
  // Box ribs and coloured lower band
  for (let i = 0; i < 6; i++) {
    parts.push(coloredBox(W + 0.04, boxTop - 0.7, 0.08, 0, 0.62 + (boxTop - 0.7) / 2, -3.55 + i * 0.95, 0xd2d0c8));
  }
  parts.push(coloredBox(W + 0.03, 0.5, 5.0, 0, 0.8, -1.25, color));
  // Rear roller door
  parts.push(coloredBox(W - 0.1, boxTop - 0.75, 0.06, 0, 0.6 + (boxTop - 0.75) / 2, -L / 2 - 0.02, 0xcfcdc6));
  // Cab roof deflector
  parts.push(shapedBox(W - 0.2, 0.35, 0.8, 0, cabTop + 0.17, L / 2 - 1.35, color, { front: -0.25 }));
  // Grille, bumper, lamps, mirrors, exhaust stack
  parts.push(coloredBox(W - 0.3, 0.5, 0.08, 0, 1.0, L / 2 - 0.02, TRIM));
  for (let i = 0; i < 4; i++) parts.push(coloredBox(W - 0.4, 0.05, 0.06, 0, 0.82 + i * 0.11, L / 2 + 0.01, CHROME));
  addBumpers(parts, s, g, { y: g + 0.2, h: 0.42, d: 0.3, color: 0x3a3d42 });
  addLights(parts, s, 1.2, { hw: 0.4, hh: 0.22, y: 1.0 });
  addMirrors(parts, s, 2.2, L / 2 - 0.2);
  parts.push(coloredCylX(0.09, 0.28, 0, 2.35, L / 2 - 1.5, CHROME, 8));
  parts.push(coloredCylZ(0.07, 1.5, -W / 2 + 0.1, 1.5, L / 2 - 1.55, CHROME, 8));
  return parts;
}

function buildTaxi(s, color) {
  return buildSedan(s, color, { taxi: true });
}

function buildPolice(s, color) {
  return buildSedan(s, color, { police: true, chrome: false });
}

/* -------------------------------------------------------------- the roster */

/**
 * The vehicle registry. Every class has its own physics spec, colour palette,
 * traffic weight and a geometry builder that draws a distinct silhouette.
 * Speeds are world units per second (1 unit ~= 1 m).
 */
export const VEHICLES = {
  hatch: {
    id: 'hatch', name: 'Pony Hatch', archetype: 'Hatchback',
    weight: 20,
    colors: [0x2e7f8a, 0xd23b3b, 0xe8e2d0, 0x8fe03a, 0xd06a2a, 0x2e4f8a],
    spec: { len: 3.6, wid: 1.7, height: 1.52, accel: 10.5, top: 27, grip: 6.8, mass: 0.85, wheelR: 0.31, wheelW: 0.24, axleF: 1.2, axleR: -1.15 },
    build: buildHatch,
  },
  sedan: {
    id: 'sedan', name: 'Meridian', archetype: 'Sedan',
    weight: 24,
    colors: [0xb02a2a, 0x1e3f8a, 0xdedede, 0x222222, 0x2f6b3a, 0x8a6a1e, 0x7a7a7a, 0x6a2f6b],
    spec: { len: 4.5, wid: 1.86, height: 1.45, accel: 11, top: 30, grip: 6.2, mass: 1, wheelR: 0.36, wheelW: 0.26, axleF: 1.45, axleR: -1.45 },
    build: buildSedan,
  },
  coupe: {
    id: 'coupe', name: 'Vesper Coupe', archetype: 'Coupe',
    weight: 8,
    colors: [0xc41e3a, 0x15161a, 0xece9e2, 0x1e3f8a, 0xb8bcc2],
    spec: { len: 4.35, wid: 1.88, height: 1.3, accel: 13, top: 34, grip: 6.9, mass: 0.95, wheelR: 0.34, wheelW: 0.27, axleF: 1.42, axleR: -1.4 },
    build: buildCoupe,
  },
  muscle: {
    id: 'muscle', name: 'Vandal 440', archetype: 'Muscle car',
    weight: 6,
    colors: [0xd2601e, 0xa81f24, 0x141414, 0x2f5d34, 0x5b2a6b, 0xe0b020],
    spec: { len: 4.95, wid: 2.0, height: 1.32, accel: 17, top: 41, grip: 5.2, mass: 1.1, wheelR: 0.39, wheelW: 0.3, wheelRr: 0.42, wheelWr: 0.4, axleF: 1.55, axleR: -1.55 },
    build: buildMuscle,
  },
  sports: {
    id: 'sports', name: 'Volante', archetype: 'Sports car',
    weight: 5,
    colors: [0xd42a2a, 0xf0c020, 0xece9e2, 0x1e3f8a, 0x15161a, 0x2fa84f],
    spec: { len: 4.25, wid: 1.95, height: 1.1, accel: 16.5, top: 43, grip: 7.5, mass: 0.9, wheelR: 0.33, wheelW: 0.3, axleF: 1.4, axleR: -1.35 },
    build: buildSports,
  },
  supercar: {
    id: 'supercar', name: 'Vulcano GT', archetype: 'Supercar',
    weight: 0.8,
    colors: [0xffc21e, 0xd21f2c, 0x8fe03a, 0x22c7d6, 0xf2f2f2, 0xff6a1e],
    spec: { len: 4.65, wid: 2.08, height: 0.95, accel: 22, top: 55, grip: 8.6, mass: 0.92, wheelR: 0.32, wheelW: 0.34, axleF: 1.5, axleR: -1.5 },
    build: buildSupercar,
  },
  suv: {
    id: 'suv', name: 'Colossus', archetype: 'SUV',
    weight: 10,
    colors: [0x141414, 0xece9e2, 0x2f4a34, 0x6f7377, 0x1e2f4a, 0x7a5a34],
    spec: { len: 4.85, wid: 2.0, height: 1.95, accel: 9, top: 28, grip: 5.9, mass: 1.5, wheelR: 0.46, wheelW: 0.32, axleF: 1.55, axleR: -1.55 },
    build: buildSuv,
  },
  pickup: {
    id: 'pickup', name: 'Buckshot', archetype: 'Pickup',
    weight: 7,
    colors: [0xb02a2a, 0xece9e2, 0x1e3f8a, 0x6b4a2f, 0x141414, 0x2f6b3a],
    spec: { len: 5.3, wid: 1.98, height: 1.8, accel: 9.5, top: 29, grip: 5.6, mass: 1.35, wheelR: 0.45, wheelW: 0.32, axleF: 1.75, axleR: -1.75 },
    build: buildPickup,
  },
  van: {
    id: 'van', name: 'Courier', archetype: 'Van',
    weight: 9,
    colors: [0xece9e2, 0xb8bcc2, 0x2e5a8a, 0xd8cfae, 0x7a5a34, 0x2f6b3a],
    spec: { len: 5.2, wid: 2.0, height: 2.2, accel: 8, top: 24, grip: 5.0, mass: 1.35, wheelR: 0.38, wheelW: 0.28, axleF: 1.75, axleR: -1.75 },
    build: buildVan,
  },
  bus: {
    id: 'bus', name: 'Metro Line', archetype: 'Bus',
    weight: 1.2,
    colors: [0xe8e2d0, 0xc23b2a, 0x2e5a8a, 0xd8a020],
    spec: { len: 9.6, wid: 2.45, height: 3.0, accel: 5.2, top: 21, grip: 4.4, mass: 3.4, wheelR: 0.52, wheelW: 0.36, axleF: 3.2, axleR: -3.1, track: 1.1, steer: 0.55 },
    build: buildBus,
  },
  limo: {
    id: 'limo', name: 'Regent Stretch', archetype: 'Limousine',
    weight: 0.8,
    colors: [0x101014, 0xece9e2, 0xb8bcc2, 0x1a2340],
    spec: { len: 7.6, wid: 1.98, height: 1.55, accel: 9.5, top: 32, grip: 6.0, mass: 1.6, wheelR: 0.38, wheelW: 0.28, axleF: 2.6, axleR: -2.6, steer: 0.85 },
    build: buildLimo,
  },
  taxi: {
    id: 'taxi', name: 'Fridah Cab', archetype: 'Taxi',
    weight: 8,
    colors: [0xf2c81e],
    spec: { len: 4.5, wid: 1.86, height: 1.5, accel: 11.5, top: 30, grip: 6.4, mass: 1, wheelR: 0.36, wheelW: 0.26, axleF: 1.45, axleR: -1.45 },
    build: buildTaxi,
  },
  police: {
    id: 'police', name: 'Patrol Interceptor', archetype: 'Police cruiser',
    weight: 0,
    colors: [0x1a2b4a],
    spec: { len: 4.7, wid: 1.92, height: 1.48, accel: 15.5, top: 38, grip: 7.2, mass: 1.05, wheelR: 0.37, wheelW: 0.29, axleF: 1.5, axleR: -1.5 },
    build: buildPolice,
  },
  truck: {
    id: 'truck', name: 'Mammoth Hauler', archetype: 'Box truck',
    weight: 2.5,
    colors: [0xece9e2, 0xb02a2a, 0x2e5a8a, 0x6f7377, 0x2f6b3a],
    spec: { len: 7.4, wid: 2.35, height: 3.3, accel: 6, top: 22, grip: 4.6, mass: 3.0, wheelR: 0.55, wheelW: 0.38, axleF: 2.45, axleR: -2.35, track: 1.0, steer: 0.6 },
    build: buildTruck,
  },
};

/** Legacy alias: existing code reads `car.spec`, keyed by class id. */
export const CAR_SPECS = {};
for (const v of Object.values(VEHICLES)) CAR_SPECS[v.id] = v.spec;

const VEHICLE_LIST = Object.values(VEHICLES);
const TRAFFIC_TOTAL = VEHICLE_LIST.reduce((sum, v) => sum + v.weight, 0);

/** Weighted random traffic class. Supercars, limos and buses are rare. */
export function randomVehicleType() {
  let r = Math.random() * TRAFFIC_TOTAL;
  for (const v of VEHICLE_LIST) {
    if (v.weight <= 0) continue;
    r -= v.weight;
    if (r <= 0) return v.id;
  }
  return 'sedan';
}

/** A body colour from the class palette. */
export function vehicleColor(type) {
  const v = VEHICLES[type] || VEHICLES.sedan;
  return pick(v.colors);
}

export function carBodyGeometry(type, color) {
  const v = VEHICLES[type] || VEHICLES.sedan;
  const parts = v.build(v.spec, color);
  return mergeGeometries(parts);
}

/* ---------------------------------------------------------------- wheels */

const WHEEL_CACHE = new Map();
let WHEEL_MAT = null;

function wheelGeometryFor(r, w) {
  const key = r.toFixed(3) + ':' + w.toFixed(3);
  let g = WHEEL_CACHE.get(key);
  if (g) return g;
  const rim = w + 0.02;
  const tyre = coloredCylX(r, w, 0, 0, 0, 0x151515, 14);
  const hub = coloredCylX(r * 0.64, rim, 0, 0, 0, 0xc0c5cc, 12);
  const cap = coloredCylX(r * 0.22, rim + 0.03, 0, 0, 0, 0x2a2d33, 8);
  g = mergeGeometries([tyre, hub, cap]);
  WHEEL_CACHE.set(key, g);
  return g;
}

function wheelMaterial() {
  if (!WHEEL_MAT) WHEEL_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.42 });
  return WHEEL_MAT;
}

let PED_GEO = null;

function pedGeometry() {
  if (PED_GEO) return PED_GEO;
  const parts = [
    coloredCapsule(0.12, 0.48, -0.13, 0.34, 0, 0x263044),
    coloredCapsule(0.12, 0.48, 0.13, 0.34, 0, 0x263044),
    coloredCapsule(0.27, 0.42, 0, 1.03, 0, 0xffffff),
    coloredCapsule(0.075, 0.38, -0.31, 1.06, 0, 0xffffff),
    coloredCapsule(0.075, 0.38, 0.31, 1.06, 0, 0xffffff),
    paint(new THREE.SphereGeometry(0.19, 12, 8).translate(0, 1.57, 0), 0xc99a76),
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
  constructor(scene, world, type = 'sedan', color = null, x = 0, z = 0, rot = 0) {
    const v = VEHICLES[type] || VEHICLES.sedan;
    const s = v.spec;
    this.world = world;
    this.type = v.id;
    this.name = v.name;
    this.displayName = v.name;
    this.archetype = v.archetype;
    this.spec = s;
    this.color = color == null ? vehicleColor(v.id) : color;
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
    this.isPolice = v.id === 'police';
    this.stolen = false;
    this.sirenPhase = 0;
    this.home = null;        // set for showroom cars: { x, z, rot }
    this.colR = clamp(s.wid / 2 + 0.08, 1.0, 1.32);

    this.group = new THREE.Group();
    const bodyGeo = carBodyGeometry(v.id, this.color);
    this.bodyMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.28, clearcoat: 0.62, clearcoatRoughness: 0.12, reflectivity: 0.72 });
    this.body = new THREE.Mesh(bodyGeo, this.bodyMat);
    this.body.castShadow = true;
    this.body.receiveShadow = true;
    this.group.add(this.body);

    // Wheels: radius/width and axle positions come from the spec
    const wm = wheelMaterial();
    const wgF = wheelGeometryFor(s.wheelR, s.wheelW);
    const wgR = wheelGeometryFor(s.wheelRr ?? s.wheelR, s.wheelWr ?? s.wheelW);
    const trackF = s.track ?? s.wid / 2 + 0.05;
    const trackR = s.trackR ?? trackF;
    this.frontWheels = new THREE.Group();
    this.frontWheels.position.set(0, s.wheelR, s.axleF ?? s.len * 0.32);
    this.rearWheels = new THREE.Group();
    this.rearWheels.position.set(0, (s.wheelRr ?? s.wheelR), s.axleR ?? -s.len * 0.32);
    this.wheelMeshes = [];
    this.frontWheelMeshes = [];
    for (const sx of [-1, 1]) {
      const wf = new THREE.Mesh(wgF, wm);
      wf.position.set(sx * trackF, 0, 0);
      wf.rotation.order = 'YXZ';
      wf.castShadow = true;
      this.frontWheels.add(wf);
      this.frontWheelMeshes.push(wf);
      this.wheelMeshes.push(wf);
      const wr = new THREE.Mesh(wgR, wm);
      wr.position.set(sx * trackR, 0, 0);
      wr.rotation.order = 'YXZ';
      wr.castShadow = true;
      this.rearWheels.add(wr);
      this.wheelMeshes.push(wr);
    }
    this.group.add(this.frontWheels, this.rearWheels);

    if (this.isPolice) {
      this.lightBarMat = new THREE.MeshStandardMaterial({ color: 0xff0000, emissive: 0xff0000, emissiveIntensity: 3.2, roughness: 0.16, metalness: 0.15 });
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.14, 0.3), this.lightBarMat);
      bar.position.set(0, s.height + 0.1, -0.3);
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

    // Steering (long vehicles turn more slowly)
    const speedRatio = clamp(Math.abs(this.vLong) / s.top, 0, 1);
    const steerRate = 2.5 * (s.steer ?? 1) * (1 - speedRatio * 0.55);
    this.heading += steer * steerRate * Math.sign(this.vLong || 1) * clamp(Math.abs(this.vLong) / 7, 0, 1) * dt;
    this.heading = wrapAngle(this.heading);

    // Recompose velocity
    const nf = this.forward;
    const nr = { x: nf.z, z: -nf.x };
    this.vel.x = nf.x * this.vLong + nr.x * this.vLat;
    this.vel.z = nf.z * this.vLong + nr.z * this.vLat;

    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    // Collision with static world (sample circles along the body)
    let impact = 0;
    const half = s.len * 0.5 - 0.55;
    const count = Math.max(3, Math.ceil(s.len / 1.7));
    const step = (half * 2) / (count - 1);
    for (let i = 0; i < count; i++) {
      const off = -half + i * step;
      const cx = this.pos.x + nf.x * off;
      const cz = this.pos.z + nf.z * off;
      const tmp = { x: cx, z: cz };
      const hit = this.world.resolveCircle(tmp, this.colR);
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
    this.wheelSpin += this.vLong * dt * 2.4;
    for (const w of this.frontWheelMeshes) w.rotation.y = this.wheelsAngle;
    for (const w of this.wheelMeshes) w.rotation.x = this.wheelSpin;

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
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.02 }),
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
