import { ensureStructure, newId } from './model.js';

const EMPTY = () => ({ walls: [], openings: [], items: [], rooms: [], dims: [] });

function pack(doc) {
  return { walls: doc.walls, openings: doc.openings, items: doc.items, rooms: doc.rooms, dims: doc.dims };
}

function unpack(doc, data) {
  const d = data || EMPTY();
  doc.walls = d.walls || []; doc.openings = d.openings || []; doc.items = d.items || [];
  doc.rooms = d.rooms || []; doc.dims = d.dims || [];
}

export function switchLevel(doc, idx) {
  ensureStructure(doc);
  if (idx === doc.level || idx < 0 || idx >= doc.levels.length) return false;
  doc.levels[doc.level].data = pack(doc);
  unpack(doc, doc.levels[idx].data);
  doc.levels[idx].data = null;
  doc.level = idx;
  return true;
}

export function addLevel(doc, name, height = 250) {
  ensureStructure(doc);
  doc.levels.push({ name: name || 'Level ' + (doc.levels.length + 1), height, ceiling: true, data: null });
  switchLevel(doc, doc.levels.length - 1);
  return doc.levels.length - 1;
}

export function removeLevel(doc, idx) {
  ensureStructure(doc);
  if (doc.levels.length <= 1 || idx < 0 || idx >= doc.levels.length) return false;
  if (idx === doc.level) {
    const next = idx > 0 ? idx - 1 : 1;
    switchLevel(doc, next);
  }
  const cur = doc.levels[doc.level];
  doc.levels.splice(idx, 1);
  doc.level = doc.levels.indexOf(cur);
  return true;
}

// Every level's data with elevation (cm), the active level substituted in.
export function allLevels(doc) {
  ensureStructure(doc);
  let e = 0;
  return doc.levels.map((l, i) => {
    const data = i === doc.level ? pack(doc) : (l.data || EMPTY());
    const out = { index: i, name: l.name, height: l.height, ceiling: l.ceiling, elevation: e, ...data };
    e += l.height;
    return out;
  });
}

export function levelElevation(doc, idx) {
  let e = 0;
  for (let i = 0; i < idx; i++) e += doc.levels[i].height;
  return e;
}

// Copy the outer walls of the level below onto the current level (handy for an upstairs).
export function copyWallsFromBelow(doc) {
  ensureStructure(doc);
  if (doc.level === 0) return 0;
  const below = doc.levels[doc.level - 1].data || EMPTY();
  const map = new Map();
  let n = 0;
  for (const w of below.walls) {
    const c = JSON.parse(JSON.stringify(w));
    c.id = newId(doc);
    map.set(w.id, c.id);
    doc.walls.push(c); n++;
  }
  for (const o of below.openings) {
    if (!map.has(o.wall)) continue;
    const c = JSON.parse(JSON.stringify(o));
    c.id = newId(doc); c.wall = map.get(o.wall);
    doc.openings.push(c);
  }
  return n;
}
