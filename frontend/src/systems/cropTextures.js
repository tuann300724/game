// Texture ruộng (pixel): đất đã cuốc / đất ướt, từng giai đoạn của từng loại cây và dụng cụ cầm tay.
import { berry, candyPuff, cornCob, grapes, pumpkinBody, rodPix, sunHead, tulipHead } from './itemArt.js';
import { mutatePix } from './gardenArt.js';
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
    const r = ramp(wet ? '#7a5140' : '#a56c48');
    const pit = mix(r.d, '#3f2436', wet ? 0.5 : 0.42);
    const p = new Pix(32, 32);
    // Nền vừa cuốc, bo góc; ba hàng gò tròn so le nổi lên trên
    p.area(1, 2, 30, 28, (x, y) => ((x < 3 || x > 28) && (y < 4 || y > 27) ? null : hash(x, y, 7) < 0.08 ? r.d : pit));
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 4; i++) {
        const cx = 5.5 + i * 7 + (row & 1 ? 0.5 : -0.5) + (hash(i, row, 9) - 0.5);
        p.ball(cx, 7.5 + row * 8.6, 4, 3.9, { ...r, h: r.l }, false);
      }
    }
    for (const [x, y] of [[9, 11], [22, 6], [17, 19], [26, 21], [6, 25]]) p.set(x, y, r.d).set(x + 1, y, r.l); // cục đất vụn
    if (wet) for (const [x, y] of [[4, 5], [18, 5], [11, 14], [25, 14], [4, 22], [18, 22]]) p.area(x, y, 2, 1, '#b9e0f2').set(x, y + 1, '#8fb9d2');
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
  } else if (crop.shape === 'corn') {
    const top = Math.round(GROUND - 8 - t * 26);
    p.area(CX - 1, top, 3, GROUND - top, (x) => [g.l, g.b, g.d][x - CX + 1]);
    for (let i = 0; i <= stage + 1; i++) leaf(p, CX + (i & 1 ? 1 : -2), GROUND - 4 - i * 6, 7 + t * 5 - i, i & 1 ? 1 : -1, 5, g, 3);
    if (stage >= last - 1) for (const [x, y] of [[CX, top - 4], [CX - 3, top - 2], [CX + 3, top - 2]]) p.area(x, y, 1, 5, '#ffe9a0');
    if (stage === last) {
      cornCob(p, CX + 6, GROUND - 15, crop, 0.62);
      cornCob(p, CX - 6, GROUND - 20, crop, 0.55);
    }
  } else if (crop.shape === 'grape') {
    // Giàn nho: hai cọc, dây leo và chùm quả
    const top = Math.round(GROUND - 8 - t * 20);
    for (const x of [5, 25]) p.area(x, GROUND - 27, 2, 26, (px) => (px === x ? '#d8a870' : '#a9764a'));
    p.area(4, GROUND - 27, 25, 2, '#c08d5c');
    stem(p, CX - 1, top, g);
    for (let i = 0; i <= stage; i++) {
      leaf(p, CX - 2, GROUND - 6 - i * 7, 6 + t * 4, -1, 3, g, 4);
      leaf(p, CX + 1, GROUND - 8 - i * 7, 6 + t * 4, 1, 3, g, 4);
    }
    if (stage >= last - 1) for (let x = 5; x < 27; x += 4) p.ball(x, GROUND - 26 + (x % 3), 3, 2.6, { ...g, h: g.l }, false);
    if (stage === last) for (const [x, y] of [[9, GROUND - 19], [22, GROUND - 20], [16, GROUND - 14]]) grapes(p, x, y, crop, 3);
  } else if (crop.shape === 'candy') {
    const top = Math.round(GROUND - 5 - t * 17);
    p.area(CX - 1, top, 3, GROUND - top, (x, y) => ((x + y) % 5 < 2 ? '#ff86a8' : '#fff4f8'));
    if (stage === 1) candyPuff(p, CX + 0.5, top - 1, 0.6, crop);
    else candyPuff(p, CX + 0.5, top - 5, stage === last ? 1.75 : 1.15, crop);
    if (stage === last) for (const [x, y, c] of [[9, 12, '#ffe36b'], [21, 10, '#8fd3f5'], [15, 18, '#b9f0c0'], [23, 17, '#ffe36b']]) p.area(x, y, 2, 2, c);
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

/** Nhân đôi độ nét (Scale2x): trái khổng lồ phóng to lên mà cạnh vẫn mượt, không thành ô vuông thô. */
function smooth2x(p) {
  const out = new Pix(p.w * 2, p.h * 2);
  const at = (x, y) => p.get(x, y);
  for (let y = 0; y < p.h; y++) {
    for (let x = 0; x < p.w; x++) {
      const [e, b, d, f, h] = [at(x, y), at(x, y - 1), at(x - 1, y), at(x + 1, y), at(x, y + 1)];
      const edge = b !== h && d !== f;
      const i = y * 2 * out.w + x * 2;
      out.data[i] = edge && d === b ? d : e;
      out.data[i + 1] = edge && b === f ? f : e;
      out.data[i + out.w] = edge && d === h ? d : e;
      out.data[i + out.w + 1] = edge && h === f ? f : e;
    }
  }
  return out;
}

/** Key texture cho cây ở giai đoạn; tạo nếu chưa có. color: gold | rainbow; weather: đột biến thời tiết {id, tint}. */
export function cropTexture(scene, crop, stage, color = null, weather = null, fine = false) {
  return texture(scene, `crop_${crop.id}_${stage}_${color ?? ''}_${weather?.id ?? ''}${fine ? '_fine' : ''}`, () => {
    const p = mutatePix(drawCropStage(new Pix(CROP_W, CROP_H), crop, stage, crop.stages.length), color, weather?.tint);
    return fine ? smooth2x(p) : p;
  });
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
