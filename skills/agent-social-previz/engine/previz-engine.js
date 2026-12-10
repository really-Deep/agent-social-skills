/**
 * @fileoverview Movie previz engine — turns a story file into a real-time 3D
 * previsualisation page: sets, colour-coded actors, blocking, a designed shot
 * list, gunfire and projectiles, captions, synthesised sound, render passes for
 * video-to-video models, a reference-image match check for every place, and an
 * MP4 export for every take.
 *
 * Why it exists: every story used to be one hand-written 1,400-line page. The
 * engine holds everything that is the same from film to film, so a new film is
 * only its story file (sets, cast, blocking, shots) — see reference/story-api.md.
 *
 * What it is NOT: it knows nothing about any particular film. Sets are built by
 * the story through the kit; creature and human shapes come from rig modules in
 * rigs/. Everything is a pure function of one clock (seconds), so scrubbing,
 * playing and exporting always produce the same frame.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/* ---------------------------------------------------------------------------
 * Maths and motion primitives shared with story files and rigs.
 * ------------------------------------------------------------------------- */
export const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const smooth = (u) => u * u * (3 - 2 * u);
export const inAny = (list, t) => (list || []).find(([a, b]) => t >= a && t < b);
export const hash = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

/** A keyframed position over the story clock ([t, x, y, z] keys, linear, held at both ends). */
export class Track {
  constructor() { this.keys = []; }
  add(t, x, y, z) { this.keys.push([t, x, y, z]); this.keys.sort((a, b) => a[0] - b[0]); return this; }
  at(t, out = new THREE.Vector3()) {
    const k = this.keys;
    if (!k.length) return out.set(0, -999, 0);
    if (t <= k[0][0]) return out.set(k[0][1], k[0][2], k[0][3]);
    for (let i = 0; i < k.length - 1; i++) {
      const a = k[i], b = k[i + 1];
      if (t <= b[0]) {
        const u = b[0] === a[0] ? 1 : (t - a[0]) / (b[0] - a[0]);
        return out.set(a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, a[3] + (b[3] - a[3]) * u);
      }
    }
    const l = k[k.length - 1];
    return out.set(l[1], l[2], l[3]);
  }
}

/**
 * A route measured by distance so several people can run it one behind another.
 * `lag` puts a follower that many metres behind; `side` shifts them sideways.
 * Before the start the position extends backwards along the first leg.
 */
export class Route {
  constructor(points) {
    this.p = points.map((a) => V(...a));
    this.cum = [0];
    for (let i = 1; i < this.p.length; i++) this.cum.push(this.cum[i - 1] + this.p[i].distanceTo(this.p[i - 1]));
    this.length = this.cum[this.cum.length - 1];
  }
  sAtIndex(i) { return this.cum[i]; }
  at(s, side = 0) {
    let i = 0;
    if (s >= this.length) i = this.p.length - 2; else if (s > 0) while (this.cum[i + 1] < s) i++;
    const a = this.p[i], b = this.p[i + 1];
    const pos = a.clone().lerp(b, (s - this.cum[i]) / (this.cum[i + 1] - this.cum[i] || 1));
    if (side) { const d = b.clone().sub(a); d.y = 0; d.normalize(); pos.x += -d.z * side; pos.z += d.x * side; }
    return pos;
  }
  /** Samples this route into a track: the lead covers sA→sB between t0 and t1. */
  drive(track, t0, t1, { lag = 0, side = 0, sA = 0, sB = this.length, steps = 40 } = {}) {
    for (let i = 0; i <= steps; i++) {
      const u = i / steps; const p = this.at(sA + (sB - sA) * u - lag, side);
      track.add(t0 + (t1 - t0) * u, p.x, p.y, p.z);
    }
    return track;
  }
}

/* ---------------------------------------------------------------------------
 * Texture and geometry helpers (the kit). Everything is drawn on canvases so a
 * page loads nothing but three.js and its own files.
 * ------------------------------------------------------------------------- */
function canvasTex(w, h, draw, repeatX = 1, repeatY = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY); t.anisotropy = 4;
  return t;
}
function seeded(seed) { let r = seed; return () => ((r = (r * 9301 + 49297) % 233280) / 233280); }
/** Glass/office facade: grid of panes with a few lights on. */
function windowTexture(seed, tint, litShare = 0.06, pane = '#0c121e') {
  const rnd = seeded(seed);
  return canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = tint; g.fillRect(0, 0, w, h);
    for (let y = 4; y < h; y += 10) for (let x = 4; x < w; x += 12) {
      g.fillStyle = rnd() < litShare ? '#f3c98a' : pane; g.globalAlpha = 0.6 + rnd() * 0.4; g.fillRect(x, y, 9, 7);
    }
    g.globalAlpha = 1;
  });
}
function labelTexture(text, fg, bg, w = 512, h = 128, font = '700 84px Barlow Condensed, Arial Narrow, sans-serif') {
  return canvasTex(w, h, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = fg; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 4);
  });
}
/** A distant skyline for windows: dark towers with lit panes against a dusk sky. */
function skylineTexture(seed = 5) {
  const rnd = seeded(seed);
  return canvasTex(512, 256, (g, w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, '#1a2440'); sky.addColorStop(0.7, '#6a5070'); sky.addColorStop(1, '#c4845a');
    g.fillStyle = sky; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; ) {
      const bw = 20 + rnd() * 40, bh = 60 + rnd() * 170; g.fillStyle = '#0d1220'; g.fillRect(x, h - bh, bw, bh);
      for (let y = h - bh + 6; y < h; y += 8) for (let xx = x + 3; xx < x + bw - 3; xx += 6) if (rnd() < 0.22) { g.fillStyle = '#f0c27e'; g.fillRect(xx, y, 3, 4); }
      x += bw + 2;
    }
  });
}

/* ---------------------------------------------------------------------------
 * The engine entry point.
 * ------------------------------------------------------------------------- */
/**
 * Builds the whole page from a story module.
 *
 * @param {(kit: object) => object} buildStory The story file's default export.
 *   It receives the kit (scene, materials, set pieces, actors, rigs, motion
 *   primitives) and returns the story spec described in reference/story-api.md.
 * @returns {object} The `window.previz` control surface (also installed on window).
 */
export function runPreviz(buildStory) {
  const $ = (id) => document.getElementById(id);
  const monitor = $('monitor');
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.3;
  monitor.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.05, 900);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enabled = false; controls.enableDamping = true;

  const hemi = new THREE.HemisphereLight('#8ea3cc', '#2b2521', 1.7);
  const sun = new THREE.DirectionalLight('#ffb27f', 2.3);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 260 });
  sun.shadow.bias = -0.0008;
  const indoorAmb = new THREE.AmbientLight('#3a2a2c', 0);
  const flashLight = new THREE.PointLight('#ffc27a', 0, 14, 1.5);
  scene.add(hemi, sun, sun.target, indoorAmb, flashLight);
  const interiorLights = [];

  const M = {
    asphalt: new THREE.MeshStandardMaterial({ color: '#2a2d31', roughness: 0.55, metalness: 0.15 }),
    curb: new THREE.MeshStandardMaterial({ color: '#55575b', roughness: 0.9 }),
    paintWhite: new THREE.MeshStandardMaterial({ color: '#c9c6bb', roughness: 0.8 }),
    paintYellow: new THREE.MeshStandardMaterial({ color: '#d9a632', roughness: 0.8 }),
    concrete: new THREE.MeshStandardMaterial({ color: '#6f7174', roughness: 0.95 }),
    concreteDark: new THREE.MeshStandardMaterial({ color: '#4d4f52', roughness: 0.95 }),
    wallPale: new THREE.MeshStandardMaterial({ color: '#b8bcb6', roughness: 0.9 }),
    wallGrey: new THREE.MeshStandardMaterial({ color: '#8d9194', roughness: 0.85 }),
    floorPolished: new THREE.MeshStandardMaterial({ color: '#6c7478', roughness: 0.18, metalness: 0.25 }),
    ceiling: new THREE.MeshStandardMaterial({ color: '#9aa0a3', roughness: 0.9 }),
    hospital: new THREE.MeshStandardMaterial({ color: '#c9cfd3', roughness: 0.7 }),
    dark: new THREE.MeshStandardMaterial({ color: '#1a1c20', roughness: 0.7 }),
    metal: new THREE.MeshStandardMaterial({ color: '#8b9096', roughness: 0.3, metalness: 0.8 }),
    rail: new THREE.MeshStandardMaterial({ color: '#a7adb3', roughness: 0.25, metalness: 0.9 }),
    glass: new THREE.MeshStandardMaterial({ color: '#9fb8c8', roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.28 }),
    redGlow: new THREE.MeshStandardMaterial({ color: '#ff2a2a', emissive: '#ff2020', emissiveIntensity: 2.2 }),
    blueGlow: new THREE.MeshStandardMaterial({ color: '#2a5cff', emissive: '#2050ff', emissiveIntensity: 2.4 }),
    whiteGlow: new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#e8f0ff', emissiveIntensity: 1.6 }),
    greenGlow: new THREE.MeshStandardMaterial({ color: '#35e08c', emissive: '#2ee07f', emissiveIntensity: 1.8 }),
    signalDead: new THREE.MeshStandardMaterial({ color: '#15171a', roughness: 0.5 }),
    paper: new THREE.MeshStandardMaterial({ color: '#d9d6cc', side: THREE.DoubleSide }),
    door: new THREE.MeshStandardMaterial({ color: '#4b5156', roughness: 0.6, metalness: 0.3 }),
    leaf: new THREE.MeshStandardMaterial({ color: '#27402e', roughness: 0.9 }),
    bark: new THREE.MeshStandardMaterial({ color: '#3a2e25', roughness: 0.9 }),
    visor: new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 1.2 }),
    bone: new THREE.MeshStandardMaterial({ color: '#e7dcc4', roughness: 0.45, emissive: '#3a2e1c', emissiveIntensity: 0.3 }),
  };

  function box(w, h, d, mat, x, y, z, { cast = true, receive = true, parent = scene } = {}) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = receive; parent.add(m); return m;
  }
  /** Box by min/max corners — how sets are laid out on paper. */
  function slab(x0, x1, y0, y1, z0, z1, mat, opts) { return box(x1 - x0, y1 - y0, z1 - z0, mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, opts); }
  function plane(w, h, mat, x, y, z, ry = 0, parent = scene) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set(x, y, z); m.rotation.y = ry; parent.add(m); return m; }
  function glowSign(text, w, h, bg, fg, emissive, x, y, z, ry = 0, font) {
    const map = labelTexture(text, fg, bg, 512, Math.round(512 * h / w), font || '700 ' + Math.round(420 * h / w) + 'px Barlow Condensed, Arial Narrow, sans-serif');
    return plane(w, h, new THREE.MeshStandardMaterial({ map, emissive, emissiveIntensity: 0.9, emissiveMap: map }), x, y, z, ry);
  }
  const rnd = seeded(7);
  function tower(x0, x1, z0, z1, h, tint) {
    const tex = windowTexture(Math.floor(rnd() * 999), tint || ['#3b4a5e', '#2e3a4a', '#4a5566'][Math.floor(rnd() * 3)], 0.07);
    tex.repeat.set(Math.max(1, Math.round((x1 - x0 + z1 - z0) / 18)), Math.max(1, Math.round(h / 22)));
    return slab(x0, x1, 0, h, z0, z1, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.3, metalness: 0.45 }), { cast: false });
  }
  /** A parked car; `police` adds a light bar that flashes red/blue. */
  const policeBars = [];
  function car(x, z, rot, color, { doorOpen = false, police = false } = {}) {
    const g = new THREE.Group();
    const paint = new THREE.MeshStandardMaterial({ color: police ? '#15181d' : color, roughness: 0.35, metalness: 0.55 });
    box(1.9, 0.75, 4.6, paint, 0, 0.55, 0, { parent: g });
    box(1.72, 0.6, 2.3, M.dark, 0, 1.2, -0.2, { parent: g });
    if (police) { box(1.95, 0.3, 1.6, M.hospital, 0, 0.6, 0.3, { parent: g }); const r = box(0.55, 0.12, 0.25, M.redGlow, -0.35, 1.56, -0.2, { parent: g, cast: false }); const b = box(0.55, 0.12, 0.25, M.blueGlow, 0.35, 1.56, -0.2, { parent: g, cast: false }); policeBars.push([r, b]); }
    for (const [wx, wz] of [[-0.9, 1.45], [0.9, 1.45], [-0.9, -1.45], [0.9, -1.45]]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.25, 12), M.dark); w.rotation.z = Math.PI / 2; w.position.set(wx, 0.34, wz); g.add(w); }
    box(0.35, 0.12, 0.05, M.redGlow, -0.65, 0.75, 2.31, { parent: g, cast: false }); box(0.35, 0.12, 0.05, M.redGlow, 0.65, 0.75, 2.31, { parent: g, cast: false });
    // A readable front (headlights + grille at −z) so a video model never mistakes the nose for the tail.
    box(0.38, 0.14, 0.05, M.whiteGlow, -0.62, 0.72, -2.31, { parent: g, cast: false }); box(0.38, 0.14, 0.05, M.whiteGlow, 0.62, 0.72, -2.31, { parent: g, cast: false }); box(0.7, 0.22, 0.05, M.dark, 0, 0.62, -2.31, { parent: g, cast: false });
    if (doorOpen) { const d = box(0.08, 0.7, 1.1, paint, -1.35, 0.85, -0.3, { parent: g }); d.rotation.y = 0.9; }
    g.position.set(x, 0, z); g.rotation.y = rot; scene.add(g); return g;
  }
  function tree(x, z, h = 6) {
    box(0.25, h * 0.45, 0.25, M.bark, x, h * 0.225, z);
    const c = new THREE.Mesh(new THREE.IcosahedronGeometry(h * 0.28, 0), M.leaf); c.position.set(x, h * 0.62, z); c.castShadow = true; scene.add(c);
  }
  function streetlight(x, z, side) {
    box(0.18, 8, 0.18, M.dark, x, 4, z); box(2.4, 0.12, 0.12, M.dark, x - side * 1.2, 8, z);
    box(0.6, 0.12, 0.3, M.whiteGlow, x - side * 2.2, 7.9, z, { cast: false });
  }
  /** Mast-arm traffic signal reaching over the road, lights dead. */
  function signalMast(x, z, side, reach = 8) {
    box(0.25, 7, 0.25, M.dark, x, 3.5, z); box(reach, 0.2, 0.2, M.dark, x - side * reach / 2, 6.8, z);
    for (const k of [0.45, 0.85]) box(0.45, 1.3, 0.4, M.signalDead, x - side * reach * k, 6.1, z);
  }
  function crosswalk(x0, x1, z0, z1, alongX = true) {
    if (alongX) for (let x = x0; x < x1; x += 1.6) slab(x, x + 0.8, 0, 0.012, z0, z1, M.paintWhite, { cast: false });
    else for (let z = z0; z < z1; z += 1.6) slab(x0, x1, 0, 0.012, z, z + 0.8, M.paintWhite, { cast: false });
  }
  /** Registers a light that only shines when the camera is indoors. */
  function interiorLight(color, intensity, dist, x, y, z) {
    const l = new THREE.PointLight(color, 0, dist, 1.4); l.position.set(x, y, z); l.userData.base = intensity; scene.add(l); interiorLights.push(l); return l;
  }
  function sconce(x, y, z, facing = 'z', withLight = true) {
    const m = facing === 'z' ? box(0.18, 0.32, 0.1, M.redGlow, x, y, z, { cast: false }) : box(0.1, 0.32, 0.18, M.redGlow, x, y, z, { cast: false });
    if (withLight) interiorLight('#ff3a2e', 6, 7, x + (facing === 'x' ? 0.4 : 0), y, z + (facing === 'z' ? 0.4 : 0));
    return m;
  }
  /**
   * A hinged door. `axis` is the wall it sits in ('x' = wall runs along x).
   * keys: [[t, openAmount 0..1], ...]. Returns {pivot, open(t), update(t)}.
   */
  const doors = [];
  function hingedDoor({ x, y, z, width = 1.1, axis = 'x', dir = 1, keys = [[0, 0]], openAngle = 1.4, mat = M.door, windowStrip = true }) {
    const pivot = new THREE.Group(); pivot.position.set(x, y, z); scene.add(pivot);
    const leaf = new THREE.Group(); pivot.add(leaf);
    if (axis === 'x') { box(width, 2.15, 0.06, mat, dir * width / 2, 1.075, 0, { parent: leaf }); if (windowStrip) box(0.12, 0.6, 0.07, M.glass, dir * width * 0.72, 1.55, 0, { parent: leaf, cast: false }); box(width * 0.6, 0.05, 0.1, M.rail, dir * width * 0.5, 1.0, 0, { parent: leaf }); }
    else { box(0.06, 2.15, width, mat, 0, 1.075, dir * width / 2, { parent: leaf }); if (windowStrip) box(0.07, 0.6, 0.12, M.glass, 0, 1.55, dir * width * 0.72, { parent: leaf, cast: false }); }
    const tr = new Track(); keys.forEach(([t, v]) => tr.add(t, v, 0, 0));
    const d = { pivot, open: (t) => tr.at(t).x, jolts: [], update(t) { let a = tr.at(t).x * openAngle; for (const j of d.jolts) if (t > j && t < j + 0.4) a += Math.sin(t * 90) * 0.05; leaf.rotation.y = a; } };
    doors.push(d); return d;
  }

  /**
   * A switchback fire stair: floors stacked `floorH` apart, flights running along
   * x inside a shaft x0…x0+length, z0…z0+width. Doors sit in the z0 wall at the
   * west end of each floor landing. Returns the climbing route, the distance
   * along it of each floor landing, and the door positions.
   */
  function stairwell({ x0, z0, length = 12, width = 6, floorH = 4, floors = 8, doorFloors = [], numberFrom = 1, window: win = true }) {
    const zA = z0 + width * 0.25, zB = z0 + width * 0.75, xEnd = x0 + length;
    const top = floors * floorH;
    const pts = [[x0 + 1.5, 0, z0 - 1.0], [x0 + 1.5, 0, z0 + 0.8]]; const sLanding = [];
    for (let n = 0; n < floors; n++) {
      const y = n * floorH; const run = length - 6; const stepN = 12;
      for (let k = 0; k < stepN; k++) {
        slab(x0 + 3 + k * run / stepN, x0 + 3 + (k + 1) * run / stepN, y, y + (k + 1) * (floorH / 2) / stepN, z0 + 0.1, z0 + width / 2 - 0.1, M.concrete, { cast: false });
        slab(xEnd - 3 - (k + 1) * run / stepN, xEnd - 3 - k * run / stepN, y + floorH / 2, y + floorH / 2 + (k + 1) * (floorH / 2) / stepN, z0 + width / 2 + 0.1, z0 + width - 0.1, M.concrete, { cast: false });
      }
      slab(xEnd - 3, xEnd, y + floorH / 2 - 0.2, y + floorH / 2, z0, z0 + width, M.concrete, { cast: false });
      slab(x0, x0 + 3, y + floorH - 0.2, y + floorH, z0, z0 + width, M.concrete, { cast: false });
      slab(x0 + 3, xEnd - 3, y, y + floorH * 0.75, z0 + width / 2 - 0.08, z0 + width / 2 + 0.08, M.concreteDark, { cast: false });
      for (const [zr, yy0, yy1, dirx] of [[z0 + width / 2 - 0.15, y, y + floorH / 2, 1], [z0 + width / 2 + 0.15, y + floorH / 2, y + floorH, -1]]) {
        const len = Math.hypot(run, floorH / 2); const rail = box(len, 0.06, 0.06, M.rail, x0 + 3 + run / 2, (yy0 + yy1) / 2 + 0.95, zr, { cast: false });
        rail.rotation.z = dirx * Math.atan2(floorH / 2, run);
      }
      pts.push([x0 + 3.2, y, zA], [xEnd - 3.2, y + floorH / 2, zA], [xEnd - 1.4, y + floorH / 2, z0 + width / 2], [xEnd - 3.2, y + floorH / 2, zB], [x0 + 3.2, y + floorH, zB], [x0 + 1.5, y + floorH, z0 + width / 2]);
      sLanding[n + 1] = pts.length - 1;
      const fy = y + floorH;
      const num = plane(0.8, 1.0, new THREE.MeshStandardMaterial({ map: labelTexture(String(n + numberFrom), '#e8e6de', '#5a5d60', 128, 160, '700 130px Barlow Condensed, Arial Narrow, sans-serif') }), x0 + 2.75, fy + 1.3, z0 + 0.07, 0);
      num.userData.floor = n + 1;
      glowSign('EXIT', 0.6, 0.22, '#0f6e3f', '#eafff2', '#2ee07f', x0 + 1.5, fy + 2.45, z0 + 0.07);
      sconce(x0 + 0.5, fy + 1.9, z0 + 0.1, 'z', n % 2 === 0);
      if (win) plane(2.2, 2.6, new THREE.MeshBasicMaterial({ map: skylineTexture(n + 3) }), xEnd - 1.5, y + floorH / 2 + 1.6, z0 + width - 0.06, Math.PI);
    }
    sLanding[0] = 1;
    glowSign('EXIT', 0.6, 0.22, '#0f6e3f', '#eafff2', '#2ee07f', x0 + 1.5, 2.45, z0 + 0.07);
    slab(x0, xEnd, -0.02, 0.05, z0, z0 + width, M.concrete, { cast: false });
    slab(x0, xEnd, top + 3.8, top + 4, z0, z0 + width, M.concrete, { cast: false });
    for (const [a0, a1, b0, b1] of [[xEnd, xEnd + 0.2, z0, z0 + width], [x0 - 0.2, x0, z0, z0 + width], [x0, xEnd, z0 + width, z0 + width + 0.2]]) slab(a0, a1, 0, top + 4, b0, b1, M.concreteDark, { cast: false });
    // door wall with openings on door floors
    const dx0 = x0 + 0.95, dx1 = x0 + 2.05;
    slab(dx1, xEnd, 0, top + 4, z0 - 0.2, z0, M.concreteDark, { cast: false });
    slab(x0, dx0, 0, top + 4, z0 - 0.2, z0, M.concreteDark, { cast: false });
    let yCursor = 0;
    for (const f of [...doorFloors].sort((a, b) => a - b)) { const fy = f * floorH; if (fy > yCursor) slab(dx0, dx1, yCursor, fy, z0 - 0.2, z0, M.concreteDark, { cast: false }); yCursor = fy + 2.2; }
    slab(dx0, dx1, yCursor, top + 4, z0 - 0.2, z0, M.concreteDark, { cast: false });
    const pointsOut = pts.concat([[x0 + 1.5, top, z0 + 0.8], [x0 + 1.5, top, z0 - 1.0]]);
    const route = new Route(pointsOut);
    return { route, sFloor: (n) => route.sAtIndex(sLanding[n]), top, doorX: dx0, doorZ: z0 - 0.1, floorH };
  }

  /* ---------------- Actors ---------------- */
  const actors = [];
  /** A name tag over a person's head, as wide as the name so a long one is never cut off. */
  function nameSprite(text, color) {
    const font = '600 34px IBM Plex Mono, Menlo, monospace';
    const probe = document.createElement('canvas').getContext('2d'); probe.font = font;
    const width = Math.max(256, Math.ceil(probe.measureText(text).width + 40));
    const tex = canvasTex(width, 64, (g) => {
      g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = 'rgba(8,10,12,.72)'; const w = g.measureText(text).width + 24; g.fillRect(width / 2 - w / 2, 8, w, 48);
      g.fillStyle = color; g.fillText(text, width / 2, 33);
    });
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }));
    s.scale.set(0.12 * width / 256, 0.03, 1); s.renderOrder = 10; return s;
  }
  /** Wraps a rig's body into a stage actor with a track and timed behaviour lists. */
  function actor(rig, opts) {
    const body = rig.build(kit, opts);
    const a = {
      rig, name: opts.name, key: opts.key || opts.name, color: opts.color, root: body.root, body,
      track: new Track(), faces: [], aims: [], fires: [], poses: [], shoots: [], visible: [[-1, 1e9]], lastYaw: Math.PI, dead: null, kind: rig.kind || 'creature',
    };
    if (opts.label !== false) { a.label = nameSprite(opts.name, opts.tag || '#e9e6de'); a.label.position.y = (opts.height || 1.7) + 0.35; a.root.add(a.label); }
    scene.add(a.root); actors.push(a); return a;
  }

  /* ---------------- Projectiles (e.g. bone spikes) ---------------- */
  const projectiles = [];
  /**
   * A thing thrown or shot that flies and then sticks where it lands. `from` is
   * an actor (launched from its rig's launch point) or a point; `to` a point.
   * It is visible from launch until `stayUntil`.
   */
  function projectile({ from, t, to, speed = 60, mesh, stayUntil = 1e9, arc = 0.3 }) {
    const m = mesh || new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.7, 6), M.bone);
    m.geometry.rotateX(-Math.PI / 2); m.visible = false; m.castShadow = true; scene.add(m);
    projectiles.push({ from, t, to: V(...to), speed, m, stayUntil, arc }); return m;
  }

  /* ---------------- Glass bursts (a window or door smashed from one side) ---------------- */
  const bursts = [];
  /**
   * Shards blow outward from (x, y, z) along `normal` at time t, and the pane
   * behind turns into a black hole from then on. `w`/`h` size the hole.
   */
  function glassBurst({ x, y, z, t, normal = [0, 0, 1], w = 2.2, h = 1.8 }) {
    const n = V(...normal).normalize(); const shards = [];
    for (let i = 0; i < 40; i++) { const s = new THREE.Mesh(new THREE.PlaneGeometry(0.15 + hash(i + x) * 0.25, 0.2 + hash(i + y) * 0.3), M.glass); s.visible = false; scene.add(s); shards.push(s); }
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: '#050608' }));
    hole.position.set(x + n.x * 0.05, y, z + n.z * 0.05); hole.lookAt(hole.position.clone().add(n)); hole.visible = false; scene.add(hole);
    bursts.push({ x, y, z, t, n, shards, hole, w, h }); return hole;
  }
  function updateBursts(t) {
    for (const b of bursts) {
      b.hole.visible = t >= b.t; const u = t - b.t;
      b.shards.forEach((s, i) => {
        s.visible = u > 0 && u < 2.2; if (!s.visible) return;
        const sp = 4 + hash(i * 3.1) * 6; const side = V(-b.n.z, 0, b.n.x);
        s.position.set(b.x + b.n.x * sp * u + side.x * (hash(i) - 0.5) * b.w + side.x * (hash(i + 9) - 0.5) * u * 3, Math.max(0.02, b.y + (hash(i + 4) - 0.5) * b.h + 1.5 * u - 4.9 * u * u), b.z + b.n.z * sp * u + side.z * (hash(i) - 0.5) * b.w + side.z * (hash(i + 9) - 0.5) * u * 3);
        s.rotation.set(u * 9 * hash(i + 1), u * 7, u * 5 * hash(i + 2));
      });
    }
  }

  const kit = {
    THREE, V, clamp, smooth, hash, Track, Route, scene, M, canvasTex, windowTexture, labelTexture, skylineTexture, seeded,
    box, slab, plane, glowSign, tower, car, tree, streetlight, signalMast, crosswalk, interiorLight, sconce, hingedDoor, stairwell,
    actor, projectile, glassBurst, rnd,
  };

  /* ---------------- Build the story ---------------- */
  const S = buildStory(kit);
  const DURATION = S.duration;
  const byKey = Object.fromEntries(actors.map((a) => [a.key, a]));
  const humans = actors.filter((a) => a.kind === 'human');
  const skyCanvas = canvasTex(4, 256, (g) => { const gr = g.createLinearGradient(0, 0, 0, 256); (S.sky || ['#0f1629', '#2c3657', '#7a5a63', '#d08a5c']).forEach((c, i, arr) => gr.addColorStop(i / (arr.length - 1), c)); g.fillStyle = gr; g.fillRect(0, 0, 4, 256); });
  scene.background = skyCanvas;
  const OUT_FOG = new THREE.Color(S.fog?.outside || '#1c2436'), IN_FOG = new THREE.Color(S.fog?.inside || '#07080a');
  // Haze distances: a story can set fog.near / fog.far (metres outdoors) for a clear day that must read far away.
  const FOG_NEAR = S.fog?.near ?? 45, FOG_FAR = S.fog?.far ?? 290;
  scene.fog = new THREE.Fog(OUT_FOG, FOG_NEAR, FOG_FAR);
  // A story can set its own daylight (S.light); the defaults are the dusk every earlier story was blocked in.
  const LIGHT = { hemiSky: '#8ea3cc', hemiGround: '#2b2521', hemi: 1.7, sunColor: '#ffb27f', sun: 2.3, ...(S.light || {}) };
  hemi.color.set(LIGHT.hemiSky); hemi.groundColor.set(LIGHT.hemiGround); sun.color.set(LIGHT.sunColor);

  /* ---------------- Evaluating the clock ---------------- */
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  function posOf(ref, t, out = new THREE.Vector3()) {
    if (Array.isArray(ref)) return out.set(ref[0], ref.length === 3 ? ref[1] : 0, ref[ref.length - 1]);
    if (typeof ref === 'string') return byKey[ref].track.at(t, out);
    byKey[ref.a].track.at(t, out); return out.add(tmp2.set(...ref.o));
  }
  function speedOf(a, t) { const p0 = a.track.at(t - 0.1), p1 = a.track.at(t + 0.1); return Math.hypot(p1.x - p0.x, p1.z - p0.z) / 0.2; }
  /** Facing: an explicit look target wins; standing still, an aim or fire target; else direction of travel. */
  function yawOf(a, t) {
    const still = speedOf(a, t) < 0.5;
    const f = inAny(a.faces, t) || (still ? inAny(a.aims, t) || inAny(a.fires, t) || inAny(a.shoots, t) : null);
    if (f) { const p = a.track.at(t, tmp); const q = posOf(f[2], t, tmp2.clone()); return Math.atan2(-(q.x - p.x), -(q.z - p.z)); }
    for (let back = 0; back < 12; back += 0.2) {
      const p0 = a.track.at(t - back - 0.15), p1 = a.track.at(t - back + 0.15); const dx = p1.x - p0.x, dz = p1.z - p0.z;
      if (dx * dx + dz * dz > 0.004) return Math.atan2(-dx, -dz);
    }
    return a.lastYaw;
  }
  /**
   * Facing with the turn spread over time. Why: `yawOf` jumps the instant a look target changes,
   * and a video model shown the previz copies that as a person snapping round. When the story
   * sets `turnTime` (seconds a turn takes), the facing is the average of where the figure would
   * face across that long a window centred on `t`, so every turn eases in and out. It is worked
   * out from the time alone, so scrubbing and exporting give the same picture. Without
   * `turnTime` this is exactly `yawOf`, which keeps older stories unchanged.
   */
  function turnedYaw(a, t) {
    const T = S.turnTime || 0; if (!T) return yawOf(a, t);
    let sx = 0, sy = 0; const N = 8;
    for (let i = 0; i <= N; i++) { const w = 1 - Math.abs(i / N * 2 - 1) + 0.15; const y = yawOf(a, t + (i / N - 0.5) * T); sx += Math.cos(y) * w; sy += Math.sin(y) * w; }
    return Math.atan2(sy, sx);
  }
  const SHOT_GAP = 0.09;
  // Every creature shot becomes a spike that leaves 0.15 s into the shot and sticks where it lands.
  for (const a of actors) for (const [t0, , target, opts = {}] of a.shoots) {
    projectile({ from: a, t: t0 + 0.15, to: posOf(target, t0).toArray(), speed: opts.speed || 55, stayUntil: opts.stayUntil ?? 1e9 });
  }
  function hitOn(key, t) {
    let h = 0;
    for (const a of humans) for (const f of a.fires) if (f[2] === key && t >= f[0] && t < f[1] + 0.2) h = Math.max(h, 0.6 + 0.4 * Math.sin(t * 60));
    return h;
  }
  const ctxFor = (a, t) => {
    const p = a.track.at(t); const sp = speedOf(a, t); const fire = inAny(a.fires, t); const aim = fire || inAny(a.aims, t);
    let aimYawRel = 0, aimPoint = null;
    const yaw = a.dead !== null && t >= a.dead ? a.lastYaw : turnedYaw(a, t);
    const shoot = inAny(a.shoots, t);
    if (!aim && shoot) aimPoint = posOf(shoot[2], t, new THREE.Vector3());
    if (aim) { aimPoint = posOf(aim[2], t, new THREE.Vector3()); aimYawRel = Math.atan2(-(aimPoint.x - p.x), -(aimPoint.z - p.z)) - yaw; aimYawRel = Math.atan2(Math.sin(aimYawRel), Math.cos(aimYawRel)); }
    return {
      t, p, speed: sp, yaw, fire, aim, aimYawRel, aimPoint, pose: inAny(a.poses, t)?.[2],
      climbing: Math.abs(a.track.at(t + 0.1).y - a.track.at(t - 0.1).y) > 0.02,
      dead: a.dead !== null && t >= a.dead ? t - a.dead : null, hit: hitOn(a.key, t),
      shoot, shotGap: SHOT_GAP, flash: (pos) => { flashLight.position.copy(pos); flashLight.intensity = 45; },
    };
  };

  /* ---------------- Gunfire effects ---------------- */
  const tracerMat = new THREE.MeshBasicMaterial({ color: '#ffe3a1', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const sparkMat = new THREE.MeshBasicMaterial({ color: '#ffd07a', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const brassMat = new THREE.MeshStandardMaterial({ color: '#d9a441', metalness: 0.9, roughness: 0.3, emissive: '#6b4a10', emissiveIntensity: 0.4 });
  const pool = (n, make) => Array.from({ length: n }, () => { const m = make(); m.visible = false; scene.add(m); return m; });
  const tracers = pool(8, () => new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 1), tracerMat));
  const sparks = pool(30, () => new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 4), sparkMat));
  const casings = pool(48, () => new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.05, 6), brassMat));
  function updateGunfire(t) {
    for (const m of [...tracers, ...sparks, ...casings]) m.visible = false;
    let ti = 0, si = 0, ci = 0; const muzzle = new THREE.Vector3(), target = new THREE.Vector3();
    for (const a of humans) for (const f of a.fires) {
      if (t < f[0] || t > f[1] + 0.9 || !a.root.visible || !a.body.muzzle) continue;
      const last = Math.floor((Math.min(t, f[1]) - f[0]) / SHOT_GAP);
      for (let n = Math.max(0, last - 10); n <= last; n++) {
        const ts = f[0] + n * SHOT_GAP; const age = t - ts; if (age < 0 || age > 0.9) continue; const seed = f[0] * 100 + n;
        a.body.muzzle.getWorldPosition(muzzle); posOf(f[2], t, target); if (typeof f[2] === 'string') target.y += 0.7;
        target.x += (hash(seed) - 0.5) * 1.2; target.y += (hash(seed + 1) - 0.5) * 0.8; target.z += (hash(seed + 2) - 0.5) * 1.2;
        if (age < 0.06 && ti < tracers.length) { const m = tracers[ti++]; const dir = target.clone().sub(muzzle); const len = dir.length(); const seg = Math.min(4, len * 0.4); m.scale.z = seg; m.position.copy(muzzle).addScaledVector(dir.normalize(), clamp(age / 0.06, 0, 1) * (len - seg) + seg / 2); m.lookAt(target); m.visible = true; }
        if (age > 0.04 && age < 0.16) for (let k = 0; k < 3 && si < sparks.length; k++) { const m = sparks[si++]; const r = (age - 0.04) * 6; m.position.set(target.x + (hash(seed + k * 3) - 0.5) * r, target.y + hash(seed + k * 5) * r * 0.8, target.z + (hash(seed + k * 7) - 0.5) * r); m.scale.setScalar(1 - (age - 0.04) / 0.12); m.visible = true; }
        if (age < 0.8 && ci < casings.length) { const m = casings[ci++]; const yaw = a.root.rotation.y + (a.body.upper?.rotation.y || 0); const v = 2.2 + hash(seed + 9); m.position.set(muzzle.x + Math.cos(yaw) * v * age * 0.6, Math.max(a.root.position.y + 0.01, muzzle.y - 0.1 + 2.4 * age - 4.9 * age * age), muzzle.z - Math.sin(yaw) * v * age * 0.6); m.rotation.set(age * 25, age * 13, 0); m.visible = true; }
      }
    }
  }
  function updateProjectiles(t) {
    const from = new THREE.Vector3();
    for (const pr of projectiles) {
      if (t < pr.t || t > pr.stayUntil) { pr.m.visible = false; continue; }
      if (pr.from && pr.from.body) (pr.from.body.launchPoint ? pr.from.body.launchPoint(from) : from.copy(pr.from.root.position).add(tmp.set(0, 1.4, 0)));
      else from.set(...pr.from);
      if (pr.launch === undefined || t < pr.t + 0.02) pr.launch = from.clone();
      const dist = pr.launch.distanceTo(pr.to); const flight = dist / pr.speed; const u = clamp((t - pr.t) / flight, 0, 1);
      const pos = pr.launch.clone().lerp(pr.to, u); pos.y += Math.sin(u * Math.PI) * pr.arc * dist * 0.05;
      pr.m.position.copy(pos); pr.m.lookAt(u < 1 ? pr.to : pr.to.clone().add(pr.to.clone().sub(pr.launch))); pr.m.visible = true;
      if (u >= 1 && t - pr.t - flight < 0.25) { pr.m.position.x += Math.sin(t * 90) * 0.02; }
    }
  }

  /* ---------------- Camera ---------------- */
  const SHOTS = S.shots;
  // Each take renders as its own clip, so a shot that crosses a take boundary would open the next clip on the wrong shot.
  for (const sh of SHOTS) for (const tk of S.takes) if (sh.t0 < tk.t1 && sh.t1 > tk.t1 + 0.01 && tk.t1 < S.duration) console.error(`Shot ${sh.id} crosses the end of take ${tk.no} (${sh.t1} > ${tk.t1}) — cut it at ${tk.t1}.`);
  const shotAt = (t) => SHOTS.find((sh) => t >= sh.t0 && t < sh.t1) || SHOTS[SHOTS.length - 1];
  /*
   * One continuous camera. A story may give `camera`: a list of moments, each saying
   * "at second t the camera is here, looking there, on this lens". The camera then
   * travels between them without ever cutting, the way a camera on a crane would,
   * so a viewer always knows where it is in the set. Two moments in a row with the
   * same position make it hold still; the move in and out of a hold eases to a stop.
   * The direction it looks is blended as an angle (a pan and a tilt), never by sliding
   * the looked-at point, because sliding that point through the camera on a
   * turn-around would spin the view wildly.
   */
  const CAM = S.camera ? [...S.camera].sort((a, b) => a.t - b.t) : null;
  /** Smooth blend between two keyed values with given end slopes (cubic Hermite); `dt` is the seconds between the keys. */
  const hermite = (u, v1, m1, v2, m2, dt) => { const u2 = u * u, u3 = u2 * u; return (2 * u3 - 3 * u2 + 1) * v1 + (u3 - 2 * u2 + u) * dt * m1 + (-2 * u3 + 3 * u2) * v2 + (u3 - u2) * dt * m2; };
  /** Slope at a key: zero when it sits beside an equal value (a hold), otherwise the slope through its two neighbours. */
  const slope = (v0, v1, v2, t0, t2) => (Math.abs(v1 - v0) < 1e-4 || Math.abs(v2 - v1) < 1e-4 || t2 === t0 ? 0 : (v2 - v0) / (t2 - t0));
  /**
   * Where the continuous camera is at second t.
   * @param t Seconds on the story clock. Before the first moment or after the last it stays on that moment.
   * @returns {{pos, look, mm}} position, a point 10 m along its line of sight, and lens length.
   */
  function camPath(t) {
    const n = CAM.length; let i = 0; while (i < n - 2 && t >= CAM[i + 1].t) i++;
    const K = [CAM[Math.max(0, i - 1)], CAM[i], CAM[Math.min(n - 1, i + 1)], CAM[Math.min(n - 1, i + 2)]];
    const dt = Math.max(1e-6, K[2].t - K[1].t); const u = clamp((t - K[1].t) / dt, 0, 1);
    const P = K.map((k) => posOf(k.pos, t, new THREE.Vector3()));
    const yaw = [], pitch = [];
    K.forEach((k, j) => { const d = posOf(k.look, t, new THREE.Vector3()).sub(P[j]); yaw.push(Math.atan2(d.x, d.z)); pitch.push(Math.atan2(d.y, Math.hypot(d.x, d.z))); });
    const near = (a, ref) => a + Math.round((ref - a) / (2 * Math.PI)) * 2 * Math.PI;
    yaw[0] = near(yaw[0], yaw[1]); yaw[2] = near(yaw[2], yaw[1]); yaw[3] = near(yaw[3], yaw[2]);
    const blend = (v) => hermite(u, v[1], slope(v[0], v[1], v[2], K[0].t, K[2].t), v[2], slope(v[1], v[2], v[3], K[1].t, K[3].t), dt);
    const pos = new THREE.Vector3(blend(P.map((p) => p.x)), blend(P.map((p) => p.y)), blend(P.map((p) => p.z)));
    const y = blend(yaw), pt = blend(pitch);
    const look = pos.clone().add(new THREE.Vector3(Math.sin(y) * Math.cos(pt), Math.sin(pt), Math.cos(y) * Math.cos(pt)).multiplyScalar(10));
    return { pos, look, mm: blend(K.map((k) => k.mm)) };
  }
  function resolveCam(t) {
    if (CAM) { const c = camPath(t), s = shotAt(t); return { ...c, shake: s.shake || 0, roll: s.roll || 0, shot: s }; }
    const sh = shotAt(t); const u = smooth(clamp((t - sh.t0) / (sh.t1 - sh.t0), 0, 1));
    const pos = posOf(sh.a.pos, t, new THREE.Vector3()).lerp(posOf(sh.b.pos, t, new THREE.Vector3()), u);
    const look = posOf(sh.a.look, t, new THREE.Vector3()).lerp(posOf(sh.b.look, t, new THREE.Vector3()), u);
    if (sh.whip) { const w = clamp((t - sh.t0) / 0.3, 0, 1); const dir = look.clone().sub(pos); dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), (1 - smooth(w)) * 0.9); look.copy(pos).add(dir); }
    return { pos, look, mm: sh.a.mm + (sh.b.mm - sh.a.mm) * u, shake: sh.shake || 0, roll: sh.roll || 0, shot: sh };
  }
  const fovFor = (mm) => THREE.MathUtils.radToDeg(2 * Math.atan(12 / mm));

  /* ---------------- Render passes ---------------- */
  const depthMat = new THREE.ShaderMaterial({
    uniforms: { uFar: { value: 40 } },
    vertexShader: 'varying float vD; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform float uFar; varying float vD; void main(){ float d = 1.0 - clamp(vD / uFar, 0.0, 1.0); gl_FragColor = vec4(vec3(pow(d, 1.6)), 1.0); }',
  });
  const normalMat = new THREE.MeshNormalMaterial();
  const BLACK = new THREE.Color('#000');

  /* ---------------- Sound ---------------- */
  const audio = { ctx: null, on: false, noise: null, lastBeat: -1 };
  function initAudio() {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    audio.ctx = ctx; audio.noise = buf; audio.master = ctx.createGain(); audio.master.gain.value = 0.8; audio.master.connect(ctx.destination);
  }
  function noiseHit({ dur = 0.05, gain = 0.3, freq = 3000, type = 'highpass', q = 1, pan = 0 }) {
    const { ctx } = audio; const s = ctx.createBufferSource(); s.buffer = audio.noise; const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); const now = ctx.currentTime; g.gain.setValueAtTime(gain, now); g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    const p = ctx.createStereoPanner(); p.pan.value = pan; s.connect(f).connect(g).connect(p).connect(audio.master); s.start(now, Math.random() * 0.5, dur + 0.05);
  }
  function tone({ freq = 60, dur = 0.3, gain = 0.4, slide = 0.5 }) {
    const { ctx } = audio; const o = ctx.createOscillator(); const g = ctx.createGain(); const now = ctx.currentTime;
    o.frequency.setValueAtTime(freq, now); o.frequency.exponentialRampToValueAtTime(freq * slide, now + dur); g.gain.setValueAtTime(gain, now); g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    o.connect(g).connect(audio.master); o.start(now); o.stop(now + dur + 0.05);
  }
  const SFX = {
    thump: () => tone({ freq: 62, dur: 0.3, gain: 0.7 }), slam: () => tone({ freq: 52, dur: 0.35, gain: 0.85 }),
    crack: () => noiseHit({ dur: 0.35, gain: 0.25, freq: 4000 }), shatter: () => noiseHit({ dur: 1.1, gain: 0.5, freq: 3500 }),
    radio: () => noiseHit({ dur: 0.25, gain: 0.12, freq: 2500, type: 'bandpass', q: 3 }), static: () => noiseHit({ dur: 0.9, gain: 0.22, freq: 2200, type: 'bandpass', q: 0.7 }),
    swell: () => tone({ freq: 48, dur: 2.2, gain: 0.35, slide: 0.9 }), whoosh: () => noiseHit({ dur: 0.25, gain: 0.35, freq: 900, type: 'bandpass', q: 0.8 }),
    impact: () => { tone({ freq: 90, dur: 0.18, gain: 0.6 }); noiseHit({ dur: 0.12, gain: 0.3, freq: 1800 }); }, roar: () => { tone({ freq: 110, dur: 0.9, gain: 0.4, slide: 0.55 }); noiseHit({ dur: 0.8, gain: 0.25, freq: 500, type: 'bandpass', q: 0.6 }); },
  };
  function audioFrame(prevT, t) {
    if (!audio.on || !audio.ctx || t < prevT || t - prevT > 0.5) return;
    const dt = t - prevT; const band = (S.clicks || []).find(([a, b]) => t >= a && t < b);
    if (band && Math.random() < band[2] * dt * 2) { const burst = 2 + Math.floor(Math.random() * 4); for (let i = 0; i < burst; i++) setTimeout(() => noiseHit({ dur: 0.015, gain: band[3], freq: band[4], type: band[4] < 2000 ? 'lowpass' : 'highpass', pan: Math.random() * 1.4 - 0.7 }), i * 35); }
    for (const a of humans) for (const f of a.fires) { const n0 = Math.floor((prevT - f[0]) / SHOT_GAP), n1 = Math.floor((t - f[0]) / SHOT_GAP); if (t >= f[0] && t < f[1] && n1 !== n0) noiseHit({ dur: 0.18, gain: 0.7, freq: 700, type: 'lowpass' }); }
    for (const pr of projectiles) if (prevT < pr.t && t >= pr.t) SFX.whoosh();
    if (S.beat && t < S.beat.until) { const beat = Math.floor(t / S.beat.period); if (beat !== audio.lastBeat) { audio.lastBeat = beat; tone({ freq: beat % 4 === 0 ? 58 : 46, dur: 0.22, gain: 0.3, slide: 0.6 }); } }
    for (const b of bursts) if (prevT < b.t && t >= b.t) SFX.shatter();
    for (const [te, kind] of S.sfx || []) if (prevT < te && t >= te) SFX[kind]?.();
  }

  /* ---------------- UI ---------------- */
  const fmt = (s) => { const m = Math.floor(s / 60); return `${String(m).padStart(2, '0')}:${(s - m * 60).toFixed(2).padStart(5, '0')}`; };
  document.title = `${S.title} Previz`;
  $('title').innerHTML = `${S.title} <span>·</span> Previz`;
  $('meta').textContent = S.meta || '';
  $('total').textContent = fmt(DURATION);
  $('legend').innerHTML = [...actors.filter((a) => a.kind === 'human'), ...(S.legendExtra || [])].map((a) => `<span><i style="background:${a.color}"></i>${a.fullName || a.name}</span>`).join('');
  const tl = $('timeline');
  for (const tk of S.takes) { const d = document.createElement('div'); d.className = 'take'; d.style.left = (tk.t0 / DURATION * 100) + '%'; d.style.width = ((tk.t1 - tk.t0) / DURATION * 100) + '%'; d.innerHTML = `<b>Take ${tk.no}</b>${tk.title}`; tl.appendChild(d); }
  for (const c of S.cues) { const d = document.createElement('div'); d.className = 'cue ' + c.kind; d.style.left = (c.t0 / DURATION * 100) + '%'; d.style.width = ((c.t1 - c.t0) / DURATION * 100) + '%'; tl.appendChild(d); }
  for (const sh of SHOTS.slice(1)) { const d = document.createElement('div'); d.className = 'cut'; d.style.left = (sh.t0 / DURATION * 100) + '%'; tl.appendChild(d); }
  const head = document.createElement('div'); head.className = 'head'; tl.appendChild(head);

  let time = 0, playing = false, freeCam = false, lensMM = 28, lastCaption = '', showLabels = true, pass = 'beauty', exporting = false, exportLabels = false, matchPlace = null;
  const setTime = (t) => { time = clamp(t, 0, DURATION); };
  function setPlaying(p) { playing = p; $('play').textContent = p ? 'Pause' : 'Play'; if (p && time >= DURATION - 0.01) time = 0; if (p && audio.on) audio.ctx.resume(); }

  const player = $('player');
  S.takes.forEach((tk) => {
    const el = document.createElement('article'); el.className = 'shot'; el.tabIndex = 0;
    el.innerHTML = `<div class="no"><span>TAKE ${tk.no} · ${fmt(tk.t0)}–${fmt(tk.t1)}</span><span>${tk.place}</span></div><h3>${tk.title}</h3><p>${tk.beat}</p>
      <ol>${SHOTS.filter((sh) => sh.t0 >= tk.t0 && sh.t0 < tk.t1).map((sh) => `<li data-shot="${sh.id}"><b>${sh.id}</b>${sh.name}</li>`).join('')}</ol>
      <div class="dl"><button type="button" data-watch="${tk.no}">Watch MP4</button><button type="button" data-export="${tk.no}">Render MP4</button><span class="dlnote" id="dlnote${tk.no}"></span></div>`;
    el.addEventListener('click', (e) => {
      if (e.target.dataset.export) { e.stopPropagation(); renderAndSave(tk.no); return; }
      if (e.target.dataset.watch) { e.stopPropagation(); watchClip(tk.no); return; }
      setTime(tk.t0 + 0.01);
    });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') setTime(tk.t0 + 0.01); });
    $('shots').appendChild(el); tk.el = el;
  });
  /** Plays the pre-rendered clip that ships beside the page (clips/take-N.mp4). */
  async function watchClip(no) {
    const url = `clips/take-${no}.mp4`;
    const ok = await fetch(url, { method: 'HEAD' }).then((r) => r.ok).catch(() => false);
    if (!ok) { $(`dlnote${no}`).textContent = 'No pre-rendered clip yet — use Render MP4.'; return; }
    player.querySelector('video').src = url; player.querySelector('.cap').textContent = `Take ${no} — use the ⋮ menu on the video to download`; player.hidden = false; player.querySelector('video').play().catch(() => {});
  }
  player.querySelector('.close').onclick = () => { player.hidden = true; player.querySelector('video').pause(); };
  async function renderAndSave(no) {
    const note = $(`dlnote${no}`);
    try {
      const blob = await exportTake(no, { onProgress: (p) => { note.textContent = `Rendering ${Math.round(p * 100)}%`; } });
      const url = URL.createObjectURL(blob);
      player.querySelector('video').src = url; player.querySelector('.cap').textContent = `Take ${no} — rendered just now · ⋮ menu to download`; player.hidden = false;
      const a = document.createElement('a'); a.href = url; a.download = `${S.slug || 'previz'}-take-${no}.mp4`; document.body.appendChild(a); a.click(); a.remove();
      note.textContent = 'Rendered';
    } catch (err) { note.textContent = `Could not render: ${err.message}`; }
  }

  $('play').onclick = () => setPlaying(!playing);
  $('restart').onclick = () => { setTime(0); setPlaying(true); };
  const scrubFrom = (e) => { const r = tl.getBoundingClientRect(); setTime((e.clientX - r.left) / r.width * DURATION); };
  tl.addEventListener('pointerdown', (e) => { tl.setPointerCapture(e.pointerId); scrubFrom(e); tl.onpointermove = scrubFrom; });
  tl.addEventListener('pointerup', () => { tl.onpointermove = null; });
  function setFree(on) {
    freeCam = on; controls.enabled = on; $('camFree').checked = on; $('camPlanned').checked = !on; $('topView').hidden = !on; $('lensWrap').hidden = !on;
    if (on) { const c = resolveCam(time); controls.target.copy(c.look); lensMM = Math.round(c.mm); $('lens').value = lensMM; $('lensVal').textContent = lensMM + 'mm'; }
  }
  $('camPlanned').onchange = () => setFree(false);
  $('camFree').onchange = () => setFree(true);
  $('lens').oninput = (e) => { lensMM = +e.target.value; $('lensVal').textContent = lensMM + 'mm'; };
  $('topView').onclick = () => { const d = actors[0].track.at(time); controls.target.copy(d); camera.position.set(d.x + 0.01, d.y + 70, d.z + 0.01); lensMM = 24; };
  for (const id of ['passBeauty', 'passDepth', 'passNormal']) $(id).onchange = (e) => { pass = e.target.value; };
  $('labels').onclick = (e) => { showLabels = !showLabels; e.target.textContent = showLabels ? 'Names on' : 'Names off'; };
  $('sound').onclick = (e) => { if (!audio.ctx) initAudio(); audio.on = !audio.on; if (audio.on) audio.ctx.resume(); e.target.textContent = audio.on ? 'Sound on' : 'Sound off'; };

  // Reference match: camera jumps to where the place's reference picture was taken, and the picture is laid over the render.
  const matchBar = $('matchbar');
  matchBar.innerHTML = `<span class="lbl">Match reference</span>` + (S.places || []).map((p, i) => `<button type="button" data-place="${i}">${p.name}</button>`).join('') + `<label class="lens">Overlay <input id="matchOpacity" type="range" min="0" max="1" step="0.05" value="0.5"></label><button type="button" id="matchOff">Done</button>`;
  const overlay = $('refOverlay');
  matchBar.addEventListener('click', (e) => {
    if (e.target.id === 'matchOff') { matchPlace = null; overlay.hidden = true; matchBar.classList.remove('on'); return; }
    const i = e.target.dataset.place; if (i === undefined) return;
    matchPlace = S.places[+i]; setPlaying(false); setFree(false); if (matchPlace.t !== undefined) setTime(matchPlace.t);
    overlay.src = matchPlace.ref; overlay.hidden = false; overlay.style.opacity = $('matchOpacity').value; matchBar.classList.add('on');
    matchBar.querySelectorAll('[data-place]').forEach((b) => b.classList.toggle('sel', b === e.target));
  });
  matchBar.addEventListener('input', (e) => { if (e.target.id === 'matchOpacity') overlay.style.opacity = e.target.value; });

  /**
   * Free-camera flying: W/S forward/back along the view, A/D sideways, E/Q up/down,
   * Shift to go fast. Moves the orbit target with the camera so dragging still
   * looks around from the new spot. Keys only fly while the free camera is on.
   */
  const flyKeys = new Set();
  const FLY_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight']);
  window.addEventListener('keyup', (e) => flyKeys.delete(e.code));
  window.addEventListener('blur', () => flyKeys.clear());
  function flyStep(dt) {
    if (!freeCam || !flyKeys.size) return;
    const speed = (flyKeys.has('ShiftLeft') || flyKeys.has('ShiftRight') ? 24 : 6) * dt;
    const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd);
    const flat = fwd.clone().setY(0).normalize(); const right = new THREE.Vector3().crossVectors(flat, new THREE.Vector3(0, 1, 0));
    const move = new THREE.Vector3();
    if (flyKeys.has('KeyW')) move.addScaledVector(fwd, 1);
    if (flyKeys.has('KeyS')) move.addScaledVector(fwd, -1);
    if (flyKeys.has('KeyD')) move.addScaledVector(right, 1);
    if (flyKeys.has('KeyA')) move.addScaledVector(right, -1);
    if (flyKeys.has('KeyE')) move.y += 1;
    if (flyKeys.has('KeyQ')) move.y -= 1;
    if (!move.lengthSq()) return;
    move.normalize().multiplyScalar(speed);
    camera.position.add(move); controls.target.add(move);
  }
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' && e.target.type === 'range') return;
    if (freeCam && FLY_KEYS.has(e.code)) { flyKeys.add(e.code); e.preventDefault(); return; }
    if (e.code === 'Space') { e.preventDefault(); setPlaying(!playing); }
    if (e.key === 'ArrowRight') setTime(time + 1);
    if (e.key === 'ArrowLeft') setTime(time - 1);
    if (e.key === 'f' || e.key === 'F') setFree(!freeCam);
  });
  function resize() { if (exporting) return; const w = monitor.clientWidth, h = monitor.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  new ResizeObserver(resize).observe(monitor); resize();

  /* ---------------- One frame at time t ---------------- */
  function renderAt(t, { forceBeauty = false } = {}) {
    flashLight.intensity = 0;
    for (const a of actors) {
      const vis = !!inAny(a.visible, t); a.root.visible = vis; if (a.body.arrow) a.body.arrow.visible = vis && pass === 'beauty' && !exporting;
      if (!vis) continue;
      const ctx = ctxFor(a, t); a.lastYaw = ctx.yaw;
      a.root.position.copy(ctx.p); a.root.rotation.y = ctx.yaw;
      a.rig.animate(a.body, ctx);
      if (a.label) a.label.visible = showLabels && (!exporting || exportLabels);   // a labelled export keeps the name tags
    }
    updateGunfire(t); updateProjectiles(t); updateBursts(t);
    for (const d of doors) d.update(t);
    policeBars.forEach(([r, b]) => { const on = Math.floor(t * 4) % 2 === 0; r.material = on ? M.redGlow : M.dark; b.material = on ? M.dark : M.blueGlow; });
    S.update?.(t);

    let cam;
    if (freeCam && !exporting) { controls.update(); camera.fov = fovFor(lensMM); cam = { mm: lensMM, shot: shotAt(t), free: true }; }
    else if (matchPlace && !exporting) { camera.position.set(...matchPlace.cam.pos); camera.lookAt(V(...matchPlace.cam.look)); camera.fov = fovFor(matchPlace.cam.mm); cam = { mm: matchPlace.cam.mm, shot: shotAt(t) }; }
    else {
      cam = resolveCam(t); const s = cam.shake * 0.035;
      camera.position.copy(cam.pos).add(tmp.set(Math.sin(t * 7.1) * s, Math.sin(t * 9.3 + 1) * s, Math.sin(t * 5.7 + 2) * s * 0.5));
      camera.lookAt(cam.look); camera.rotateZ(THREE.MathUtils.degToRad(cam.roll)); camera.fov = fovFor(cam.mm);
    }
    camera.updateProjectionMatrix();

    const inside = S.isInside ? S.isInside(camera.position) : false; const k = inside ? 1 : 0;
    hemi.intensity = inside ? 0.3 : LIGHT.hemi; sun.intensity = inside ? 0 : LIGHT.sun; indoorAmb.intensity = inside ? 0.55 : 0;
    scene.fog.color.copy(inside ? IN_FOG : OUT_FOG); scene.fog.near = inside ? 20 : FOG_NEAR; scene.fog.far = inside ? 120 : FOG_FAR;
    for (const l of interiorLights) l.intensity = l.userData.base * k * (0.9 + 0.1 * Math.sin(t * 3 + l.position.x));
    const focus = actors[0].track.at(t); sun.position.set(focus.x - 60, 55, focus.z + 40); sun.target.position.copy(focus);

    const p = forceBeauty ? 'beauty' : pass;
    if (p !== 'beauty') {
      const bg = scene.background, fog = scene.fog; scene.background = BLACK; scene.fog = null;
      depthMat.uniforms.uFar.value = inside ? 22 : 70; scene.overrideMaterial = p === 'depth' ? depthMat : normalMat;
      actors.forEach((a) => a.label && (a.label.visible = false));
      renderer.render(scene, camera); scene.overrideMaterial = null; scene.background = bg; scene.fog = fog;
    } else renderer.render(scene, camera);
    return cam;
  }

  function updateHud(t, cam) {
    const tk = S.takes.find((x) => t >= x.t0 && t < x.t1) || S.takes[S.takes.length - 1]; const sh = shotAt(t);
    $('slateTake').textContent = matchPlace ? `Reference match · ${matchPlace.name}` : `Shot ${sh.id} · ${sh.name}`;
    $('slateNote').textContent = `Take ${tk.no} · ${tk.place}`;
    $('slateCam').textContent = freeCam ? 'FREE CAM — WASD fly · E/Q up/down · Shift fast · drag to look' : matchPlace ? 'MATCHED TO REFERENCE' : 'PLANNED CAM';
    $('slateLens').textContent = `${Math.round(freeCam ? lensMM : cam?.mm || lensMM)}mm · ${fmt(t)}`;
    $('tc').textContent = fmt(t); head.style.left = `calc(${t / DURATION * 100}% - 1px)`;
    S.takes.forEach((x) => x.el.classList.toggle('on', x === tk));
    document.querySelectorAll('.shot ol li').forEach((li) => li.classList.toggle('on', li.dataset.shot === sh.id));
    const html = S.cues.filter((c) => t >= c.t0 && t < c.t1).map((c) => c.kind === 'sfx' ? `<div class="sfx">[ ${c.text} ]</div>` : `<div class="who ${c.kind === 'radio' ? 'radio' : ''}">${c.who}</div><div class="line">${c.text}</div>`).join('');
    if (html !== lastCaption) { $('caption').innerHTML = html; lastCaption = html; }
  }

  let last = performance.now(), prevTime = 0;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (!exporting) {
      flyStep(dt);
      if (playing) { time += dt; if (time >= DURATION) { time = DURATION; setPlaying(false); } }
      audioFrame(prevTime, time); prevTime = time;
      const cam = renderAt(time); updateHud(time, cam);
    }
    requestAnimationFrame(frame);
  }

  /* ---------------- MP4 export ---------------- */
  /** Draws the review slate and captions onto an exported frame. */
  function drawOverlay(g, t, w, h) {
    const sh = shotAt(t); const tk = S.takes.find((x) => t >= x.t0 && t < x.t1) || S.takes[S.takes.length - 1];
    g.save(); g.shadowColor = 'rgba(0,0,0,.9)'; g.shadowBlur = 6; g.fillStyle = '#e9e6de';
    g.font = '600 ' + Math.round(h * 0.03) + 'px Barlow Condensed, Arial Narrow, sans-serif'; g.fillText(`${S.title.toUpperCase()} · SHOT ${sh.id} · ${sh.name.toUpperCase()}`, w * 0.025, h * 0.055);
    g.font = `${Math.round(h * 0.02)}px IBM Plex Mono, Menlo, monospace`; g.fillText(`TAKE ${tk.no} · ${tk.place} · ${fmt(t)}`, w * 0.025, h * 0.09);
    g.textAlign = 'center'; let y = h * 0.9;
    for (const c of S.cues.filter((c) => t >= c.t0 && t < c.t1).reverse()) {
      if (c.kind === 'sfx') { g.font = `italic ${Math.round(h * 0.022)}px IBM Plex Mono, Menlo, monospace`; g.fillStyle = '#a9b3c2'; g.fillText(`[ ${c.text} ]`, w / 2, y); y -= h * 0.045; }
      else { g.font = '500 ' + Math.round(h * 0.036) + 'px IBM Plex Sans, system-ui, sans-serif'; g.fillStyle = '#ffffff'; g.fillText(c.text, w / 2, y); g.font = `${Math.round(h * 0.018)}px IBM Plex Mono, Menlo, monospace`; g.fillStyle = c.kind === 'radio' ? '#f2b35b' : '#8b919b'; g.fillText(c.who.toUpperCase(), w / 2, y - h * 0.045); y -= h * 0.1; }
    }
    g.restore();
  }
  /**
   * Renders one take frame by frame and encodes it to H.264 MP4 in the browser
   * (WebCodecs + mp4-muxer). Deterministic: frame i is time t0 + i/fps.
   * @param {number} no Take number.
   * @param {{fps?:number,width?:number,height?:number,overlay?:boolean,pass?:string,onProgress?:Function}} o
   * @returns {Promise<Blob>} The MP4 file.
   */
  async function exportTake(no, { fps = 24, width = 1280, height = 720, overlay: withOverlay = true, pass: exportPass = 'beauty', labels = false, onProgress } = {}) {
    if (!('VideoEncoder' in window)) throw new Error('this browser has no video encoder (use Chrome)');
    const { Muxer, ArrayBufferTarget } = await import('https://cdn.jsdelivr.net/npm/mp4-muxer@5.1.3/build/mp4-muxer.mjs');
    const tk = S.takes.find((x) => x.no === no); const frames = Math.round((tk.t1 - tk.t0) * fps);
    exporting = true; exportLabels = labels; const prevPass = pass; pass = exportPass; const wasFree = freeCam; freeCam = false; const wasMatch = matchPlace; matchPlace = null;
    renderer.setPixelRatio(1); renderer.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix();
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({ target, video: { codec: 'avc', width, height }, fastStart: 'in-memory' });
    let failure = null;
    const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { failure = e; } });
    enc.configure({ codec: 'avc1.640028', width, height, bitrate: 8_000_000, framerate: fps });
    const comp = document.createElement('canvas'); comp.width = width; comp.height = height; const g = comp.getContext('2d');
    try {
      for (let i = 0; i < frames; i++) {
        if (failure) throw failure;
        const t = tk.t0 + i / fps; renderAt(t);
        g.drawImage(renderer.domElement, 0, 0, width, height);
        if (withOverlay && exportPass === 'beauty') drawOverlay(g, t, width, height);
        const vf = new VideoFrame(comp, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
        enc.encode(vf, { keyFrame: i % (fps * 2) === 0 }); vf.close();
        if (enc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 0));
        if (i % 12 === 0) { onProgress?.(i / frames); await new Promise((r) => setTimeout(r, 0)); }
      }
      await enc.flush(); muxer.finalize();
    } finally {
      exporting = false; exportLabels = false; pass = prevPass; freeCam = wasFree; matchPlace = wasMatch;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); resize();
    }
    onProgress?.(1);
    return new Blob([target.buffer], { type: 'video/mp4' });
  }

  /* ---------------- Control surface ---------------- */
  const api = {
    ready: true,
    seek: (s) => { setPlaying(false); setTime(s); },
    takes: () => S.takes.map(({ no, t0, t1, title }) => ({ no, t0, t1, title })),
    places: () => (S.places || []).map((p, i) => ({ i, name: p.name })),
    match: (i) => matchBar.querySelector(`[data-place="${i}"]`)?.click(),
    unmatch: () => $('matchOff').click(),
    where: (s) => Object.fromEntries(actors.map((a) => [a.key, a.track.at(s).toArray().map((v) => +v.toFixed(1))])),
    exportTake,
  };
  window.previz = api;
  $('loading')?.remove();
  requestAnimationFrame(frame);
  return api;
}
