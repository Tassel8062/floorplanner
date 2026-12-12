// Export the current level as SVG, PNG or PDF, and the room/furniture schedule as CSV.
import { rectCorners, dist, DEG } from './geometry.js';
import { roomGeoms, wallPoly } from './rooms.js';
import { allLevels } from './levels.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const fmtLen = (cm) => (cm >= 100 ? (cm / 100).toFixed(2).replace(/\.?0+$/, '') + ' m' : Math.round(cm) + ' cm');

function openingGeo(walls, o) {
  const w = walls.find((x) => x.id === o.wall);
  if (!w) return null;
  const len = dist(w.a, w.b) || 1e-4;
  const dir = [(w.b[0] - w.a[0]) / len, (w.b[1] - w.a[1]) / len];
  return { w, c: [w.a[0] + dir[0] * o.pos, w.a[1] + dir[1] * o.pos], dir, normal: [-dir[1], dir[0]] };
}

// Drawing as a flat list of shapes (units: cm, y down) shared by SVG and PDF output.
export function planPrimitives(doc, opts = {}) {
  const P = [];
  const { walls, openings, items, rooms, dims } = doc;
  const geoms = roomGeoms(walls, openings, rooms);
  for (const r of rooms) {
    const g = geoms.get(r.id);
    if (!g) continue;
    P.push({ t: 'poly', pts: g.poly, fill: r.color || '#e9dcc3', alpha: 0.7 });
  }
  for (const it of items.filter((i) => i.flat)) P.push(...itemPrims(it));
  for (const w of walls) P.push({ t: 'poly', pts: wallPoly(w), fill: '#2b3140' });
  for (const o of openings) {
    const g = openingGeo(walls, o);
    if (!g) continue;
    const ang = Math.atan2(g.dir[1], g.dir[0]) / DEG;
    P.push({ t: 'poly', pts: rectCorners(g.c[0], g.c[1], o.w, g.w.t + 2, ang), fill: '#ffffff' });
    const half = o.w / 2;
    const at = (k, n = 0) => [g.c[0] + g.dir[0] * k + g.normal[0] * n, g.c[1] + g.dir[1] * k + g.normal[1] * n];
    if (o.type === 'window') {
      for (const off of [-g.w.t / 2, 0, g.w.t / 2]) P.push({ t: 'line', a: at(-half, off), b: at(half, off), stroke: '#2b3140', lw: 1.2 });
      for (const k of [-half, half]) P.push({ t: 'line', a: at(k, g.w.t / 2), b: at(k, -g.w.t / 2), stroke: '#2b3140', lw: 1.2 });
    } else {
      const hs = o.hinge >= 0 ? 1 : -1, sw = o.swing >= 0 ? 1 : -1;
      const H = at(-hs * half);
      const closed = [g.dir[0] * hs, g.dir[1] * hs], open = [g.normal[0] * sw, g.normal[1] * sw];
      const L = [H[0] + open[0] * o.w, H[1] + open[1] * o.w];
      P.push({ t: 'line', a: H, b: L, stroke: '#2b3140', lw: 1.2 });
      const a1 = Math.atan2(closed[1], closed[0]);
      let da = Math.atan2(open[1], open[0]) - a1;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      const arc = [];
      for (let k = 0; k <= 16; k++) { const a = a1 + (da * k) / 16; arc.push([H[0] + Math.cos(a) * o.w, H[1] + Math.sin(a) * o.w]); }
      P.push({ t: 'poly', pts: arc, stroke: '#2b3140', lw: 0.8, dash: [4, 3], open: true });
    }
  }
  for (const it of items.filter((i) => !i.flat)) P.push(...itemPrims(it));
  for (const r of rooms) {
    const g = geoms.get(r.id);
    if (!g) continue;
    P.push({ t: 'text', x: g.label[0], y: g.label[1] - 6, text: r.name, size: 15, fill: '#1d2330', bold: true });
    P.push({ t: 'text', x: g.label[0], y: g.label[1] + 12, text: g.area.toFixed(1) + ' m²', size: 12, fill: '#4a5262' });
  }
  if (opts.lengths !== false) {
    for (const w of walls) {
      const len = dist(w.a, w.b);
      if (len < 40) continue;
      const mx = (w.a[0] + w.b[0]) / 2, my = (w.a[1] + w.b[1]) / 2;
      let ang = Math.atan2(w.b[1] - w.a[1], w.b[0] - w.a[0]) / DEG;
      if (ang > 90 || ang < -90) ang += 180;
      const nx = -(w.b[1] - w.a[1]) / len, ny = (w.b[0] - w.a[0]) / len;
      P.push({ t: 'text', x: mx + nx * (w.t / 2 + 9) * -1, y: my + ny * (w.t / 2 + 9) * -1, text: fmtLen(len), size: 10, fill: '#6a7284', rot: ang });
    }
  }
  for (const d of dims) {
    const len = dist(d.a, d.b) || 1e-4;
    const nx = -(d.b[1] - d.a[1]) / len, ny = (d.b[0] - d.a[0]) / len;
    const a = [d.a[0] + nx * d.off, d.a[1] + ny * d.off], b = [d.b[0] + nx * d.off, d.b[1] + ny * d.off];
    P.push({ t: 'line', a: d.a, b: a, stroke: '#2a6fdb', lw: 0.6 });
    P.push({ t: 'line', a: d.b, b, stroke: '#2a6fdb', lw: 0.6 });
    P.push({ t: 'line', a, b, stroke: '#2a6fdb', lw: 1.2 });
    for (const q of [a, b]) {
      const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
      P.push({ t: 'line', a: [q[0] - (ux + nx) * 4, q[1] - (uy + ny) * 4], b: [q[0] + (ux + nx) * 4, q[1] + (uy + ny) * 4], stroke: '#2a6fdb', lw: 1.2 });
    }
    let ang = Math.atan2(b[1] - a[1], b[0] - a[0]) / DEG;
    if (ang > 90 || ang < -90) ang += 180;
    P.push({ t: 'text', x: (a[0] + b[0]) / 2 + nx * -7, y: (a[1] + b[1]) / 2 + ny * -7, text: fmtLen(len), size: 11, fill: '#2a6fdb', rot: ang });
  }
  return P;
}

function itemPrims(it) {
  const out = [];
  const cs = rectCorners(it.x, it.y, it.w, it.d, it.rot);
  out.push({ t: 'poly', pts: cs, fill: it.color || '#7aa2d6', alpha: it.flat ? 0.4 : 0.88, stroke: '#333333', lw: 1, dash: it.flat ? [6, 4] : null });
  if (it.stairs) {
    const n = Math.max(2, Math.round((it.h || 250) / 18));
    const lerp = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    for (let i = 1; i < n; i++) {
      const k = i / n;
      out.push({ t: 'line', a: lerp(cs[3], cs[0], k), b: lerp(cs[2], cs[1], k), stroke: '#333333', lw: 0.8 });
    }
    const m1 = lerp(lerp(cs[3], cs[2], 0.5), lerp(cs[0], cs[1], 0.5), 0.12), m2 = lerp(lerp(cs[3], cs[2], 0.5), lerp(cs[0], cs[1], 0.5), 0.88);
    out.push({ t: 'line', a: m1, b: m2, stroke: '#111111', lw: 1.4 });
  }
  const small = Math.max(it.w, it.d) < 38;
  if (!small) {
    let rot = it.rot % 180;
    if (it.d > it.w && Math.abs(rot - 90) < 1) rot = 0;
    out.push({ t: 'text', x: it.x, y: it.y, text: it.name, size: Math.max(8, Math.min(13, Math.min(it.w, it.d) / 5 + 5)), fill: '#111111', rot: 0 });
  }
  return out;
}

function bounds(prims) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const take = (p) => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); };
  for (const p of prims) {
    if (p.t === 'poly') p.pts.forEach(take);
    else if (p.t === 'line') { take(p.a); take(p.b); }
    else take([p.x, p.y]);
  }
  if (!isFinite(x0)) return { x0: 0, y0: 0, x1: 400, y1: 300 };
  return { x0, y0, x1, y1 };
}

export function toSVG(doc, opts = {}) {
  const prims = planPrimitives(doc, opts);
  const b = bounds(prims);
  const m = 70, top = 40;
  const W = b.x1 - b.x0 + 2 * m, H = b.y1 - b.y0 + 2 * m + top;
  const ox = -b.x0 + m, oy = -b.y0 + m + top;
  const f = (n) => Math.round(n * 100) / 100;
  const pts = (a) => a.map((p) => f(p[0] + ox) + ',' + f(p[1] + oy)).join(' ');
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(W)} ${f(H)}" width="${f(W)}" height="${f(H)}" font-family="Segoe UI, Arial, sans-serif">`,
    `<rect width="100%" height="100%" fill="#ffffff"/>`];
  const levelName = doc.levels && doc.levels[doc.level] ? doc.levels[doc.level].name : '';
  out.push(`<text x="${m}" y="26" font-size="18" font-weight="bold" fill="#1d2330">${esc(doc.name || 'Floorplan')}${levelName ? ' - ' + esc(levelName) : ''}</text>`);
  for (const p of prims) {
    if (p.t === 'poly') {
      const tag = p.open ? 'polyline' : 'polygon';
      out.push(`<${tag} points="${pts(p.pts)}" fill="${p.open ? 'none' : (p.fill || 'none')}"${p.alpha ? ` fill-opacity="${p.alpha}"` : ''}${p.stroke ? ` stroke="${p.stroke}" stroke-width="${p.lw || 1}"` : ''}${p.dash ? ` stroke-dasharray="${p.dash.join(' ')}"` : ''}/>`);
    } else if (p.t === 'line') {
      out.push(`<line x1="${f(p.a[0] + ox)}" y1="${f(p.a[1] + oy)}" x2="${f(p.b[0] + ox)}" y2="${f(p.b[1] + oy)}" stroke="${p.stroke}" stroke-width="${p.lw || 1}"/>`);
    } else {
      const x = f(p.x + ox), y = f(p.y + oy);
      out.push(`<text x="${x}" y="${y}" font-size="${p.size}" text-anchor="middle" dominant-baseline="middle" fill="${p.fill}"${p.bold ? ' font-weight="bold"' : ''}${p.rot ? ` transform="rotate(${f(p.rot)} ${x} ${y})"` : ''}>${esc(p.text)}</text>`);
    }
  }
  // scale bar: 1 m
  out.push(`<g transform="translate(${m} ${f(H - 30)})"><line x1="0" y1="0" x2="100" y2="0" stroke="#1d2330" stroke-width="2"/><line x1="0" y1="-5" x2="0" y2="5" stroke="#1d2330" stroke-width="2"/><line x1="100" y1="-5" x2="100" y2="5" stroke="#1d2330" stroke-width="2"/><text x="50" y="-9" font-size="11" text-anchor="middle" fill="#1d2330">1 m</text></g>`);
  out.push('</svg>');
  return { svg: out.join('\n'), width: W, height: H };
}

// PNG bytes (browser only): the SVG drawn onto a canvas.
export async function toPNG(doc, opts = {}, maxPx = 3200) {
  const { svg, width, height } = toSVG(doc, opts);
  const k = Math.min(3, maxPx / Math.max(width, height));
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('Could not draw the plan')); img.src = url; });
  const c = document.createElement('canvas');
  c.width = Math.round(width * k); c.height = Math.round(height * k);
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(url);
  const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

// ---- PDF (single page, vector, built-in Helvetica) ----
const hex = (c) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(c || '');
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1], 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const pdfText = (s) => String(s).replace(/²/g, '2').replace(/[^\x20-\x7e]/g, '?').replace(/([\\()])/g, '\\$1');
const SCALES = [10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 500];

export function toPDF(doc, opts = {}) {
  const prims = planPrimitives(doc, opts);
  const b = bounds(prims);
  const W = b.x1 - b.x0, H = b.y1 - b.y0;
  const landscape = W >= H;
  const pw = landscape ? 841.89 : 595.28, ph = landscape ? 595.28 : 841.89;
  const mar = 40, head = 36;
  const fit = Math.min((pw - 2 * mar) / W, (ph - 2 * mar - head) / H); // pt per cm
  let denom = SCALES[SCALES.length - 1];
  for (const n of SCALES) { if (28.3465 / n <= fit) { denom = n; break; } }
  const s = Math.min(fit, 28.3465 / denom);
  const ox = (pw - W * s) / 2 - b.x0 * s, oy = mar + head + (ph - 2 * mar - head - H * s) / 2 - b.y0 * s;
  const X = (x) => (x * s + ox).toFixed(2), Y = (y) => (ph - (y * s + oy)).toFixed(2);
  const alphas = new Map();
  const gs = (a) => { if (!alphas.has(a)) alphas.set(a, 'G' + alphas.size); return alphas.get(a); };
  const ops = [];
  const levelName = doc.levels && doc.levels[doc.level] ? doc.levels[doc.level].name : '';
  ops.push('BT /F2 16 Tf 0.11 0.14 0.19 rg ' + mar + ' ' + (ph - mar).toFixed(2) + ' Td (' + pdfText((doc.name || 'Floorplan') + (levelName ? ' - ' + levelName : '')) + ') Tj ET');
  ops.push('BT /F1 9 Tf 0.4 0.44 0.5 rg ' + mar + ' ' + (ph - mar - 14).toFixed(2) + ' Td (' + pdfText('Scale 1:' + denom + ' when printed at 100% on ' + (landscape ? 'A4 landscape' : 'A4 portrait')) + ') Tj ET');
  for (const p of prims) {
    if (p.t === 'poly') {
      const path = p.pts.map((q, i) => X(q[0]) + ' ' + Y(q[1]) + (i ? ' l' : ' m')).join(' ') + (p.open ? '' : ' h');
      let paint = '';
      ops.push('q');
      if (p.alpha) ops.push('/' + gs(p.alpha) + ' gs');
      if (p.fill && !p.open) { const c = hex(p.fill); ops.push(c.map((v) => v.toFixed(3)).join(' ') + ' rg'); paint = 'f'; }
      if (p.stroke) {
        const c = hex(p.stroke); ops.push(c.map((v) => v.toFixed(3)).join(' ') + ' RG ' + (Math.max(0.3, (p.lw || 1) * s)).toFixed(2) + ' w');
        if (p.dash) ops.push('[' + p.dash.map((d) => (d * s).toFixed(2)).join(' ') + '] 0 d');
        paint = paint ? 'B' : 'S';
      }
      if (paint) ops.push(path + ' ' + paint);
      ops.push('Q');
    } else if (p.t === 'line') {
      const c = hex(p.stroke);
      ops.push(`q ${c.map((v) => v.toFixed(3)).join(' ')} RG ${Math.max(0.3, (p.lw || 1) * s).toFixed(2)} w ${X(p.a[0])} ${Y(p.a[1])} m ${X(p.b[0])} ${Y(p.b[1])} l S Q`);
    } else {
      const size = Math.max(4, p.size * s);
      const wTxt = pdfText(p.text).length * size * 0.52;
      const c = hex(p.fill);
      const a = -(p.rot || 0) * DEG, cos = Math.cos(a), sin = Math.sin(a);
      const cx = parseFloat(X(p.x)), cy = parseFloat(Y(p.y));
      // anchor middle: back along the text direction by half its width, down by ~0.35 em
      const px = cx - (wTxt / 2) * cos + 0.35 * size * sin, py = cy - (wTxt / 2) * sin - 0.35 * size * cos;
      ops.push(`BT /${p.bold ? 'F2' : 'F1'} ${size.toFixed(2)} Tf ${c.map((v) => v.toFixed(3)).join(' ')} rg ${cos.toFixed(4)} ${sin.toFixed(4)} ${(-sin).toFixed(4)} ${cos.toFixed(4)} ${px.toFixed(2)} ${py.toFixed(2)} Tm (${pdfText(p.text)}) Tj ET`);
    }
  }
  const content = ops.join('\n');
  const gsDict = [...alphas].map(([a, n]) => `/${n} << /ca ${a} /CA ${a} >>`).join(' ');
  const objs = [];
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> /ExtGState << ${gsDict} >> >> >>`);
  objs.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return { pdf, denom, landscape };
}

export function pdfBytes(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 255;
  return out;
}

// ---- schedule ----
export function scheduleData(doc) {
  const levels = allLevels(doc);
  const rooms = [], furniture = new Map();
  let totalArea = 0;
  for (const L of levels) {
    const geoms = roomGeoms(L.walls, L.openings, L.rooms);
    for (const r of L.rooms) {
      const g = geoms.get(r.id);
      rooms.push({ level: L.name, name: r.name, area: g ? g.area : 0, enclosed: !!g, tex: r.tex || 'none' });
      if (g) totalArea += g.area;
    }
    for (const it of L.items) {
      if (it.stairs) continue;
      const key = [L.name, it.name, Math.round(it.w), Math.round(it.d), Math.round(it.h || 0)].join('|');
      const cur = furniture.get(key) || { level: L.name, name: it.name, w: Math.round(it.w), d: Math.round(it.d), h: Math.round(it.h || 0), qty: 0 };
      cur.qty += 1;
      furniture.set(key, cur);
    }
  }
  return { rooms, furniture: [...furniture.values()], totalArea };
}

export function scheduleCSV(doc) {
  const s = scheduleData(doc);
  const q = (v) => '"' + String(v).replace(/"/g, '""') + '"';
  const lines = ['Rooms', 'Level,Room,Area (m2)'];
  s.rooms.forEach((r) => lines.push([q(r.level), q(r.name), r.enclosed ? r.area.toFixed(2) : 'not enclosed'].join(',')));
  lines.push(['', q('Total'), s.totalArea.toFixed(2)].join(','), '', 'Furniture', 'Level,Item,Width (cm),Depth (cm),Height (cm),Quantity');
  s.furniture.forEach((f) => lines.push([q(f.level), q(f.name), f.w, f.d, f.h, f.qty].join(',')));
  return lines.join('\r\n');
}
