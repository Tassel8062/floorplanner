// Pure geometry helpers. World units are centimetres, Y points down.

export const DEG = Math.PI / 180;

export const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

export function rectCorners(cx, cy, w, d, rotDeg) {
  const r = rotDeg * DEG, c = Math.cos(r), s = Math.sin(r), out = [];
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const lx = (sx * w) / 2, ly = (sy * d) / 2;
    out.push([cx + lx * c - ly * s, cy + lx * s + ly * c]);
  }
  return out;
}

// Rectangle that follows a wall: from a to b, `t` thick, centred on the line.
export function wallCorners(wall) {
  const [ax, ay] = wall.a, [bx, by] = wall.b;
  const len = dist(wall.a, wall.b) || 0.0001;
  const nx = (-(by - ay) / len) * (wall.t / 2), ny = ((bx - ax) / len) * (wall.t / 2);
  return [[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]];
}

// Separating-axis test for two convex quads. Returns the overlap depth in cm
// (0 when they only touch or are apart).
export function overlapDepth(A, B) {
  let min = Infinity;
  for (const P of [A, B]) {
    for (let i = 0; i < 4; i++) {
      const a = P[i], b = P[(i + 1) % 4];
      let ax = -(b[1] - a[1]), ay = b[0] - a[0];
      const L = Math.hypot(ax, ay);
      if (L < 1e-9) continue;
      ax /= L; ay /= L;
      let a1 = Infinity, a2 = -Infinity, b1 = Infinity, b2 = -Infinity;
      for (const p of A) { const v = p[0] * ax + p[1] * ay; if (v < a1) a1 = v; if (v > a2) a2 = v; }
      for (const p of B) { const v = p[0] * ax + p[1] * ay; if (v < b1) b1 = v; if (v > b2) b2 = v; }
      const o = Math.min(a2, b2) - Math.max(a1, b1);
      if (o <= 0) return 0;
      if (o < min) min = o;
    }
  }
  return min === Infinity ? 0 : min;
}

export function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Closest point on segment ab to p. Returns { point, t (0..1), d }.
export function closestOnSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const point = [a[0] + dx * t, a[1] + dy * t];
  return { point, t, d: dist(p, point) };
}

export const snapTo = (v, step) => Math.round(v / step) * step;

// Constrain a point to the nearest `stepDeg` angle from `from`, snapping length to `lenStep`.
export function snapAngle(from, to, stepDeg = 15, lenStep = 5) {
  const dx = to[0] - from[0], dy = to[1] - from[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return [to[0], to[1]];
  const ang = Math.round(Math.atan2(dy, dx) / (stepDeg * DEG)) * (stepDeg * DEG);
  const l = Math.max(lenStep, snapTo(len, lenStep));
  return [from[0] + Math.cos(ang) * l, from[1] + Math.sin(ang) * l];
}

// "320", "320cm", "3.2m", "3,2" -> centimetres, or null if it isn't a length.
export function parseLength(text) {
  const m = String(text).trim().toLowerCase().replace(',', '.').match(/^(\d+(?:\.\d+)?)\s*(m|cm|mm)?$/);
  if (!m) return null;
  const v = parseFloat(m[1]);
  if (m[2] === 'm') return v * 100;
  if (m[2] === 'mm') return v / 10;
  return v;
}

export function formatLength(cm) {
  return cm >= 100 ? (cm / 100).toFixed(2) + ' m' : Math.round(cm) + ' cm';
}

export function polygonArea(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s) / 2;
}
