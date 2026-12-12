import { dist, rectCorners, wallCorners, overlapDepth, closestOnSegment } from './geometry.js';
import { heightFor } from './library.js';

export const SNAP_JOIN = 1; // endpoints closer than this (cm) count as joined

export const DEFAULT_LEVEL_HEIGHT = 250;

// Inactive levels keep their data in levels[i].data; the active level's data lives in
// doc.walls / openings / items / rooms / dims so the editor works on one level at a time.
export function ensureStructure(d) {
  if (!Array.isArray(d.rooms)) d.rooms = [];
  if (!Array.isArray(d.dims)) d.dims = [];
  if (!Array.isArray(d.levels) || !d.levels.length) {
    d.levels = [{ name: 'Ground floor', height: DEFAULT_LEVEL_HEIGHT, ceiling: true, data: null }];
    d.level = 0;
  }
  if (!(d.level >= 0 && d.level < d.levels.length)) d.level = 0;
  if (!d.roof) d.roof = { on: false, pitch: 30, overhang: 30 };
  d.version = 2;
  return d;
}

export function createDoc() {
  return ensureStructure({ name: 'Untitled', walls: [], openings: [], items: [], nextId: 1 });
}

export function newId(doc) {
  return doc.nextId++;
}

export function wallLength(w) {
  return dist(w.a, w.b);
}

export function addWall(doc, a, b, t = 12) {
  const wall = { id: newId(doc), a: [a[0], a[1]], b: [b[0], b[1]], t };
  doc.walls.push(wall);
  return wall;
}

export function addItem(doc, spec, x, y) {
  const dflt = heightFor(spec.name, spec);
  const item = {
    id: newId(doc), name: spec.name, x, y, w: spec.w, d: spec.d, rot: 0,
    color: spec.color || '#7aa2d6', flat: !!spec.flat,
    h: spec.h != null ? spec.h : dflt.h, z: spec.z != null ? spec.z : dflt.z,
  };
  if (spec.stairs) { item.stairs = true; if (spec.h == null) item.h = levelHeight(doc); }
  doc.items.push(item);
  return item;
}

export function addOpening(doc, wallId, pos, type) {
  const o = {
    id: newId(doc), wall: wallId, pos, type,
    w: type === 'door' ? 80 : 120, swing: 1, hinge: 1,
  };
  doc.openings.push(o);
  clampOpening(doc, o);
  return o;
}

export function levelHeight(doc) {
  const l = doc.levels && doc.levels[doc.level];
  return l && l.height > 0 ? l.height : DEFAULT_LEVEL_HEIGHT;
}

export function addDim(doc, a, b, off = 40) {
  const dim = { id: newId(doc), a: [a[0], a[1]], b: [b[0], b[1]], off };
  doc.dims.push(dim);
  return dim;
}

export function addRoom(doc, seed, name) {
  const room = { id: newId(doc), name: name || 'Room ' + (doc.rooms.length + 1), seed: [seed[0], seed[1]], color: '#e9dcc3', tex: 'none' };
  doc.rooms.push(room);
  return room;
}

export function getById(doc, id) {
  return doc.walls.find((x) => x.id === id) || doc.openings.find((x) => x.id === id) || doc.items.find((x) => x.id === id)
    || (doc.dims || []).find((x) => x.id === id) || (doc.rooms || []).find((x) => x.id === id) || null;
}

export function kindOf(doc, id) {
  if (doc.walls.some((x) => x.id === id)) return 'wall';
  if (doc.openings.some((x) => x.id === id)) return 'opening';
  if (doc.items.some((x) => x.id === id)) return 'item';
  if ((doc.dims || []).some((x) => x.id === id)) return 'dim';
  if ((doc.rooms || []).some((x) => x.id === id)) return 'room';
  return null;
}

export function removeById(doc, id) {
  const k = kindOf(doc, id);
  if (k === 'wall') {
    doc.walls = doc.walls.filter((x) => x.id !== id);
    doc.openings = doc.openings.filter((o) => o.wall !== id);
  } else if (k === 'opening') {
    doc.openings = doc.openings.filter((x) => x.id !== id);
  } else if (k === 'item') {
    doc.items = doc.items.filter((x) => x.id !== id);
  } else if (k === 'dim') {
    doc.dims = doc.dims.filter((x) => x.id !== id);
  } else if (k === 'room') {
    doc.rooms = doc.rooms.filter((x) => x.id !== id);
  }
}

// Keep an opening fully inside its wall.
export function clampOpening(doc, o) {
  const wall = doc.walls.find((w) => w.id === o.wall);
  if (!wall) return;
  const len = wallLength(wall);
  const half = o.w / 2;
  o.pos = len <= o.w ? len / 2 : Math.max(half, Math.min(len - half, o.pos));
}

// World geometry of an opening: centre point, unit direction along the wall, unit normal.
export function openingGeometry(doc, o) {
  const wall = doc.walls.find((w) => w.id === o.wall);
  if (!wall) return null;
  const len = wallLength(wall) || 0.0001;
  const dx = (wall.b[0] - wall.a[0]) / len, dy = (wall.b[1] - wall.a[1]) / len;
  const c = [wall.a[0] + dx * o.pos, wall.a[1] + dy * o.pos];
  return { wall, c, dir: [dx, dy], normal: [-dy, dx], len };
}

// Other wall endpoints that sit on `pt` (so a corner moves as one).
export function endpointsAt(doc, pt, exceptWallId = null) {
  const out = [];
  for (const w of doc.walls) {
    if (w.id === exceptWallId) continue;
    if (dist(w.a, pt) <= SNAP_JOIN) out.push({ wall: w, end: 'a' });
    if (dist(w.b, pt) <= SNAP_JOIN) out.push({ wall: w, end: 'b' });
  }
  return out;
}

export function moveEndpoint(doc, wallId, end, pt) {
  const wall = doc.walls.find((w) => w.id === wallId);
  if (!wall) return;
  const old = wall[end].slice();
  for (const j of endpointsAt(doc, old, wallId)) j.wall[j.end] = [pt[0], pt[1]];
  wall[end] = [pt[0], pt[1]];
  for (const o of doc.openings) clampOpening(doc, o);
}

export function moveWall(doc, wallId, dx, dy) {
  const wall = doc.walls.find((w) => w.id === wallId);
  if (!wall) return;
  const a = wall.a.slice(), b = wall.b.slice();
  const joinedA = endpointsAt(doc, a, wallId), joinedB = endpointsAt(doc, b, wallId);
  for (const j of joinedA) j.wall[j.end] = [a[0] + dx, a[1] + dy];
  for (const j of joinedB) j.wall[j.end] = [b[0] + dx, b[1] + dy];
  wall.a = [a[0] + dx, a[1] + dy];
  wall.b = [b[0] + dx, b[1] + dy];
}

// Set a wall's length by moving end `b` (and anything joined to it) along its direction.
export function setWallLength(doc, wallId, len) {
  const wall = doc.walls.find((w) => w.id === wallId);
  if (!wall || len <= 0) return;
  const cur = wallLength(wall) || 1;
  const k = len / cur;
  const nb = [wall.a[0] + (wall.b[0] - wall.a[0]) * k, wall.a[1] + (wall.b[1] - wall.a[1]) * k];
  moveEndpoint(doc, wallId, 'b', nb);
}

// Human-readable problems for one furniture item (empty list = fits).
export function itemWarnings(doc, item) {
  if (item.flat) return [];
  const me = rectCorners(item.x, item.y, item.w, item.d, item.rot);
  const out = [];
  for (const w of doc.walls) {
    if (overlapDepth(me, wallCorners(w)) > 1.5) { out.push('overlaps a wall'); break; }
  }
  for (const other of doc.items) {
    if (other.id === item.id || other.flat) continue;
    if (overlapDepth(me, rectCorners(other.x, other.y, other.w, other.d, other.rot)) > 1.5) {
      out.push('overlaps ' + other.name.toLowerCase());
    }
  }
  return out;
}

// Closest wall to a point, within `maxDist` cm. Returns { wall, pos, d } or null.
export function nearestWall(doc, p, maxDist) {
  let best = null;
  for (const w of doc.walls) {
    const c = closestOnSegment(p, w.a, w.b);
    if (c.d <= maxDist && (!best || c.d < best.d)) best = { wall: w, pos: c.t * wallLength(w), d: c.d };
  }
  return best;
}

export function toJSON(doc) {
  return JSON.stringify(doc);
}

export function fromJSON(text) {
  const d = JSON.parse(text);
  if (!d || !Array.isArray(d.walls) || !Array.isArray(d.items) || !Array.isArray(d.openings)) {
    throw new Error('Not a Floorplanner file');
  }
  ensureStructure(d);
  const every = [...d.walls, ...d.items, ...d.openings, ...d.dims, ...d.rooms];
  for (const l of d.levels) if (l.data) every.push(...l.data.walls, ...l.data.items, ...l.data.openings, ...(l.data.dims || []), ...(l.data.rooms || []));
  d.nextId = d.nextId || 1 + Math.max(0, ...every.map((x) => x.id || 0));
  d.name = d.name || 'Untitled';
  return d;
}

// Undo/redo over whole-document snapshots (documents are small).
export class Store {
  constructor(doc = createDoc()) {
    this.doc = doc;
    this.undoStack = [];
    this.redoStack = [];
    this.pending = null;
    this.listeners = [];
  }
  onChange(fn) { this.listeners.push(fn); }
  notify() { for (const fn of this.listeners) fn(); }
  checkpoint() { this.pending = toJSON(this.doc); }
  commit() {
    const now = toJSON(this.doc);
    if (this.pending !== null && this.pending !== now) {
      this.undoStack.push(this.pending);
      if (this.undoStack.length > 200) this.undoStack.shift();
      this.redoStack = [];
    }
    this.pending = null;
    this.notify();
  }
  mutate(fn) {
    this.checkpoint();
    fn(this.doc);
    this.commit();
  }
  undo() {
    if (!this.undoStack.length) return false;
    this.redoStack.push(toJSON(this.doc));
    this.doc = JSON.parse(this.undoStack.pop());
    this.notify();
    return true;
  }
  redo() {
    if (!this.redoStack.length) return false;
    this.undoStack.push(toJSON(this.doc));
    this.doc = JSON.parse(this.redoStack.pop());
    this.notify();
    return true;
  }
  load(doc) {
    this.doc = doc;
    this.undoStack = [];
    this.redoStack = [];
    this.pending = null;
    this.notify();
  }
}
