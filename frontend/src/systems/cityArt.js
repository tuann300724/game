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

/** Cửa sổ, tủ kính của từng cửa hàng đã vẽ: [x, y, w, h] để thắp đèn ban đêm. */
export const shopWindows = new Map();

/** Mặt tiền phố: tầng trên có cửa sổ, biển hiệu màu, tủ kính bày đồ hai bên cửa. */
export function cityShopTexture(scene, b, tile, sign, signColors) {
  return pixTexture(scene, `cityshop_${b.name}`, () => {
    const W = b.w * tile + 8;
    const H = b.h * tile + 44;
    const p = new Pix(W, H);
    const wins = [];
    shopWindows.set(b.name, wins);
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
        const x = Math.round(10 + (i + 0.5) * ((W - 20) / n) - 8);
        glass(p, x, y, 16, 18, roof.o);
        wins.push([x + 1, y + 1, 14, 16]);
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

const wheel = (p, x, y) => p.ball(x, y, 6, 6, ramp('#4a4458')).ball(x, y, 2.6, 2.6, METAL);

const CAR_COLORS = ['#f58ab8', '#7fb4e8', '#fffaf0', '#8fd3b6', '#b39ddb', '#f2c14a'];
const LIGHT = '#fff6b0';
const TAIL = '#ee6a7c';

/** Xe con nhìn ngang, đầu xe bên phải. */
function carSide(color, taxi) {
  const p = new Pix(62, 40);
  const r = ramp(color);
  p.area(14, 6, 32, 14, (x, y) => (x - 14 < (19 - y) * 0.45 || 45 - x < (19 - y) * 0.65 ? null : y === 6 ? r.l : r.b));
  p.area(19, 9, 10, 9, (x, y) => (x - 19 < (17 - y) * 0.4 ? null : y < 12 ? GLASS[2] : GLASS[0]));
  p.area(31, 9, 12, 9, (x, y) => (42 - x < (17 - y) * 0.6 ? null : y < 12 ? GLASS[2] : GLASS[0]));
  p.box(2, 18, 58, 15, r).area(4, 27, 54, 2, r.d).area(30, 20, 1, 8, r.d).area(33, 22, 4, 1, r.o);
  p.area(57, 21, 3, 5, LIGHT).area(2, 21, 3, 4, TAIL);
  if (taxi) p.box(24, 0, 13, 7, CREAM).area(27, 3, 7, 1, '#5c4b78').area(6, 24, 50, 3, (x, y) => ((x >> 1) + y) & 1 ? '#5c4b78' : '#fffaf0');
  wheel(p, 15, 32);
  wheel(p, 47, 32);
  return p.outline('#4a3a5e').shadow(31, 37, 29, 2.6);
}

/** Xe con chạy xuống (thấy đầu xe) hoặc chạy lên (thấy đuôi). */
function carEnd(color, up, taxi) {
  const p = new Pix(36, 58);
  const r = ramp(color);
  p.area(3, 40, 5, 13, '#4a4458').area(28, 40, 5, 13, '#4a4458');
  p.box(3, 12, 30, 38, r).box(6, 4, 24, 26, r);
  p.area(8, 7, 20, 12, (x, y) => (y === 7 ? r.h : r.l));
  p.area(8, 21, 20, 10, (x, y) => ((x + y) % 16 < 4 ? GLASS[2] : y < 25 ? GLASS[0] : GLASS[1]));
  p.area(5, 33, 26, 1, r.d).box(4, 43, 28, 7, METAL);
  for (const x of [5, 25]) p.area(x, 37, 6, 5, up ? TAIL : LIGHT);
  if (up) p.area(14, 38, 8, 4, '#fffaf0');
  if (taxi) p.box(12, 0, 12, 7, CREAM).area(15, 3, 6, 1, '#5c4b78');
  return p.outline('#4a3a5e').shadow(18, 53, 16, 3);
}

function busEnd(up) {
  const p = new Pix(44, 88);
  const r = ramp('#ffb347');
  p.area(4, 70, 6, 14, '#4a4458').area(34, 70, 6, 14, '#4a4458');
  p.box(2, 2, 40, 78, r).area(5, 5, 34, 34, (x, y) => (y % 12 === 0 ? r.d : r.l)).box(12, 12, 20, 9, CREAM);
  p.area(5, 42, 34, 18, (x, y) => ((x + y) % 24 < 5 ? GLASS[2] : y < 50 ? GLASS[0] : GLASS[1])).area(3, 62, 38, 4, '#fffaf0');
  p.box(3, 72, 38, 8, METAL);
  for (const x of [5, 33]) p.area(x, 67, 6, 5, up ? TAIL : LIGHT);
  return p.outline('#4a3a5e').shadow(22, 82, 20, 3);
}

const SKIN = '#ffe0c8';
/** Người đi xe đạp. view: side | down | up */
function bikePix(color, hair, view) {
  const shirt = ramp(color);
  const h = ramp(hair);
  if (view === 'side') {
    const p = new Pix(44, 48);
    for (const x of [10, 34]) p.ball(x, 38, 7, 7, ramp('#4a4458')).ball(x, 38, 4.4, 4.4, ramp('#d9d2e6'), false);
    p.area(10, 36, 14, 2, '#ee6a7c').area(22, 28, 2, 10, '#ee6a7c').area(23, 29, 9, 2, '#ee6a7c').area(31, 26, 2, 12, '#ee6a7c').area(30, 25, 6, 2, METAL.o).box(12, 27, 10, 3, WOOD);
    p.area(16, 28, 10, 4, '#5f7fc0').area(23, 30, 4, 8, '#5f7fc0').box(13, 16, 11, 13, shirt).area(22, 20, 10, 3, shirt.d).area(31, 21, 3, 3, SKIN);
    p.ball(20, 9, 7.5, 7.5, ramp(SKIN)).area(11, 1, 17, 9, (x, y) => (((x - 19) / 8) ** 2 + ((y - 8) / 8) ** 2 < 1 && (y < 7 || x < 17) ? (y < 4 ? h.l : h.b) : null)).area(24, 9, 2, 3, '#4a3a5e');
    return p.outline('#4a3a5e').shadow(22, 45, 17, 2.2);
  }
  const p = new Pix(28, 56);
  p.box(12, 30, 5, 22, ramp('#4a4458')).area(5, 27, 18, 2, METAL.o);
  p.box(7, 16, 14, 16, shirt).area(5, 19, 3, 9, shirt.d).area(20, 19, 3, 9, shirt.d).area(8, 31, 4, 9, '#5f7fc0').area(17, 31, 4, 9, '#5f7fc0');
  p.ball(14, 10, 8, 8, ramp(SKIN)).area(5, 1, 19, 17, (x, y) => (((x - 14) / 8.6) ** 2 + ((y - 9) / 8.6) ** 2 < 1 && (view === 'up' || y < 8) ? (y < 5 ? h.l : h.b) : null));
  if (view === 'down') p.area(10, 11, 2, 3, '#4a3a5e').area(17, 11, 2, 3, '#4a3a5e').area(12, 29, 5, 4, LIGHT);
  return p.outline('#4a3a5e').shadow(14, 52, 8, 2.4);
}

/** Hình xe theo loại và hướng; view side nhìn sang phải (chạy sang trái thì lật). */
export function vehicleTexture(scene, kind, seed, view) {
  const color = kind === 'taxi' ? '#ffd35c' : CAR_COLORS[seed % CAR_COLORS.length];
  return pixTexture(scene, `veh_${kind}_${color}_${view}`, () => {
    if (kind === 'bus') return view === 'side' ? busPix() : busEnd(view === 'up');
    if (kind === 'bike') return bikePix(color, ['#5b4636', '#2f2a3a', '#f6d47a', '#8c4136'][seed % 4], view);
    return view === 'side' ? carSide(color, kind === 'taxi') : carEnd(color, view === 'up', kind === 'taxi');
  });
}

const UMBRELLAS = ['#ff9fc0', '#8fc4f0', '#ffd76a', '#b39ddb', '#8fd3b6'];
/** Chiếc ô che trên đầu người đi đường. */
export function umbrellaTexture(scene, i) {
  const n = i % UMBRELLAS.length;
  return pixTexture(scene, `umbrella_${n}`, () => {
    const p = new Pix(44, 40);
    const r = ramp(UMBRELLAS[n]);
    p.area(21, 14, 2, 24, METAL.o);
    p.area(1, 3, 42, 18, (x, y) => {
      const u = (x + 0.5 - 22) / 20;
      const v = (y - 20) / 16;
      const rim = 20 - ((x - 2) % 10 < 5 ? (x - 2) % 5 : 4 - ((x - 2) % 5)) * 0.5;
      if (u * u + v * v > 1 || y > rim) return null;
      const rib = Math.floor((u + 1) * 3);
      return v < -0.75 ? r.h : rib % 2 ? r.b : r.l;
    });
    return p.area(21, 1, 2, 4, METAL.o).outline(r.o);
  });
}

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
