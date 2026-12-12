import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dist, rectCorners, wallCorners, overlapDepth, pointInPoly, closestOnSegment, snapAngle,
  parseLength, formatLength, polygonArea,
} from '../src/geometry.js';

test('rectCorners at 0 and 90 degrees', () => {
  const c = rectCorners(100, 100, 40, 20, 0);
  assert.deepEqual(c.map((p) => p.map(Math.round)), [[80, 90], [120, 90], [120, 110], [80, 110]]);
  const r = rectCorners(100, 100, 40, 20, 90);
  const xs = r.map((p) => Math.round(p[0])), ys = r.map((p) => Math.round(p[1]));
  assert.equal(Math.min(...xs), 90); assert.equal(Math.max(...xs), 110);
  assert.equal(Math.min(...ys), 80); assert.equal(Math.max(...ys), 120);
});

test('overlapDepth: apart, touching, overlapping, rotated', () => {
  const a = rectCorners(0, 0, 100, 100, 0);
  assert.equal(overlapDepth(a, rectCorners(200, 0, 100, 100, 0)), 0);
  assert.equal(overlapDepth(a, rectCorners(100, 0, 100, 100, 0)), 0); // edges touch
  assert.ok(Math.abs(overlapDepth(a, rectCorners(90, 0, 100, 100, 0)) - 10) < 1e-6);
  assert.ok(overlapDepth(a, rectCorners(0, 0, 100, 100, 45)) > 0);
  // thin rotated bar far from the square
  assert.equal(overlapDepth(a, rectCorners(400, 400, 200, 10, 30)), 0);
});

test('wallCorners thickness', () => {
  const c = wallCorners({ a: [0, 0], b: [100, 0], t: 10 });
  assert.deepEqual(c.map((p) => p.map(Math.round)), [[0, 5], [100, 5], [100, -5], [0, -5]]);
});

test('wall vs furniture overlap', () => {
  const wall = wallCorners({ a: [0, 0], b: [400, 0], t: 12 });
  // sofa 95 deep flush against wall (centre 6 + 47.5 away) does not overlap
  assert.equal(overlapDepth(rectCorners(200, 53.5, 210, 95, 0), wall), 0);
  // pushed 10 cm into the wall overlaps
  assert.ok(overlapDepth(rectCorners(200, 43.5, 210, 95, 0), wall) > 5);
});

test('pointInPoly', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.ok(pointInPoly(5, 5, sq));
  assert.ok(!pointInPoly(15, 5, sq));
});

test('closestOnSegment clamps to the ends', () => {
  const c = closestOnSegment([150, 10], [0, 0], [100, 0]);
  assert.deepEqual(c.point, [100, 0]);
  assert.equal(c.t, 1);
  const m = closestOnSegment([50, 30], [0, 0], [100, 0]);
  assert.equal(m.t, 0.5); assert.equal(m.d, 30);
});

test('snapAngle snaps to 15 degree steps and 5 cm lengths', () => {
  const p = snapAngle([0, 0], [203, 9]);
  assert.ok(Math.abs(p[0] - 205) < 1 && Math.abs(p[1]) < 1);
  const q = snapAngle([0, 0], [100, 100]);
  assert.ok(Math.abs(q[0] - q[1]) < 1e-6); // 45 degrees
  assert.deepEqual(snapAngle([5, 5], [5, 5]), [5, 5]);
});

test('parseLength accepts cm, m and mm', () => {
  assert.equal(parseLength('320'), 320);
  assert.equal(parseLength('3.2m'), 320);
  assert.equal(parseLength('3,2m'), 320);
  assert.equal(parseLength('45cm'), 45);
  assert.equal(parseLength('1200mm'), 120);
  assert.equal(parseLength('abc'), null);
  assert.equal(parseLength(''), null);
});

test('formatLength and polygonArea', () => {
  assert.equal(formatLength(380), '3.80 m');
  assert.equal(formatLength(45), '45 cm');
  assert.equal(polygonArea([[0, 0], [400, 0], [400, 300], [0, 300]]), 120000);
  assert.equal(dist([0, 0], [3, 4]), 5);
});
