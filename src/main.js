import {
  Store, createDoc, addWall, addItem, addOpening, addDim, addRoom, getById, kindOf, removeById, clampOpening,
  openingGeometry, endpointsAt, moveEndpoint, moveWall, setWallLength, wallLength, itemWarnings,
  nearestWall, toJSON, fromJSON, levelHeight,
} from './model.js';
import { switchLevel, addLevel, removeLevel, allLevels, copyWallsFromBelow } from './levels.js';
import { roomGeoms, detectRooms, wallPoly } from './rooms.js';
import { toSVG, toPDF, toPNG, pdfBytes, scheduleData, scheduleCSV } from './exporters.js';
import {
  dist, rectCorners, wallCorners, pointInPoly, closestOnSegment, snapTo, snapAngle, parseLength,
  formatLength, DEG,
} from './geometry.js';
import { LIBRARY, flatLibrary, TEXTURES } from './library.js';
import { openFile, saveFile, saveBinary, confirmDialog, alertDialog } from './io.js';

// ---------- state ----------
const store = new Store();
const view = { ox: 0, oy: 0, z: 0.6 };
let tool = 'select';
let selection = null;
let placing = null; // library spec being placed
let ghostRot = 0;
let draft = null; // { last: [x,y], first: [x,y], count }
let typed = '';
let mouse = { sx: 0, sy: 0, w: [0, 0] };
let drag = null;
let panning = null;
let spaceDown = false;
let snapOn = true;
let showDims = true;
let filePath = null;
let dirty = false;
let dimDraft = null; // first point of a measure line
let showLower = true;
let v3 = null; // 3D view (loaded on demand)
let view3dOn = false;
const AUTOSAVE = 'floorplanner.autosave.v1';

const $ = (s) => document.querySelector(s);
const canvas = $('#canvas');
const ctx = canvas.getContext('2d');

const THEMES = {
  light: { bg: '#f4f5f7', grid: '#e3e6ec', major: '#cfd4de', wall: '#2b3140', open: '#f4f5f7', acc: '#2a6fdb', bad: '#d93a3a', text: '#1d2330', mut: '#6a7284' },
  dark: { bg: '#14161a', grid: '#20242c', major: '#2c323d', wall: '#c9cfdb', open: '#14161a', acc: '#5b9bff', bad: '#ff6b6b', text: '#e8eaee', mut: '#9aa2b1' },
};
const dark = window.matchMedia('(prefers-color-scheme: dark)');
let C = dark.matches ? THEMES.dark : THEMES.light;
dark.addEventListener('change', () => { C = dark.matches ? THEMES.dark : THEMES.light; draw(); });

// ---------- helpers ----------
const doc = () => store.doc;
const toWorld = (sx, sy) => [(sx - view.ox) / view.z, (sy - view.oy) / view.z];
const toScreen = (p) => [p[0] * view.z + view.ox, p[1] * view.z + view.oy];
const px = (n) => n / view.z; // screen px -> world cm

function resize() {
  const r = canvas.parentElement.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
  draw();
}
window.addEventListener('resize', resize);

function fitView() {
  const d = doc();
  const pts = [];
  d.walls.forEach((w) => pts.push(w.a, w.b));
  d.items.forEach((i) => rectCorners(i.x, i.y, i.w, i.d, i.rot).forEach((p) => pts.push(p)));
  const r = canvas.getBoundingClientRect();
  if (!pts.length) { view.z = 0.6; view.ox = r.width / 2; view.oy = r.height / 2; return; }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const w = Math.max(maxX - minX, 100), h = Math.max(maxY - minY, 100);
  view.z = Math.max(0.05, Math.min(4, Math.min((r.width - 120) / w, (r.height - 120) / h)));
  view.ox = r.width / 2 - ((minX + maxX) / 2) * view.z;
  view.oy = r.height / 2 - ((minY + maxY) / 2) * view.z;
}

// ---------- snapping ----------
function wallEndpoints() {
  const out = [];
  doc().walls.forEach((w) => { out.push(w.a, w.b); });
  return out;
}

function snapPoint(p, { from = null, ignoreWall = null, alt = false } = {}) {
  if (!snapOn || alt) return { p: [p[0], p[1]], kind: null };
  const tol = px(12);
  let best = null;
  for (const e of wallEndpoints()) {
    const d = dist(e, p);
    if (d <= tol && (!best || d < best.d)) best = { p: [e[0], e[1]], d, kind: 'end' };
  }
  if (draft && dist(draft.first, p) <= tol && (!best || dist(draft.first, p) < best.d)) {
    best = { p: [draft.first[0], draft.first[1]], d: dist(draft.first, p), kind: 'end' };
  }
  if (best) return best;
  for (const w of doc().walls) {
    if (w.id === ignoreWall) continue;
    const c = closestOnSegment(p, w.a, w.b);
    if (c.d <= px(8) && (!best || c.d < best.d)) best = { p: c.point, d: c.d, kind: 'wall' };
  }
  if (best) return best;
  if (from) return { p: snapAngle(from, p, 15, 5), kind: 'angle' };
  return { p: [snapTo(p[0], 5), snapTo(p[1], 5)], kind: 'grid' };
}

// Snap a furniture item flush against a nearby wall, turning it to face into the room.
function snapItemToWall(spec, p, alt) {
  if (!snapOn || alt || spec.flat) return { x: snapTo(p[0], 5), y: snapTo(p[1], 5), rot: null };
  let best = null;
  for (const w of doc().walls) {
    const c = closestOnSegment(p, w.a, w.b);
    if (c.t <= 0 || c.t >= 1) continue;
    const len = wallLength(w) || 1;
    const u = [(w.b[0] - w.a[0]) / len, (w.b[1] - w.a[1]) / len];
    const n = [-u[1], u[0]];
    const signed = (p[0] - c.point[0]) * n[0] + (p[1] - c.point[1]) * n[1];
    const s = signed >= 0 ? 1 : -1;
    const contact = w.t / 2 + spec.d / 2;
    const gap = Math.abs(signed) - contact;
    if (gap < -spec.d / 2 || gap > 22) continue;
    if (!best || Math.abs(gap) < best.gap) {
      best = {
        gap: Math.abs(gap),
        x: c.point[0] + s * n[0] * contact,
        y: c.point[1] + s * n[1] * contact,
        rot: Math.atan2(u[1] * s, u[0] * s) / DEG,
      };
    }
  }
  if (best) return { x: Math.round(best.x * 10) / 10, y: Math.round(best.y * 10) / 10, rot: Math.round(best.rot * 10) / 10 };
  return { x: snapTo(p[0], 5), y: snapTo(p[1], 5), rot: null };
}

// ---------- hit testing ----------
function inRect(p, cx, cy, w, d, rot) {
  return pointInPoly(p[0], p[1], rectCorners(cx, cy, w, d, rot));
}

function hitTest(p) {
  const d = doc();
  for (const o of [...d.openings].reverse()) {
    const g = openingGeometry(d, o);
    if (!g) continue;
    const ang = Math.atan2(g.dir[1], g.dir[0]) / DEG;
    if (inRect(p, g.c[0], g.c[1], o.w, g.wall.t + 10, ang)) return { kind: 'opening', id: o.id };
  }
  const order = [...d.items].reverse();
  for (const i of order.filter((x) => !x.flat).concat(order.filter((x) => x.flat))) {
    if (inRect(p, i.x, i.y, i.w, i.d, i.rot)) return { kind: 'item', id: i.id };
  }
  let best = null;
  for (const w of d.walls) {
    const c = closestOnSegment(p, w.a, w.b);
    const tol = Math.max(w.t / 2, px(6));
    if (c.d <= tol && (!best || c.d < best.d)) best = { kind: 'wall', id: w.id, d: c.d };
  }
  if (best) return best;
  for (const m of d.dims) {
    const [a, b] = dimEnds(m);
    if (closestOnSegment(p, a, b).d <= px(7)) return { kind: 'dim', id: m.id };
  }
  const geoms = roomGeoms(d.walls, d.openings, d.rooms);
  for (const r of d.rooms) {
    const g = geoms.get(r.id);
    if (g && pointInPoly(p[0], p[1], g.poly)) return { kind: 'room', id: r.id };
  }
  return null;
}

function dimEnds(m) {
  const len = dist(m.a, m.b) || 1e-4;
  const nx = -(m.b[1] - m.a[1]) / len, ny = (m.b[0] - m.a[0]) / len;
  return [[m.a[0] + nx * m.off, m.a[1] + ny * m.off], [m.b[0] + nx * m.off, m.b[1] + ny * m.off]];
}

function handleAt(p) {
  const sel = selection && getById(doc(), selection);
  if (!sel || kindOf(doc(), selection) !== 'wall') return null;
  const tol = px(10);
  if (dist(sel.a, p) <= tol) return 'a';
  if (dist(sel.b, p) <= tol) return 'b';
  return null;
}

// ---------- drawing ----------
function clearAndSetup() {
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function drawGrid() {
  const r = canvas.getBoundingClientRect();
  const [x0, y0] = toWorld(0, 0), [x1, y1] = toWorld(r.width, r.height);
  let step = 10;
  if (view.z * step < 7) step = 50;
  if (view.z * step < 7) step = 100;
  ctx.lineWidth = 1;
  for (let x = Math.floor(x0 / step) * step; x <= x1; x += step) {
    const sx = Math.round(x * view.z + view.ox) + 0.5;
    ctx.strokeStyle = Math.round(x) % 100 === 0 ? C.major : C.grid;
    ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, r.height); ctx.stroke();
  }
  for (let y = Math.floor(y0 / step) * step; y <= y1; y += step) {
    const sy = Math.round(y * view.z + view.oy) + 0.5;
    ctx.strokeStyle = Math.round(y) % 100 === 0 ? C.major : C.grid;
    ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(r.width, sy); ctx.stroke();
  }
}

function poly(points) {
  ctx.beginPath();
  points.forEach((q, i) => {
    const s = toScreen(q);
    if (i) ctx.lineTo(s[0], s[1]); else ctx.moveTo(s[0], s[1]);
  });
  ctx.closePath();
}

// A wall's polygon, with joined ends pushed out by half the thickness so corners meet cleanly.
function wallPolygon(w) {
  const len = wallLength(w) || 0.0001;
  const ux = (w.b[0] - w.a[0]) / len, uy = (w.b[1] - w.a[1]) / len;
  const ext = w.t / 2;
  const ja = endpointsAt(doc(), w.a, w.id).length > 0;
  const jb = endpointsAt(doc(), w.b, w.id).length > 0;
  const a = [w.a[0] - (ja ? ux * ext : 0), w.a[1] - (ja ? uy * ext : 0)];
  const b = [w.b[0] + (jb ? ux * ext : 0), w.b[1] + (jb ? uy * ext : 0)];
  return wallCorners({ a, b, t: w.t });
}

function drawWalls() {
  const d = doc();
  ctx.fillStyle = C.wall;
  for (const w of d.walls) { poly(wallPolygon(w)); ctx.fill(); }
  // cut openings
  for (const o of d.openings) {
    const g = openingGeometry(d, o);
    if (!g) continue;
    const ang = Math.atan2(g.dir[1], g.dir[0]) / DEG;
    ctx.fillStyle = C.open;
    poly(rectCorners(g.c[0], g.c[1], o.w, g.wall.t + 2, ang));
    ctx.fill();
  }
  for (const o of d.openings) drawOpening(o, 1);
}

function drawOpening(o, alpha) {
  const g = openingGeometry(doc(), o);
  if (!g) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = C.wall;
  ctx.lineWidth = 1.5;
  const half = o.w / 2;
  const S = (p) => toScreen(p);
  const along = (k) => [g.c[0] + g.dir[0] * k, g.c[1] + g.dir[1] * k];
  if (o.type === 'window') {
    for (const off of [-g.wall.t / 2, 0, g.wall.t / 2]) {
      const a = S([along(-half)[0] + g.normal[0] * off, along(-half)[1] + g.normal[1] * off]);
      const b = S([along(half)[0] + g.normal[0] * off, along(half)[1] + g.normal[1] * off]);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    for (const k of [-half, half]) {
      const a = S([along(k)[0] + g.normal[0] * g.wall.t / 2, along(k)[1] + g.normal[1] * g.wall.t / 2]);
      const b = S([along(k)[0] - g.normal[0] * g.wall.t / 2, along(k)[1] - g.normal[1] * g.wall.t / 2]);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
  } else {
    const hs = o.hinge >= 0 ? 1 : -1, sw = o.swing >= 0 ? 1 : -1;
    const H = along(-hs * half);
    const closed = [g.dir[0] * hs, g.dir[1] * hs];
    const open = [g.normal[0] * sw, g.normal[1] * sw];
    const L = [H[0] + open[0] * o.w, H[1] + open[1] * o.w];
    const hS = S(H), lS = S(L);
    ctx.beginPath(); ctx.moveTo(hS[0], hS[1]); ctx.lineTo(lS[0], lS[1]); ctx.stroke();
    const a1 = Math.atan2(closed[1], closed[0]), a2 = Math.atan2(open[1], open[0]);
    const cross = closed[0] * open[1] - closed[1] * open[0];
    ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.arc(hS[0], hS[1], o.w * view.z, a1, a2, cross < 0); ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function drawItem(i, ghost = false) {
  const warn = !ghost && itemWarnings(doc(), i).length > 0;
  const corners = rectCorners(i.x, i.y, i.w, i.d, i.rot);
  ctx.save();
  ctx.globalAlpha = ghost ? 0.55 : i.flat ? 0.4 : 0.88;
  poly(corners);
  ctx.fillStyle = i.color;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.lineWidth = selection === i.id ? 3 : 1.2;
  ctx.strokeStyle = warn ? C.bad : selection === i.id ? C.acc : 'rgba(0,0,0,.55)';
  if (i.flat) ctx.setLineDash([6, 4]);
  ctx.stroke();
  ctx.setLineDash([]);
  if (i.stairs) {
    const n = Math.max(2, Math.round((i.h || 250) / 18));
    const S = corners.map(toScreen);
    const lerp = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = 1;
    for (let k = 1; k < n; k++) {
      const a = lerp(S[3], S[0], k / n), b = lerp(S[2], S[1], k / n);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    const mf = lerp(S[3], S[2], 0.5), mb = lerp(S[0], S[1], 0.5);
    const a1 = lerp(mf, mb, 0.1), a2 = lerp(mf, mb, 0.9);
    ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(a1[0], a1[1]); ctx.lineTo(a2[0], a2[1]); ctx.stroke();
    const ang = Math.atan2(a2[1] - a1[1], a2[0] - a1[0]);
    ctx.beginPath(); ctx.moveTo(a2[0], a2[1]);
    ctx.lineTo(a2[0] - 9 * Math.cos(ang - 0.45), a2[1] - 9 * Math.sin(ang - 0.45));
    ctx.moveTo(a2[0], a2[1]);
    ctx.lineTo(a2[0] - 9 * Math.cos(ang + 0.45), a2[1] - 9 * Math.sin(ang + 0.45));
    ctx.stroke();
  }
  // front edge marker
  const f1 = toScreen(corners[3]), f2 = toScreen(corners[2]);
  ctx.strokeStyle = 'rgba(0,0,0,.6)';
  ctx.lineWidth = 3;
  const mx = (f1[0] + f2[0]) / 2, my = (f1[1] + f2[1]) / 2;
  const qx = (f2[0] - f1[0]) * 0.3, qy = (f2[1] - f1[1]) * 0.3;
  ctx.beginPath(); ctx.moveTo(mx - qx, my - qy); ctx.lineTo(mx + qx, my + qy); ctx.stroke();
  // label
  const c = toScreen([i.x, i.y]);
  const minSide = Math.min(i.w, i.d) * view.z;
  if (Math.max(i.w, i.d) * view.z > 38) {
    ctx.fillStyle = '#111';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${Math.max(9, Math.min(13, minSide / 4 + 6))}px "Segoe UI", sans-serif`;
    ctx.fillText(i.name, c[0], c[1]);
  }
  ctx.restore();
}

function drawDimension(a, b, label, color) {
  const sa = toScreen(a), sb = toScreen(b);
  const mx = (sa[0] + sb[0]) / 2, my = (sa[1] + sb[1]) / 2;
  let ang = Math.atan2(sb[1] - sa[1], sb[0] - sa[0]);
  if (ang > Math.PI / 2 || ang < -Math.PI / 2) ang += Math.PI;
  ctx.save();
  ctx.translate(mx, my);
  ctx.rotate(ang);
  ctx.font = '12px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  const w = ctx.measureText(label).width + 8;
  ctx.fillStyle = C.bg;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(-w / 2, -22, w, 17);
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;
  ctx.fillText(label, 0, -7);
  ctx.restore();
}

function drawLower() {
  const d = doc();
  if (!showLower || d.level === 0) return;
  const below = allLevels(d)[d.level - 1];
  if (!below) return;
  ctx.save();
  ctx.globalAlpha = 0.2;
  ctx.fillStyle = C.wall;
  for (const w of below.walls) { poly(wallPoly(w)); ctx.fill(); }
  ctx.restore();
}

function drawRoomsLayer() {
  const d = doc();
  const geoms = roomGeoms(d.walls, d.openings, d.rooms);
  for (const r of d.rooms) {
    const g = geoms.get(r.id);
    if (!g) {
      const s = toScreen(r.seed);
      ctx.save(); ctx.fillStyle = C.bad; ctx.font = '12px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(r.name + ' (not enclosed)', s[0], s[1]); ctx.restore();
      continue;
    }
    ctx.save();
    poly(g.poly);
    ctx.globalAlpha = 0.6; ctx.fillStyle = r.color || '#e9dcc3'; ctx.fill();
    ctx.globalAlpha = 1;
    if (selection === r.id) { ctx.strokeStyle = C.acc; ctx.lineWidth = 3; ctx.stroke(); }
    ctx.restore();
  }
}

function drawRoomLabels() {
  const d = doc();
  const geoms = roomGeoms(d.walls, d.openings, d.rooms);
  ctx.save();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const r of d.rooms) {
    const g = geoms.get(r.id);
    if (!g) continue;
    const s = toScreen(g.label);
    if (view.z < 0.15) continue;
    ctx.fillStyle = C.text; ctx.font = 'bold 14px "Segoe UI", sans-serif';
    ctx.fillText(r.name, s[0], s[1] - 8);
    ctx.fillStyle = C.mut; ctx.font = '12px "Segoe UI", sans-serif';
    ctx.fillText(g.area.toFixed(1) + ' m²', s[0], s[1] + 9);
  }
  ctx.restore();
}

function drawUserDim(m, selected) {
  const [a, b] = dimEnds(m);
  const col = selected ? C.acc : '#2a6fdb';
  const sa = toScreen(a), sb = toScreen(b), s0 = toScreen(m.a), s1 = toScreen(m.b);
  ctx.save();
  ctx.strokeStyle = col; ctx.lineWidth = selected ? 2 : 1.2;
  ctx.beginPath(); ctx.moveTo(s0[0], s0[1]); ctx.lineTo(sa[0], sa[1]); ctx.moveTo(s1[0], s1[1]); ctx.lineTo(sb[0], sb[1]); ctx.stroke();
  ctx.lineWidth = selected ? 2.5 : 1.6;
  ctx.beginPath(); ctx.moveTo(sa[0], sa[1]); ctx.lineTo(sb[0], sb[1]); ctx.stroke();
  const ang = Math.atan2(sb[1] - sa[1], sb[0] - sa[0]);
  for (const q of [sa, sb]) {
    ctx.beginPath(); ctx.moveTo(q[0] - 6 * Math.cos(ang - 0.8), q[1] - 6 * Math.sin(ang - 0.8)); ctx.lineTo(q[0] + 6 * Math.cos(ang - 0.8), q[1] + 6 * Math.sin(ang - 0.8)); ctx.stroke();
  }
  ctx.restore();
  drawDimension(a, b, formatLength(dist(m.a, m.b)), col);
}

function draw() {
  if (view3dOn) return;
  clearAndSetup();
  drawGrid();
  const d = doc();
  drawLower();
  drawRoomsLayer();
  // flat items first (rugs under everything)
  d.items.filter((i) => i.flat).forEach((i) => drawItem(i));
  drawWalls();
  d.items.filter((i) => !i.flat).forEach((i) => drawItem(i));
  drawRoomLabels();
  d.dims.forEach((m) => drawUserDim(m, selection === m.id));
  if (tool === 'dim' && dimDraft) {
    const sp = snapPoint(mouse.w, { from: dimDraft });
    const a = toScreen(dimDraft), b = toScreen(sp.p);
    ctx.save(); ctx.strokeStyle = C.acc; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); ctx.restore();
    drawDimension(dimDraft, sp.p, formatLength(dist(dimDraft, sp.p)), C.acc);
  }

  if (showDims) {
    for (const w of d.walls) {
      if (wallLength(w) * view.z > 60) drawDimension(w.a, w.b, formatLength(wallLength(w)), C.mut);
    }
  }

  // selection extras
  const sel = selection ? getById(d, selection) : null;
  const sk = selection ? kindOf(d, selection) : null;
  if (sel && sk === 'wall') {
    ctx.save();
    poly(wallCorners(sel));
    ctx.strokeStyle = C.acc; ctx.lineWidth = 3; ctx.stroke();
    for (const e of [sel.a, sel.b]) {
      const s = toScreen(e);
      ctx.fillStyle = '#fff'; ctx.strokeStyle = C.acc; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(s[0], s[1], 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
    drawDimension(sel.a, sel.b, formatLength(wallLength(sel)), C.acc);
  } else if (sel && sk === 'opening') {
    const g = openingGeometry(d, sel);
    if (g) {
      ctx.save();
      poly(rectCorners(g.c[0], g.c[1], sel.w, g.wall.t + 6, Math.atan2(g.dir[1], g.dir[0]) / DEG));
      ctx.strokeStyle = C.acc; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.restore();
    }
  } else if (sel && sk === 'item') {
    const cs = rectCorners(sel.x, sel.y, sel.w, sel.d, sel.rot);
    drawDimension(cs[3], cs[2], `${Math.round(sel.w)} × ${Math.round(sel.d)} cm`, C.acc);
  }

  // tool previews
  if (tool === 'wall' && draft) {
    const s = previewWallEnd();
    const a = toScreen(draft.last), b = toScreen(s);
    ctx.save();
    ctx.strokeStyle = C.acc; ctx.lineWidth = Math.max(2, 12 * view.z);
    ctx.globalAlpha = 0.35; ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    ctx.restore();
    const len = dist(draft.last, s);
    drawDimension(draft.last, s, typed ? typed + '|' : formatLength(len), C.acc);
  }
  if (tool === 'wall') {
    const sp = snapPoint(mouse.w, { from: draft ? draft.last : null });
    const s = toScreen(typed && draft ? previewWallEnd() : sp.p);
    ctx.save();
    ctx.strokeStyle = C.acc; ctx.fillStyle = sp.kind === 'end' ? C.acc : 'transparent';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(s[0], s[1], sp.kind === 'end' ? 6 : 4, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke(); ctx.restore();
  }
  if (tool === 'door' || tool === 'window') {
    const h = hoverOpening();
    if (h) drawOpening(h, 0.6);
  }
  if (tool === 'dim') {
    const sp = snapPoint(mouse.w, { from: dimDraft });
    const s = toScreen(sp.p);
    ctx.save(); ctx.strokeStyle = C.acc; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(s[0], s[1], 5, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
  }
  if (tool === 'room') {
    const geo = roomGeoms(doc().walls, doc().openings, [{ id: -1, seed: mouse.w }]).get(-1);
    if (geo) { ctx.save(); poly(geo.poly); ctx.globalAlpha = 0.35; ctx.fillStyle = C.acc; ctx.fill(); ctx.restore(); }
  }
  if (tool === 'place' && placing) {
    const g = ghostItem();
    drawItem(g, true);
    const warns = itemWarnings(doc(), g);
    if (warns.length) {
      const s = toScreen([g.x, g.y - g.d / 2]);
      ctx.fillStyle = C.bad; ctx.font = '12px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(warns[0], s[0], s[1] - 10);
    }
  }
}

// ---------- tool helpers ----------
function previewWallEnd() {
  if (!draft) return mouse.w;
  const sp = snapPoint(mouse.w, { from: draft.last });
  const len = typed ? parseLength(typed) : null;
  if (len) {
    const dx = sp.p[0] - draft.last[0], dy = sp.p[1] - draft.last[1];
    const L = Math.hypot(dx, dy) || 1;
    return [draft.last[0] + (dx / L) * len, draft.last[1] + (dy / L) * len];
  }
  return sp.p;
}

function hoverOpening() {
  const hit = nearestWall(doc(), mouse.w, px(14) + 6);
  if (!hit) return null;
  const o = { id: -1, wall: hit.wall.id, pos: snapOn ? snapTo(hit.pos, 5) : hit.pos, type: tool, w: tool === 'door' ? 80 : 120, swing: 1, hinge: 1 };
  clampOpening(doc(), o);
  return o;
}

function ghostItem() {
  const s = snapItemToWall(placing, mouse.w, false);
  const rot = s.rot !== null ? s.rot : ghostRot;
  return { id: -1, name: placing.name, x: s.x, y: s.y, w: placing.w, d: placing.d, rot, color: placing.color, flat: placing.flat, stairs: placing.stairs, h: placing.stairs ? levelHeight(doc()) : 80 };
}

function setTool(t) {
  tool = t;
  if (t !== 'place') placing = null;
  if (t !== 'wall') { draft = null; typed = ''; }
  if (t !== 'dim') dimDraft = null;
  document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === (t === 'place' ? 'select' : t)));
  document.querySelectorAll('.lib-item').forEach((b) => b.classList.toggle('active', !!placing && b.dataset.name === placing.name));
  updateHint();
  draw();
}

function updateHint() {
  const hints = {
    select: 'Click to select. Drag to move. Drag wall ends to resize. Hold Space or use the right mouse button to pan, wheel to zoom.',
    wall: draft ? 'Click for the next corner. Type a length and press Enter. Esc or double-click to finish. Hold Alt to turn snapping off.' : 'Click to start a wall. Snaps to corners and to 15 degree angles.',
    door: 'Hover a wall and click to place a door. Select it afterwards to flip the swing.',
    window: 'Hover a wall and click to place a window.',
    room: 'Click inside a closed set of walls to make a room (doors count as closed). Rooms show their floor area.',
    dim: dimDraft ? 'Click the second point. Esc to cancel.' : 'Click two points to add a dimension line. Snaps to wall corners.',
    place: 'Click to place. R rotates. Items snap flush to walls (hold Alt to turn off). Esc to stop.',
  };
  $('#hint').textContent = hints[tool] || '';
}

function select(id) {
  selection = id;
  renderProps();
  draw();
}

// ---------- history-aware actions ----------
function afterChange() {
  dirty = true;
  try { localStorage.setItem(AUTOSAVE, JSON.stringify({ doc: doc(), filePath })); } catch (e) { /* ignore */ }
  if (selection && !getById(doc(), selection)) selection = null;
  updateChrome();
  if (!$('#props').contains(document.activeElement)) renderProps();
  if (view3dOn && v3) v3.update(doc());
  draw();
}
store.onChange(afterChange);

function flash(msg) {
  $('#hint').textContent = msg;
  setTimeout(updateHint, 4000);
}

function buildLevelSelect() {
  const d = doc();
  const sel = $('#level-sel');
  const sig = d.levels.map((l) => l.name).join('|') + '#' + d.level;
  if (sel.dataset.sig === sig) return;
  sel.dataset.sig = sig;
  sel.innerHTML = d.levels.map((l, i) => `<option value="${i}">${l.name.replace(/</g, '&lt;')}</option>`).join('');
  sel.value = String(d.level);
}

function gotoLevel(i) {
  const d = doc();
  if (switchLevel(d, i)) {
    selection = null; draft = null; dimDraft = null; typed = '';
    store.notify();
    fitView();
    draw();
  }
}

function updateChrome() {
  const d = doc();
  $('#empty').classList.toggle('hidden', view3dOn || d.walls.length + d.items.length > 0 || tool === 'wall');
  $('#docname').textContent = (filePath ? filePath.split(/[\\/]/).pop() : d.name) + (dirty ? ' *' : '');
  document.querySelector('[data-act=undo]').disabled = !store.undoStack.length;
  document.querySelector('[data-act=redo]').disabled = !store.redoStack.length;
  document.querySelector('[data-act=snap]').classList.toggle('on', snapOn);
  document.querySelector('[data-act=dims]').classList.toggle('on', showDims);
  buildLevelSelect();
}

function deleteSelection() {
  if (!selection) return;
  const id = selection;
  selection = null;
  store.mutate((d) => removeById(d, id));
}

function rotateSelection(deg = 90) {
  const it = selection && getById(doc(), selection);
  if (it && kindOf(doc(), selection) === 'item') {
    store.mutate(() => { it.rot = (((it.rot + deg) % 360) + 360) % 360; });
  }
}

function duplicateSelection() {
  const it = selection && getById(doc(), selection);
  if (!it || kindOf(doc(), selection) !== 'item') return;
  let copy;
  store.mutate((d) => { copy = addItem(d, it, it.x + 20, it.y + 20); copy.rot = it.rot; copy.color = it.color; });
  select(copy.id);
}

// ---------- pointer handling ----------
function setMouse(e) {
  const r = canvas.getBoundingClientRect();
  mouse.sx = e.clientX - r.left;
  mouse.sy = e.clientY - r.top;
  mouse.w = toWorld(mouse.sx, mouse.sy);
  const x = (mouse.w[0] / 100).toFixed(2), y = (mouse.w[1] / 100).toFixed(2);
  $('#coords').textContent = `x ${x} m   y ${y} m   zoom ${Math.round(view.z * 100)}%   snap ${snapOn ? 'on' : 'off'}`;
}

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  setMouse(e);
  if (e.button === 1 || e.button === 2 || spaceDown) {
    panning = { sx: mouse.sx, sy: mouse.sy, ox: view.ox, oy: view.oy };
    return;
  }
  if (e.button !== 0) return;
  const alt = e.altKey;

  if (tool === 'wall') {
    const sp = snapPoint(mouse.w, { from: draft ? draft.last : null, alt });
    if (!draft) {
      draft = { last: sp.p, first: sp.p, count: 0 };
    } else {
      const end = previewWallEnd();
      const target = typed ? end : alt ? mouse.w : sp.p;
      commitWallSegment(target);
    }
    updateHint(); draw();
    return;
  }
  if (tool === 'door' || tool === 'window') {
    const h = hoverOpening();
    if (h) {
      let created;
      store.mutate((d) => { created = addOpening(d, h.wall, h.pos, tool); });
      select(created.id);
    }
    return;
  }
  if (tool === 'room') {
    const geo = roomGeoms(doc().walls, doc().openings, [{ id: -1, seed: mouse.w }]).get(-1);
    if (!geo) { flash('That area is not closed in. Finish the walls (doors and windows count as closed) and try again.'); return; }
    let made;
    store.mutate((d) => { made = addRoom(d, geo.label); });
    select(made.id);
    return;
  }
  if (tool === 'dim') {
    const sp = snapPoint(mouse.w, { from: dimDraft, alt });
    if (!dimDraft) { dimDraft = sp.p; updateHint(); draw(); return; }
    if (dist(dimDraft, sp.p) < 2) return;
    let made;
    const a = dimDraft;
    dimDraft = null;
    store.mutate((d) => { made = addDim(d, a, sp.p, 40); });
    select(made.id);
    updateHint();
    return;
  }
  if (tool === 'place' && placing) {
    const g = ghostItem();
    let created;
    store.mutate((d) => { created = addItem(d, placing, g.x, g.y); created.rot = g.rot; });
    select(created.id);
    return;
  }

  // select tool
  const hnd = handleAt(mouse.w);
  if (hnd) {
    store.checkpoint();
    drag = { type: 'endpoint', id: selection, end: hnd, orig: toJSON(doc()) };
    return;
  }
  const hit = hitTest(mouse.w);
  if (!hit) { select(null); return; }
  select(hit.id);
  if (hit.kind === 'room') return;
  store.checkpoint();
  if (hit.kind === 'dim') { drag = { type: 'dim', id: hit.id, start: mouse.w.slice(), orig: toJSON(doc()) }; return; }
  if (hit.kind === 'item') {
    const it = getById(doc(), hit.id);
    drag = { type: 'item', id: hit.id, dx: it.x - mouse.w[0], dy: it.y - mouse.w[1] };
  } else if (hit.kind === 'opening') {
    drag = { type: 'opening', id: hit.id };
  } else {
    drag = { type: 'wall', id: hit.id, start: mouse.w.slice(), orig: toJSON(doc()) };
  }
});

function commitWallSegment(target) {
  if (dist(draft.last, target) < 1) return;
  store.mutate((d) => { addWall(d, draft.last, target); });
  draft.last = [target[0], target[1]];
  draft.count += 1;
  typed = '';
  if (draft.count >= 2 && dist(draft.last, draft.first) < 1) { draft = null; }
}

canvas.addEventListener('pointermove', (e) => {
  setMouse(e);
  if (panning) {
    view.ox = panning.ox + (mouse.sx - panning.sx);
    view.oy = panning.oy + (mouse.sy - panning.sy);
    draw();
    return;
  }
  if (drag) {
    const alt = e.altKey;
    const d = doc();
    if (drag.type === 'item') {
      const it = getById(d, drag.id);
      const p = [mouse.w[0] + drag.dx, mouse.w[1] + drag.dy];
      const s = snapItemToWall(it, p, alt);
      it.x = s.x; it.y = s.y;
      if (s.rot !== null) it.rot = s.rot;
    } else if (drag.type === 'opening') {
      const o = getById(d, drag.id);
      const wall = d.walls.find((w) => w.id === o.wall);
      const c = closestOnSegment(mouse.w, wall.a, wall.b);
      o.pos = snapOn && !alt ? snapTo(c.t * wallLength(wall), 5) : c.t * wallLength(wall);
      clampOpening(d, o);
    } else if (drag.type === 'endpoint') {
      store.doc = JSON.parse(drag.orig);
      const wall = getById(store.doc, drag.id);
      const other = drag.end === 'a' ? wall.b : wall.a;
      const sp = snapPoint(mouse.w, { from: null, ignoreWall: drag.id, alt });
      let target = sp.p;
      if (sp.kind === 'grid' && e.shiftKey) target = snapAngle(other, mouse.w, 15, 5);
      moveEndpoint(store.doc, drag.id, drag.end, target);
    } else if (drag.type === 'dim') {
      store.doc = JSON.parse(drag.orig);
      const m = getById(store.doc, drag.id);
      const len = dist(m.a, m.b) || 1e-4;
      const nx = -(m.b[1] - m.a[1]) / len, ny = (m.b[0] - m.a[0]) / len;
      m.off = Math.round(((mouse.w[0] - m.a[0]) * nx + (mouse.w[1] - m.a[1]) * ny) / 5) * 5;
    } else if (drag.type === 'wall') {
      store.doc = JSON.parse(drag.orig);
      let dx = mouse.w[0] - drag.start[0], dy = mouse.w[1] - drag.start[1];
      if (snapOn && !alt) { dx = snapTo(dx, 5); dy = snapTo(dy, 5); }
      moveWall(store.doc, drag.id, dx, dy);
    }
    renderPropsLive();
    draw();
    return;
  }
  draw();
});

function endPointer(e) {
  if (panning) { panning = null; return; }
  if (drag) {
    drag = null;
    store.commit();
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

canvas.addEventListener('dblclick', () => {
  if (tool === 'wall' && draft) { draft = null; typed = ''; updateHint(); draw(); }
});

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  setMouse(e);
  const f = Math.pow(1.0015, -e.deltaY);
  const nz = Math.max(0.05, Math.min(8, view.z * f));
  view.ox = mouse.sx - mouse.w[0] * nz;
  view.oy = mouse.sy - mouse.w[1] * nz;
  view.z = nz;
  setMouse(e);
  draw();
}, { passive: false });

// ---------- keyboard ----------
window.addEventListener('keydown', (e) => {
  const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
  if (view3dOn) { if (!inField && !(e.ctrlKey || e.metaKey)) return; }
  if (e.code === 'Space' && !inField) { spaceDown = true; e.preventDefault(); return; }
  const mod = e.ctrlKey || e.metaKey;
  if (mod) {
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); store.undo(); return; }
    if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); store.redo(); return; }
    if (k === 's') { e.preventDefault(); doSave(e.shiftKey); return; }
    if (k === 'o') { e.preventDefault(); doOpen(); return; }
    if (k === 'n') { e.preventDefault(); doNew(); return; }
    if (k === 'd' && !inField) { e.preventDefault(); duplicateSelection(); return; }
    return;
  }
  if (inField) { if (e.key === 'Escape') e.target.blur(); return; }

  // typing a wall length
  if (tool === 'wall' && draft) {
    if (/^[0-9.,]$/.test(e.key) || ((e.key === 'm' || e.key === 'c') && typed)) {
      typed += e.key; draw(); e.preventDefault(); return;
    }
    if (e.key === 'Backspace' && typed) { typed = typed.slice(0, -1); draw(); e.preventDefault(); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (typed && parseLength(typed)) {
        commitWallSegment(previewWallEnd());
      } else {
        draft = null; typed = '';
      }
      updateHint(); draw();
      return;
    }
  }

  switch (e.key) {
    case 'Escape':
      if (draft) { draft = null; typed = ''; }
      else if (dimDraft) { dimDraft = null; }
      else if (tool !== 'select') setTool('select');
      else select(null);
      updateHint(); draw();
      break;
    case 'Delete': case 'Backspace': deleteSelection(); break;
    case 'v': case 'V': setTool('select'); break;
    case 'w': case 'W': setTool('wall'); break;
    case 'd': case 'D': setTool('door'); break;
    case 'n': case 'N': setTool('window'); break;
    case 'o': case 'O': setTool('room'); break;
    case 'm': case 'M': setTool('dim'); break;
    case 'g': case 'G': snapOn = !snapOn; updateChrome(); break;
    case 'l': case 'L': showDims = !showDims; updateChrome(); draw(); break;
    case 'Home': fitView(); draw(); break;
    case 'r': case 'R':
      if (tool === 'place') { ghostRot = (ghostRot + 90) % 360; draw(); } else rotateSelection(e.shiftKey ? -90 : 90);
      break;
    case 'ArrowLeft': case 'ArrowRight': case 'ArrowUp': case 'ArrowDown': {
      const it = selection && getById(doc(), selection);
      if (it && kindOf(doc(), selection) === 'item') {
        const step = e.shiftKey ? 10 : 1;
        store.mutate(() => {
          if (e.key === 'ArrowLeft') it.x -= step;
          if (e.key === 'ArrowRight') it.x += step;
          if (e.key === 'ArrowUp') it.y -= step;
          if (e.key === 'ArrowDown') it.y += step;
        });
        e.preventDefault();
      }
      break;
    }
    default:
  }
});
window.addEventListener('keyup', (e) => { if (e.code === 'Space') spaceDown = false; });

// ---------- properties panel ----------
function field(label, id, value, type = 'number', extra = '') {
  return `<label class="full">${label}<input id="${id}" type="${type}" value="${String(value).replace(/"/g, '&quot;')}" ${extra}></label>`;
}

function texSelect(id, value) {
  return `<label class="full">Texture<select id="${id}">${TEXTURES.map(([k, n]) => `<option value="${k}"${(value || 'none') === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`;
}

function bindCheck(id, apply) {
  const e = document.getElementById(id);
  if (!e) return;
  e.onchange = () => { apply(e.checked); };
}

function renderProps() {
  const el = $('#props');
  const d = doc();
  const sel = selection ? getById(d, selection) : null;
  const k = selection ? kindOf(d, selection) : null;
  if (!sel) {
    const lvl = d.levels[d.level];
    el.innerHTML = `<h3>Plan</h3>
      <div class="muted">${d.walls.length} walls, ${d.openings.length} doors and windows, ${d.items.length} items, ${d.rooms.length} rooms on this level.</div>
      ${field('Plan name', 'p-planname', d.name, 'text')}
      <h3 style="margin-top:14px">Level</h3>
      ${field('Level name', 'p-lname', lvl.name, 'text')}
      ${field('Ceiling height (cm)', 'p-lh', lvl.height, 'number', 'min="150" max="600"')}
      <label class="check"><input type="checkbox" id="p-lceil" ${lvl.ceiling ? 'checked' : ''}> Ceiling in 3D view</label>
      ${d.level > 0 ? '<label class="check"><input type="checkbox" id="p-lower" ' + (showLower ? 'checked' : '') + '> Show level below faintly</label>' : ''}
      <div class="btns">
        ${d.level > 0 ? '<button id="p-copy">Copy walls from level below</button>' : ''}
        ${d.levels.length > 1 ? '<button id="p-ldel" class="danger">Delete this level</button>' : ''}
      </div>
      <h3 style="margin-top:14px">Rooms</h3>
      <div class="btns"><button id="p-auto">Find rooms automatically</button></div>
      <div class="muted">Or use the Room tool and click inside a closed set of walls.</div>
      <h3 style="margin-top:14px">Roof (3D)</h3>
      <label class="check"><input type="checkbox" id="p-roof" ${d.roof.on ? 'checked' : ''}> Pitched roof on the top level</label>
      <div class="row">${field('Pitch (deg)', 'p-pitch', d.roof.pitch, 'number', 'min="0" max="60"')}${field('Overhang (cm)', 'p-over', d.roof.overhang, 'number', 'min="0" max="120"')}</div>
      <p class="muted">Shortcuts: V select, W wall, D door, N window, O room, M measure, R rotate, Del delete, G snap, L lengths, Home fit, Ctrl+Z undo, Ctrl+D duplicate, arrows nudge.</p>`;
    bindDoc2('p-planname', (dd, v) => { dd.name = v || 'Untitled'; });
    bindDoc2('p-lname', (dd, v) => { dd.levels[dd.level].name = v || 'Level'; });
    bindDoc('p-lh', (dd, v) => { dd.levels[dd.level].height = Math.max(150, Math.min(600, v)); });
    bindCheck('p-lceil', (c) => store.mutate((dd) => { dd.levels[dd.level].ceiling = c; }));
    bindCheck('p-lower', (c) => { showLower = c; draw(); });
    bindCheck('p-roof', (c) => store.mutate((dd) => { dd.roof.on = c; }));
    bindDoc('p-pitch', (dd, v) => { dd.roof.pitch = Math.max(0, Math.min(60, v)); });
    bindDoc('p-over', (dd, v) => { dd.roof.overhang = Math.max(0, Math.min(120, v)); });
    if ($('#p-copy')) $('#p-copy').onclick = () => { const n = (() => { let c = 0; store.mutate((dd) => { c = copyWallsFromBelow(dd); }); return c; })(); flash(n ? `Copied ${n} walls from the level below.` : 'No walls to copy.'); };
    if ($('#p-ldel')) $('#p-ldel').onclick = async () => {
      if (!(await confirmDialog('Delete this whole level and everything on it?'))) return;
      selection = null;
      store.mutate((dd) => { removeLevel(dd, dd.level); });
      fitView(); draw();
    };
    $('#p-auto').onclick = autoRooms;
    return;
  }
  if (k === 'item') {
    const warns = itemWarnings(d, sel);
    el.innerHTML = `<h3>${sel.name}</h3>
      ${warns.length ? `<div class="warn">${warns.join(', ')}</div>` : '<div class="muted">Fits.</div>'}
      ${field('Name', 'p-name', sel.name, 'text')}
      <div class="row">${field('Width (cm)', 'p-w', Math.round(sel.w * 10) / 10, 'number', 'min="1"')}${field('Depth (cm)', 'p-d', Math.round(sel.d * 10) / 10, 'number', 'min="1"')}</div>
      <div class="row">${field('Height (cm)', 'p-h', Math.round((sel.h || 80) * 10) / 10, 'number', 'min="1"')}${field('Off the floor (cm)', 'p-z', Math.round((sel.z || 0) * 10) / 10, 'number', 'min="0"')}</div>
      <div class="row">${field('X (cm)', 'p-x', Math.round(sel.x), 'number')}${field('Y (cm)', 'p-y', Math.round(sel.y), 'number')}</div>
      ${field('Rotation (degrees)', 'p-rot', Math.round(sel.rot * 10) / 10, 'number')}
      <label class="full">Colour<input id="p-color" type="color" value="${sel.color}"></label>
      <div class="btns"><button id="p-rot90">Rotate 90°</button><button id="p-dup">Duplicate</button><button id="p-del" class="danger">Delete</button></div>
      <div class="muted">The thick mark on one edge is the front.${sel.stairs ? ' Stairs climb away from the front.' : ''}</div>`;
    bind('p-name', (v) => { sel.name = v; }, 'text');
    bind('p-w', (v) => { sel.w = Math.max(1, v); });
    bind('p-d', (v) => { sel.d = Math.max(1, v); });
    bind('p-h', (v) => { sel.h = Math.max(1, v); });
    bind('p-z', (v) => { sel.z = Math.max(0, v); });
    bind('p-x', (v) => { sel.x = v; });
    bind('p-y', (v) => { sel.y = v; });
    bind('p-rot', (v) => { sel.rot = ((v % 360) + 360) % 360; });
    bind('p-color', (v) => { sel.color = v; }, 'text');
    $('#p-rot90').onclick = () => rotateSelection(90);
    $('#p-dup').onclick = duplicateSelection;
    $('#p-del').onclick = deleteSelection;
  } else if (k === 'wall') {
    el.innerHTML = `<h3>Wall</h3>
      ${field('Length (cm)', 'p-len', Math.round(wallLength(sel) * 10) / 10)}
      <div class="row">${field('Thickness (cm)', 'p-t', sel.t, 'number', 'min="2"')}${field('Height (cm)', 'p-wh', sel.h || '', 'number', `min="50" placeholder="${levelHeight(d)}"`)}</div>
      <label class="full">Colour<input id="p-wc" type="color" class="swatch" value="${sel.color || '#efece6'}"></label>
      ${texSelect('p-wt', sel.tex)}
      <div class="btns"><button id="p-wall-all">Use colour and texture on all walls</button></div>
      <div class="muted">Leave height empty to use the level's ceiling height. Drag the round handles to move an end. Joined walls move together.</div>
      <div class="btns"><button id="p-del" class="danger">Delete wall</button></div>`;
    bindDoc('p-len', (dd, v) => setWallLength(dd, sel.id, Math.max(1, v)));
    bind('p-t', (v) => { sel.t = Math.max(2, v); });
    const wh = document.getElementById('p-wh');
    wh.onchange = () => { const v = parseFloat(wh.value); store.mutate(() => { if (v > 0) sel.h = Math.max(50, v); else delete sel.h; }); renderProps(); };
    bind('p-wc', (v) => { sel.color = v; }, 'text');
    bind('p-wt', (v) => { sel.tex = v; }, 'text');
    $('#p-wall-all').onclick = () => store.mutate((dd) => { dd.walls.forEach((w) => { w.color = sel.color; w.tex = sel.tex; }); });
    $('#p-del').onclick = deleteSelection;
  } else if (k === 'opening') {
    const isDoor = sel.type === 'door';
    el.innerHTML = `<h3>${isDoor ? 'Door' : 'Window'}</h3>
      ${field('Width (cm)', 'p-w', sel.w, 'number', 'min="30"')}
      <div class="row">${field('Height (cm)', 'p-oh', sel.h || (isDoor ? 205 : 120), 'number', 'min="30"')}${isDoor ? '' : field('Sill height (cm)', 'p-sill', sel.sill != null ? sel.sill : 90, 'number', 'min="0"')}</div>
      ${field('Position along wall (cm)', 'p-pos', Math.round(sel.pos), 'number')}
      <div class="btns">${isDoor ? '<button id="p-swing">Flip swing</button><button id="p-hinge">Flip hinge</button>' : ''}<button id="p-del" class="danger">Delete</button></div>`;
    bindDoc('p-w', (dd, v) => { const o = getById(dd, sel.id); o.w = Math.max(30, v); clampOpening(dd, o); });
    bindDoc('p-oh', (dd, v) => { getById(dd, sel.id).h = Math.max(30, v); });
    bindDoc('p-sill', (dd, v) => { getById(dd, sel.id).sill = Math.max(0, v); });
    bindDoc('p-pos', (dd, v) => { const o = getById(dd, sel.id); o.pos = v; clampOpening(dd, o); });
    if (isDoor) {
      $('#p-swing').onclick = () => store.mutate(() => { sel.swing *= -1; });
      $('#p-hinge').onclick = () => store.mutate(() => { sel.hinge *= -1; });
    }
    $('#p-del').onclick = deleteSelection;
  } else if (k === 'room') {
    const g = roomGeoms(d.walls, d.openings, d.rooms).get(sel.id);
    el.innerHTML = `<h3>${sel.name}</h3>
      <div class="${g ? 'muted' : 'warn'}">${g ? 'Floor area ' + g.area.toFixed(2) + ' m²' : 'Not enclosed. Close the walls around it.'}</div>
      ${field('Name', 'p-rname', sel.name, 'text')}
      <label class="full">Floor colour<input id="p-rc" type="color" class="swatch" value="${sel.color || '#e9dcc3'}"></label>
      ${texSelect('p-rt', sel.tex)}
      <div class="btns"><button id="p-del" class="danger">Delete room</button></div>
      <div class="muted">Rooms follow the walls. Move a wall and the area updates.</div>`;
    bind('p-rname', (v) => { sel.name = v || 'Room'; }, 'text');
    bind('p-rc', (v) => { sel.color = v; }, 'text');
    bind('p-rt', (v) => { sel.tex = v; }, 'text');
    $('#p-del').onclick = deleteSelection;
  } else if (k === 'dim') {
    el.innerHTML = `<h3>Dimension</h3>
      <div class="muted">${formatLength(dist(sel.a, sel.b))} between the two points.</div>
      ${field('Offset from the line (cm)', 'p-off', sel.off, 'number')}
      <div class="muted">Drag the line to move it. Use a negative offset for the other side.</div>
      <div class="btns"><button id="p-del" class="danger">Delete</button></div>`;
    bind('p-off', (v) => { sel.off = v; });
    $('#p-del').onclick = deleteSelection;
  }
}

function autoRooms() {
  const d = doc();
  const geoms = roomGeoms(d.walls, d.openings, d.rooms);
  const found = detectRooms(d.walls, d.openings);
  const fresh = found.filter((f) => !d.rooms.some((r) => { const g = geoms.get(r.id); return g && pointInPoly(f.seed[0], f.seed[1], g.poly); }));
  if (!fresh.length) { flash(found.length ? 'All closed areas already have rooms.' : 'No closed areas found. Check that the walls join up.'); return; }
  store.mutate((dd) => { fresh.forEach((f) => addRoom(dd, f.seed)); });
  flash(`Added ${fresh.length} room${fresh.length > 1 ? 's' : ''}. Click one to rename it.`);
}

// Keep numeric fields in sync while dragging without rebuilding the panel.
function renderPropsLive() {
  const d = doc();
  const sel = selection ? getById(d, selection) : null;
  if (!sel) return;
  const set = (id, v) => { const e = document.getElementById(id); if (e && document.activeElement !== e) e.value = v; };
  const k = kindOf(d, selection);
  if (k === 'item') { set('p-x', Math.round(sel.x)); set('p-y', Math.round(sel.y)); set('p-rot', Math.round(sel.rot * 10) / 10); }
  if (k === 'wall') set('p-len', Math.round(wallLength(sel) * 10) / 10);
  if (k === 'opening') set('p-pos', Math.round(sel.pos));
}

function bind(id, apply, type = 'number') {
  const e = document.getElementById(id);
  if (!e) return;
  e.onchange = () => {
    const v = type === 'number' ? parseFloat(e.value) : e.value;
    if (type === 'number' && Number.isNaN(v)) { renderProps(); return; }
    store.mutate(() => apply(v));
    renderProps();
  };
}
function bindDoc2(id, apply) {
  const e = document.getElementById(id);
  if (!e) return;
  e.onchange = () => { store.mutate((dd) => apply(dd, e.value)); renderProps(); };
}
function bindDoc(id, apply) {
  const e = document.getElementById(id);
  if (!e) return;
  e.onchange = () => {
    const v = parseFloat(e.value);
    if (Number.isNaN(v)) { renderProps(); return; }
    store.mutate((dd) => apply(dd, v));
    renderProps();
  };
}

// ---------- palette ----------
function buildLibrary(filter = '') {
  const host = $('#library');
  host.innerHTML = '';
  const f = filter.trim().toLowerCase();
  for (const group of LIBRARY) {
    const items = group.items.filter(([name]) => !f || name.toLowerCase().includes(f));
    if (!items.length) continue;
    const det = document.createElement('details');
    det.open = !!f || group.cat === 'Living room';
    det.innerHTML = `<summary>${group.cat}</summary>`;
    for (const [name, w, d, opts] of items) {
      const b = document.createElement('button');
      b.className = 'lib-item';
      b.dataset.name = name;
      b.innerHTML = `<span>${name}</span><small>${w}×${d}</small>`;
      b.onclick = () => startPlacing({ name, w, d, color: group.color, flat: !!(opts && opts.flat), stairs: !!(opts && opts.stairs) });
      det.appendChild(b);
    }
    host.appendChild(det);
  }
}

function startPlacing(spec) {
  placing = spec;
  ghostRot = 0;
  setTool('place');
  document.querySelectorAll('.lib-item').forEach((b) => b.classList.toggle('active', b.dataset.name === spec.name));
}

$('#search').addEventListener('input', (e) => buildLibrary(e.target.value));
$('#cu-add').addEventListener('click', () => {
  const name = $('#cu-name').value || 'Item';
  const w = Math.max(1, parseFloat($('#cu-w').value) || 100), d = Math.max(1, parseFloat($('#cu-d').value) || 60);
  startPlacing({ name, w, d, color: '#8fc28a', flat: false });
});

// ---------- file actions ----------
async function doNew() {
  if (dirty && !(await confirmDialog('Discard unsaved changes?'))) return;
  filePath = null; dirty = false; selection = null;
  store.load(createDoc());
  dirty = false;
  fitView(); updateChrome(); renderProps(); draw();
}

async function doOpen() {
  try {
    const res = await openFile();
    if (!res) return;
    const loaded = fromJSON(res.text);
    filePath = res.path; selection = null;
    store.load(loaded);
    dirty = false;
    fitView(); updateChrome(); renderProps(); draw();
  } catch (err) {
    alertDialog('Could not open that file: ' + err.message);
  }
}

async function doSave(saveAs = false) {
  try {
    const name = (doc().name || 'plan').replace(/[^\w\- ]+/g, '') || 'plan';
    const p = await saveFile(toJSON(doc()), name + '.floorplan', saveAs ? null : filePath && /[\\/]/.test(filePath) ? filePath : null);
    if (p) { filePath = p; dirty = false; updateChrome(); }
  } catch (err) {
    alertDialog('Could not save: ' + err.message);
  }
}

function loadDemo() {
  const d = createDoc();
  d.name = 'Example room';
  const pts = [[0, 0], [420, 0], [420, 380], [0, 380]];
  for (let i = 0; i < 4; i++) addWall(d, pts[i], pts[(i + 1) % 4]);
  addOpening(d, d.walls[0].id, 120, 'window');
  const door = addOpening(d, d.walls[3].id, 90, 'door');
  door.swing = -1;
  addRoom(d, [210, 190], 'Living room');
  const sofa = flatLibrary().find((x) => x.name === '3-seater sofa');
  const s = addItem(d, sofa, 210, 330); s.rot = 0;
  const tv = flatLibrary().find((x) => x.name === 'TV unit');
  const t = addItem(d, tv, 210, 26); t.rot = 180;
  store.load(d);
  dirty = false; selection = null;
  fitView(); updateChrome(); renderProps(); draw();
}

// ---------- toolbar wiring ----------
document.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
  switch (b.dataset.act) {
    case 'new': doNew(); break;
    case 'open': doOpen(); break;
    case 'save': doSave(false); break;
    case 'saveas': doSave(true); break;
    case 'undo': store.undo(); break;
    case 'redo': store.redo(); break;
    case 'fit': fitView(); draw(); break;
    case 'dims': showDims = !showDims; updateChrome(); draw(); break;
    case 'snap': snapOn = !snapOn; updateChrome(); break;
    case 'level-add': {
      const d = doc();
      const below = d.levels[d.levels.length - 1];
      store.mutate((dd) => { addLevel(dd, dd.levels.length === 1 ? 'First floor' : 'Level ' + (dd.levels.length + 1), below.height); });
      selection = null; fitView(); draw();
      flash('New level added. Use "Copy walls from level below" in the Plan panel to start from the same outline.');
      break;
    }
    case 'schedule': showSchedule(); break;
    default:
  }
}));
$('#level-sel').addEventListener('change', (e) => gotoLevel(parseInt(e.target.value, 10)));

// ---------- 3D view ----------
async function setView(mode) {
  if (mode === '3d') {
    try {
      if (!v3) { const m = await import('./view3d.js'); v3 = m.createView3D($('#v3d')); }
    } catch (err) { alertDialog('The 3D view could not start: ' + err.message); return; }
    view3dOn = true;
    canvas.style.display = 'none';
    $('#v3d').hidden = false; $('#v3d-bar').hidden = false;
    v3.opts.roof = true;
    buildLevelPicker3D();
    $('#v3d-ceil').checked = v3.opts.ceilings;
    $('#v3d-roof').checked = !!doc().roof.on;
    v3.show(doc());
    $('#hint').textContent = 'Orbit: drag to turn, wheel to zoom, right-drag to pan. Walk: drag to look, W A S D to move, Shift to run.';
    updateChrome();
  } else {
    view3dOn = false;
    if (v3) v3.hide();
    canvas.style.display = '';
    $('#v3d').hidden = true; $('#v3d-bar').hidden = true;
    updateChrome(); updateHint(); resize();
  }
  document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === mode));
}
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));

function buildLevelPicker3D() {
  const d = doc();
  const sel = $('#v3d-lvl');
  sel.innerHTML = '<option value="all">All levels</option>' + d.levels.map((l, i) => `<option value="${i}">Up to ${l.name.replace(/</g, '&lt;')}</option>`).join('');
  sel.value = 'all'; if (v3) v3.opts.level = 'all';
}
document.querySelectorAll('[data-m3]').forEach((b) => b.addEventListener('click', () => {
  if (!v3) return;
  v3.setMode(b.dataset.m3);
  $('#v3d-ceil').checked = v3.opts.ceilings;
  document.querySelectorAll('[data-m3]').forEach((x) => x.classList.toggle('active', x === b));
}));
$('#v3d-ceil').addEventListener('change', (e) => { if (v3) { v3.opts.ceilings = e.target.checked; v3.rebuild(); } });
$('#v3d-roof').addEventListener('change', (e) => store.mutate((d) => { d.roof.on = e.target.checked; }));
$('#v3d-lvl').addEventListener('change', (e) => { if (v3) { v3.opts.level = e.target.value === 'all' ? 'all' : parseInt(e.target.value, 10); v3.rebuild(); } });
$('#v3d-shot').addEventListener('click', () => doExport('png'));
window.addEventListener('resize', () => { if (v3 && view3dOn) v3.resize(); });

// ---------- export and schedule ----------
const safeName = () => (doc().name || 'plan').replace(/[^\w\- ]+/g, '').trim() || 'plan';
const IMG = [{ name: 'PNG image', extensions: ['png'] }];

async function doExport(kind) {
  try {
    let where = null;
    if (kind === 'png') {
      let bytes;
      if (view3dOn && v3) {
        const url = v3.toDataURL();
        const bin = atob(url.split(',')[1]);
        bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        where = await saveBinary(bytes, safeName() + '-3d.png', IMG, 'image/png');
      } else {
        bytes = await toPNG(doc());
        where = await saveBinary(bytes, safeName() + '.png', IMG, 'image/png');
      }
    } else if (kind === 'svg') {
      where = await saveFile(toSVG(doc()).svg, safeName() + '.svg', null, [{ name: 'SVG drawing', extensions: ['svg'] }], 'image/svg+xml');
    } else if (kind === 'pdf') {
      const { pdf, denom } = toPDF(doc());
      where = await saveBinary(pdfBytes(pdf), safeName() + '.pdf', [{ name: 'PDF document', extensions: ['pdf'] }], 'application/pdf');
      if (where) flash(`Saved. Printed at 100% on A4 this is 1:${denom}.`);
    } else if (kind === 'csv') {
      where = await saveFile(scheduleCSV(doc()), safeName() + '-schedule.csv', null, [{ name: 'CSV (Excel)', extensions: ['csv'] }], 'text/csv');
    }
    if (where && kind !== 'pdf') flash('Saved ' + String(where).split(/[\\/]/).pop());
  } catch (err) {
    alertDialog('Could not export: ' + err.message);
  }
}
$('#exp-btn').addEventListener('click', (e) => { e.stopPropagation(); $('#exp-menu').hidden = !$('#exp-menu').hidden; });
document.addEventListener('click', () => { $('#exp-menu').hidden = true; });
document.querySelectorAll('[data-exp]').forEach((b) => b.addEventListener('click', () => doExport(b.dataset.exp)));

function showSchedule() {
  const sd = scheduleData(doc());
  const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  $('#modal-body').innerHTML = `<h2 style="margin:0 0 4px">Schedule</h2>
    <h3>Rooms</h3>
    ${sd.rooms.length ? `<table><tr><th>Level</th><th>Room</th><th class="n">Area (m²)</th></tr>${sd.rooms.map((r) => `<tr><td>${esc(r.level)}</td><td>${esc(r.name)}</td><td class="n">${r.enclosed ? r.area.toFixed(2) : 'not enclosed'}</td></tr>`).join('')}<tr><td></td><td><b>Total</b></td><td class="n"><b>${sd.totalArea.toFixed(2)}</b></td></tr></table>` : '<p class="muted">No rooms yet. Use the Room tool, or "Find rooms automatically" in the Plan panel.</p>'}
    <h3>Furniture</h3>
    ${sd.furniture.length ? `<table><tr><th>Level</th><th>Item</th><th class="n">W × D × H (cm)</th><th class="n">Qty</th></tr>${sd.furniture.map((f) => `<tr><td>${esc(f.level)}</td><td>${esc(f.name)}</td><td class="n">${f.w} × ${f.d} × ${f.h}</td><td class="n">${f.qty}</td></tr>`).join('')}</table>` : '<p class="muted">No furniture placed yet.</p>'}
    <div class="btns"><button id="sched-csv">Save as CSV</button></div>`;
  $('#sched-csv').onclick = () => doExport('csv');
  $('#modal').hidden = false;
}
$('#modal-x').addEventListener('click', () => { $('#modal').hidden = true; });
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') $('#modal').hidden = true; });
$('#demo').addEventListener('click', loadDemo);

// ---------- boot ----------
(function boot() {
  try {
    const saved = JSON.parse(localStorage.getItem(AUTOSAVE));
    if (saved && saved.doc) { store.doc = fromJSON(JSON.stringify(saved.doc)); filePath = saved.filePath || null; }
  } catch (e) { /* start empty */ }
  buildLibrary();
  resize();
  fitView();
  setTool('select');
  updateChrome();
  renderProps();
  draw();
  // handy hooks for automated tests
  window.__fp = { store, view, get tool() { return tool; }, setTool, startPlacing, loadDemo, fitView, draw, setView, gotoLevel, doExport, autoRooms, showSchedule, get v3() { return v3; } };
})();
