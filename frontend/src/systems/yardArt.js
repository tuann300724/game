// Sân nhà người chơi: lối đá, hàng rào vườn, hộp thư (pixel).
import { Pix, hash, ramp } from './pixelKit.js';

const STONE = ramp('#e4d3c4');
const WOOD = ramp('#b98058');

export function pathPix(h) {
  const p = new Pix(20, h);
  for (let y = 1, i = 0; y < h - 7; y += 8, i++) p.ball(10 + (i % 2 ? 2 : -2), y + 3.5, 7.5, 3.6, STONE);
  return p;
}

/** Rào ba cạnh quanh sân rộng w, cao h; cạnh dưới chừa 28px ở giữa. */
export function yardFencePix(w, h, fence) {
  const r = ramp(fence.color);
  const p = new Pix(w, h);
  const rail = (x, y, len) => p.area(x, y, len, 3, (_x, iy) => (iy === y ? r.l : iy === y + 1 ? r.b : r.o));
  const picket = (x, y) => {
    p.area(x, y - 14, 5, 14, (ix, iy) => {
      const l = ix - x;
      const t = iy - (y - 14);
      if (t === 0 && l !== 2) return null;
      if (t === 1 && (l === 0 || l === 4)) return null;
      return l === 0 || l === 4 || t === 0 || t === 13 || (t === 1 && l !== 2) ? r.o : l === 1 ? r.l : r.b;
    });
  };
  for (const x of [0, w - 5]) {
    p.area(x + 1, 8, 3, h - 12, (ix) => (ix === x + 1 ? r.l : ix === x + 2 ? r.b : r.o));
    for (let y = 18; y < h - 8; y += 12) picket(x, y);
  }
  const half = w / 2 - 14;
  for (const x0 of [0, w / 2 + 14]) {
    rail(x0, h - 11, half);
    rail(x0, h - 6, half);
    const n = Math.floor((half - 5) / 8);
    for (let i = 0; i <= n; i++) picket(Math.round(x0 + (i * (half - 5)) / n), h - 1);
    if (fence.id !== 'rao_hoa') continue;
    for (let x = x0 + 2; x < x0 + half - 4; x += 5) {
      const y = h - 13 + Math.floor(hash(x, 1) * 6);
      p.area(x - 1, y + 1, 5, 2, '#6fb46f');
      p.stamp(x, y - 1, ['.p.', 'pyp', '.p.'], { p: hash(x, 2) > 0.5 ? '#ff8fb8' : '#ffffff', y: '#ffd166' });
    }
  }
  return p;
}

export function mailboxPix(style) {
  const r = ramp(style.color);
  const p = new Pix(22, 26);
  p.box(9, 12, 4, 12, WOOD);
  if (style.id === 'bird') {
    p.box(4, 7, 14, 10, r);
    for (let i = 0; i < 7; i++) p.area(10 - i, 1 + i, 2 + i * 2, 1, (x) => (x === 10 - i || x === 11 + i || i === 6 ? r.o : x < 11 ? r.l : r.b));
    p.area(10, 10, 3, 3, r.o);
  } else {
    p.box(3, 4, 16, 11, r);
    p.area(6, 8, 7, 1, r.o);
  }
  p.area(19, 2, 1, 7, '#8c3048').area(17, 2, 2, 3, '#ff6b78');
  return p.shadow(11, 23, 7, 2);
}
