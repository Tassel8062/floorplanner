// Room detection: rasterise walls and openings, flood fill from a seed point, and trace the outline.
import { wallCorners, rectCorners, pointInPoly, dist, DEG } from './geometry.js';

const CELL = 2.5; // cm per grid cell

// Wall outline with both ends pushed out by half the thickness so corners close cleanly.
export function wallPoly(w) {
  const len = dist(w.a, w.b) || 0.0001;
  const ux = (w.b[0] - w.a[0]) / len, uy = (w.b[1] - w.a[1]) / len;
  const e = w.t / 2;
  return wallCorners({ a: [w.a[0] - ux * e, w.a[1] - uy * e], b: [w.b[0] + ux * e, w.b[1] + uy * e], t: w.t });
}

function openingRect(walls, o) {
  const w = walls.find((x) => x.id === o.wall);
  if (!w) return null;
  const len = dist(w.a, w.b) || 0.0001;
  const ux = (w.b[0] - w.a[0]) / len, uy = (w.b[1] - w.a[1]) / len;
  const c = [w.a[0] + ux * o.pos, w.a[1] + uy * o.pos];
  return rectCorners(c[0], c[1], o.w, w.t + 2, Math.atan2(uy, ux) / DEG);
}

function buildMask(walls, openings) {
  if (!walls.length) return null;
  const polys = walls.map(wallPoly);
  for (const o of openings) { const r = openingRect(walls, o); if (r) polys.push(r); }
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const p of polys) for (const q of p) { minx = Math.min(minx, q[0]); miny = Math.min(miny, q[1]); maxx = Math.max(maxx, q[0]); maxy = Math.max(maxy, q[1]); }
  minx -= 20; miny -= 20; maxx += 20; maxy += 20;
  const nx = Math.ceil((maxx - minx) / CELL), ny = Math.ceil((maxy - miny) / CELL);
  const mask = new Uint8Array(nx * ny);
  for (const p of polys) {
    const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
    const i0 = Math.max(0, Math.floor((Math.min(...xs) - minx) / CELL)), i1 = Math.min(nx - 1, Math.ceil((Math.max(...xs) - minx) / CELL));
    const j0 = Math.max(0, Math.floor((Math.min(...ys) - miny) / CELL)), j1 = Math.min(ny - 1, Math.ceil((Math.max(...ys) - miny) / CELL));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        if (!mask[j * nx + i] && pointInPoly(minx + (i + 0.5) * CELL, miny + (j + 0.5) * CELL, p)) mask[j * nx + i] = 1;
      }
    }
  }
  return { minx, miny, nx, ny, mask };
}

function flood(g, si, sj) {
  const { nx, ny, mask } = g;
  if (si < 0 || sj < 0 || si >= nx || sj >= ny || mask[sj * nx + si]) return null;
  const reg = new Uint8Array(nx * ny);
  const stack = [sj * nx + si];
  reg[sj * nx + si] = 1;
  const cells = [];
  let open = false;
  while (stack.length) {
    const c = stack.pop();
    cells.push(c);
    const i = c % nx, j = (c - i) / nx;
    if (i === 0 || j === 0 || i === nx - 1 || j === ny - 1) open = true;
    for (const n of [c - 1, c + 1, c - nx, c + nx]) {
      if (n < 0 || n >= nx * ny) continue;
      if ((n === c - 1 && i === 0) || (n === c + 1 && i === nx - 1)) continue;
      if (!reg[n] && !mask[n]) { reg[n] = 1; stack.push(n); }
    }
  }
  return { reg, cells, open };
}

function rdp(pts, tol) {
  if (pts.length < 3) return pts;
  const a = pts[0], b = pts[pts.length - 1];
  let idx = -1, md = 0;
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-9;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs((b[0] - a[0]) * (a[1] - pts[i][1]) - (a[0] - pts[i][0]) * (b[1] - a[1])) / L;
    if (d > md) { md = d; idx = i; }
  }
  if (md > tol) return rdp(pts.slice(0, idx + 1), tol).slice(0, -1).concat(rdp(pts.slice(idx), tol));
  return [a, b];
}

function tracePolygon(g, region) {
  const { nx, minx, miny } = g;
  const { reg, cells } = region;
  const next = new Map();
  const key = (i, j) => i + ',' + j;
  const add = (a, b) => { const k = key(a[0], a[1]); if (!next.has(k)) next.set(k, []); next.get(k).push(b); };
  const inReg = (i, j) => i >= 0 && j >= 0 && i < nx && j < g.ny && reg[j * nx + i];
  for (const c of cells) {
    const i = c % nx, j = (c - i) / nx;
    if (!inReg(i, j - 1)) add([i, j], [i + 1, j]);
    if (!inReg(i + 1, j)) add([i + 1, j], [i + 1, j + 1]);
    if (!inReg(i, j + 1)) add([i + 1, j + 1], [i, j + 1]);
    if (!inReg(i - 1, j)) add([i, j + 1], [i, j]);
  }
  const used = new Set();
  let best = null;
  for (const [k, outs] of next) {
    for (const first of outs) {
      const ek = k + '>' + first.join(',');
      if (used.has(ek)) continue;
      const loop = [];
      let cur = k.split(',').map(Number), nxt = first;
      let guard = 0;
      while (guard++ < 400000) {
        const e = cur.join(',') + '>' + nxt.join(',');
        if (used.has(e)) break;
        used.add(e);
        loop.push(cur);
        cur = nxt;
        const options = next.get(cur.join(','));
        if (!options) break;
        nxt = options.find((o) => !used.has(cur.join(',') + '>' + o.join(','))) || options[0];
        if (cur[0] === loop[0][0] && cur[1] === loop[0][1]) break;
      }
      if (!best || loop.length > best.length) best = loop;
    }
  }
  if (!best || best.length < 3) return null;
  // drop collinear points, then smooth the staircase left by diagonal walls
  const clean = best.filter((p, i) => {
    const a = best[(i + best.length - 1) % best.length], b = best[(i + 1) % best.length];
    return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) !== 0;
  });
  const closed = clean.concat([clean[0]]);
  let simple = rdp(closed, 1.2).slice(0, -1);
  if (simple.length < 3) simple = clean;
  return simple.map((p) => [minx + p[0] * CELL, miny + p[1] * CELL]);
}

function labelPoint(g, cells) {
  const { nx, minx, miny } = g;
  let sx = 0, sy = 0;
  for (const c of cells) { const i = c % nx; sx += i; sy += (c - i) / nx; }
  const ci = sx / cells.length, cj = sy / cells.length;
  let best = cells[0], bd = Infinity;
  for (const c of cells) {
    const i = c % nx, j = (c - i) / nx;
    const d = (i - ci) ** 2 + (j - cj) ** 2;
    if (d < bd) { bd = d; best = c; }
  }
  const i = best % nx, j = (best - i) / nx;
  return [minx + (i + 0.5) * CELL, miny + (j + 0.5) * CELL];
}

export function regionAt(g, seed) {
  const si = Math.floor((seed[0] - g.minx) / CELL), sj = Math.floor((seed[1] - g.miny) / CELL);
  const r = flood(g, si, sj);
  if (!r || r.open) return null;
  const poly = tracePolygon(g, r);
  if (!poly) return null;
  return { poly, area: (r.cells.length * CELL * CELL) / 10000, label: labelPoint(g, r.cells), cells: r.cells.length };
}

const cache = new Map();

// Geometry for every room of one level: Map(roomId -> { poly, area (m2), label }).
export function roomGeoms(walls, openings, rooms) {
  const key = JSON.stringify([walls.map((w) => [w.a, w.b, w.t]), openings.map((o) => [o.wall, o.pos, o.w]), rooms.map((r) => [r.id, r.seed])]);
  if (cache.has(key)) return cache.get(key);
  const out = new Map();
  const g = buildMask(walls, openings);
  if (g) for (const r of rooms) { const geo = regionAt(g, r.seed); if (geo) out.set(r.id, geo); }
  cache.set(key, out);
  if (cache.size > 12) cache.delete(cache.keys().next().value);
  return out;
}

// Find every enclosed area (doors and windows count as closed) as a seed point and size.
export function detectRooms(walls, openings, minArea = 1.5) {
  const g = buildMask(walls, openings);
  if (!g) return [];
  const seen = new Uint8Array(g.nx * g.ny);
  const found = [];
  for (let c = 0; c < seen.length; c++) {
    if (seen[c] || g.mask[c]) continue;
    const i = c % g.nx, j = (c - i) / g.nx;
    const r = flood(g, i, j);
    for (const k of r.cells) seen[k] = 1;
    if (r.open) continue;
    const area = (r.cells.length * CELL * CELL) / 10000;
    if (area >= minArea) found.push({ seed: labelPoint(g, r.cells), area });
  }
  return found;
}
