// Đồ vật riêng trong các cửa hàng ở Sảnh chính (pixel): quầy, kệ hàng, bể cá, lò rèn, mèo.
import { SIGNS, SIGN_COLORS } from './houseArt.js';
import { Pix, hash, pixTexture, ramp } from './pixelKit.js';

const WOOD = ramp('#c98f62');
const CREAM = ramp('#fff2dc');
const STONE = ramp('#b9acc6');

/** Vài bản phối màu để hàng trên kệ không giống hệt nhau. */
const TINTS = [
  SIGN_COLORS,
  { ...SIGN_COLORS, p: '#cfb4ff', r: '#ffb15e', u: '#7fd0a8', y: '#ffe9a0', b: '#c08a62' },
  { ...SIGN_COLORS, p: '#ffe08a', r: '#8f7fe0', u: '#f58fb0', g: '#5aa9a0', o: '#c98a5a' },
];

/** Hình biểu tượng của tiệm (9×9), dùng trang trí tường và quầy. */
export const glyphTexture = (scene, name) => pixTexture(scene, `glyph_${name}`, () => new Pix(9, 9).stamp(0, 0, SIGNS[name], SIGN_COLORS));

export function counterTexture(scene, name, color) {
  return pixTexture(scene, `counter_${name}`, () => {
    const p = new Pix(136, 46);
    const r = ramp(color);
    p.box(4, 20, 128, 25, r);
    for (let x = 10; x < 124; x += 20) p.box(x, 25, 17, 16, { ...r, b: r.l, l: r.h });
    p.box(0, 12, 136, 10, WOOD);
    // Máy tính tiền + món mẫu
    p.box(104, 1, 20, 14, CREAM);
    p.area(108, 4, 12, 4, '#8fe0c8').area(108, 10, 3, 2, '#f58fb0').area(113, 10, 3, 2, '#ffd76a').area(118, 10, 3, 2, '#8fbfe8');
    for (const x of [12, 26]) p.stamp(x, 14 - SIGNS[name].length, SIGNS[name], SIGN_COLORS);
    return p;
  });
}

/** Kệ hàng hai tầng; stocked = false để trống (cảnh tự đặt hàng lên). */
export function shelfTexture(scene, name, stocked = true) {
  return pixTexture(scene, `shelf_${stocked ? name : 'empty'}`, () => {
    const p = new Pix(84, 66);
    p.box(0, 0, 84, 66, WOOD);
    p.area(3, 3, 78, 56, (x, y) => (y < 6 ? '#8a5f4c' : x % 13 === 0 ? '#a87758' : '#b68462'));
    for (const y of [29, 57]) {
      p.area(2, y, 80, 5, (_x, iy) => [WOOD.o, WOOD.h, WOOD.l, WOOD.b, WOOD.o][iy - y]);
      if (stocked) for (let i = 0; i < 5; i++) p.stamp(8 + i * 15, y - SIGNS[name].length + 1, SIGNS[name], TINTS[(i + (y > 30 ? 1 : 0)) % 3]);
    }
    return p;
  });
}

export const tankTexture = (scene) =>
  pixTexture(scene, 'fish_tank', () => {
    const p = new Pix(64, 50);
    p.box(2, 36, 60, 14, WOOD).box(0, 4, 64, 34, ramp('#8fd4ee'));
    p.area(3, 9, 58, 26, (x, y) => {
      if (y === 9) return '#e8fbff';
      if (y > 31) return hash(x, y) > 0.5 ? '#f3d9a4' : '#e6c488';
      return hash(x >> 2, y, 4) > 0.96 ? '#e0fbff' : '#7cc9ea';
    });
    for (const [x, y, c] of [[8, 14, '#ff9d73'], [42, 20, '#f58fb0']]) p.stamp(x, y, ['c..cccc.', 'cccccckc', 'c..cccc.'], { c, k: '#4a3566' });
    return p.area(29, 20, 2, 12, '#5fae74').area(33, 24, 2, 8, '#7cc878');
  });

export const forgeTexture = (scene) =>
  pixTexture(scene, 'forge', () => {
    const p = new Pix(64, 72);
    p.box(20, 0, 24, 26, STONE).box(0, 22, 64, 50, STONE);
    p.area(3, 25, 58, 44, (x, y) => (y % 8 === 0 || (x + ((y >> 3) & 1) * 6) % 12 === 0 ? STONE.d : null));
    return p.area(14, 38, 36, 30, (x, y) => {
      const u = Math.abs(x + 0.5 - 32) / 18;
      if (y < 38 + u * u * 12) return null;
      const flame = 66 - (1 - u) * 22 - hash(x >> 1, 0, 3) * 6;
      if (y > flame + 9) return '#fff0a0';
      if (y > flame + 4) return '#ffb347';
      return y > flame ? '#ee6a4c' : '#4a3048';
    });
  });

export const catTexture = (scene, color) =>
  pixTexture(scene, `cat_${color}`, () => {
    const r = ramp(color);
    return new Pix(20, 16)
      .stamp(3, 2, [
        'b.....b......',
        'bb...bb.....b',
        'bbbbbbb.....b',
        'bkbbbkb.....b',
        'bbbpbbb....bb',
        '.bbbbbbbbbbb.',
        '..lbbbbbbbbd.',
        '..lbbbbbbbbd.',
        '..bb.bb.bbbd.',
        '..bb.bb.bb.b.',
      ], { b: r.b, l: r.l, d: r.d, p: '#ff9fb8', k: '#3b2f40' })
      .outline(r.o)
      .shadow(10, 13, 8, 2);
  });
