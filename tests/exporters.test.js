import test from 'node:test';
import assert from 'node:assert/strict';
import { createDoc, addWall, addOpening, addItem, addRoom, addDim } from '../src/model.js';
import { toSVG, toPDF, scheduleCSV, scheduleData, pdfBytes } from '../src/exporters.js';
import { addLevel } from '../src/levels.js';

function sample() {
  const d = createDoc();
  d.name = 'Test plan';
  const pts = [[0, 0], [400, 0], [400, 300], [0, 300]];
  for (let i = 0; i < 4; i++) addWall(d, pts[i], pts[(i + 1) % 4]);
  addOpening(d, d.walls[0].id, 150, 'window');
  addOpening(d, d.walls[3].id, 150, 'door');
  addRoom(d, [200, 150], 'Lounge');
  addItem(d, { name: '3-seater sofa', w: 210, d: 95, color: '#7aa2d6' }, 200, 240);
  addItem(d, { name: 'Stairs', w: 90, d: 280, stairs: true }, 340, 150);
  addDim(d, [0, 0], [400, 0], -40);
  return d;
}

test('SVG contains the room, furniture and a title', () => {
  const { svg } = toSVG(sample());
  assert.ok(svg.startsWith('<svg'));
  assert.ok(svg.includes('Lounge'));
  assert.ok(svg.includes('3-seater sofa'));
  assert.ok(svg.includes('Test plan'));
  assert.ok(svg.includes('m²'));
});

test('PDF is a valid single page document with a true scale', () => {
  const { pdf, denom } = toPDF(sample());
  assert.ok(pdf.startsWith('%PDF-1.4'));
  assert.ok(pdf.trimEnd().endsWith('%%EOF'));
  assert.ok([10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 500].includes(denom));
  const startx = Number(/startxref\n(\d+)/.exec(pdf)[1]);
  assert.equal(pdf.slice(startx, startx + 4), 'xref');
  assert.equal(pdfBytes(pdf).length, pdf.length);
});

test('schedule lists room areas and groups matching furniture', () => {
  const d = sample();
  addItem(d, { name: 'Dining chair', w: 45, d: 45 }, 100, 100);
  addItem(d, { name: 'Dining chair', w: 45, d: 45 }, 150, 100);
  const s = scheduleData(d);
  assert.equal(s.rooms.length, 1);
  assert.ok(s.totalArea > 10);
  const chair = s.furniture.find((f) => f.name === 'Dining chair');
  assert.equal(chair.qty, 2);
  assert.ok(!s.furniture.some((f) => f.name === 'Stairs'));
  const csv = scheduleCSV(d);
  assert.ok(csv.includes('"Lounge"'));
  assert.ok(csv.includes('Dining chair'));
});

test('schedule covers every level', () => {
  const d = sample();
  addLevel(d, 'Up');
  addItem(d, { name: 'Bed', w: 140, d: 190 }, 100, 100);
  const s = scheduleData(d);
  assert.ok(s.furniture.some((f) => f.level === 'Up' && f.name === 'Bed'));
  assert.ok(s.rooms.some((r) => r.level === 'Ground floor'));
});
