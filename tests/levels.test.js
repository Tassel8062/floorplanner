import test from 'node:test';
import assert from 'node:assert/strict';
import { createDoc, addWall, addItem, addRoom, toJSON, fromJSON } from '../src/model.js';
import { switchLevel, addLevel, removeLevel, allLevels, copyWallsFromBelow } from '../src/levels.js';

function box(d) {
  const pts = [[0, 0], [400, 0], [400, 300], [0, 300]];
  for (let i = 0; i < 4; i++) addWall(d, pts[i], pts[(i + 1) % 4]);
}

test('a new document has one ground-floor level', () => {
  const d = createDoc();
  assert.equal(d.levels.length, 1);
  assert.equal(d.level, 0);
  assert.equal(d.levels[0].height, 250);
});

test('levels keep their own walls and items', () => {
  const d = createDoc();
  box(d);
  addItem(d, { name: 'Sofa', w: 200, d: 90 }, 100, 100);
  addLevel(d, 'First floor');
  assert.equal(d.walls.length, 0);
  assert.equal(d.level, 1);
  addWall(d, [0, 0], [100, 0]);
  switchLevel(d, 0);
  assert.equal(d.walls.length, 4);
  assert.equal(d.items.length, 1);
  switchLevel(d, 1);
  assert.equal(d.walls.length, 1);
});

test('allLevels gives elevations and includes the active level', () => {
  const d = createDoc();
  box(d);
  addLevel(d, 'Up', 240);
  addWall(d, [0, 0], [50, 0]);
  const L = allLevels(d);
  assert.deepEqual(L.map((l) => l.elevation), [0, 250]);
  assert.equal(L[0].walls.length, 4);
  assert.equal(L[1].walls.length, 1);
});

test('copying walls from the level below copies walls and openings with new ids', () => {
  const d = createDoc();
  box(d);
  addLevel(d, 'Up');
  const n = copyWallsFromBelow(d);
  assert.equal(n, 4);
  const lower = d.levels[0].data.walls.map((w) => w.id);
  assert.ok(d.walls.every((w) => !lower.includes(w.id)));
});

test('levels survive save and load, and ids stay unique', () => {
  const d = createDoc();
  box(d);
  addRoom(d, [200, 150], 'Lounge');
  addLevel(d, 'Up');
  addWall(d, [0, 0], [100, 0]);
  const back = fromJSON(toJSON(d));
  assert.equal(back.levels.length, 2);
  assert.equal(back.level, 1);
  const all = allLevels(back).flatMap((l) => [...l.walls, ...l.rooms]).map((x) => x.id);
  assert.equal(new Set(all).size, all.length);
  assert.ok(back.nextId > Math.max(...all));
});

test('old version 1 files open as a single ground floor', () => {
  const old = JSON.stringify({ version: 1, name: 'Old', walls: [], openings: [], items: [], nextId: 5 });
  const d = fromJSON(old);
  assert.equal(d.levels.length, 1);
  assert.deepEqual(d.rooms, []);
});

test('removing a level keeps the others', () => {
  const d = createDoc();
  addLevel(d, 'A');
  addLevel(d, 'B');
  assert.ok(removeLevel(d, 1));
  assert.equal(d.levels.length, 2);
  assert.equal(removeLevel(createDoc(), 0), false);
});
