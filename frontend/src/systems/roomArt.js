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
    if (style.pattern === 'tiles') {
      const row = y >> 3;
      const jx = (x + (row & 1) * 8) & 15;
      return (y & 7) === 7 || jx === 15 ? a : (y & 7) === 0 || jx === 0 ? mix(base, '#ffffff', 0.6) : base;
    }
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

const T = 32;
export const MARGIN = 12; // khung gỗ bao ngoài nhà
const WOOD = ramp('#d3a27c');
const RAIL = ramp('#f7ead8');

/**
 * Mặt bằng cả tầng: sàn + tường từng phòng, vách giữa các phòng, khung gỗ bao ngoài. Gốc lưới ở (MARGIN, MARGIN).
 * @param {object} plan floorPlan() của tầng
 * @param {(room) => {floor: object, wall: object}} styles kiểu sàn và tường của phòng
 */
export function housePlanCanvas(plan, styles) {
  const [W, H] = plan.grid.map((n) => n * T);
  const canvas = document.createElement('canvas');
  canvas.width = W + MARGIN * 2;
  canvas.height = H + MARGIN * 2;
  const ctx = canvas.getContext('2d');
  ctx.translate(MARGIN, MARGIN);
  const fill = (color, x, y, w, h) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  const xy = (k) => k.split(',').map((n) => n * T);

  // Khung gỗ: phình phần trong nhà ra ngoài từng nấc rồi vẽ phòng đè lên
  const indoor = [...plan.floor].filter(([, r]) => r.type !== 'balcony').concat([...plan.wall], [...plan.passage]).map(([k]) => xy(k));
  for (const [pad, color] of [[12, WOOD.o], [11, WOOD.l], [8, WOOD.b], [4, WOOD.d], [1, WOOD.o]]) {
    for (const [x, y] of indoor) fill(color, x - pad, y - pad, T + pad * 2, T + pad * 2);
  }
  for (const r of plan.rooms) {
    const [x, y, w, h] = r.rect;
    const s = styles(r);
    ctx.drawImage(floorPix(s.floor, w * T, h * T).canvas(), x * T, y * T);
    const band = wallpaperPix(s.wall, w * T, plan.wallRows * T).canvas();
    for (let i = 0; i < w; i++) {
      if (plan.ownerAt(x + i, y - 1) !== r) continue; // thông với phòng trên, không có tường
      ctx.drawImage(band, i * T, 0, T, band.height, (x + i) * T, y * T - band.height, T, band.height);
    }
  }
  // Mặt trên của tường ngăn phòng trên với phòng dưới
  for (const k of [...plan.wall.keys(), ...plan.passage.keys()]) {
    const [x, y] = xy(k);
    if (!plan.floor.has(`${x / T},${y / T - 1}`)) continue;
    fill(WOOD.o, x, y - 1, T, 7);
    fill(WOOD.l, x, y, T, 2);
    fill(WOOD.b, x, y + 2, T, 3);
  }
  // Lối đi qua tường: ngưỡng gỗ và hai khung cửa
  for (const d of plan.doors.filter((x) => x.dir === 'h')) {
    const [x, y, h] = [d.x * T, (d.y - plan.wallRows) * T, plan.wallRows * T];
    fill(WOOD.o, x, y, T, h);
    fill(mix(WOOD.b, '#fff4e2', 0.35), x + 4, y, T - 8, h);
    for (let i = 7; i < h; i += 8) fill(WOOD.d, x + 4, y + i, T - 8, 1);
    for (const side of [x + 1, x + T - 4]) fill(WOOD.l, side, y, 3, h);
  }
  // Vách đứng giữa hai phòng cạnh nhau, chừa cửa
  const gaps = new Set(plan.doors.filter((d) => d.dir === 'v').map((d) => `${d.x},${d.y}`));
  for (let y = 0; y < plan.grid[1]; y++) {
    for (let x = 1; x < plan.grid[0]; x++) {
      const a = plan.ownerAt(x - 1, y);
      const b = plan.ownerAt(x, y);
      if (!a || !b || a === b || plan.joined(a, b) || gaps.has(`${x},${y}`)) continue;
      fill(WOOD.o, x * T - 3, y * T, 7, T);
      fill(WOOD.b, x * T - 2, y * T, 5, T);
      fill(WOOD.l, x * T - 2, y * T, 2, T);
      if (gaps.has(`${x},${y + 1}`)) fill(WOOD.o, x * T - 3, y * T + T - 1, 7, 1);
      if (gaps.has(`${x},${y - 1}`)) fill(WOOD.o, x * T - 3, y * T, 7, 1);
    }
  }
  // Lan can hai bên ban công (cạnh trước là sprite riêng để che chân người)
  for (const r of plan.rooms.filter((x) => x.type === 'balcony')) {
    const [x, y, w, h] = r.rect.map((n) => n * T);
    for (const side of [x - 5, x + w]) {
      fill(RAIL.o, side, y, 5, h + 2);
      fill(RAIL.b, side + 1, y, 3, h + 1);
      for (let i = 12; i < h; i += 16) fill(RAIL.d, side + 1, y + i, 3, 2);
    }
  }
  return canvas;
}

/** Lan can phía trước ban công, rộng w px. */
export function railPix(w) {
  return new Pix(w, 20).area(0, 0, w, 20, (x, y) => {
    if (y < 5) return y === 0 || y === 4 ? RAIL.o : y === 1 ? RAIL.h : RAIL.b;
    if (y > 16) return y === 19 ? RAIL.o : RAIL.d;
    const bar = x % 8;
    return x < 4 || x >= w - 4 ? (x === 0 || x === w - 1 || x === 3 || x === w - 4 ? RAIL.o : RAIL.b) : bar === 3 || bar === 4 ? RAIL.b : bar === 5 ? RAIL.o : null;
  });
}

/** Cánh cửa phòng: kind h (trong tường ngang) hoặc v (vách đứng); mở thì chỉ còn mép cánh. */
export function doorPix(kind, open) {
  const leaf = ramp('#c98f63');
  if (kind === 'v') {
    const [w, h] = open ? [20, 5] : [7, 32];
    return new Pix(w, h).area(0, 0, w, h, (x, y) => (x === 0 || y === 0 || x === w - 1 || y === h - 1 ? leaf.o : y === 1 || x === 1 ? leaf.l : leaf.b));
  }
  const w = open ? 6 : 24;
  return new Pix(w, 50).area(0, 0, w, 50, (x, y) => {
    if (x === 0 || x === w - 1 || y === 0 || y === 49) return leaf.o;
    if (open) return x < 3 ? leaf.l : leaf.d;
    if (Math.abs(x - 19) < 2 && Math.abs(y - 28) < 2) return '#ffd76a';
    const panel = x > 4 && x < 16 && ((y > 5 && y < 22) || (y > 30 && y < 45));
    return panel ? (x === 5 || y === 6 || y === 31 ? leaf.d : mix(leaf.b, leaf.l, 0.5)) : x === 1 || y === 1 ? leaf.l : leaf.b;
  });
}

/** Thanh ngang trên cửa: che đầu người đi qua, mờ đi khi có người ở dưới. */
export function lintelPix() {
  return new Pix(T, 14).area(0, 0, T, 14, (_x, y) => (y === 0 || y === 13 ? WOOD.o : y < 4 ? WOOD.l : y > 10 ? WOOD.d : WOOD.b));
}
