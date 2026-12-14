import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { canvas, rand, randInt, pick, chance, makeNoise, SpatialHash, circleVsBox, clamp, lerp } from './utils.js';

export const CITY = {
  cell: 64,
  roadW: 16,
  block: 48,
  n: 11,
  half: 352,      // asphalt plane half size
  land: 404,      // land half size
  water: -0.55,
};

export const WALL_TILE_W = 5.2;
export const WALL_TILE_H = 4.6;

/* ------------------------------------------------------------------ textures */

function noiseFill(g, w, h, base, spread, alpha = 0.06) {
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * spread;
    d[i] = clamp(d[i] + n, 0, 255);
    d[i + 1] = clamp(d[i + 1] + n, 0, 255);
    d[i + 2] = clamp(d[i + 2] + n, 0, 255);
  }
  g.putImageData(img, 0, 0);
}

function makeRoadTexture() {
  const S = 512;
  const c = canvas(S, S);
  const g = c.getContext('2d');
  const px = S / CITY.cell; // 8 px per unit
  g.fillStyle = '#3a3b40';
  g.fillRect(0, 0, S, S);
  noiseFill(g, S, S, 0, 16);

  // Slightly darker wheel tracks in the middle of each lane.
  g.fillStyle = 'rgba(0,0,0,0.10)';
  g.fillRect(-24, 0, 16, S);
  g.fillRect(8, 0, 16, S);

  // Keep the intersection itself free of markings.
  const gap = 9 * px; // 9 units
  // Lane markings: dashed centre lines along both road axes (tile borders).
  g.fillStyle = '#d8c66a';
  for (let y = gap + 8; y < S - gap - 40; y += 76) {
    g.fillRect(-2, y, 4, 40);
    g.fillRect(S - 2, y, 4, 40);
    g.fillRect(y, -2, 40, 4);
    g.fillRect(y, S - 2, 40, 4);
  }
  // Solid white edge lines separating road from kerb.
  g.fillStyle = 'rgba(225,225,225,0.7)';
  const e = 8 * px;
  g.fillRect(e - 2, gap, 4, S - gap * 2);
  g.fillRect(S - e - 2, gap, 4, S - gap * 2);
  g.fillRect(gap, e - 2, S - gap * 2, 4);
  g.fillRect(gap, S - e - 2, S - gap * 2, 4);

  // Zebra crossings on each approach to the junction.
  g.fillStyle = 'rgba(235,235,235,0.55)';
  for (let i = 0; i < 6; i++) {
    const o = gap + 4 + i * 13;
    g.fillRect(-64, o, 128, 8);
    g.fillRect(-64, S - o - 8, 128, 8);
    g.fillRect(o, -64, 8, 128);
    g.fillRect(S - o - 8, -64, 8, 128);
  }

  // Manhole covers / patches for texture variety.
  for (let i = 0; i < 6; i++) {
    g.fillStyle = `rgba(${randInt(20, 45)},${randInt(20, 45)},${randInt(22, 48)},0.55)`;
    const w = rand(10, 40), h = rand(10, 40);
    g.fillRect(rand(0, S), rand(0, S), w, h);
  }

  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeTileTexture(base, line, lineWidth = 2, size = 256, cells = 8) {
  const c = canvas(size, size);
  const g = c.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  noiseFill(g, size, size, 0, 18);
  g.strokeStyle = line;
  g.lineWidth = lineWidth;
  const step = size / cells;
  g.beginPath();
  for (let i = 0; i <= cells; i++) {
    g.moveTo(i * step, 0);
    g.lineTo(i * step, size);
    g.moveTo(0, i * step);
    g.lineTo(size, i * step);
  }
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeGrassTexture() {
  const size = 256;
  const c = canvas(size, size);
  const g = c.getContext('2d');
  g.fillStyle = '#3f6b34';
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 4000; i++) {
    const s = rand(0.5, 1.6);
    g.fillStyle = `rgba(${randInt(50, 120)},${randInt(90, 150)},${randInt(40, 90)},0.5)`;
    g.fillRect(rand(0, size), rand(0, size), s, s);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeSandTexture() {
  const size = 256;
  const c = canvas(size, size);
  const g = c.getContext('2d');
  g.fillStyle = '#d9c089';
  g.fillRect(0, 0, size, size);
  noiseFill(g, size, size, 0, 26);
  const n = makeNoise(7);
  for (let y = 0; y < size; y += 3) {
    for (let x = 0; x < size; x += 3) {
      const v = n(x / 18, y / 18);
      g.fillStyle = `rgba(120,95,55,${v * 0.18})`;
      g.fillRect(x, y, 3, 3);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeWaterTexture() {
  const size = 256;
  const c = canvas(size, size);
  const g = c.getContext('2d');
  g.fillStyle = '#0d4a66';
  g.fillRect(0, 0, size, size);
  const n = makeNoise(21);
  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 2) {
      const v = n(x / 26, y / 26) * 0.5 + n(x / 9, y / 9) * 0.5;
      g.fillStyle = `rgba(${40 + v * 60},${120 + v * 70},${150 + v * 60},${0.35 + v * 0.3})`;
      g.fillRect(x, y, 2, 2);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Facade atlas: albedo + emissive (lit windows only).
 */
function makeFacade(opts) {
  const S = 256;
  const cols = 2, rows = 2;
  const c = canvas(S, S);
  const g = c.getContext('2d');
  const ec = canvas(S, S);
  const eg = ec.getContext('2d');

  g.fillStyle = opts.wall;
  g.fillRect(0, 0, S, S);
  eg.fillStyle = '#000';
  eg.fillRect(0, 0, S, S);

  if (opts.stripes) {
    g.fillStyle = opts.stripeColor || 'rgba(255,255,255,0.06)';
    for (let y = 0; y < S; y += 8) g.fillRect(0, y, S, 3);
  }
  noiseFill(g, S, S, 0, opts.grain ?? 10);

  const cw = S / cols, ch = S / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const x = col * cw + cw * 0.18;
      const y = r * ch + ch * 0.2;
      const w = cw * 0.64;
      const h = ch * 0.55;

      // Frame
      g.fillStyle = opts.frame;
      g.fillRect(x - 3, y - 3, w + 6, h + 6);
      // Glass with slight variation
      const shade = randInt(-18, 12);
      g.fillStyle = `rgb(${clamp(opts.glass[0] + shade, 0, 255)},${clamp(opts.glass[1] + shade, 0, 255)},${clamp(opts.glass[2] + shade, 0, 255)})`;
      g.fillRect(x, y, w, h);
      // Reflection streak
      g.fillStyle = 'rgba(255,255,255,0.10)';
      g.beginPath();
      g.moveTo(x, y + h);
      g.lineTo(x + w * 0.45, y);
      g.lineTo(x + w * 0.7, y);
      g.lineTo(x + w * 0.2, y + h);
      g.closePath();
      g.fill();

      // Lit windows
      if (chance(opts.litChance ?? 0.3)) {
        eg.fillStyle = pick(opts.litColors || ['#ffd27a', '#ffe9b0', '#cfe6ff']);
        eg.fillRect(x, y, w, h);
      }
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  map.colorSpace = THREE.SRGBColorSpace;
  const emi = new THREE.CanvasTexture(ec);
  emi.wrapS = emi.wrapT = THREE.RepeatWrapping;
  emi.colorSpace = THREE.SRGBColorSpace;
  return { map, emissiveMap: emi };
}

const STYLES = {
  glass: {
    wall: '#556c80', frame: '#a8bccb', glass: [48, 80, 104], litChance: 0.34,
    litColors: ['#cfe8ff', '#e8f4ff', '#9fd6ff'], grain: 4,
  },
  concrete: {
    wall: '#9a938a', frame: '#6f6a63', glass: [40, 46, 52], litChance: 0.24,
    litColors: ['#ffd9a0', '#ffe9c4'], grain: 14,
  },
  brick: {
    wall: '#7d3b2e', frame: '#d8cfc0', glass: [36, 40, 46], litChance: 0.2,
    litColors: ['#ffcf87', '#ffdfae'], grain: 18, stripes: true, stripeColor: 'rgba(0,0,0,0.08)',
  },
  house: {
    wall: '#e6d3b3', frame: '#fffaf0', glass: [52, 66, 78], litChance: 0.18,
    litColors: ['#ffca73'], grain: 12, stripes: true, stripeColor: 'rgba(255,255,255,0.12)',
  },
  tower: {
    wall: '#42596d', frame: '#6f8ba0', glass: [34, 58, 78], litChance: 0.42,
    litColors: ['#b9f0ff', '#ffffff', '#7fe0ff'], grain: 3,
  },
};

/* ------------------------------------------------------------------ geometry */

function quadGeo(x1, z1, x2, z2, y0, y1, uScale, vScale, nx, nz, tint) {
  // Vertical quad from (x1,z1) to (x2,z2), spanning y0..y1.
  const dx = x2 - x1, dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  const u = (len / WALL_TILE_W) * uScale;
  const v = ((y1 - y0) / WALL_TILE_H) * vScale;
  const pos = new Float32Array([
    x1, y0, z1,
    x2, y0, z2,
    x2, y1, z2,
    x1, y1, z1,
  ]);
  const nor = new Float32Array([nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz]);
  const uv = new Float32Array([0, 0, u, 0, u, v, 0, v]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const col = new Float32Array(12);
  for (let i = 0; i < 4; i++) {
    col[i * 3] = tint.r;
    col[i * 3 + 1] = tint.g;
    col[i * 3 + 2] = tint.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/** A closed box with vertex colours, used for rooftops and props. */
function solidBox(x, z, w, d, y0, y1, color) {
  const hw = w / 2, hd = d / 2;
  const parts = [
    quadGeo(x - hw, z - hd, x + hw, z - hd, y0, y1, 1, 1, 0, -1, color),
    quadGeo(x + hw, z - hd, x + hw, z + hd, y0, y1, 1, 1, 1, 0, color),
    quadGeo(x + hw, z + hd, x - hw, z + hd, y0, y1, 1, 1, 0, 1, color),
    quadGeo(x - hw, z + hd, x - hw, z - hd, y0, y1, 1, 1, -1, 0, color),
    roofGeo(x, z, w, d, y1, color),
  ];
  return mergeGeometries(parts);
}

function buildingWalls(x, z, w, d, h, uScale = 1, vScale = 1, y0 = 0, tint = null) {
  const hw = w / 2, hd = d / 2;
  const c = tint || new THREE.Color(1, 1, 1);
  const parts = [
    quadGeo(x - hw, z - hd, x + hw, z - hd, y0, h, uScale, vScale, 0, -1, c), // front (-Z)
    quadGeo(x + hw, z - hd, x + hw, z + hd, y0, h, uScale, vScale, 1, 0, c),  // right (+X)
    quadGeo(x + hw, z + hd, x - hw, z + hd, y0, h, uScale, vScale, 0, 1, c),  // back (+Z)
    quadGeo(x - hw, z + hd, x - hw, z - hd, y0, h, uScale, vScale, -1, 0, c), // left (-X)
  ];
  return mergeGeometries(parts);
}

function roofGeo(x, z, w, d, h, color) {
  const hw = w / 2, hd = d / 2;
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array([
    x - hw, h, z - hd,
    x - hw, h, z + hd,
    x + hw, h, z + hd,
    x + hw, h, z - hd,
  ]);
  const nor = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
  const uv = new Float32Array([0, 0, 0, 1, 1, 1, 1, 0]);
  const col = new Float32Array(12);
  for (let i = 0; i < 4; i++) {
    col[i * 3] = color.r;
    col[i * 3 + 1] = color.g;
    col[i * 3 + 2] = color.b;
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/* ---------------------------------------------------------------------- sky */

const SKY_VERT = `
varying vec3 vWorld;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const SKY_FRAG = `
uniform vec3 topColor;
uniform vec3 bottomColor;
uniform vec3 sunColor;
uniform vec3 sunDir;
varying vec3 vWorld;
void main(){
  vec3 dir = normalize(vWorld);
  float h = clamp(dir.y * 1.6 + 0.15, 0.0, 1.0);
  vec3 col = mix(bottomColor, topColor, pow(h, 0.85));
  float sun = max(dot(dir, normalize(sunDir)), 0.0);
  col += sunColor * pow(sun, 220.0) * 2.0;
  col += sunColor * pow(sun, 8.0) * 0.22;
  gl_FragColor = vec4(col, 1.0);
}`;

/* -------------------------------------------------------------------- world */

export class World {
  constructor(scene, quality = 'high') {
    this.scene = scene;
    this.quality = quality;
    this.hash = new SpatialHash(16);
    this.blocks = [];
    this.landmarks = {};
    this.carSpots = [];
    this.pedSpots = [];
    this.lights = [];
    this.timeOfDay = 0.36;
    this.elapsed = 0;

    this.tex = {
      road: makeRoadTexture(),
      sidewalk: makeTileTexture('#7e7b74', 'rgba(60,58,55,0.55)', 2, 256, 4),
      plaza: makeTileTexture('#a39c92', 'rgba(70,66,60,0.5)', 2, 256, 3),
      grass: makeGrassTexture(),
      sand: makeSandTexture(),
      water: makeWaterTexture(),
    };
    this.tex.sidewalk.repeat.set(12, 12);
    this.tex.plaza.repeat.set(16, 16);
    this.tex.grass.repeat.set(10, 10);
    this.tex.sand.repeat.set((CITY.land - CITY.half) / 7, (CITY.land * 2) / 7);
    this.tex.water.repeat.set(60, 60);

    this._buildSky();
    this._buildGround();
    this._buildCity();
    this._buildProps();
    this._buildLights();
    this._buildMinimap();
    this._buildBoundary();
  }

  /* ------------------------------------------------------------------ setup */

  _buildSky() {
    const geo = new THREE.SphereGeometry(1400, 32, 16);
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        topColor: { value: new THREE.Color(0x1a4b8c) },
        bottomColor: { value: new THREE.Color(0xffb37a) },
        sunColor: { value: new THREE.Color(0xffe0a0) },
        sunDir: { value: new THREE.Vector3(0, 1, 0) },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.sky = new THREE.Mesh(geo, this.skyMat);
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    // Stars fade in at night
    const starCount = 900;
    const pos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const u = Math.random() * 2 - 1;
      const t = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const R = 1250;
      pos[i * 3] = Math.cos(t) * r * R;
      pos[i * 3 + 1] = Math.abs(u) * R * 0.9 + 40;
      pos[i * 3 + 2] = Math.sin(t) * r * R;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.starMat = new THREE.PointsMaterial({
      color: 0xdfe9ff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false,
    });
    this.stars = new THREE.Points(sg, this.starMat);
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -1;
    this.sky.add(this.stars);
    this.scene.fog = new THREE.Fog(0xb9c6d6, 180, 620);
  }

  _buildGround() {
    const { land, half, water } = CITY;
    // Ocean
    const waterGeo = new THREE.PlaneGeometry(4000, 4000, 1, 1);
    this.waterMat = new THREE.MeshStandardMaterial({
      map: this.tex.water,
      color: 0x7fd0e8,
      roughness: 0.22,
      metalness: 0.55,
      transparent: true,
      opacity: 0.96,
    });
    const waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    waterMesh.rotation.x = -Math.PI / 2;
    waterMesh.position.y = water;
    waterMesh.receiveShadow = false;
    this.scene.add(waterMesh);
    this.water = waterMesh;

    // Grass landmass under the city
    const landMat = new THREE.MeshStandardMaterial({ map: this.tex.grass, roughness: 0.96, metalness: 0.0 });
    const landMesh = new THREE.Mesh(new THREE.PlaneGeometry(land * 2, land * 2), landMat);
    landMesh.rotation.x = -Math.PI / 2;
    landMesh.position.y = -0.08;
    landMesh.receiveShadow = true;
    this.scene.add(landMesh);

    // Beach strip on the east side
    const beachW = land - half;
    const sandMat = new THREE.MeshStandardMaterial({ map: this.tex.sand, roughness: 0.86, metalness: 0.0 });
    const beach = new THREE.Mesh(new THREE.PlaneGeometry(beachW, land * 2), sandMat);
    beach.rotation.x = -Math.PI / 2;
    beach.position.set(half + beachW / 2, 0.03, 0);
    beach.receiveShadow = true;
    this.scene.add(beach);

    // Asphalt covering the road grid
    this.roadTex = this.tex.road.clone();
    this.roadTex.needsUpdate = true;
    this.roadTex.wrapS = this.roadTex.wrapT = THREE.RepeatWrapping;
    this.roadTex.repeat.set(CITY.n, CITY.n);
    this.roadTex.offset.set(0.5, 0.5);
    this.roadTex.colorSpace = THREE.SRGBColorSpace;
    this.roadTex.anisotropy = 8;
    const roadMat = new THREE.MeshStandardMaterial({ map: this.roadTex, color: 0x9aa0a8, roughness: 0.72, metalness: 0.02, emissive: new THREE.Color(0x121820), emissiveIntensity: 0.12 });
    this.roadMat = roadMat;
    const roads = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, half * 2), roadMat);
    roads.rotation.x = -Math.PI / 2;
    roads.position.y = 0.06;
    roads.receiveShadow = true;
    this.scene.add(roads);

    // Sidewalk plate under every block (merged)
    const sidewalkGeos = [];
    const b = CITY.block;
    for (let i = 0; i < CITY.n - 1; i++) {
      for (let j = 0; j < CITY.n - 1; j++) {
        const { x, z } = this.blockCenter(i, j);
        const g = new THREE.PlaneGeometry(b + 2, b + 2);
        g.rotateX(-Math.PI / 2);
        g.translate(x, 0.16, z);
        sidewalkGeos.push(g);
      }
    }
    this.sidewalkMat = new THREE.MeshStandardMaterial({ map: this.tex.sidewalk, color: 0xb6b5ae, roughness: 0.88, metalness: 0.0, emissive: new THREE.Color(0x11151b), emissiveIntensity: 0.08 });
    const sw = new THREE.Mesh(mergeGeometries(sidewalkGeos), this.sidewalkMat);
    sw.receiveShadow = true;
    this.scene.add(sw);
  }

  blockCenter(i, j) {
    const off = -CITY.half + CITY.cell / 2;
    return { x: off + i * CITY.cell + CITY.cell / 2, z: off + j * CITY.cell + CITY.cell / 2 };
  }

  roadCoord(i) {
    return -CITY.half + CITY.cell / 2 + i * CITY.cell;
  }

  /* ------------------------------------------------------------------- city */

  _buildCity() {
    const n = CITY.n - 1;
    const wallGeos = { glass: [], concrete: [], brick: [], house: [], tower: [] };
    const roofGeos = [];
    const mid = (n - 1) / 2;

    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const { x, z } = this.blockCenter(i, j);
        const dx = Math.abs(i - mid), dz = Math.abs(j - mid);
        const core = Math.max(dx, dz);
        let type;
        if (chance(0.09) && core > 1.5) type = 'park';
        else if (core <= 1.2) type = 'downtown';
        else if (core <= 2.6) type = 'midtown';
        else if (j >= n - 2) type = 'industrial';
        else type = 'suburb';
        const block = { i, j, x, z, type };
        this.blocks.push(block);

        if (type === 'park') this._park(block, roofGeos);
        else if (type === 'downtown') this._downtown(block, wallGeos, roofGeos);
        else if (type === 'midtown') this._midtown(block, wallGeos, roofGeos);
        else if (type === 'industrial') this._industrial(block, wallGeos, roofGeos);
        else this._suburb(block, wallGeos, roofGeos);

        this._collectSpots(block);
      }
    }

    for (const key of Object.keys(wallGeos)) {
      const geos = wallGeos[key];
      if (!geos.length) continue;
      const merged = mergeGeometries(geos);
      const fac = makeFacade(STYLES[key]);
      this['facade_' + key] = fac;
      const mat = new THREE.MeshStandardMaterial({
        map: fac.map,
        emissiveMap: fac.emissiveMap,
        emissive: new THREE.Color(0xffd9a0),
        emissiveIntensity: 0,
        vertexColors: true,
        roughness: 0.58,
        metalness: 0.08,
      });
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = 'buildings-' + key;
      this.scene.add(mesh);
      (this.facadeMats || (this.facadeMats = [])).push(mat);
    }

    if (roofGeos.length) {
      const roofMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.06 });
      const roofMesh = new THREE.Mesh(mergeGeometries(roofGeos), roofMat);
      roofMesh.castShadow = true;
      roofMesh.receiveShadow = true;
      this.scene.add(roofMesh);
    }
  }

  _addBuilding(cx, cz, w, d, h, style, wallGeos, roofGeos, roofColor = 0x555555) {
    const tint = new THREE.Color().setHSL(rand(0, 1), rand(0, 0.32), rand(0.78, 1.06));
    wallGeos[style].push(buildingWalls(cx, cz, w, d, h, 1, 1, 0, tint));
    const c = new THREE.Color(roofColor);
    c.offsetHSL(0, 0, rand(-0.05, 0.05));
    roofGeos.push(roofGeo(cx, cz, w, d, h, c));
    // Rooftop clutter: solid AC / stair housings, not windowed boxes
    if (h > 20) {
      const n = randInt(1, 3);
      for (let k = 0; k < n; k++) {
        const sw = w * rand(0.14, 0.3), sd = d * rand(0.14, 0.3);
        const sh = rand(0.8, 2.0);
        const rx = cx + rand(-w * 0.28, w * 0.28);
        const rz = cz + rand(-d * 0.28, d * 0.28);
        roofGeos.push(solidBox(rx, rz, sw, sd, h, h + sh, new THREE.Color().setHSL(0.6, 0.04, rand(0.28, 0.42))));
      }
    }
    this.hash.insert({ minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, h });
  }

  _downtown(block, wallGeos, roofGeos) {
    const { x, z } = block;
    const towers = randInt(1, 2);
    if (towers === 1) {
      const w = rand(26, 40), d = rand(26, 40);
      const h = rand(48, 105);
      this._addBuilding(x, z, w, d, h, chance(0.34) ? 'tower' : (chance(0.5) ? 'glass' : 'concrete'), wallGeos, roofGeos, 0x3a3f45);
    } else {
      const off = 13;
      for (let k = 0; k < 2; k++) {
        const w = rand(16, 21), d = rand(16, 21);
        const h = rand(30, 78);
        this._addBuilding(x + (k ? off : -off), z + rand(-4, 4), w, d, h, chance(0.3) ? 'concrete' : (chance(0.5) ? 'glass' : 'tower'), wallGeos, roofGeos, 0x3a3f45);
      }
    }
  }

  _midtown(block, wallGeos, roofGeos) {
    const { x, z } = block;
    const style = chance(0.5) ? 'concrete' : 'brick';
    if (chance(0.5)) {
      this._addBuilding(x, z, rand(24, 34), rand(24, 34), rand(16, 38), style, wallGeos, roofGeos, 0x6b5f52);
    } else {
      for (let k = 0; k < 2; k++) {
        this._addBuilding(
          x + (k ? 11 : -11), z + rand(-6, 6),
          rand(14, 19), rand(18, 26), rand(12, 30), style, wallGeos, roofGeos, 0x6b5f52
        );
      }
    }
  }

  _suburb(block, wallGeos, roofGeos) {
    const { x, z } = block;
    const count = randInt(2, 3);
    const colors = [0xb4564f, 0x8a7a5c, 0x5b7a86, 0xc9b07a];
    for (let k = 0; k < count; k++) {
      const w = rand(9, 12), d = rand(9, 12);
      const ox = count === 2 ? (k ? 10 : -10) : (k - 1) * 13;
      this._addBuilding(
        x + ox, z + rand(-8, 8), w, d, rand(5.5, 8.5), 'house', wallGeos, roofGeos, pick(colors)
      );
    }
  }

  _industrial(block, wallGeos, roofGeos) {
    const { x, z } = block;
    this._addBuilding(x, z, rand(26, 38), rand(26, 36), rand(8, 13), 'concrete', wallGeos, roofGeos, 0x5b5f63);
  }

  _park(block, roofGeos) {
    const { x, z } = block;
    const g = new THREE.PlaneGeometry(CITY.block - 4, CITY.block - 4);
    g.rotateX(-Math.PI / 2);
    g.translate(x, 0.22, z);
    const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: this.tex.grass }));
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    block.parkMesh = mesh;
    // Fountain in the middle
    const f = new THREE.Mesh(
      new THREE.CylinderGeometry(4, 4.4, 0.7, 20),
      new THREE.MeshLambertMaterial({ color: 0xb9b2a6 })
    );
    f.position.set(x, 0.5, z);
    f.castShadow = true;
    this.scene.add(f);
    this.hash.insert({ minX: x - 4.4, maxX: x + 4.4, minZ: z - 4.4, maxZ: z + 4.4, h: 1, noSight: true });
  }

  _collectSpots(block) {
    const { x, z } = block;
    const half = CITY.block / 2 - 2;
    // Sidewalk spots for pedestrians
    for (let k = 0; k < 6; k++) {
      const side = randInt(0, 3);
      const t = rand(-half, half);
      const e = half - rand(0, 1.5);
      const px = side === 0 ? x + t : side === 1 ? x + t : side === 2 ? x - e : x + e;
      const pz = side === 0 ? z - e : side === 1 ? z + e : z + t;
      if (!this.isBlocked(px, pz, 0.6)) this.pedSpots.push({ x: px, z: pz });
    }
    // Kerbside parking spots along the surrounding roads
    for (let k = 0; k < 3; k++) {
      const horizontal = chance(0.5);
      const roadIdx = horizontal ? block.j : block.i;
      const rc = this.roadCoord(roadIdx);
      const along = (horizontal ? x : z) + rand(-CITY.cell * 0.3, CITY.cell * 0.3);
      const side = chance(0.5) ? 1 : -1;
      const lane = rc + side * (CITY.roadW / 2 - 1.6);
      const px = horizontal ? along : lane;
      const pz = horizontal ? lane : along;
      if (!this.isBlocked(px, pz, 2.4)) {
        this.carSpots.push({ x: px, z: pz, rot: horizontal ? 0 : Math.PI / 2 });
      }
    }
  }

  /* ------------------------------------------------------------------ props */

  _buildProps() {
    const treeCount = 260;
    const lampCount = 200;
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 3.2, 6);
    trunkGeo.translate(0, 1.6, 0);
    const blades = [];
    for (let k = 0; k < 7; k++) {
      const b = new THREE.BoxGeometry(0.55, 0.08, 2.6);
      b.translate(0, 0, 1.3);
      b.rotateX(-0.32);
      b.rotateY((k / 7) * Math.PI * 2 + rand(-0.1, 0.1));
      blades.push(b);
    }
    const frondGeo = mergeGeometries(blades);
    frondGeo.translate(0, 3.55, 0);
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x6b4a2f });
    const frondMat = new THREE.MeshLambertMaterial({ color: 0x2f6b3a, side: THREE.DoubleSide });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const fronds = new THREE.InstancedMesh(frondGeo, frondMat, treeCount);
    trunks.castShadow = fronds.castShadow = true;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    let idx = 0;
    const place = (x, z) => {
      if (idx >= treeCount) return;
      const sc = rand(0.75, 1.35);
      p.set(x, 0.1, z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand(0, Math.PI * 2));
      s.set(sc, sc * rand(0.85, 1.25), sc);
      m.compose(p, q, s);
      trunks.setMatrixAt(idx, m);
      fronds.setMatrixAt(idx, m);
      idx++;
      this.hash.insert({ minX: x - 0.35, maxX: x + 0.35, minZ: z - 0.35, maxZ: z + 0.35, h: 4, noSight: true });
    };

    // Parks
    for (const b of this.blocks) {
      if (b.type !== 'park') continue;
      for (let k = 0; k < 9; k++) {
        const a = rand(0, Math.PI * 2), r = rand(5, 20);
        place(b.x + Math.cos(a) * r, b.z + Math.sin(a) * r);
      }
    }
    // Beach palms
    for (let k = 0; k < 90 && idx < treeCount; k++) {
      place(rand(CITY.half + 6, CITY.land - 6), rand(-CITY.land + 6, CITY.land - 6));
    }
    // Sidewalk trees in suburbs
    for (const b of this.blocks) {
      if (b.type !== 'suburb' || !chance(0.5)) continue;
      place(b.x + rand(-22, 22), b.z + rand(-22, 22));
    }
    trunks.count = fronds.count = idx;
    trunks.instanceMatrix.needsUpdate = true;
    fronds.instanceMatrix.needsUpdate = true;
    this.scene.add(trunks, fronds);

    // Street lamps
    const poleGeo = new THREE.CylinderGeometry(0.1, 0.13, 6.5, 6);
    poleGeo.translate(0, 3.25, 0);
    const lampGeo = new THREE.BoxGeometry(0.7, 0.25, 0.35);
    lampGeo.translate(0, 6.4, 0);
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x3b3f42 });
    this.lampMat = new THREE.MeshLambertMaterial({ color: 0x999999, emissive: 0xffd79a, emissiveIntensity: 0 });
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampCount);
    const lamps = new THREE.InstancedMesh(lampGeo, this.lampMat, lampCount);
    poles.castShadow = true;
    let li = 0;
    for (let i = 0; i < CITY.n; i++) {
      for (let j = 0; j < CITY.n; j++) {
        if (li >= lampCount) break;
        const x = this.roadCoord(i) + CITY.roadW / 2 + 0.7;
        const z = this.roadCoord(j) + CITY.roadW / 2 + 0.7;
        p.set(x, 0.1, z);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0);
        s.set(1, 1, 1);
        m.compose(p, q, s);
        poles.setMatrixAt(li, m);
        lamps.setMatrixAt(li, m);
        li++;
      }
    }
    poles.count = lamps.count = li;
    poles.instanceMatrix.needsUpdate = true;
    lamps.instanceMatrix.needsUpdate = true;
    this.scene.add(poles, lamps);
  }

  _buildBoundary() {
    const L = CITY.land;
    const boxes = [
      { minX: -L - 4, maxX: -L, minZ: -L, maxZ: L, h: 8 },
      { minX: L, maxX: L + 4, minZ: -L, maxZ: L, h: 8 },
      { minX: -L, maxX: L, minZ: -L - 4, maxZ: -L, h: 8 },
      { minX: -L, maxX: L, minZ: L, maxZ: L + 4, h: 8 },
    ];
    for (const b of boxes) this.hash.insert(b);
    // Seawall along the beach so cars cannot drive into the sea.
    this.hash.insert({ minX: L - 1.5, maxX: L + 0.5, minZ: -L, maxZ: L, h: 1.2, noSight: true });
  }

  _buildLights() {
    this.hemi = new THREE.HemisphereLight(0xbcd6ff, 0x5a5240, 0.85);
    this.scene.add(this.hemi);
    this.ambient = new THREE.AmbientLight(0xffffff, 0.42);
    this.scene.add(this.ambient);

    const sun = new THREE.DirectionalLight(0xfff0d0, 2.1);
    sun.position.set(80, 120, 60);
    sun.castShadow = this.quality !== 'low';
    const size = this.quality === 'high' ? 4096 : 2048;
    sun.shadow.mapSize.set(size, size);
    const d = 90;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 400;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.04;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sun = sun;
  }

  /* --------------------------------------------------------------- minimap */

  _buildMinimap() {
    const S = 1024;
    const c = canvas(S, S);
    const g = c.getContext('2d');
    const R = CITY.land + 6;
    const sc = S / (R * 2);
    const X = (x) => (x + R) * sc;
    const Z = (z) => (z + R) * sc;

    g.fillStyle = '#0b2f42';
    g.fillRect(0, 0, S, S);
    g.fillStyle = '#c8b184';
    g.fillRect(X(CITY.half), 0, S - X(CITY.half), S);
    g.fillStyle = '#1d4a2a';
    g.fillRect(0, 0, X(CITY.half), S);

    // Blocks
    for (const b of this.blocks) {
      const size = CITY.block * sc;
      if (b.type === 'park') g.fillStyle = '#2f6b3a';
      else if (b.type === 'industrial') g.fillStyle = '#4a4640';
      else if (b.type === 'downtown') g.fillStyle = '#3a3d42';
      else g.fillStyle = '#4b4f54';
      g.fillRect(X(b.x - CITY.block / 2), Z(b.z - CITY.block / 2), size, size);
    }

    // Roads
    g.strokeStyle = '#8e9297';
    g.lineWidth = CITY.roadW * sc;
    g.lineCap = 'butt';
    for (let i = 0; i < CITY.n; i++) {
      const p = X(this.roadCoord(i));
      g.beginPath(); g.moveTo(p, Z(-CITY.half)); g.lineTo(p, Z(CITY.half)); g.stroke();
      const q2 = Z(this.roadCoord(i));
      g.beginPath(); g.moveTo(X(-CITY.half), q2); g.lineTo(X(CITY.half), q2); g.stroke();
    }
    this.mapCanvas = c;
    this.mapScale = sc;
    this.mapRadius = R;
  }

  worldToMap(x, z) {
    return { x: (x + this.mapRadius) * this.mapScale, y: (z + this.mapRadius) * this.mapScale };
  }

  /* -------------------------------------------------------------- interface */

  isBlocked(x, z, r = 0.5) {
    const boxes = this.hash.query(x, z, r);
    for (let i = 0; i < boxes.length; i++) {
      if (circleVsBox(x, z, r, boxes[i])) return true;
    }
    return false;
  }

  /** Push a circle out of all static geometry. Returns accumulated normal. */
  resolveCircle(pos, r) {
    let hit = null;
    for (let iter = 0; iter < 3; iter++) {
      const boxes = this.hash.query(pos.x, pos.z, r + 0.2);
      let moved = false;
      for (let i = 0; i < boxes.length; i++) {
        const c = circleVsBox(pos.x, pos.z, r, boxes[i]);
        if (c) {
          pos.x += c.nx * c.pen;
          pos.z += c.nz * c.pen;
          hit = c;
          moved = true;
        }
      }
      if (!moved) break;
    }
    return hit;
  }

  onRoad(x, z, pad = 0) {
    const c = CITY.cell, half = CITY.roadW / 2 + pad;
    const rx = ((x + CITY.half) % c + c) % c;
    const rz = ((z + CITY.half) % c + c) % c;
    return Math.min(rx, c - rx) < half || Math.min(rz, c - rz) < half;
  }

  nearestRoadCenter(x, z) {
    const i = Math.round((x + CITY.half) / CITY.cell);
    const j = Math.round((z + CITY.half) / CITY.cell);
    return { x: this.roadCoord(i), z: this.roadCoord(j) };
  }

  /** Random point on a sidewalk, far from the given position. */
  randomPedSpot(minDist = 0, px = 0, pz = 0) {
    for (let i = 0; i < 40; i++) {
      const s = pick(this.pedSpots);
      if (!s) break;
      const d = (s.x - px) ** 2 + (s.z - pz) ** 2;
      if (d > minDist * minDist) return { ...s };
    }
    return { x: 0, z: 0 };
  }

  randomCarSpot(minDist = 0, px = 0, pz = 0) {
    for (let i = 0; i < 40; i++) {
      const s = pick(this.carSpots);
      if (!s) break;
      const d = (s.x - px) ** 2 + (s.z - pz) ** 2;
      if (d > minDist * minDist) return { ...s };
    }
    return { x: 0, z: 0, rot: 0 };
  }

  /** Random point on a road, used for spawning police. */
  randomRoadPoint(minDist, px, pz) {
    for (let i = 0; i < 60; i++) {
      const onX = chance(0.5);
      const a = rand(-CITY.half + 20, CITY.half - 20);
      const b = this.roadCoord(randInt(0, CITY.n - 1));
      const x = onX ? b : a;
      const z = onX ? a : b;
      const d2 = (x - px) ** 2 + (z - pz) ** 2;
      if (d2 > minDist * minDist) return { x, z };
    }
    return { x: 0, z: 0 };
  }

  /* ---------------------------------------------------------------- update */

  update(dt, camera, focus) {
    this.elapsed += dt;
    if (focus) this.focus = focus;
    // Water shimmer
    this.tex.water.offset.x = (this.elapsed * 0.004) % 1;
    this.tex.water.offset.y = (this.elapsed * 0.007) % 1;
    this.water.position.x = focus ? focus.x : 0;
    this.water.position.z = focus ? focus.z : 0;
    if (camera) this.sky.position.copy(camera.position);

    this._updateSun();
  }

  setTimeOfDay(t) {
    this.timeOfDay = ((t % 1) + 1) % 1;
  }

  advanceTime(dt, rate = 1 / 300) {
    this.timeOfDay = (this.timeOfDay + dt * rate) % 1;
  }

  _updateSun() {
    const t = this.timeOfDay;
    const ang = (t - 0.25) * Math.PI * 2;
    const sunY = Math.sin(ang);
    const sunX = Math.cos(ang) * 0.7;
    const sunZ = Math.cos(ang) * 0.55;

    const day = clamp(sunY * 2.4 + 0.3, 0, 1);
    const dusk = clamp(1 - Math.abs(sunY) * 3.5, 0, 1);

    const NIGHT_TOP = new THREE.Color(0x0a1124);
    const NIGHT_BOT = new THREE.Color(0x1b2a45);
    const DAY_TOP = new THREE.Color(0x2a63c4);
    const DAY_BOT = new THREE.Color(0xa9c8e8);
    const top = NIGHT_TOP.clone().lerp(DAY_TOP, day);
    const bottom = NIGHT_BOT.clone().lerp(DAY_BOT, day);
    top.lerp(new THREE.Color(0x4b2a63), dusk * 0.5);
    bottom.lerp(new THREE.Color(0xff8a4c), dusk * 0.72);
    this.skyMat.uniforms.topColor.value.copy(top);
    this.skyMat.uniforms.bottomColor.value.copy(bottom);
    this.skyMat.uniforms.sunColor.value.setHSL(0.09, 0.85, 0.62).multiplyScalar(0.35 + day);
    this.skyMat.uniforms.sunDir.value.set(sunX, Math.max(sunY, -0.4), sunZ);

    const f = this.focus || { x: 0, z: 0 };
    this.sun.position.set(f.x + sunX * 160, Math.max(sunY, 0.05) * 220 + 20, f.z + sunZ * 160);
    this.sun.target.position.set(f.x, 0, f.z);
    this.sun.target.updateMatrixWorld();
    this.sun.intensity = 0.25 + day * 2.15;
    this.sun.color.setHSL(0.11 - day * 0.03, 0.6 - day * 0.38, 0.6 + day * 0.15);

    // Night keeps enough ambient light to stay readable.
    this.hemi.intensity = 0.62 + day * 0.5;
    this.ambient.intensity = 0.75 - day * 0.27;
    this.ambient.color.setHex(0xffffff).lerp(new THREE.Color(0x8fa6d6), 1 - day);
    this.scene.fog.color.copy(bottom).lerp(new THREE.Color(0x8899aa), day * 0.3);
    this.scene.fog.near = 140 + day * 80;
    this.scene.fog.far = 520 + day * 220;

    const night = 1 - day;
    for (const m of this.facadeMats || []) m.emissiveIntensity = night * 0.85;
    if (this.lampMat) this.lampMat.emissiveIntensity = night * 2.2;
    if (this.roadMat) { this.roadMat.emissiveIntensity = night * 0.45; this.sidewalkMat.emissiveIntensity = night * 0.45; }
    if (this.starMat) this.starMat.opacity = clamp((night - 0.35) * 1.6, 0, 1);
    this.waterMat.color.setHSL(0.53, 0.6, 0.1 + day * 0.3);
    this.waterMat.roughness = 0.18 + night * 0.15;
  }

  /** Move the shadow camera to follow the player so shadows stay crisp. */
  followShadow(x, z) {
    this.focus = { x, z };
  }

  isNight() {
    return this.timeOfDay < 0.24 || this.timeOfDay > 0.76;
  }
}
