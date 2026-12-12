import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Store, createDoc, addWall, addItem, addOpening, removeById, moveEndpoint, moveWall,
  setWallLength, wallLength, itemWarnings, nearestWall, toJSON, fromJSON, openingGeometry,
} from '../src/model.js';

function room() {
  const d = createDoc();
  const pts = [[0, 0], [400, 0], [400, 300], [0, 300]];
  for (let i = 0; i < 4; i++) addWall(d, pts[i], pts[(i + 1) % 4]);
  return d;
}

test('moving a corner moves the joined wall ends too', () => {
  const d = room();
  moveEndpoint(d, d.walls[0].id, 'b', [450, 0]);
  assert.deepEqual(d.walls[0].b, [450, 0]);
  assert.deepEqual(d.walls[1].a, [450, 0]);
});

test('moving a whole wall drags its neighbours', () => {
  const d = room();
  moveWall(d, d.walls[0].id, 0, -50);
  assert.deepEqual(d.walls[0].a, [0, -50]);
  assert.deepEqual(d.walls[1].a, [400, -50]);
  assert.deepEqual(d.walls[3].b, [0, -50]);
});

test('setWallLength keeps direction and moves the joined corner', () => {
  const d = room();
  setWallLength(d, d.walls[0].id, 500);
  assert.equal(wallLength(d.walls[0]), 500);
  assert.deepEqual(d.walls[1].a, [500, 0]);
});

test('openings stay inside their wall and are removed with it', () => {
  const d = room();
  const o = addOpening(d, d.walls[0].id, 5, 'door'); // too close to the end
  assert.equal(o.pos, 40);
  setWallLength(d, d.walls[0].id, 60);
  assert.equal(o.pos, 30); // door (80) is wider than the 60 cm wall, so it centres
  removeById(d, d.walls[0].id);
  assert.equal(d.openings.length, 0);
});

test('opening geometry is on the wall line', () => {
  const d = room();
  const o = addOpening(d, d.walls[1].id, 100, 'window');
  const g = openingGeometry(d, o);
  assert.deepEqual(g.c, [400, 100]);
});

test('itemWarnings: walls and other furniture', () => {
  const d = room();
  const sofa = addItem(d, { name: '3-seater sofa', w: 210, d: 95 }, 200, 53.5);
  assert.deepEqual(itemWarnings(d, sofa), []);
  sofa.y = 30;
  assert.deepEqual(itemWarnings(d, sofa), ['overlaps a wall']);
  sofa.y = 150;
  const table = addItem(d, { name: 'Coffee table', w: 100, d: 50 }, 200, 170);
  assert.deepEqual(itemWarnings(d, table), ['overlaps 3-seater sofa']);
  const rug = addItem(d, { name: 'Rug', w: 200, d: 140, flat: true }, 200, 150);
  assert.deepEqual(itemWarnings(d, rug), []);
});

test('nearestWall', () => {
  const d = room();
  const h = nearestWall(d, [120, 10], 20);
  assert.equal(h.wall.id, d.walls[0].id);
  assert.equal(Math.round(h.pos), 120);
  assert.equal(nearestWall(d, [200, 150], 20), null);
});

test('save and load round-trip', () => {
  const d = room();
  addItem(d, { name: 'Armchair', w: 90, d: 90 }, 100, 100);
  const back = fromJSON(toJSON(d));
  assert.equal(back.walls.length, 4);
  assert.equal(back.items[0].name, 'Armchair');
  assert.ok(back.nextId > 5);
  assert.throws(() => fromJSON('{"hello":1}'));
});

test('undo and redo', () => {
  const s = new Store(createDoc());
  s.mutate((d) => addWall(d, [0, 0], [100, 0]));
  s.mutate((d) => addWall(d, [100, 0], [100, 100]));
  assert.equal(s.doc.walls.length, 2);
  s.undo();
  assert.equal(s.doc.walls.length, 1);
  s.undo();
  assert.equal(s.doc.walls.length, 0);
  assert.equal(s.undo(), false);
  s.redo(); s.redo();
  assert.equal(s.doc.walls.length, 2);
  s.undo();
  s.mutate((d) => addWall(d, [0, 0], [5, 5])); // new change clears redo
  assert.equal(s.redo(), false);
});

test('a no-op change does not create an undo step', () => {
  const s = new Store(createDoc());
  s.mutate(() => {});
  assert.equal(s.undoStack.length, 0);
});
