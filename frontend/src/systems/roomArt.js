// Sàn nhà, giấy dán tường và khung phòng vẽ pixel.
import { Pix, hash, mix, ramp } from './pixelKit.js';

export function floorPix(style, w, h) {
  const base = style.color;
  const a = style.accent;
  const soft = mix(base, a, 0.35);
  const light = mix(base, '#fffbe6', 0.4);
  return new Pix(w, h).area(0, 0, w, h, (x, y) => {
    const tx = x >> 5;
    const ty = y >> 5;
    const ix = x & 31;
    const iy = y & 31;
    if (y < 5) return mix(a, '#7a5a80', 0.15); // bóng chân tường
    if (style.pattern === 'wood') {
      const row = y >> 3;
      const px = x + Math.floor(hash(row, 1) * 48);
      const plank = hash(Math.floor(px / 48), row, 2);
      if ((y & 7) === 7 || px % 48 === 0) return mix(a, '#6a3f50', 0.12);
      if ((y & 7) === 0) return light;
      if (hash(px >> 3, y, 3) > 0.9) return soft;
      return plank > 0.7 ? mix(base, a, 0.22) : plank < 0.25 ? mix(base, '#fffbe6', 0.18) : base;
    }
    if (style.pattern === 'checker') {
      const c = (tx + ty) & 1 ? a : base;
      if (ix === 0 || iy === 0) return mix(c, '#fffbe6', 0.45);
      return ix === 31 || iy === 31 ? mix(c, '#6a3f86', 0.14) : ix + iy > 12 && ix + iy < 16 && ix < 11 ? mix(c, '#ffffff', 0.4) : c;
    }
    if (style.pattern === 'tile') {
      const jx = x & 15;
      const jy = y & 15;
      if (jx === 15 || jy === 15) return a;
      return jx === 0 || jy === 0 ? light : hash(x >> 4, y >> 4, 4) > 0.75 ? soft : base;
    }
    // Thảm: sợi dệt và họa tiết nhỏ
    if (Math.abs(ix - 16) + Math.abs(iy - 16) < 3 && (tx + ty) % 2 === 0) return a;
    return hash(x, y, 5) > 0.93 ? soft : (x + y) % 4 === 0 && hash(x, y, 6) > 0.6 ? light : base;
  });
}

const FLOWER = ['.p.p.', 'ppypp', '.ypy.', 'ppypp', '.p.p.'];

export function wallpaperPix(style, w, h) {
  const base = style.color;
  const a = style.accent;
  const trim = ramp(mix(base, '#fff4e2', 0.55));
  const p = new Pix(w, h).area(0, 0, w, h, (x, y) => {
    if (style.pattern === 'stripes') return x % 16 < 7 ? (x % 16 === 0 ? mix(a, '#ffffff', 0.35) : a) : base;
    if (style.pattern === 'planks') return x % 16 === 0 ? a : x % 16 === 1 ? mix(base, '#fffbe6', 0.5) : hash(x, y >> 4, 7) > 0.92 ? mix(base, a, 0.4) : base;
    if (style.pattern === 'dots') return (Math.abs((x % 16) - 8) + Math.abs((y % 16) - 8) < 3 && ((x >> 4) + (y >> 4)) % 2 === 0) ? a : base;
    return base;
  });
  for (let y = 4; y < h - 22; y += 18) {
    for (let x = (y / 2) % 18; x < w - 5; x += 24) {
      if (style.pattern === 'flowers') p.stamp(Math.floor(x), y, FLOWER, { p: a, y: '#fff6c8' });
      else if (style.pattern === 'stars') p.stamp(Math.floor(x + hash(x | 0, y) * 8), y, ['..s..', '.sss.', 'sssss', '.sss.', '..s..'], { s: hash(x | 0, y, 2) > 0.5 ? a : mix(a, base, 0.45) });
    }
  }
  // Bóng trần, len chân tường
  p.area(0, 0, w, 3, (_x, y) => mix(base, '#6a3f86', 0.22 - y * 0.06));
  return p.area(0, h - 14, w, 14, (x, y) => {
    const t = y - (h - 14);
    if (t === 0 || t === 13) return trim.o;
    return t < 3 ? trim.h : t === 4 ? trim.d : x % 32 === 0 ? trim.d : trim.b;
  });
}

/** Khung gỗ quanh phòng (dày 12px), chừa cửa rộng doorW ở cạnh dưới. */
export function framePix(roomW, roomH, doorX, doorW) {
  const wood = ramp('#d3a27c');
  const W = roomW + 24;
  const H = roomH + 24;
  return new Pix(W, H).area(0, 0, W, H, (x, y) => {
    const out = Math.min(x, y, W - 1 - x, H - 1 - y);
    if (out >= 12) return null;
    const dx = x - 12 - doorX;
    if (y >= H - 12 && dx >= 0 && dx < doorW) return null;
    if (out === 0 || out === 11 || (y >= H - 12 && (dx === -1 || dx === doorW))) return wood.o;
    if (out < 3) return wood.l;
    return out > 8 ? wood.d : hash(x >> 3, y >> 3, 8) > 0.8 ? wood.d : wood.b;
  });
}
