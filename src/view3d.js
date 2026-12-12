// 3D view: builds a three.js scene from the plan (all levels) with orbit and walk-through cameras.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { allLevels } from './levels.js';
import { roomGeoms, wallPoly } from './rooms.js';
import { getTexture } from './textures.js';
import { dist, DEG } from './geometry.js';

const M = 0.01; // cm -> m
const DOOR_H = 205, WIN_SILL = 90, WIN_H = 120;

function mat(color, tex) {
  const t = getTexture(tex);
  return new THREE.MeshStandardMaterial({ color, map: t || null, roughness: 0.9, metalness: 0 });
}

// Box with UVs measured in metres so textures keep a constant scale.
function box(w, h, d, material) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const sizes = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v;
    uv.setXY(i, uv.getX(i) * sizes[f][0], uv.getY(i) * sizes[f][1]);
  }
  return new THREE.Mesh(g, material);
}

function shapeMesh(poly, material, y, up = true) {
  const shape = new THREE.Shape(poly.map((p) => new THREE.Vector2(p[0] * M, -p[1] * M)));
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI / 2); // x stays, shape y (=-plan y) becomes z = plan y
  const m = new THREE.Mesh(g, material);
  m.position.y = y;
  if (!up) m.rotation.x = Math.PI;
  return m;
}

function buildWall(group, w, openings, elev, lvlH, joinedAny) {
  const len = dist(w.a, w.b);
  if (len < 1) return;
  const h = (w.h > 0 ? w.h : lvlH) * M;
  const ux = (w.b[0] - w.a[0]) / len, uy = (w.b[1] - w.a[1]) / len;
  const e = w.t / 2; // extend so corners close
  const start = -e, end = len + e;
  const color = w.color || '#efece6';
  const wallMat = mat(color, w.tex || 'none');
  const ops = openings.filter((o) => o.wall === w.id).map((o) => {
    const type = o.type === 'window';
    const oh = (o.h > 0 ? o.h : type ? WIN_H : DOOR_H);
    const sill = o.sill != null ? o.sill : type ? WIN_SILL : 0;
    return { a: Math.max(0, o.pos - o.w / 2), b: Math.min(len, o.pos + o.w / 2), sill, top: Math.min(sill + oh, h / M), type, o };
  }).sort((p, q) => p.a - q.a);
  const piece = (u0, u1, y0, y1, m = wallMat) => {
    if (u1 - u0 < 0.2 || y1 - y0 < 0.2) return null;
    const mesh = box((u1 - u0) * M, (y1 - y0) * M, w.t * M, m);
    const mu = (u0 + u1) / 2;
    mesh.position.set((w.a[0] + ux * mu) * M, elev * M + ((y0 + y1) / 2) * M, (w.a[1] + uy * mu) * M);
    mesh.rotation.y = -Math.atan2(uy, ux);
    group.add(mesh);
    return mesh;
  };
  let cursor = start;
  for (const o of ops) {
    piece(cursor, o.a, 0, h / M);
    if (o.sill > 0) piece(o.a, o.b, 0, o.sill);
    piece(o.a, o.b, o.top, h / M);
    if (o.type) {
      const glass = new THREE.MeshStandardMaterial({ color: '#bfe3ff', transparent: true, opacity: 0.35, roughness: 0.1 });
      const p = piece(o.a, o.b, o.sill, o.top, glass);
      if (p) { p.scale.z = 0.15; }
    } else {
      const leaf = new THREE.MeshStandardMaterial({ color: '#f2efe8', roughness: 0.7 });
      const p = piece(o.a, o.b, 0, o.top, leaf);
      if (p) { p.scale.z = 0.3; }
    }
    cursor = Math.max(cursor, o.b);
  }
  piece(cursor, end, 0, h / M);
}

function buildItem(group, it, elev) {
  const mesh = new THREE.Group();
  const h = (it.h > 0 ? it.h : 80);
  const z = it.z || 0;
  const material = new THREE.MeshStandardMaterial({ color: it.color || '#7aa2d6', roughness: 0.8 });
  const edge = new THREE.LineBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.55 });
  const add = (w, hh, d, x, y, zz) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w * M, hh * M, d * M), material);
    b.position.set(x * M, y * M, zz * M);
    mesh.add(b);
    const l = new THREE.LineSegments(new THREE.EdgesGeometry(b.geometry), edge);
    l.position.copy(b.position);
    mesh.add(l);
  };
  if (/sofa|chair|fratelli/i.test(it.name) && h > 60 && !/dining|office/i.test(it.name)) {
    // seat + back + arms read better than a plain block
    const back = Math.min(22, it.d * 0.25), arm = Math.min(18, it.w * 0.1);
    add(it.w, h * 0.5, it.d, 0, h * 0.25, 0);
    add(it.w, h, back, 0, h / 2, -it.d / 2 + back / 2);
    add(arm, h * 0.7, it.d, -it.w / 2 + arm / 2, h * 0.35, 0);
    add(arm, h * 0.7, it.d, it.w / 2 - arm / 2, h * 0.35, 0);
  } else {
    add(it.w, h, it.d, 0, h / 2, 0);
  }
  mesh.position.set(it.x * M, (elev + z) * M, it.y * M);
  mesh.rotation.y = -(it.rot || 0) * DEG;
  group.add(mesh);
}

function buildStairs(group, it, elev) {
  const n = Math.max(2, Math.round((it.h || 250) / 18));
  const run = it.d / n, h = it.h || 250;
  const material = new THREE.MeshStandardMaterial({ color: it.color || '#8fc28a', roughness: 0.8 });
  const edge = new THREE.LineBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.5 });
  const g = new THREE.Group();
  for (let i = 0; i < n; i++) {
    const sh = ((i + 1) * h) / n;
    const b = new THREE.Mesh(new THREE.BoxGeometry(it.w * M, sh * M, run * M), material);
    // step 0 is at the front (+d/2); steps rise toward the back (-d/2)
    b.position.set(0, (sh / 2) * M, (it.d / 2 - run * (i + 0.5)) * M);
    g.add(b);
    const ln = new THREE.LineSegments(new THREE.EdgesGeometry(b.geometry), edge);
    ln.position.copy(b.position);
    g.add(ln);
  }
  g.position.set(it.x * M, elev * M, it.y * M);
  g.rotation.y = -(it.rot || 0) * DEG;
  group.add(g);
}

export function createView3D(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#dfe6ee');
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.15));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(4, 10, 6);
  scene.add(sun);

  const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 200);
  camera.up.set(0, 1, 0);
  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enableDamping = true;
  let mode = 'orbit';
  let model = new THREE.Group();
  scene.add(model);
  let running = false, raf = 0;
  const opts = { ceilings: false, roof: false, level: 'all' };
  let lastDoc = null;
  const walk = { yaw: 0, pitch: 0, pos: new THREE.Vector3(0, 1.6, 0), keys: new Set(), look: null, walls: [], ops: [] };

  // Solid wall segments of the level being walked through. Doors are gaps; windows stay solid.
  function blockedAt(x, z) {
    const px = x / M, py = z / M;
    for (const w of walk.walls) {
      const len = dist(w.a, w.b) || 1;
      const ux = (w.b[0] - w.a[0]) / len, uy = (w.b[1] - w.a[1]) / len;
      const t = (px - w.a[0]) * ux + (py - w.a[1]) * uy;
      const n = Math.abs(-(px - w.a[0]) * uy + (py - w.a[1]) * ux);
      if (t < -w.t / 2 - 20 || t > len + w.t / 2 + 20 || n > w.t / 2 + 22) continue;
      const door = walk.ops.some((o) => o.wall === w.id && o.type === 'door' && t >= o.pos - o.w / 2 && t <= o.pos + o.w / 2);
      if (!door) return true;
    }
    return false;
  }
  let center = new THREE.Vector3(), radius = 6;

  function resize() {
    const r = container.getBoundingClientRect();
    if (!r.width || !r.height) return;
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / r.height;
    camera.updateProjectionMatrix();
  }

  function rebuild(doc) {
    lastDoc = doc;
    walk.walls = doc.walls; walk.ops = doc.openings;
    scene.remove(model);
    model.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    model = new THREE.Group();
    scene.add(model);
    const levels = allLevels(doc);
    let minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity, top = 0;
    const gridY = -0.01;
    for (const L of levels) {
      if (opts.level !== 'all' && L.index > opts.level) continue;
      const lvlH = L.height;
      const geoms = roomGeoms(L.walls, L.openings, L.rooms);
      for (const r of L.rooms) {
        const g = geoms.get(r.id);
        if (!g) continue;
        model.add(shapeMesh(g.poly, mat(r.color || '#e9dcc3', r.tex || 'none'), (L.elevation + 0.5) * M));
        if (L.ceiling && opts.ceilings) model.add(shapeMesh(g.poly, new THREE.MeshStandardMaterial({ color: '#f7f7f5', side: THREE.FrontSide }), (L.elevation + lvlH - 0.5) * M, false));
      }
      // floor slab under everything so unroomed areas are not see-through
      if (L.walls.length) {
        const xs = L.walls.flatMap((w) => [w.a[0], w.b[0]]), ys = L.walls.flatMap((w) => [w.a[1], w.b[1]]);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        const slab = new THREE.Mesh(new THREE.BoxGeometry((x1 - x0) * M, 0.1, (y1 - y0) * M), new THREE.MeshStandardMaterial({ color: '#b8b2a7', roughness: 1 }));
        slab.position.set(((x0 + x1) / 2) * M, (L.elevation) * M - 0.05, ((y0 + y1) / 2) * M);
        model.add(slab);
        minx = Math.min(minx, x0 * M); maxx = Math.max(maxx, x1 * M); minz = Math.min(minz, y0 * M); maxz = Math.max(maxz, y1 * M);
        top = Math.max(top, (L.elevation + lvlH) * M);
      }
      for (const w of L.walls) buildWall(model, w, L.openings, L.elevation, lvlH);
      for (const it of L.items) {
        if (it.stairs) buildStairs(model, it, L.elevation); else buildItem(model, it, L.elevation);
        minx = Math.min(minx, (it.x - it.w) * M); maxx = Math.max(maxx, (it.x + it.w) * M);
        minz = Math.min(minz, (it.y - it.d) * M); maxz = Math.max(maxz, (it.y + it.d) * M);
      }
    }
    if (doc.roof && doc.roof.on && opts.roof && isFinite(minx)) addRoof(doc.roof, levels, opts);
    if (isFinite(minx)) {
      center.set((minx + maxx) / 2, top / 2, (minz + maxz) / 2);
      radius = Math.max(4, Math.hypot(maxx - minx, maxz - minz) * 0.9);
    }
    const grid = new THREE.GridHelper(40, 40, 0x9aa3b0, 0xc3cad4);
    grid.position.y = gridY;
    model.add(grid);
  }

  function addRoof(roof, levels, o) {
    const used = levels.filter((L) => L.walls.length && (o.level === 'all' || L.index <= o.level));
    if (!used.length) return;
    const L = used[used.length - 1];
    const xs = L.walls.flatMap((w) => [w.a[0], w.b[0]]), ys = L.walls.flatMap((w) => [w.a[1], w.b[1]]);
    const ov = roof.overhang || 30;
    const x0 = (Math.min(...xs) - ov) * M, x1 = (Math.max(...xs) + ov) * M, z0 = (Math.min(...ys) - ov) * M, z1 = (Math.max(...ys) + ov) * M;
    const y0 = (L.elevation + L.height) * M;
    const spanX = x1 - x0, spanZ = z1 - z0;
    const ridgeAlongX = spanX >= spanZ;
    const span = ridgeAlongX ? spanZ : spanX;
    const rise = Math.tan((roof.pitch || 30) * DEG) * span / 2;
    const mid = ridgeAlongX ? (z0 + z1) / 2 : (x0 + x1) / 2;
    const v = [];
    // two sloped planes + two gable triangles
    const R0 = ridgeAlongX ? [x0, y0 + rise, mid] : [mid, y0 + rise, z0];
    const R1 = ridgeAlongX ? [x1, y0 + rise, mid] : [mid, y0 + rise, z1];
    let tris;
    if (ridgeAlongX) {
      const a = [x0, y0, z0], b = [x1, y0, z0], c = [x1, y0, z1], d = [x0, y0, z1];
      tris = [[a, b, R1], [a, R1, R0], [d, R0, R1], [d, R1, c], [a, R0, d], [b, c, R1]];
    } else {
      const a = [x0, y0, z0], b = [x1, y0, z0], c = [x1, y0, z1], d = [x0, y0, z1];
      tris = [[a, R0, R1], [a, R1, d], [b, c, R1], [b, R1, R0], [a, b, R0], [d, R1, c]];
    }
    tris.forEach((t) => t.forEach((p) => v.push(...p)));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: '#9b5a46', roughness: 0.9, side: THREE.DoubleSide }));
    model.add(m);
  }

  function frameOrbit() {
    const R = Math.max(radius, center.y * 2.4, 4);
    camera.position.set(center.x + R * 0.55, center.y + R * 0.85, center.z + R * 0.85);
    orbit.target.copy(center);
    orbit.update();
  }

  function enterWalk() {
    const p = (lastDoc && lastDoc.walls.length) ? lastDoc : null;
    walk.pos.set(center.x, (opts.level === 'all' ? 0 : 0) + 1.6, center.z);
    if (p) {
      const L = allLevels(lastDoc)[lastDoc.level];
      const geoms = roomGeoms(L.walls, L.openings, L.rooms);
      const first = [...geoms.values()][0];
      if (first) walk.pos.set(first.label[0] * M, (L.elevation * M) + 1.6, first.label[1] * M);
      else walk.pos.y = L.elevation * M + 1.6;
    }
    walk.yaw = 0; walk.pitch = 0;
    if (lastDoc) { walk.walls = lastDoc.walls; walk.ops = lastDoc.openings; }
  }

  function setMode(m) {
    mode = m;
    orbit.enabled = m === 'orbit';
    if (m === 'walk') { enterWalk(); opts.ceilings = true; if (lastDoc) rebuild(lastDoc); } else frameOrbit();
  }

  const el = renderer.domElement;
  el.addEventListener('pointerdown', (e) => { if (mode === 'walk') { walk.look = { x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); } });
  el.addEventListener('pointermove', (e) => {
    if (mode !== 'walk' || !walk.look) return;
    walk.yaw -= (e.clientX - walk.look.x) * 0.004;
    walk.pitch = Math.max(-1.2, Math.min(1.2, walk.pitch - (e.clientY - walk.look.y) * 0.004));
    walk.look = { x: e.clientX, y: e.clientY };
  });
  el.addEventListener('pointerup', () => { walk.look = null; });
  const keyDown = (e) => { if (mode === 'walk' && !/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) walk.keys.add(e.key.toLowerCase()); };
  const keyUp = (e) => walk.keys.delete(e.key.toLowerCase());
  window.addEventListener('keydown', keyDown);
  window.addEventListener('keyup', keyUp);

  function frame(dt) {
    if (mode === 'walk') {
      const sp = (walk.keys.has('shift') ? 3.5 : 1.6) * dt;
      const fwd = (walk.keys.has('w') || walk.keys.has('arrowup') ? 1 : 0) - (walk.keys.has('s') || walk.keys.has('arrowdown') ? 1 : 0);
      const side = (walk.keys.has('d') || walk.keys.has('arrowright') ? 1 : 0) - (walk.keys.has('a') || walk.keys.has('arrowleft') ? 1 : 0);
      const dx = (-Math.sin(walk.yaw) * fwd + Math.cos(walk.yaw) * side) * sp;
      const dz = (-Math.cos(walk.yaw) * fwd - Math.sin(walk.yaw) * side) * sp;
      if (!blockedAt(walk.pos.x + dx, walk.pos.z)) walk.pos.x += dx;
      if (!blockedAt(walk.pos.x, walk.pos.z + dz)) walk.pos.z += dz;
      camera.position.copy(walk.pos);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(walk.pitch, walk.yaw, 0);
    } else orbit.update();
    renderer.render(scene, camera);
  }

  let last = 0;
  function loop(t) {
    if (!running) return;
    raf = requestAnimationFrame(loop);
    frame(Math.min(0.1, (t - last) / 1000));
    last = t;
  }

  return {
    get mode() { return mode; },
    opts,
    update(doc) { if (running) rebuild(doc); else lastDoc = doc; },
    show(doc) {
      running = true; container.style.display = 'block'; resize(); rebuild(doc); frameOrbit(); last = performance.now(); raf = requestAnimationFrame(loop);
    },
    hide() { running = false; cancelAnimationFrame(raf); container.style.display = 'none'; },
    setMode,
    rebuild() { if (lastDoc) rebuild(lastDoc); },
    resize,
    renderOnce() { resize(); frame(0); },
    toDataURL() { frame(0); return renderer.domElement.toDataURL('image/png'); },
    get running() { return running; },
    debug() { return { pos: camera.position.toArray(), center: center.toArray(), radius, size: renderer.getSize(new THREE.Vector2()).toArray() }; },
  };
}
