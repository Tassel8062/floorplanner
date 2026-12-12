// Procedural surface textures (one tile = 1 m). Used for floors and walls in the 3D view.
import * as THREE from 'three';

const cache = new Map();

function rng(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }

function paint(kind, ctx, S) {
  const r = rng(7);
  if (kind === 'wood') {
    const rows = 5, h = S / rows;
    for (let i = 0; i < rows; i++) {
      const shade = 200 + Math.floor(r() * 40);
      ctx.fillStyle = `rgb(${shade},${shade - 25},${shade - 60})`;
      ctx.fillRect(0, i * h, S, h);
      ctx.strokeStyle = 'rgba(80,50,20,.35)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, i * h); ctx.lineTo(S, i * h); ctx.stroke();
      const cut = Math.floor(r() * S);
      ctx.beginPath(); ctx.moveTo(cut, i * h); ctx.lineTo(cut, (i + 1) * h); ctx.stroke();
      for (let k = 0; k < 6; k++) { ctx.strokeStyle = 'rgba(90,60,30,.12)'; ctx.beginPath(); const y = i * h + r() * h; ctx.moveTo(0, y); ctx.lineTo(S, y + (r() - 0.5) * 4); ctx.stroke(); }
    }
  } else if (kind === 'tile') {
    ctx.fillStyle = '#e9e9e6'; ctx.fillRect(0, 0, S, S);
    const n = 3, t = S / n;
    ctx.strokeStyle = 'rgba(90,90,90,.55)'; ctx.lineWidth = 3;
    for (let i = 0; i <= n; i++) { ctx.beginPath(); ctx.moveTo(i * t, 0); ctx.lineTo(i * t, S); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, i * t); ctx.lineTo(S, i * t); ctx.stroke(); }
  } else if (kind === 'carpet') {
    ctx.fillStyle = '#cfcfcf'; ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 5000; i++) { const g = 150 + Math.floor(r() * 90); ctx.fillStyle = `rgba(${g},${g},${g},.5)`; ctx.fillRect(r() * S, r() * S, 2, 2); }
  } else if (kind === 'stone') {
    ctx.fillStyle = '#c9c6bf'; ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = 'rgba(70,70,70,.45)'; ctx.lineWidth = 2;
    for (let i = 0; i < 9; i++) {
      const x = r() * S, y = r() * S, w = 50 + r() * 70, h = 40 + r() * 60;
      ctx.fillStyle = `rgba(${170 + r() * 50},${165 + r() * 50},${155 + r() * 50},.8)`;
      ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h);
    }
  } else if (kind === 'brick') {
    ctx.fillStyle = '#c9c0b4'; ctx.fillRect(0, 0, S, S);
    const rows = 12, h = S / rows, w = S / 4;
    for (let j = 0; j < rows; j++) {
      for (let i = -1; i < 5; i++) {
        const x = i * w + (j % 2 ? w / 2 : 0);
        ctx.fillStyle = `rgb(${150 + Math.floor(r() * 40)},${70 + Math.floor(r() * 25)},${50 + Math.floor(r() * 20)})`;
        ctx.fillRect(x + 2, j * h + 2, w - 4, h - 4);
      }
    }
  }
}

export function getTexture(kind) {
  if (!kind || kind === 'none') return null;
  if (cache.has(kind)) return cache.get(kind);
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  paint(kind, c.getContext('2d'), S);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  cache.set(kind, t);
  return t;
}
