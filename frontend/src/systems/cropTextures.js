// Texture ruộng (pixel): đất đã cuốc / đất ướt, từng giai đoạn của từng loại cây và dụng cụ cầm tay.
import { berry, pumpkinBody, rodPix, sunHead, tulipHead } from './itemArt.js';
import { Pix, hash, mix, ramp, upscale } from './pixelKit.js';

export const CROP_W = 32;
export const CROP_H = 44;
const CX = 16;
const GROUND = 39;

/** Vẽ cỡ gốc rồi phóng đôi (nơi dùng hiển thị ở tỉ lệ 0.5). */
function texture(scene, key, build) {
  if (!scene.textures.exists(key)) scene.textures.addCanvas(key, upscale(build().canvas())).setFilter(Phaser.Textures.FilterMode.NEAREST);
  return key;
}

export function soilTexture(scene, wet) {
  return texture(scene, wet ? 'soil_wet' : 'soil_tilled', () => {
    const r = ramp(wet ? '#86603f' : '#ba8a5e');
    const p = new Pix(32, 32).box(1, 1, 30, 30, { ...r, o: r.d, l: r.b });
    // Luống đất: gờ sáng, rãnh tối
    p.area(3, 4, 26, 25, (x, y) => {
      const k = (y - 4) % 8;
      const edge = x < 5 || x > 26;
      if (k === 0 && !edge) return r.l;
      if (k === 5 || (k === 6 && !edge)) return k === 5 ? r.d : mix(r.b, '#4a2c3a', 0.42);
      return hash(x, y, 7) < 0.07 ? r.l : hash(x, y, 8) < 0.08 ? r.d : null;
    });
    if (wet) for (const [x, y, w] of [[8, 6, 5], [20, 14, 4], [11, 22, 4], [22, 6, 2]]) p.area(x, y, w, 1, '#a9d4ee').set(x + 1, y + 1, '#7fa9c4');
    return p;
  });
}

/** Lá cong: gốc (x, y), dài len, hướng dir (-1 trái, 1 phải), vểnh lên rise. */
function leaf(p, x, y, len, dir, rise, r, thick = 3) {
  for (let i = 0; i < len; i++) {
    const k = i / Math.max(1, len - 1);
    const h = Math.max(1, Math.round(thick * Math.sin(Math.PI * Math.min(0.92, 0.25 + k * 0.72))));
    const ly = Math.round(y - rise * Math.sin(k * Math.PI * 0.6));
    for (let j = 0; j < h; j++) p.set(x + dir * i, ly - j, j === h - 1 ? r.l : j === 0 && h > 1 ? r.d : r.b);
  }
}
const stem = (p, x, top, r) => p.area(x, top, 2, GROUND - top, (px) => (px === x ? r.b : r.d));

/** Lá dài mảnh (cà rốt, lúa): từ (x, GROUND) vươn tới (tx, ty). */
function blade(p, x, tx, ty, r, w = 2) {
  for (let i = 0; i <= 24; i++) {
    const k = i / 24;
    p.area(Math.round(x + (tx - x) * k ** 1.7), Math.round(GROUND - 1 + (ty - GROUND + 1) * k), k > 0.8 ? 1 : w, 1, k > 0.6 ? r.l : r.b);
  }
}

function drawCropStage(p, crop, stage, n) {
  const last = n - 1;
  const t = stage / last;
  const g = ramp(crop.leaf);
  const c = ramp(crop.produce);
  if (stage === 0) {
    // Ụ đất có mấy hạt
    p.ball(CX, GROUND - 2, 8, 3.6, ramp('#a87850'), false);
    for (const [x, y] of [[12, 36], [16, 35], [19, 37]]) p.area(x, y, 2, 1, '#fff0c4').set(x, y + 1, '#d8b070');
    return p.outline('#6a4630');
  }
  if (crop.shape === 'grain') {
    const ripe = stage === last;
    const top = ripe ? 14 : GROUND - 6 - t * 20;
    const r = ripe ? ramp(mix(crop.leaf, crop.produce, 0.5)) : g;
    for (const [x, tx] of [[10, 5], [13, 11], [16, 16], [19, 22], [21, 27]]) {
      const ty = top + Math.abs(tx - 16) * 0.35;
      blade(p, x, tx, ty, r, 2);
      if (!ripe) continue;
      for (let i = 0; i < 5; i++) p.area(tx - 1 + (i & 1), Math.round(ty) - 2 + i * 2, 3, 2, i & 1 ? c.b : c.l).set(tx + 1 + (i & 1), Math.round(ty) - 1 + i * 2, c.d);
    }
  } else if (crop.shape === 'root') {
    const top = GROUND - 7 - t * 15;
    for (const [tx, dy] of [[7, 6], [25, 6], [11, 2], [21, 2], [16, 0]]) {
      blade(p, CX - 1, tx, top + dy, tx < 10 || tx > 22 ? { ...g, l: g.b, b: g.d } : g, 2);
      // Lá cà rốt tua nhỏ hai bên
      if (stage > 1) for (const k of [0.45, 0.65, 0.85]) p.area(Math.round(CX - 1 + (tx - CX + 1) * k ** 1.7) - 1, Math.round(GROUND - 1 + (top + dy - GROUND + 1) * k), 4, 1, k > 0.6 ? g.l : g.b);
    }
    if (stage === last) p.area(11, GROUND - 5, 11, 5, (x, y) => (Math.abs(x - 16) > 5 - (y === GROUND - 5 ? 1.5 : 0) ? null : x < 14 ? c.l : x > 18 ? c.d : c.b)).area(14, GROUND - 3, 4, 1, c.d);
  } else if (crop.shape === 'pumpkin') {
    if (stage > 1) for (let x = 4; x < 28; x++) p.area(x, Math.round(GROUND - 3 - Math.sin(x * 0.55) * 1.6), 1, 2, g.d);
    leaf(p, CX - 2, GROUND - 2, 5 + t * 8, -1, 5 + t * 5, g, 3 + t * 3);
    leaf(p, CX + 2, GROUND - 2, 5 + t * 8, 1, 5 + t * 5, g, 3 + t * 3);
    if (stage === last) {
      pumpkinBody(p, CX, GROUND - 9, 11, 8, crop).area(15, GROUND - 21, 3, 5, g.d).area(15, GROUND - 21, 1, 5, g.b);
      leaf(p, CX + 2, GROUND - 17, 7, 1, 3, g, 4);
    } else if (stage === last - 1) {
      p.stamp(CX - 3, GROUND - 14, ['.y.y.y.', 'yyyoyyy', '.yoooy.', '.yyoyy.', '..yyy..', '...g...', '...g...', '...g...'], { y: '#ffd23f', o: '#f09a2a', g: g.d });
    }
  } else if (crop.shape === 'flower') {
    const ripe = stage === last;
    const top = Math.round(ripe ? GROUND - 24 : GROUND - 6 - t * 18);
    stem(p, CX - 1, top, g);
    const tulip = crop.id !== 'sunflower';
    leaf(p, CX - 2, GROUND - 3, 5 + t * 5, -1, tulip ? 9 : 4, g, 3);
    leaf(p, CX + 1, GROUND - 3, 5 + t * 5, 1, tulip ? 9 : 4, g, 3);
    if (stage >= 2 && !tulip) {
      leaf(p, CX - 2, top + 9, 7, -1, 3, g, 3);
      leaf(p, CX + 1, top + 11, 7, 1, 3, g, 3);
    }
    if (ripe) (tulip ? tulipHead(p, CX, top + 1, crop) : sunHead(p, CX, top + 1, 9, crop));
    else if (stage === last - 1) p.stamp(CX - 2, top - 5, ['..b..', '.lbd.', 'lbbbd', 'gbbdg', '.ggg.'], { ...c, g: g.b });
  } else if (stage < last) {
    const top = Math.round(GROUND - 5 - t * 16);
    stem(p, CX - 1, top, g);
    for (let i = 0; i <= stage; i++) {
      const y = GROUND - 4 - i * 5;
      if (y < top) break;
      leaf(p, CX - 2, y, 5 + t * 5 - i, -1, 3, g, 3 + t);
      leaf(p, CX + 1, y, 5 + t * 5 - i, 1, 3, g, 3 + t);
    }
    if (stage === last - 1) for (const [x, y] of [[CX - 8, 25], [CX + 5, 22], [CX - 2, 18]]) p.stamp(x, y, ['.w.', 'wyw', '.w.'], { w: '#ffffff', y: '#ffd23f' });
  } else {
    // Bụi cây sai quả
    for (const [x, y, rx] of [[CX - 6, GROUND - 8, 8], [CX + 6, GROUND - 8, 8], [CX, GROUND - 16, 9]]) p.ball(x, y, rx, 7.5, { ...g, h: g.l, l: g.b });
    for (let i = 0; i < 46; i++) {
      const x = Math.floor(hash(i, 1) * 24) + 4;
      const y = Math.floor(hash(i, 2) * 24) + 15;
      if (p.get(x, y) && p.get(x - 1, y - 1) && p.get(x + 2, y + 1)) p.area(x, y, 2, 1, hash(i, 3) < 0.5 ? g.l : g.d);
    }
    for (const [x, y] of [[9, 31], [22, 28], [15, 20], [16, 33], [24, 34]]) {
      berry(p, x, y, crop);
      p.area(x - 1, y - 3, 2, 1, g.o);
    }
  }
  return p.outline(mix(crop.leaf, '#2b2a3c', 0.62));
}

/** Key texture cho cây ở giai đoạn; tạo nếu chưa có. */
export function cropTexture(scene, crop, stage) {
  return texture(scene, `crop_${crop.id}_${stage}`, () => drawCropStage(new Pix(CROP_W, CROP_H), crop, stage, crop.stages.length));
}

export function witheredTexture(scene) {
  return texture(scene, 'crop_withered', () => {
    const p = new Pix(CROP_W, CROP_H);
    const r = ramp('#b08a5a');
    for (let y = GROUND - 1; y > 24; y--) p.area(Math.round(15 + Math.max(0, 31 - y) ** 1.4 * 0.35), y, 2, 1, r.d);
    leaf(p, 14, GROUND - 3, 8, -1, -1, r, 3);
    leaf(p, 17, GROUND - 7, 7, 1, -3, ramp('#9c7a52'), 3);
    return p.ball(21, 26, 3, 2.6, ramp('#8a6444'), false).outline('#5a3f34');
  });
}

/** Ảnh cầm tay (cuốc, bình tưới, cần câu) và hạt thời tiết. */
export function toolTextures(scene) {
  texture(scene, 'tool_hoe', () => {
    const p = new Pix(24, 24);
    for (let i = 0; i < 16; i++) p.area(3 + i, 20 - i, 2, 1, '#d8a468').set(3 + i, 21 - i, '#9a6a40');
    return p.stamp(14, 2, ['..llll..', '.lllbbb.', '...dbbbb', '....dbbb', '.....dbb', '......d.'], { l: '#f2f2fa', b: '#c4c8dc', d: '#8f93b0' }).outline('#4b3350');
  });
  texture(scene, 'tool_can', () => {
    const r = ramp('#7fc0ee');
    const p = new Pix(24, 24).box(3, 10, 13, 11, r);
    p.area(5, 5, 9, 5, (x, y) => (y === 5 || x === 5 || x === 13 ? r.d : null)).area(5, 15, 9, 2, '#ff9fbf');
    for (let i = 0; i < 6; i++) p.area(15 + i, 15 - i, 2, 2, i & 1 ? r.b : r.l);
    return p.area(19, 7, 4, 2, r.l).area(22, 8, 1, 3, r.d).outline('#3f4f78');
  });
  texture(scene, 'tool_rod', () => rodPix(1, { line: false, size: 28 }));
  texture(scene, 'bobber', () => new Pix(12, 14).ball(6, 8, 4.4, 4.4, ramp('#ffffff'), false).area(1, 3, 10, 5, (x, y) => (((x + 0.5 - 6) / 4.4) ** 2 + ((y + 0.5 - 8) / 4.4) ** 2 <= 1 ? (x < 5 ? '#ff9ab0' : '#f2536f') : null)).area(5, 1, 2, 3, '#5b4a68').outline('#7a3048'));
  texture(scene, 'raindrop', () => {
    const p = new Pix(2, 10);
    for (let y = 0; y < 10; y++) for (const x of [0, 1]) p.set(x, y, '#d2ebff', 217);
    return p;
  });
  texture(scene, 'snowflake', () => new Pix(4, 4).area(1, 0, 2, 4, '#ffffff').area(0, 1, 4, 2, '#ffffff'));
  texture(scene, 'windstreak', () => {
    const p = new Pix(40, 2);
    for (let x = 0; x < 40; x++) for (const y of [0, 1]) p.set(x, y, '#ebf6ff', Math.round(230 * (1 - Math.abs(x - 19.5) / 20)));
    return p;
  });
  texture(scene, 'spark', () => new Pix(8, 8).area(2, 1, 4, 6, '#ffffff').area(1, 2, 6, 4, '#ffffff'));
}
