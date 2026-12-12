import test from 'node:test';
import assert from 'node:assert/strict';
import { createDoc, addWall, addOpening, addRoom } from '../src/model.js';
import { roomGeoms, detectRooms } from '../src/rooms.js';

function box(d, w = 400, h = 300) {
  const pts = [[0, 0], [w, 0], [w, h], [0, h]];
  for (let i = 0; i < 4; i++) addWall(d, pts[i], pts[(i + 1) % 4]);
}

test('a closed room has the area inside the wall faces', () => {
  const d = createDoc();
  box(d);
  const found = detectRooms(d.walls, d.openings);
  assert.equal(found.length, 1);
  // inside faces: (400-12) x (300-12) cm
  assert.ok(Math.abs(found[0].area - (388 * 288) / 10000) < 0.1, String(found[0].area));
});

test('an open set of walls is not a room', () => {
  const d = createDoc();
  addWall(d, [0, 0], [400, 0]); addWall(d, [400, 0], [400, 300]); addWall(d, [400, 300], [0, 300]);
  assert.equal(detectRooms(d.walls, d.openings).length, 0);
});

test('a dividing wall with a door makes two rooms', () => {
  const d = createDoc();
  box(d);
  const mid = addWall(d, [200, 0], [200, 300]);
  addOpening(d, mid.id, 150, 'door');
  const found = detectRooms(d.walls, d.openings);
  assert.equal(found.length, 2);
  const rooms = found.map((f, i) => ({ id: i + 1, seed: f.seed }));
  const g = roomGeoms(d.walls, d.openings, rooms);
  assert.equal(g.size, 2);
  for (const v of g.values()) assert.ok(v.area > 5 && v.area < 6, String(v.area));
});

test('a room follows its walls when they move', () => {
  const d = createDoc();
  box(d);
  const r = addRoom(d, [200, 150]);
  const a1 = roomGeoms(d.walls, d.openings, d.rooms).get(r.id).area;
  d.walls[1].a = [500, 0]; d.walls[0].b = [500, 0]; d.walls[1].b = [500, 300]; d.walls[2].a = [500, 300];
  const a2 = roomGeoms(d.walls, d.openings, d.rooms).get(r.id).area;
  assert.ok(a2 > a1 + 2, `${a1} -> ${a2}`);
});

test('an L-shaped room traces a six-corner outline', () => {
  const d = createDoc();
  const pts = [[0, 0], [400, 0], [400, 150], [200, 150], [200, 300], [0, 300]];
  for (let i = 0; i < pts.length; i++) addWall(d, pts[i], pts[(i + 1) % pts.length]);
  const r = addRoom(d, [100, 100]);
  const g = roomGeoms(d.walls, d.openings, d.rooms).get(r.id);
  assert.equal(g.poly.length, 6);
});
