// Hình riêng của Thành phố Mây Xanh (pixel): mặt tiền cửa hàng, nhà cao tầng, xe buýt, tàu và đồ trong tiệm thời trang.
import { Pix, hash, mix, pixTexture, ramp } from './pixelKit.js';

const METAL = ramp('#b9b6cc');
const WOOD = ramp('#c98f62');
const CREAM = ramp('#fff2dc');
const GLASS = ['#8fd0ea', '#a9e0f2', '#d8f6fd'];

const glass = (p, x0, y0, w, h, frame) => p.area(x0, y0, w, h, (x, y) => {
  const l = x - x0;
  const t = y - y0;
  if (l === 0 || t === 0 || l === w - 1 || t === h - 1) return frame;
  const g = (l + t) % 22;
  return g > 4 && g < 8 ? GLASS[2] : t < h / 2 ? GLASS[0] : GLASS[1];
});

/** Mặt tiền phố: tầng trên có cửa sổ, biển hiệu màu, tủ kính bày đồ hai bên cửa. */
export function cityShopTexture(scene, b, tile, sign, signColors) {
  return pixTexture(scene, `cityshop_${b.name}`, () => {
    const W = b.w * tile + 8;
    const H = b.h * tile + 44;
    const p = new Pix(W, H);
    const wall = ramp(b.wall);
    const roof = ramp(b.roof);
    const cx = W / 2;
    const shopTop = H - 48;
    p.box(4, 12, W - 8, H - 12, wall);
    p.area(5, 14, W - 10, H - 16, (x, y) => (y % 12 === 0 ? wall.d : y % 12 === 1 ? wall.l : null));
    p.box(0, 6, W, 10, roof);
    // Cửa sổ tầng trên
    for (let y = 22; y < shopTop - 44; y += 26) {
      for (let i = 0, n = Math.floor((W - 20) / 26); i < n; i++) {
        glass(p, Math.round(10 + (i + 0.5) * ((W - 20) / n) - 8), y, 16, 18, roof.o);
      }
    }
    // Biển hiệu tròn trên dải màu
    p.box(4, shopTop - 22, W - 8, 20, roof);
    p.area(10, shopTop - 13, W - 20, 2, roof.l);
    p.ball(cx, shopTop - 14, 13, 13, CREAM);
    p.stamp(cx - 4, shopTop - 14 - Math.floor(sign.length / 2), sign, signColors);
    // Mái hiên sọc và tủ kính
    const side = Math.floor(cx - 26);
    for (const x0 of [10, W - 10 - side]) {
      glass(p, x0, shopTop + 9, side, 30, wall.o);
      for (let i = 0; b.mannequins && i < Math.floor(side / 18); i++) {
        const mx = x0 + 9 + i * 18;
        const c = ramp(['#f58ab8', '#7fa8e8', '#ffd166', '#8fd3b6'][(i + b.x) % 4]);
        p.ball(mx, shopTop + 17, 3, 3, CREAM).box(mx - 4, shopTop + 20, 8, 10, c).area(mx - 2, shopTop + 30, 4, 7, c.o);
      }
    }
    p.area(5, shopTop, W - 10, 9, (x, y) => (y === shopTop || y === shopTop + 8 ? roof.o : Math.floor(x / 6) & 1 ? '#fffaf0' : y < shopTop + 4 ? roof.l : roof.b));
    // Cửa kính hai cánh
    glass(p, cx - 13, H - 36, 13, 34, METAL.o);
    glass(p, cx, H - 36, 13, 34, METAL.o);
    p.area(cx - 3, H - 20, 2, 6, '#ffe08a').area(cx + 1, H - 20, 2, 6, '#ffe08a');
    return p.area(4, H - 4, W - 8, 4, (x, y) => (Math.abs(x - cx) < 14 ? null : y === H - 4 ? METAL.l : METAL.o));
  });
}

/** Nhà cao tầng làm nền phía sau phố, không vào được. */
export function towerTexture(scene, t, tile) {
  return pixTexture(scene, `tower_${t.x}`, () => {
    const W = t.w * tile;
    const H = t.h * tile + t.floors * 22;
    const p = new Pix(W, H);
    const wall = ramp(t.wall);
    p.box(2, 8, W - 4, H - 8, wall).box(0, 4, W, 8, ramp(t.roof));
    const n = Math.floor((W - 12) / 18);
    for (let y = 18; y < H - 18; y += 20) {
      for (let i = 0; i < n; i++) {
        const lit = hash(i + t.x, y, 3) > 0.7;
        p.area(Math.round(6 + (i + 0.5) * ((W - 12) / n) - 5), y, 10, 12, (_x, iy) => (iy === y || iy === y + 11 ? wall.o : lit ? '#ffe9a8' : iy < y + 5 ? GLASS[2] : GLASS[0]));
      }
    }
    return p;
  });
}

const wheel = (p, x, y) => p.ball(x, y, 6, 6, ramp('#4a4458')).ball(x, y, 2.6, 2.6, METAL);

export function busPix() {
  const p = new Pix(104, 56);
  const body = ramp('#ffb347');
  p.box(3, 6, 98, 40, body).area(5, 30, 94, 5, '#fffaf0');
  for (let i = 0; i < 4; i++) glass(p, 9 + i * 18, 12, 15, 14, body.o);
  glass(p, 82, 12, 17, 18, body.o);
  p.area(84, 36, 12, 1, body.o).area(98, 36, 3, 4, '#fff6b0').area(3, 36, 2, 4, '#ee6a7c');
  wheel(p, 24, 46);
  wheel(p, 80, 46);
  return p.shadow(52, 51, 48, 3);
}

export function trainPix() {
  const p = new Pix(190, 56);
  const body = ramp('#6fb4e4');
  for (const [x, w] of [[2, 88], [94, 92]]) {
    p.box(x, 8, w, 38, body).area(x + 2, 32, w - 4, 4, '#fffaf0').area(x + 2, 37, w - 4, 2, '#f58ab8');
    for (let i = 0; i < 4; i++) glass(p, x + 7 + i * 19, 14, 15, 14, body.o);
    for (const wx of [x + 14, x + 28, x + w - 28, x + w - 14]) wheel(p, wx, 47);
  }
  // Mũi tàu vát
  for (let y = 8; y < 28; y++) for (let x = 172; x < 186; x++) if (x - 172 > (y - 8) * 0.7 + 1) p.data[y * p.w + x] = 0;
  return p.area(90, 38, 4, 3, METAL.o).area(182, 38, 3, 4, '#fff6b0');
}

/* ---------------- Đồ trong tiệm thời trang ---------------- */
const RACK = {
  lumi: ['#a0c4ff', '#fffaf0', '#ffd3a5', '#a8e6cf'],
  nova: ['#4b4468', '#ff8f5a', '#b9a3f0', '#77728c'],
  hana: ['#f58ab8', '#cdb4db', '#fff0a0', '#ffb3c7'],
  atlas: ['#5f9a6c', '#f2c14a', '#d9566a', '#4a72bd'],
};

/** Giá treo đồ. */
export const rackTexture = (scene, id) => pixTexture(scene, `rack_${id}`, () => {
  const p = new Pix(84, 60);
  p.area(2, 4, 80, 3, (_x, y) => [METAL.l, METAL.b, METAL.o][y - 4]);
  for (const x of [3, 78]) p.area(x, 4, 3, 52, (ix) => [METAL.l, METAL.b, METAL.o][ix - x]).area(x - 3, 55, 9, 3, METAL.o);
  for (let i = 0; i < 6; i++) {
    const c = ramp(RACK[id][i % 4]);
    const x = 9 + i * 11;
    p.area(x + 5, 6, 1, 5, METAL.o).box(x, 11, 12, 26 + (i % 3) * 5, c);
    p.area(x + 3, 12, 6, 2, c.o);
  }
  return p;
});

/** Buồng thử đồ có rèm. */
export const boothTexture = (scene, color) => pixTexture(scene, `booth_${color}`, () => {
  const p = new Pix(56, 84);
  const r = ramp(color);
  p.box(0, 4, 56, 80, WOOD).area(5, 12, 46, 70, '#6a4a5c');
  p.area(5, 12, 34, 64, (x, y) => (y > 73 && x % 6 > 3 ? null : [r.l, r.b, r.b, r.d, r.o, r.d][x % 6]));
  p.area(3, 10, 50, 3, METAL.o);
  return p.box(14, 0, 28, 9, CREAM).stamp(23, 2, ['.p..p.', 'pppppp', '.pppp.', '.pppp.', '.pppp.'], { p: r.d });
});

/** Gương và ghế làm tóc. */
export const mirrorTexture = (scene) => pixTexture(scene, 'salon_mirror', () => {
  const p = new Pix(48, 78);
  const gold = ramp('#e8bc50');
  p.ball(24, 20, 17, 19, gold);
  p.area(11, 5, 26, 30, (x, y) => (((x + 0.5 - 24) / 13.5) ** 2 + ((y + 0.5 - 20) / 15.5) ** 2 < 1 ? ((x + y) % 24 < 4 ? GLASS[2] : GLASS[1]) : null));
  p.box(4, 38, 40, 8, WOOD).area(9, 34, 4, 5, '#f58ab8').area(15, 35, 3, 4, '#7fa8e8').area(33, 33, 4, 6, '#8fd3b6');
  const seat = ramp('#c8506c');
  return p.box(12, 48, 24, 12, seat).box(9, 58, 30, 8, seat).area(22, 66, 4, 7, METAL.b).box(14, 72, 20, 4, METAL).shadow(24, 75, 14, 2);
});

export const standTexture = (scene) => pixTexture(scene, 'mannequin_stand', () => new Pix(28, 8).ball(14, 4, 13, 3.6, ramp(mix('#c98f62', '#ffffff', 0.2))));
