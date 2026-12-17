// Hình pixel của Giai đoạn 8A: tre, sen, lau sậy, đá rêu, đình, nhà sàn (Đầm Sương Lam); hải đăng, bảng thời tiết,
// thùng đá (Cảng Hải Đăng); thuyền các loại, đá ngầm, phao báo đàn cá (ngoài khơi). Danh sách và kích thước: ASSET_SPEC.md.
import { drawDoor, drawRoof, drawWall, drawWindow } from './houseArt.js';
import { Pix, hash, pixTexture, ramp } from './pixelKit.js';

const WOOD = ramp('#c98f62');
const DARKWOOD = ramp('#8f6a52');
const STONE = ramp('#cfc3da');
const CREAM = ramp('#fff2dc');
const METAL = ramp('#8f86a8');
const RED = ramp('#f2808f');
const BAMBOO = ramp('#9ccf7c');
const PAD = ramp('#7fc08c');
const INK = '#4a3a5e';

/* ---------------------------- Cây cỏ ven đầm ---------------------------- */
function bambooClump(v) {
  const p = new Pix(44, 84);
  [[12, 8], [20, 2], [28, 6], [35, 14], [6, 18]].forEach(([x, top], i) => {
    const lean = (i - 2) * 0.05 + (v ? 0.03 : -0.02);
    for (let y = top; y < 78; y++) {
      const cx = Math.round(x + (78 - y) * lean);
      const joint = (y + i * 3) % 11 === 0;
      p.area(cx, y, 3, 1, (ix) => (joint ? BAMBOO.o : ix === cx ? BAMBOO.l : ix === cx + 1 ? BAMBOO.b : BAMBOO.d));
    }
    // Lá mọc từng chùm, rủ xuống
    for (let k = 0; k < 4; k++) {
      const y = top + 2 + k * 10;
      const cx = Math.round(x + (78 - y) * lean);
      for (const side of [-1, 1]) {
        const len = 7 + Math.floor(hash(i, k * 2 + side, 80 + v) * 5);
        for (let n = 0; n < len; n++) {
          const ly = y + Math.round(n * 0.5 + (n * n) / 22);
          p.area(cx + 1 + side * n, ly, 1, n < len - 2 ? 2 : 1, n % 3 === 0 ? BAMBOO.h : side > 0 ? '#7fb866' : '#93c878');
        }
      }
    }
  });
  return p.outline('#4c6a4e').shadow(21, 79, 16, 3.6);
}

function reeds(v) {
  const p = new Pix(36, 46);
  for (let i = 0; i < 11; i++) {
    const x = 3 + i * 3 + Math.floor(hash(i, v, 81) * 2);
    const tall = 20 + Math.floor(hash(i, v, 82) * 18);
    for (let k = 0; k < tall; k++) p.set(Math.round(x + (i - 5) * (k / 46) ** 2 * 5), 42 - k, k > tall - 5 ? '#cfe39a' : i % 3 ? '#8db26a' : '#6f9a5c');
    if (i % 2 === v % 2) {
      const tx = Math.round(x + (i - 5) * (tall / 46) ** 2 * 5);
      p.area(tx - 1, 42 - tall - 2, 3, 8, (ix) => (ix === tx - 1 ? '#c99a6c' : '#9a6a48')); // bông lau nâu
    }
  }
  return p;
}

/** Lá sen nổi; v lẻ có bông sen. */
function lotus(v) {
  const p = new Pix(34, 30);
  const pads = [[[10, 19, 8, 5.5], [24, 23, 7, 4.5]], [[17, 20, 10, 6.5]], [[9, 22, 7, 4.5], [22, 17, 8, 5.5], [25, 25, 5, 3]]][v % 3];
  for (const [cx, cy, rx, ry] of pads) {
    p.area(cx - rx - 1, cy - ry - 1, rx * 2 + 2, ry * 2 + 2, (x, y) => {
      const u = (x + 0.5 - cx) / rx;
      const w = (y + 0.5 - cy) / ry;
      const q = u * u + w * w;
      if (q > 1 || (u > 0 && Math.abs(w - 0.15) < u * 0.22)) return null; // khía lá
      if (q > 0.78) return PAD.d;
      return Math.abs(Math.sin(Math.atan2(w, u) * 4)) < 0.16 ? PAD.l : w < -0.2 ? PAD.l : PAD.b;
    });
  }
  if (v % 2) {
    const f = ramp(v > 2 ? '#ffd9e6' : '#ffa9c6');
    const [cx, cy] = [pads[0][0], pads[0][1] - 5];
    p.stamp(cx - 6, cy - 6, ['.....h.....', '..h.hlh.h..', '.hlhlllhlh.', 'hllbllblllh', '.hlbbybblh.', '..dbyyybd..', '...ddddd...'], { ...f, y: '#ffd35c' });
  }
  return p;
}

function mossRock(v) {
  const p = new Pix(38, 30);
  const parts = v ? [[13, 17, 10, 8], [26, 20, 8, 6]] : [[19, 16, 14, 10]];
  for (const [cx, cy, rx, ry] of parts) {
    p.area(cx - rx, cy - ry, rx * 2 + 1, ry * 2 + 1, (x, y) => {
      const u = (x + 0.5 - cx) / rx;
      const w = (y + 0.5 - cy) / ry;
      if (Math.max(Math.abs(u), Math.abs(w), (Math.abs(u) + Math.abs(w)) * 0.72) > 1) return null;
      const face = -w * 0.8 - u * 0.4 + (hash(x >> 2, y >> 2, 83 + v) - 0.5) * 0.4;
      if (w < -0.15 + hash(x >> 1, 0, 84) * 0.5) return face > 0.5 ? '#b9dc95' : '#94c07a'; // lớp rêu phía trên
      return face > -0.1 ? '#b9bfae' : face > -0.5 ? '#9ea695' : '#838b80';
    });
  }
  return p.outline('#55604f').shadow(19, 26, 15, 3);
}

/* ---------------------------- Công trình ---------------------------- */
/** Mái ngói cong hai đầu kiểu đình làng. */
function curvedRoof(p, x0, y0, w, h, color) {
  const r = ramp(color);
  const cx = x0 + w / 2;
  p.area(x0, y0 - 5, w, h + 6, (x, y) => {
    const t = (y - y0) / h;
    const u = Math.abs(x + 0.5 - cx) / (w / 2);
    const lift = u > 0.8 ? ((u - 0.8) / 0.2) ** 2 * 6 : 0; // đầu đao cong lên
    const yy = y + lift;
    const half = 0.34 + 0.66 * Math.min(1, Math.max(0, (yy - y0) / h)) ** 0.8;
    if (yy < y0 || yy > y0 + h || u > half) return null;
    if (yy > y0 + h - 2) return r.o;
    if (t < 0.12) return r.h;
    return (x + (Math.floor(y / 4) % 2) * 3) % 6 === 0 ? r.d : y % 4 === 0 ? r.d : u < 0.5 && x < cx ? r.l : r.b;
  });
}

/** Đình nhỏ: bốn cột, sàn đá, mái cong hai tầng. */
function pavilion(w) {
  const p = new Pix(w + 24, 116);
  const W = p.w;
  p.box(8, 96, W - 16, 14, STONE).box(12, 90, W - 24, 9, ramp('#e3d8e6'));
  for (const x of [17, 38, W - 43, W - 22]) p.area(x, 52, 5, 42, (ix) => (ix === x ? RED.l : ix === x + 4 ? RED.o : RED.b));
  p.area(20, 80, W - 40, 3, WOOD.b).area(20, 83, W - 40, 1, WOOD.o);
  for (let x = 24; x < W - 24; x += 7) p.area(x, 84, 2, 7, WOOD.d);
  curvedRoof(p, 2, 34, W - 4, 22, '#6f9c8c');
  p.area(W / 2 - 18, 24, 36, 12, (x) => (x % 9 === 0 ? RED.o : CREAM.b));
  curvedRoof(p, W / 2 - 34, 8, 68, 18, '#6f9c8c');
  p.ball(W / 2, 5, 4, 4, ramp('#ffd35c'));
  for (const x of [24, W - 25]) lanternBody(p, x, 58, 1);
  return p.outline('#3f4a5c').shadow(W / 2, 111, W / 2 - 6, 4);
}

function lanternBody(p, x, y, k = 1) {
  const c = ramp('#ff8f7a');
  p.area(x, y, 1, 4, INK);
  p.ball(x + 0.5, y + 4 + 5 * k, 4.5 * k, 5 * k, c);
  return p.area(x - 2, y + 4, 5, 1, '#e0a040').area(x - 2, Math.round(y + 3 + 10 * k), 5, 1, '#e0a040').area(x, Math.round(y + 4 + 10 * k), 1, 3, '#ffd35c');
}

/** Nhà sàn bên nước: vách ván, mái lá dày, cột chống và hiên. sign: biểu tượng 9×9 (cửa tiệm, bến đò). */
function stiltHouse(b, tile, sign, signColors) {
  const W = b.w * tile + 12;
  const wallH = b.h * tile;
  const H = wallH + 50;
  const p = new Pix(W, H);
  for (const x of [8, 34, W - 38, W - 12]) p.area(x, H - 14, 4, 14, (ix) => (ix === x ? DARKWOOD.l : DARKWOOD.d));
  drawWall(p, 8, H - wallH, W - 16, wallH - 8, b.wall ?? '#e9dcc0', 'logs');
  p.area(3, H - 10, W - 6, 5, (x, y) => (y === H - 10 ? WOOD.h : y === H - 6 ? WOOD.o : x % 9 === 0 ? WOOD.d : WOOD.b));
  for (const x of [18, W - 34]) drawWindow(p, x, H - wallH + 22, 16, 15, b.roof ?? '#c9a86c', true);
  drawDoor(p, W / 2, H - 9);
  drawRoof(p, 0, 8, W, 48, 16, b.roof ?? '#c9a86c');
  // Mái lá: diềm rơm lởm chởm
  p.area(1, 52, W - 2, 6, (x, y) => (y - 52 > hash(x >> 1, b.x, 85) * 6 ? null : x % 3 ? '#e8cf94' : '#c9a86c'));
  if (sign) {
    p.ball(W / 2, 30, 12, 12, CREAM);
    p.stamp(Math.round(W / 2) - 4, 30 - Math.floor(sign.length / 2), sign, signColors);
  }
  for (const x of [10, W - 11]) lanternBody(p, x, 56, 0.8);
  return p.outline('#4f4258');
}

function lighthouse(w) {
  const p = new Pix(w + 20, 214);
  const W = p.w;
  const cx = W / 2;
  p.area(4, 176, W - 8, 32, (x, y) => {
    const u = (x + 0.5 - cx) / (W / 2 - 5);
    const v = (y - 192) / 17;
    if (u * u + v * v > 1) return null;
    return (x + (y >> 3) * 5) % 13 === 0 || y % 8 === 0 ? STONE.d : y < 186 ? STONE.h : STONE.b;
  });
  for (let y = 62; y < 190; y++) {
    const half = 15 + ((y - 62) / 128) * 10;
    const c = Math.floor((y - 62) / 22) % 2 ? RED : ramp('#fffaf2');
    p.area(Math.ceil(cx - half), y, Math.floor(half * 2), 1, (x) => {
      const u = (x + 0.5 - cx) / half;
      return u < -0.6 ? c.l : u > 0.72 ? c.o : u > 0.4 ? c.d : c.b;
    });
  }
  for (const y of [92, 132]) drawWindow(p, Math.round(cx) - 6, y, 12, 14, '#f2808f', true);
  drawDoor(p, cx, 190);
  p.box(cx - 22, 54, 44, 9, METAL);
  for (let x = cx - 20; x < cx + 20; x += 5) p.area(x, 46, 1, 9, METAL.o);
  p.area(cx - 21, 45, 42, 2, METAL.l);
  p.area(cx - 12, 26, 24, 29, (x, y) => (x === cx - 12 || x === cx + 11 || (x - cx) % 6 === 0 ? METAL.o : y < 36 ? '#fff9dc' : '#ffe79a'));
  for (let i = 0; i < 14; i++) p.area(cx - 2 - i, 12 + i, 4 + i * 2, 1, (x) => (x < cx ? RED.l : RED.d));
  p.ball(cx, 9, 3.5, 3.5, ramp('#ffd35c'));
  return p.outline('#4a3a5e').shadow(cx, 205, W / 2 - 4, 5);
}

/* ---------------------------- Đồ ở bến ---------------------------- */
const PROPS = {
  lantern: () => {
    const p = new Pix(26, 62);
    p.area(16, 10, 3, 48, (x) => [DARKWOOD.l, DARKWOOD.b, DARKWOOD.d][x - 16]).area(6, 10, 13, 3, DARKWOOD.b);
    lanternBody(p, 8, 13, 1.2);
    return p.outline(INK).shadow(17, 58, 7, 2.2);
  },
  sea_board: () => {
    const p = new Pix(60, 62);
    for (const x of [8, 48]) p.box(x, 14, 5, 44, WOOD);
    p.box(3, 8, 54, 36, ramp('#6f9fd0')).area(7, 12, 46, 28, '#e8f5fb');
    p.stamp(11, 16, ['..yyy..', '.yyyyy.', 'yyyyyyy', '.yyyyy.', '..yyy..'], { y: '#ffcf5a' });
    p.stamp(26, 16, ['..ggg..', '.ggggg.', 'ggggggg', '.b.b.b.', 'b.b.b..'], { g: '#9aa6c4', b: '#6fb4e4' });
    p.stamp(41, 15, ['..kkkk.', '.kkkkkk', 'kkkkkkk', '..yy...', '.yyy...', '..y....'], { k: '#6d6a94', y: '#ffcf5a' });
    for (const [x, y, w] of [[10, 27, 12], [25, 27, 12], [40, 27, 10], [10, 33, 8], [25, 33, 10], [40, 33, 8]]) p.area(x, y, w, 2, '#8fb0c8');
    p.area(1, 3, 58, 6, (x, y) => (y === 3 ? RED.l : y === 8 ? RED.o : RED.b));
    return p.shadow(30, 59, 24, 2.6);
  },
  ice_crate: () => {
    const p = new Pix(36, 32);
    p.box(3, 10, 30, 18, ramp('#8fc4e8')).area(5, 18, 26, 2, '#6f9fd0').box(1, 5, 34, 8, ramp('#f4fbff'));
    p.stamp(13, 19, ['w.w.w', '.www.', 'wwwww', '.www.', 'w.w.w'], { w: '#ffffff' });
    return p.shadow(18, 28, 15, 2.6);
  },
  barrel: () => {
    const p = new Pix(28, 36);
    p.area(3, 5, 22, 26, (x, y) => {
      const bulge = Math.round(2 * (1 - Math.abs((y - 18) / 13) ** 2));
      const [l, r] = [5 - bulge, 22 + bulge];
      if (x < l || x > r) return null;
      if (y === 10 || y === 11 || y === 25 || y === 26) return METAL.b;
      return x < l + 3 ? WOOD.l : x > r - 4 ? WOOD.d : (x - l) % 5 === 0 ? WOOD.d : WOOD.b;
    });
    return p.ball(14, 6, 9, 3.4, DARKWOOD).outline('#5a3d4a').shadow(14, 32, 11, 2.6);
  },
  sampan: () => boatSide('sampan'),
};

/* ---------------------------- Thuyền ---------------------------- */
const HULLS = {
  sampan: { w: 78, h: 34, deck: 14, base: WOOD, rim: DARKWOOD },
  motorboat: { w: 82, h: 48, deck: 22, base: ramp('#fffaf2'), rim: ramp('#6fb4e4') },
  trawler: { w: 112, h: 84, deck: 46, base: ramp('#6f9fd0'), rim: ramp('#f2808f') },
};

/** Thân thuyền nhìn ngang, mũi bên phải. */
function hullSide(p, { w, h, deck, base, rim }) {
  return p.area(1, deck, w - 2, h - deck - 3, (x, y) => {
    const t = (y - deck) / (h - deck - 3);
    const left = 2 + t * t * 8;
    const right = w - 3 - t * 18 - (1 - t) * 2;
    if (x < left || x > right) return null;
    if (t < 0.18) return y === deck ? rim.h : rim.b;
    if (t > 0.86) return base.o;
    return t < 0.45 ? base.l : t < 0.7 ? base.b : base.d;
  });
}

function boatSide(id) {
  const s = HULLS[id];
  const p = new Pix(s.w, s.h);
  hullSide(p, s);
  if (id === 'sampan') {
    p.area(6, 11, 64, 3, WOOD.d);
    p.area(26, 2, 26, 12, (x, y) => ((x - 39) ** 2 / 169 + (y - 14) ** 2 / 144 > 1 ? null : x % 4 === 0 ? '#c9a86c' : '#e8cf94')); // mui lá
  } else if (id === 'motorboat') {
    p.area(50, 12, 14, 11, (x, y) => (x - 50 < (22 - y) * 0.5 ? null : y < 14 ? '#e8f8ff' : '#a9e0f2')); // kính chắn gió
    p.box(2, 16, 9, 14, ramp('#5c5670')).area(4, 12, 5, 4, '#f2808f'); // máy đuôi
    p.area(16, 33, 40, 2, '#6fb4e4');
  } else {
    p.box(60, 14, 30, 34, CREAM).area(64, 20, 22, 10, (x, y) => (x === 75 ? METAL.o : y < 23 ? '#d8f6fd' : '#8fd0ea')).box(56, 8, 38, 8, ramp('#f2808f'));
    p.area(70, 1, 2, 8, METAL.o).area(72, 1, 9, 5, '#ffcf5a');
    p.area(22, 8, 3, 40, (x) => (x === 22 ? WOOD.l : WOOD.d)).area(8, 14, 16, 1, INK).area(8, 14, 1, 20, INK); // cần cẩu lưới
    for (const x of [18, 34, 50]) p.ball(x, 60, 4, 4, ramp('#fff6dc'));
  }
  return p.outline(INK);
}

/** Nhìn từ đuôi hoặc từ mũi: thân thon hai đầu. */
function boatEnd(id, up) {
  const s = HULLS[id];
  const [w, h] = id === 'trawler' ? [58, 100] : [40, 70];
  const p = new Pix(w, h);
  p.area(0, 4, w, h - 6, (x, y) => {
    const t = (y - 4) / (h - 6);
    const tip = up ? t : 1 - t; // đầu mũi ở trên khi chạy lên
    const half = (w / 2 - 2) * Math.min(1, 0.25 + tip * 2.1) ** 0.7;
    const u = Math.abs(x + 0.5 - w / 2) / half;
    if (u > 1) return null;
    if (!up && y > h - 16 && u < 1) return y > h - 8 ? s.base.o : s.base.d;
    if (u > 0.82) return x < w / 2 ? s.rim.l : s.rim.d;
    return y % 8 === 0 ? WOOD.d : (x + y) % 9 === 0 ? WOOD.l : WOOD.b;
  });
  if (id === 'motorboat') {
    const y = up ? 22 : h - 34;
    p.area(8, y, w - 16, 9, (x, yy) => (yy < y + 3 ? '#e8f8ff' : '#a9e0f2'));
    if (up) p.box(w / 2 - 5, h - 14, 10, 13, ramp('#5c5670'));
  } else {
    const y = up ? 24 : h - 62;
    p.box(12, y, w - 24, 30, CREAM).box(9, y - 5, w - 18, 10, ramp('#f2808f'));
    p.area(16, y + 8, w - 32, 10, (x, yy) => (up ? (yy === y + 17 ? METAL.o : '#d9c8b4') : yy < y + 11 ? '#d8f6fd' : '#8fd0ea'));
    p.area(w / 2 - 1, y - 18, 2, 14, METAL.o).area(w / 2 + 1, y - 18, 8, 5, '#ffcf5a');
  }
  return p.outline(INK);
}

/** Thuyền thúng tròn, đan tre: hướng nào cũng giống nhau. */
function basketBoat() {
  const p = new Pix(58, 44);
  p.area(2, 4, 54, 38, (x, y) => {
    const u = (x + 0.5 - 29) / 26;
    const half = 14 * Math.sqrt(Math.max(0, 1 - u * u));
    if (Math.abs(u) > 1 || y < 19 - half || y > 19 + half + 8 * (1 - u * u * 0.6)) return null;
    if (y > 19 + half) return ((x + y) >> 2) % 2 ? WOOD.b : WOOD.d;
    const q = u * u + ((y - 19) / 14) ** 2;
    if (q > 0.8) return y < 19 ? WOOD.l : WOOD.h;
    return ((x >> 2) + (y >> 2)) % 2 ? '#a5734f' : '#94643f';
  });
  return p.outline('#5a3d4a');
}

const BOAT_SPEC = {
  rowboat: { cut: 27, foot: 22, wide: 20 },
  motorboat: { cut: 24, foot: 26, wide: 30 },
  trawler: { cut: 48, foot: 50, wide: 42 },
};

/** Texture thuyền theo hướng chạy. Trả về {key, flip}. */
function boatLook(scene, id, facing) {
  if (id === 'rowboat') return { key: pixTexture(scene, 'boat_rowboat', basketBoat), flip: false };
  if (facing === 'up' || facing === 'down') return { key: pixTexture(scene, `boat_${id}_${facing}`, () => boatEnd(id, facing === 'up')), flip: false };
  return { key: pixTexture(scene, `boat_${id}_side`, () => boatSide(id)), flip: facing === 'left' };
}

/** Con thuyền trên mặt nước: lớp sau nằm dưới người lái, mạn trước che chân; nhấp nhô theo sóng. */
export class BoatSprite {
  constructor(scene, id, x, y) {
    this.scene = scene;
    this.id = BOAT_SPEC[id] ? id : 'rowboat';
    this.spec = BOAT_SPEC[this.id];
    this.shade = scene.add.ellipse(x, y, this.spec.wide * 2, 14, 0x1f5f86, 0.28).setDepth(-88);
    this.back = scene.add.image(x, y, '__DEFAULT');
    this.front = scene.add.image(x, y, '__DEFAULT');
    this.phase = Math.random() * 6;
    this.facing = null;
    this.bob = 0;
    this.face('right');
  }

  face(facing) {
    if (facing === this.facing) return;
    this.facing = facing;
    const { key, flip } = boatLook(this.scene, this.id, facing);
    const end = this.id !== 'rowboat' && (facing === 'up' || facing === 'down');
    for (const img of [this.back, this.front]) img.setTexture(key).setFlipX(flip);
    const { width: w, height: h } = this.back;
    const cut = end ? Math.round(h * 0.66) : this.spec.cut;
    const foot = end ? Math.round(h * 0.6) : this.spec.foot;
    for (const img of [this.back, this.front]) img.setOrigin(0.5, foot / h);
    this.front.setCrop(0, cut, w, h - cut);
  }

  /** @param {number} wave 0 lặng .. 3 bão */
  place(x, y, facing, wave = 0) {
    this.face(facing);
    const t = this.scene.time.now / 1000;
    this.bob = Math.round(Math.sin(t * (1.6 + wave * 0.5) + this.phase) * (1 + wave * 1.4));
    const tilt = Math.sin(t * (1.1 + wave * 0.4) + this.phase) * wave * 1.6;
    this.back.setPosition(x, y + this.bob).setDepth(y - 1).setAngle(tilt);
    this.front.setPosition(x, y + this.bob).setDepth(y + 1).setAngle(tilt);
    this.shade.setPosition(x, y + 8);
  }

  setAlpha(a) {
    this.back.setAlpha(a);
    this.front.setAlpha(a);
    return this;
  }

  destroy() {
    this.shade.destroy();
    this.back.destroy();
    this.front.destroy();
  }
}

/** Ảnh thuyền cho thẻ chọn (dataURL). */
export function boatIcon(id) {
  const src = (id === 'rowboat' ? basketBoat() : boatSide(id)).canvas();
  const c = document.createElement('canvas');
  c.width = src.width * 2;
  c.height = src.height * 2;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL();
}

/* ---------------------------- Trên mặt nước ---------------------------- */
function reef(v) {
  const p = new Pix(36, 30);
  for (const [cx, cy, rx, ry] of v ? [[12, 17, 8, 6], [25, 20, 7, 5]] : [[18, 17, 12, 8], [8, 23, 5, 3]]) {
    p.ball(cx, cy, rx, ry, { h: '#b9c6d8', l: '#9aaac4', b: '#7c8eae', d: '#62739a', o: '#4c5b84' });
  }
  // Bọt trắng quanh chân đá (đọc từ bản chụp để bọt không tự lan theo bọt)
  const rock = p.data.slice();
  const solid = (x, y) => x >= 0 && x < 36 && y >= 0 && y < 30 && rock[y * 36 + x] !== 0;
  p.area(1, 17, 34, 12, (x, y) => (!solid(x, y) && (solid(x, y - 1) || solid(x, y - 2) || solid(x - 2, y) || solid(x + 2, y)) && hash(x >> 1, y, 86 + v) > 0.3 ? '#f2fcff' : null));
  return p;
}

function buoy() {
  const p = new Pix(22, 40);
  p.area(10, 2, 2, 16, METAL.o).area(12, 2, 8, 6, '#ffcf5a');
  p.ball(11, 25, 8, 8, RED).area(4, 24, 15, 3, (x, y) => (p.get(x, y) ? '#fffaf2' : null));
  return p.outline(INK);
}
/** Phao báo đàn cá. */
export const buoyTexture = (scene) => pixTexture(scene, 'sea_buoy', buoy);

/* ---------------------------- Đặt lên bản đồ ---------------------------- */
/** Vật ở các ô riêng của đầm và biển: tre, lau, sen, đá rêu, đá ngầm. Trả về true nếu đã vẽ. */
export function placeZoneTile(scene, ch, tx, ty, s, breeze) {
  const r = hash(tx, ty, 99);
  const cx = tx * s + s / 2;
  const bottom = ty * s + s;
  const put = (key, depth, dy = 0) => scene.add.image(Math.round(cx + (r - 0.5) * 6), bottom + dy, key).setOrigin(0.5, 1).setDepth(depth);
  if (ch === 'b') {
    const key = pixTexture(scene, `bamboo_${r > 0.5 ? 1 : 0}`, () => bambooClump(r > 0.5 ? 1 : 0));
    breeze.sway(put(key, bottom, 4).setFlipX(hash(tx, ty, 98) > 0.5), key, { root: 10 });
  } else if (ch === 'e') {
    const key = pixTexture(scene, `reed_${r > 0.5 ? 1 : 0}`, () => reeds(r > 0.5 ? 1 : 0));
    breeze.sway(put(key, bottom, 2), key, { root: 4 });
  } else if (ch === 'l') {
    if (r > 0.34) put(pixTexture(scene, `lotus_${Math.floor(r * 13) % 5}`, () => lotus(Math.floor(r * 13) % 5)), -86, Math.round((hash(tx, ty, 97) - 0.5) * 20)).setFlipX(hash(tx, ty, 96) > 0.5);
  } else if (ch === 'y') put(pixTexture(scene, `moss_rock_${r > 0.5 ? 1 : 0}`, () => mossRock(r > 0.5 ? 1 : 0)), bottom);
  else if (ch === 'x') put(pixTexture(scene, `reef_${r > 0.5 ? 1 : 0}`, () => reef(r > 0.5 ? 1 : 0)), bottom - 10, -2);
  else return false;
  return true;
}

export function zonePropTexture(scene, type) {
  return PROPS[type] ? pixTexture(scene, `prop_${type}`, PROPS[type]) : null;
}

export const stiltTexture = (scene, b, tile, sign, signColors) => pixTexture(scene, `stilt_${b.name}_${b.x}`, () => stiltHouse(b, tile, sign, signColors));

/** Công trình làm cảnh (không có cửa vào): đình, nhà sàn, hải đăng; thuyền neo ở cầu tàu. */
export function drawScenery(scene, world, glows, glowTexture) {
  const s = world.tile_size;
  for (const b of world.scenery ?? []) {
    const bottom = (b.y + b.h) * s;
    const cx = (b.x + b.w / 2) * s;
    const key = {
      pavilion: () => pixTexture(scene, 'pavilion', () => pavilion(b.w * s)),
      stilt_house: () => stiltTexture(scene, b, s),
      lighthouse: () => pixTexture(scene, 'lighthouse', () => lighthouse(b.w * s)),
    }[b.type]?.();
    if (!key) continue;
    const img = scene.add.image(cx, bottom + 4, key).setOrigin(0.5, 1).setDepth(bottom);
    if (b.type !== 'lighthouse') {
      glows.push(scene.add.image(cx, bottom - 50, glowTexture).setDepth(9.6e5).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0));
      continue;
    }
    // Đèn biển quay: hai chùm sáng quét quanh ngọn tháp, chỉ sáng khi trời tối
    const top = bottom - img.height + 42;
    const beam = scene.add.graphics().setPosition(cx, top).setDepth(9.6e5).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
    beam.fillStyle(0xfff0b0, 0.22).fillTriangle(0, 0, 300, -44, 300, 44).fillTriangle(0, 0, -300, -44, -300, 44).fillStyle(0xfff6cf, 0.6).fillCircle(0, 0, 14);
    scene.tweens.add({ targets: beam, angle: 360, duration: 14000, repeat: -1 });
    glows.push(beam);
  }
  for (const m of world.moored ?? []) {
    const boat = new BoatSprite(scene, m.type, m.x * s, m.y * s);
    const tick = () => boat.place(m.x * s, m.y * s, 'right', 0.3);
    scene.events.on('update', tick);
    scene.events.once('shutdown', () => scene.events.off('update', tick));
  }
}
