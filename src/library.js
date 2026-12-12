// Furniture and fixtures with typical UK sizes in centimetres.
// w = width (left to right when facing the item), d = depth (front to back).

export const LIBRARY = [
  { cat: 'Living room', color: '#7aa2d6', items: [
    ['2-seater sofa', 160, 90], ['3-seater sofa', 210, 95], ['Corner sofa', 250, 160],
    ['Armchair', 90, 90], ['Pouffe', 70, 70], ['Coffee table', 100, 50],
    ['TV unit', 150, 40], ['Bookcase', 80, 30], ['Sideboard', 160, 45],
    ['Display cabinet', 100, 40], ['Rug', 200, 140, { flat: true }],
  ] },
  { cat: 'Dining', color: '#d9b38c', items: [
    ['Dining table (4)', 140, 80], ['Dining table (6)', 180, 90], ['Dining chair', 45, 45],
    ['Breakfast bar', 120, 50],
  ] },
  { cat: 'Bedroom', color: '#a98bd1', items: [
    ['Single bed', 90, 190], ['Double bed', 140, 190], ['King bed', 150, 200],
    ['Super king bed', 180, 200], ['Bedside table', 40, 40], ['Wardrobe', 100, 60],
    ['Chest of drawers', 80, 45], ['Desk', 120, 60], ['Office chair', 60, 60],
  ] },
  { cat: 'Kitchen', color: '#c9a96e', items: [
    ['Base unit 60', 60, 60], ['Base unit 100', 100, 60], ['Sink unit', 100, 60],
    ['Cooker', 60, 60], ['Fridge freezer', 60, 65], ['American fridge', 90, 70],
    ['Dishwasher', 60, 60], ['Washing machine', 60, 60], ['Tumble dryer', 60, 60],
    ['Wall cabinet', 60, 32, { flat: true }],
  ] },
  { cat: 'Bathroom', color: '#6fc2c2', items: [
    ['Toilet', 40, 70], ['Basin', 55, 45], ['Bath', 170, 70], ['Shower tray', 90, 90],
  ] },
  { cat: 'Other', color: '#8fc28a', items: [
    ['Radiator', 100, 8], ['Shoe cabinet', 80, 30], ['Stairs', 90, 280, { stairs: true }], ['Storage box', 60, 40],
  ] },
];

// Typical heights (cm) and mounting height off the floor (z) by name, so 3D looks right.
const HEIGHTS = [
  [/wall cabinet/i, 70, 140], [/rug/i, 1.5, 0], [/radiator/i, 60, 15], [/wardrobe/i, 200, 0],
  [/bookcase/i, 180, 0], [/fridge|freezer/i, 175, 0], [/display cabinet/i, 140, 0],
  [/sofa|armchair|chair$|fratelli/i, 85, 0], [/pouffe|footstool/i, 40, 0],
  [/bed/i, 50, 0], [/dining table|desk|breakfast bar/i, 75, 0], [/coffee table/i, 45, 0],
  [/tv unit|sideboard|chest/i, 55, 0], [/cooker|base unit|sink|dishwasher|washing|dryer/i, 90, 0],
  [/bedside/i, 50, 0], [/toilet/i, 40, 0], [/basin/i, 85, 0], [/bath$/i, 55, 0], [/shower/i, 10, 0],
  [/shoe cabinet/i, 80, 0], [/storage box/i, 40, 0], [/dining chair|office chair/i, 90, 0],
];

export function heightFor(name, spec = {}) {
  if (spec.stairs) return { h: 250, z: 0 };
  for (const [re, h, z] of HEIGHTS) if (re.test(name || '')) return { h, z };
  return { h: spec.flat ? 2 : 80, z: 0 };
}

export const TEXTURES = [
  ['none', 'Plain colour'], ['wood', 'Wood planks'], ['tile', 'Tiles'], ['carpet', 'Carpet'],
  ['stone', 'Stone'], ['brick', 'Brick'],
];

export function flatLibrary() {
  const out = [];
  for (const group of LIBRARY) {
    for (const [name, w, d, opts] of group.items) {
      out.push({ name, w, d, cat: group.cat, color: group.color, flat: !!(opts && opts.flat), stairs: !!(opts && opts.stairs) });
    }
  }
  return out;
}
