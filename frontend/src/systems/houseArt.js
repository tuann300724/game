// Vẽ ngoại thất nhà theo mẫu (nhà gỗ, cấp 4, hai tầng, biệt thự) + quầng sáng cửa sổ ban đêm + biển "Bán".
import { Pix, hash, mix, pixTexture, ramp } from './pixelKit.js';

/** Bản vẽ theo lưới pixel của bản đồ nên hiển thị đúng cỡ gốc. */
export const HOUSE_SCALE = 1;

const WOOD = ramp('#c98f62');
const STONE = ramp('#d8cbd2');
const TRIM = ramp('#fff4e2');
const FLOWERS = ['#ff8fab', '#ffd166', '#ffffff', '#cfb4ff'];

/** Kích thước bản vẽ nhà (px) cho lô rộng `lotW` ô; thân nhà luôn cao 2 ô ở mặt đất. */
export function houseArtSize(style, lotW, tile = 32) {
  const w = lotW * tile + 8;
  const extra = { cabin: 50, cottage: 56, twostory: 98, villa: 112 }[style] ?? 50;
  return { w, h: 2 * tile + extra };
}

const upperHeight = (style) => ({ twostory: 42, villa: 48 }[style] ?? 0);

/** Danh sách cửa sổ (x, y, w, h) theo kiểu nhà — dùng chung cho tranh nhà và quầng sáng ban đêm. */
function windows(style, W, H, tile) {
  const bodyTop = H - 2 * tile;
  const list = [];
  const perSide = Math.max(1, Math.floor((W / 2 - 22) / 46));
  const gap = (W / 2 - 22) / perSide;
  for (let i = 0; i < perSide; i++) {
    const x = Math.round(4 + gap * (i + 0.5) - 8);
    for (const wx of [x, W - 16 - x]) {
      list.push([wx, bodyTop + 22, 16, 16]);
      if (upperHeight(style)) list.push([wx, bodyTop - upperHeight(style) + 14, 16, 16]);
    }
  }
  if (upperHeight(style)) list.push([W / 2 - 8, bodyTop - upperHeight(style) + 14, 16, 16]);
  return list;
}

/** Tường: 'logs' thân gỗ ngang, 'plaster' vữa có vài viên gạch lộ. */
export function drawWall(p, x0, y0, w, h, color, kind) {
  const r = ramp(color);
  const soft = mix(color, '#a9789c', 0.14);
  const seam = mix(color, '#8a5a78', 0.26);
  p.area(x0, y0, w, h, (x, y) => {
    const l = x - x0;
    const t = y - y0;
    if (l === 0 || l === w - 1) return r.o;
    if (t < 4) return r.d; // bóng mái đổ xuống
    if (kind === 'logs') return t % 8 === 7 ? r.d : t % 8 === 0 ? r.h : t % 8 === 6 || hash(x >> 3, y, 1) > 0.93 ? soft : r.b;
    const brick = hash(Math.floor((x + (t >> 2 & 1) * 4) / 8), t >> 2, 2) > 0.93;
    if (brick) return t % 4 === 3 || (x + (t >> 2 & 1) * 4) % 8 === 7 ? seam : soft;
    return l < 3 ? r.h : l > w - 5 ? soft : r.b;
  });
  // Cột góc
  for (const x of [x0, x0 + w - 5]) p.area(x, y0 + 4, 5, h - 4, (ix) => (ix === x || ix === x + 4 ? WOOD.o : ix === x + 1 ? WOOD.l : WOOD.b));
}

/** Mái ngói vảy hình thang: rộng ở dưới, thu vào `inset` px ở nóc. */
export function drawRoof(p, x0, y0, w, h, inset, color) {
  const r = ramp(color);
  const deep = mix(color, '#553070', 0.4);
  p.area(x0, y0, w, h, (x, y) => {
    const t = (y - y0) / (h - 1);
    const left = x0 + Math.round(inset * (1 - t));
    const right = x0 + w - 1 - Math.round(inset * (1 - t));
    if (x < left || x > right) return null;
    if (x === left || x === right || y === y0 || y === y0 + h - 1) return r.o;
    if (y < y0 + 4) return y === y0 + 1 ? r.h : r.l; // nóc
    if (y > y0 + h - 5) return y === y0 + h - 4 ? '#fffaf0' : TRIM.d; // diềm trắng
    const row = Math.floor((y - y0) / 6);
    const a = (y - y0) % 6;
    const b = (x + (row & 1) * 4) % 8;
    if (a === 5 || (a === 4 && (b === 0 || b === 7))) return deep;
    if (b === 7) return r.d;
    const v = hash(Math.floor((x + (row & 1) * 4) / 8), row, 3);
    if (a === 0) return r.d;
    return a === 1 && b > 0 && b < 5 ? r.l : v > 0.85 ? r.l : v < 0.15 || x > right - 6 ? r.d : r.b;
  });
}

/** Đầu hồi tam giác nhô ra phía trước, có cửa sổ tròn. */
function drawGable(p, cx, top, half, h, wall, roof) {
  const r = ramp(roof);
  const wr = ramp(wall);
  p.area(cx - half - 3, top, half * 2 + 6, h, (x, y) => {
    const d = Math.abs(x + 0.5 - cx) - ((y - top) / h) * half;
    if (d > 3) return null;
    if (d > 2) return r.o;
    if (d > -2) return x < cx ? r.l : r.b;
    if (d > -3.2) return r.o;
    return d > -5 ? wr.d : wr.b;
  });
  if (h > 20) {
    p.ball(cx, top + h * 0.66, 5, 5, TRIM);
    p.area(cx - 3, top + h * 0.66 - 3, 6, 6, (x, y) => (x === Math.floor(cx) || y === Math.floor(top + h * 0.66) ? '#fffaf0' : '#8fd4ee'));
  }
}

export function drawWindow(p, x, y, w, h, roof, flowers) {
  const s = ramp(mix(roof, '#ffffff', 0.12));
  for (const sx of [x - 5, x + w]) p.area(sx, y, 5, h, (ix, iy) => (ix === sx || ix === sx + 4 || iy === y || iy === y + h - 1 ? s.o : (iy - y) % 3 === 0 ? s.d : s.b));
  p.area(x, y, w, h, (ix, iy) => {
    const l = ix - x;
    const t = iy - y;
    if (l === 0 || t === 0 || l === w - 1 || t === h - 1) return TRIM.o;
    if (l === 1 || t === 1 || l === w - 2 || t === h - 2 || l === w / 2 || t === h / 2) return '#fffaf0';
    const g = l + t;
    return g > 9 && g < 13 ? '#e8fbff' : t < h / 2 ? '#8fd4ee' : '#aee4f5';
  });
  if (!flowers) return;
  p.area(x - 2, y + h - 3, w + 4, 4, (ix, iy) => (hash(ix, iy, 5) > 0.25 ? (hash(ix, iy, 6) > 0.5 ? '#8fd07f' : '#5fa565') : null));
  for (let i = 0; i < 5; i++) p.area(x - 1 + i * 4, y + h - 4 + (i % 2), 2, 2, FLOWERS[i % 4]);
  p.box(x - 3, y + h, w + 6, 5, WOOD);
}

export function drawDoor(p, cx, bottom) {
  p.area(cx - 11, bottom - 32, 22, 32, (x, y) => {
    const l = Math.abs(x + 0.5 - cx);
    const t = y - (bottom - 32);
    const arch = t < 9 ? Math.sqrt(Math.max(0, 121 - ((9 - t) * 1.22) ** 2)) : 11;
    if (l > arch) return null;
    if (l > arch - 1 || t === 0) return WOOD.o;
    if (l > arch - 3 || t < 3) return '#fff0d8';
    if (l > arch - 4) return WOOD.o;
    return (x - cx + 20) % 5 === 0 ? WOOD.d : t < 8 ? WOOD.l : WOOD.b;
  });
  p.area(cx - 3, bottom - 25, 6, 7, (x, y) => (x === cx - 3 || x === cx + 2 || y === bottom - 25 || y === bottom - 19 ? WOOD.o : '#bfeaf7'));
  p.area(cx + 4, bottom - 14, 2, 2, '#ffd76a');
}

/** Mái hiên sọc. */
function drawAwning(p, x0, y0, w, color) {
  const r = ramp(color);
  p.area(x0, y0, w, 11, (x, y) => {
    const t = y - y0;
    const stripe = Math.floor((x - x0) / 5) & 1;
    const b = (x - x0) % 5;
    if (t > 8 && (t === 10 ? b === 0 || b === 4 : false)) return null;
    if (t === 0 || t === 10 || x === x0 || x === x0 + w - 1) return r.o;
    if (t === 7) return stripe ? TRIM.d : r.d;
    return stripe ? '#fffaf0' : t < 3 ? r.l : r.b;
  });
}

function drawChimney(p, x, y, h) {
  const r = ramp('#e2a08e');
  p.area(x, y + 4, 12, h, (ix, iy) => (ix === x || ix === x + 11 ? r.o : iy % 4 === 0 || (ix + (iy >> 2 & 1) * 3) % 6 === 0 ? r.d : ix < x + 4 ? r.l : r.b));
  p.box(x - 2, y, 16, 5, STONE);
}

function drawFoundation(p, x0, y0, w) {
  p.area(x0, y0, w, 7, (x, y) => (y === y0 + 6 || x === x0 || x === x0 + w - 1 ? STONE.o : (x + Math.floor(hash(x >> 4, 1, 7) * 3)) % 9 === 0 ? STONE.d : y === y0 ? STONE.h : STONE.b));
}

function bush(p, cx, cy) {
  p.ball(cx, cy, 6, 5.5, ramp('#7cc878'));
  [[-3, -1], [2, -3], [3, 2]].forEach(([dx, dy], i) => p.area(cx + dx, cy + dy, 2, 2, FLOWERS[i]));
}

/** Căn nhà của người chơi. Trả về Pix kích thước houseArtSize(). */
function buildHouse(style, lotW, colors, tile = 32) {
  const { w: W, h: H } = houseArtSize(style, lotW, tile);
  const wall = colors.wall_color;
  const roof = colors.roof_color;
  const p = new Pix(W, H);
  const bodyTop = H - 2 * tile;
  const up = upperHeight(style);
  const roofBottom = bodyTop - up + 8;
  const villa = style === 'villa';
  const roofTop = villa ? 12 : 8;
  drawWall(p, 4, bodyTop - up, W - 8, 2 * tile + up, wall, style === 'cabin' ? 'logs' : 'plaster');
  if (up) p.area(2, bodyTop + 2, W - 4, 5, (x, y) => (y === bodyTop + 2 ? TRIM.h : y === bodyTop + 6 ? TRIM.o : x % 12 < 2 ? TRIM.d : TRIM.b));
  drawFoundation(p, 4, H - 7, W - 8);
  drawChimney(p, W - 46, 1, 26);
  drawRoof(p, 0, roofTop, W, roofBottom - roofTop, 18, roof);
  for (const [x, y, w, h] of windows(style, W, H, tile)) drawWindow(p, x, y, w, h, roof, true);
  if (villa) {
    // Hai tháp hai bên
    for (const x of [0, W - 34]) {
      drawWall(p, x, bodyTop - up, 34, 2 * tile + up, mix(wall, '#ffffff', 0.3), 'plaster');
      drawFoundation(p, x, H - 7, 34);
      drawRoof(p, x, 2, 34, bodyTop - up + 4, 16, roof);
      for (const y of [bodyTop - up + 16, bodyTop + 22]) drawWindow(p, x + 9, y, 16, 16, roof, true);
    }
  }
  const gh = Math.min(roofBottom - roofTop - 2, 42);
  drawGable(p, W / 2, roofBottom - gh, Math.round(gh * 0.85), gh, wall, roof);
  p.area(W / 2 - 15, H - 3, 30, 3, (_x, y) => (y === H - 3 ? STONE.h : STONE.d));
  drawDoor(p, W / 2, H - 2);
  drawAwning(p, W / 2 - 18, H - 43, 36, roof);
  bush(p, W / 2 - 20, H - 7);
  bush(p, W / 2 + 20, H - 7);
  return p;
}

/* ------------------------ Cửa tiệm ở Sảnh chính ------------------------ */
/** Biểu tượng 9×9 trên biển hiệu; chữ cái tra ở SIGN_COLORS. */
export const SIGNS = {
  'Nhà Trưởng Làng': ['..r...r..', '.rrr.rrr.', 'rrrrrrrrr', 'rrrrrrrrr', '.rrrrrrr.', '..rrrrr..', '...rrr...', '....r....'],
  'Tạp Hóa Làng': ['..bbbbb..', '..b...b..', '.yyyyyyy.', '.yoyoyoy.', '.yyyyyyy.', '.yoyoyoy.', '..yyyyy..'],
  'Tiệm Cá': ['...uuu...', 'u.uuuuuu.', 'uuuuuuwku', 'uuuuuuuuu', 'u.uuuuuu.', '...uuu...'],
  'Xưởng Mộc': ['.kkkkkk..', '.kkkkkkk.', '.kkkkkk..', '...bb....', '...bb....', '...bb....', '...bb....', '...bb....'],
  'Lò Rèn': ['kkkkkkkkk', '.kkkkkkk.', '...kkk...', '...kkk...', '..kkkkk..', '.kkkkkkk.'],
  'Tiệm Sách': ['.........', 'uuuu.uuuu', 'uwwwuwwwu', 'uwwwuwwwu', 'uwwwuwwwu', 'uuuuuuuuu'],
  'Tiệm Thú Cưng': ['..b...b..', '.bb...bb.', 'b.......b', 'bb.bbb.bb', '..bbbbb..', '.bbbbbbb.', '.bbb.bbb.'],
  'Tiệm Bánh Ngọt': ['....r....', '...pwp...', '..ppppp..', '.ppwpppp.', '.ppppwpp.', '..ooooo..', '..oyoyo..', '...ooo...'],
  'Quán Trà Sữa': ['.....r...', '....r....', '.wwwwwww.', '..ooooo..', '..ooooo..', '..okoko..', '...kok...'],
  'Bưu Điện': ['.........', 'kkkkkkkkk', 'kwkwwwkwk', 'kwwkwkwwk', 'kwwwrwwwk', 'kwwwwwwwk', 'kkkkkkkkk'],
  'Thư Viện': ['rr.uu.gg.', 'rr.uu.gg.', 'rryuuygg.', 'rryuuyggo', 'rryuuyggo', 'rryuuyggo', 'bbbbbbbbb'],
  'Tiệm Đồ Chơi': ['.bb...bb.', '.bbbbbbb.', '.bkbbbkb.', '.bbbkbbb.', '..bbbbb..', '.bbwwwbb.', '.bbwwwbb.', '.bb...bb.'],
  'Quán Mì': ['...b..b..', '...b.b...', '.yyyyyyy.', 'rrrrrrrrr', 'rwrwrwrwr', '.rrrrrrr.', '..rrrrr..'],
  'Tiệm Hoa': ['..pp.pp..', '.pppyppp.', '..pyyyp..', '.pppyppp.', '..ppgpp..', '.g..g..g.', '..ggggg..', '....g....'],
  'Quán Kem': ['...ppp...', '..pwppp..', '..ppppp..', '..ooooo..', '..oyoyo..', '...ooo...', '...oyo...', '....o....'],
  'Khách Sạn Mây': ['...uuu...', '..uwwwu..', '.uwwwwuu.', 'uwwwwwwwu', 'uwwwwwwwu', '.uuuuuuu.'],
  'Nhà Thuốc': ['...ggg...', '...ggg...', '...ggg...', 'ggggggggg', 'ggggggggg', 'ggggggggg', '...ggg...', '...ggg...', '...ggg...'],
  'Trạm Xe Làng': ['.yyyyyyy.', 'yuuyuuyuu', 'yuuyuuyuu', 'yyyyyyyyy', 'ywwwwwwwy', 'yyyyyyyyy', '.kk...kk.', '.kk...kk.'],
  'Ga Mây Xanh': ['..uuuuu..', '.uwwwwwu.', '.uwwwwwu.', '.uuuuuuu.', '.uyuuuyu.', '.uuuuuuu.', '..k...k..', '.k.....k.'],
  'Lumi Basic': ['....y....', '.y..y..y.', '..yyyyy..', '.yyywyyy.', 'yyywwwyyy', '.yyywyyy.', '..yyyyy..', '.y..y..y.', '....y....'],
  'Nova Street': ['....o....', '...ooo...', '...ooo...', 'ooooooooo', '.ooooooo.', '..ooooo..', '.ooo.ooo.', '.o.....o.'],
  'Hana Mode': ['..pp.pp..', '.pppyppp.', '..pyyyp..', '.pppyppp.', '..pp.pp..', '....g....', '..g.g.g..', '...ggg...'],
  'Atlas Outdoor': ['....w....', '...www...', '...gwg.w.', '..ggggwww', '..gggggwg', '.gggggggg', 'ggggggggg'],
  'Kéo Vàng Salon': ['.k.....k.', '..k...k..', '...k.k...', '....y....', '..yyyyy..', '.yy...yy.', 'y.y...y.y', '.yy...yy.'],
  'Nhà Thuốc Mây Xanh': ['...uuu...', '...uuu...', '...uuu...', 'uuuuuuuuu', 'uuuuuuuuu', 'uuuuuuuuu', '...uuu...', '...uuu...', '...uuu...'],
  'Bưu Cục Mây': ['kkkkkkkkk', 'kbbykybbk', 'kbbykybbk', 'kyyykyyyk', 'kkkkkkkkk', 'kbbykybbk', 'kbbykybbk', 'kkkkkkkkk'],
  'Tiệm Trà Mây': ['.....u...', '....u....', '.wwwwwww.', '..ppppp..', '..pwpwp..', '..okoko..', '...kok...'],
  'Bến Đò Sương Lam': ['....b....', '...bb....', '..wbww...', '.wwbwww..', '....b....', 'kkkkkkkkk', '.kkkkkkk.', 'u..u.u..u'],
  'Chợ Nổi Sen Hồng': ['....p....', '.p.ppp.p.', 'ppppppppp', '.ppyyypp.', '..pyyyp..', '.ggggggg.', 'ggggggggg', '.ggg.ggg.'],
  'Trạm Cảng Hải Đăng': ['...yyy...', '..yyyyy..', '...rrr...', '...www...', '...rrr...', '..wwwww..', '..rrrrr..', '.kkkkkkk.'],
  'Tiệm Cần Câu Hải Đăng': ['.......bk', '......b.k', '.....b..k', '....b...k', '...b....k', '..b...uuk', '.b...uuuu', 'b.....uu.'],
  'Bến Thuê Thuyền': ['....k....', '...kwk...', '....k....', '.k..k..k.', 'kkk.k.kkk', '.k..k..k.', '.kk.k.kk.', '..kkkkk..'],
  'Quán Gió Biển': ['..w...w..', '...w.w...', '.ooooooo.', '.ooooooo.', '.oooooook', '.oooooook', '..ooooo..', '.kkkkkkk.'],
  'Nhà Thuốc Cảng': ['...ggg...', '...ggg...', 'ggggggggg', 'ggggggggg', '...ggg...', '...ggg...', 'u.u.u.u.u', '.u.u.u.u.'],
  'Nhà Hàng Biển': ['r.......r', 'rr.k.k.rr', '.r.r.r.r.', '.rrrrrrr.', '..rrrrr..', '.r.rrr.r.', 'r..r.r..r'],
};
export const SIGN_COLORS = { r: '#ee6a7c', p: '#ff9fc0', y: '#ffd76a', o: '#e0a064', b: '#a8704c', u: '#6fb4e4', g: '#72bd78', k: '#5c4b78', w: '#ffffff' };

/** Nhà/tiệm trong làng: mặt tiền gỗ hoặc vữa, mái ngói, mái hiên sọc và biển hiệu vẽ biểu tượng nghề. */
export function shopTexture(scene, b, tile) {
  return pixTexture(scene, `shop_${b.name}`, () => {
    const W = b.w * tile + 8;
    const wallH = b.h * tile;
    const roofH = 46;
    const H = wallH + roofH - 4;
    const p = new Pix(W, H);
    const kind = hash(b.x, b.y, 8) > 0.5 ? 'logs' : 'plaster';
    drawWall(p, 5, H - wallH, W - 10, wallH, b.wall, kind);
    drawFoundation(p, 5, H - 7, W - 10);
    drawChimney(p, shopChimneyX(b, W) - 6, 0, 20);
    drawRoof(p, 0, 6, W, roofH, 14, b.roof);
    for (const x of [13, W - 29]) drawWindow(p, x, H - wallH + 24, 16, 16, b.roof, true);
    drawDoor(p, W / 2, H - 1);
    drawAwning(p, W / 2 - 18, H - 42, 36, b.roof);
    // Biển hiệu tròn giữa mái
    p.ball(W / 2, 27, 11, 11, ramp('#fff4e2'));
    p.area(W / 2 - 8, 19, 16, 16, (x, y) => ((x + 0.5 - W / 2) ** 2 + (y + 0.5 - 27) ** 2 < 72 ? '#fffaf0' : null));
    const sign = SIGNS[b.name] ?? SIGNS['Nhà Trưởng Làng'];
    p.stamp(W / 2 - 4, 27 - Math.floor(sign.length / 2), sign, SIGN_COLORS);
    bush(p, W / 2 - 18, H - 6);
    bush(p, W / 2 + 18, H - 6);
    return p;
  });
}

/** Tâm ống khói cửa hàng (px từ mép trái tranh rộng W). */
export const shopChimneyX = (b, W) => (hash(b.x, b.y, 9) > 0.5 ? W - 24 : 24);

/** Quầng sáng vàng ở các cửa sổ (đặt chồng lên nhà với blend ADD vào ban đêm). */
export function drawHouseGlow(ctx, style, lotW, tile = 32) {
  const { w: W, h: H } = houseArtSize(style, lotW, tile);
  for (const [wx, wy, ww, wh] of windows(style, W, H, tile)) {
    const cx = wx + ww / 2;
    const cy = wy + wh / 2;
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, 22);
    g.addColorStop(0, 'rgba(255, 205, 110, 0.75)');
    g.addColorStop(0.4, 'rgba(255, 190, 90, 0.3)');
    g.addColorStop(1, 'rgba(255, 190, 100, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - 24, cy - 24, 48, 48);
    ctx.fillStyle = 'rgba(255, 214, 120, 0.8)';
    ctx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
  }
}

/** Texture nhà theo kiểu + màu (cache theo key). */
export function houseTexture(scene, style, lotW, colors) {
  return pixTexture(scene, `hx_${style}_${lotW}_${colors.wall_color}_${colors.roof_color}`, () => buildHouse(style, lotW, colors));
}

export function houseGlowTexture(scene, style, lotW) {
  const key = `hglow_${style}_${lotW}`;
  if (scene.textures.exists(key)) return key;
  const { w, h } = houseArtSize(style, lotW);
  const tex = scene.textures.createCanvas(key, w, h);
  drawHouseGlow(tex.getContext(), style, lotW);
  tex.refresh();
  return key;
}

/** dataURL xem trước căn nhà (dùng trong bảng mua nhà / ngoại thất). */
export function housePreview(style, lotW, colors, maxW = 150) {
  const src = buildHouse(style, lotW, colors).canvas();
  // Giữ đủ điểm ảnh cho màn hình nét cao, trình duyệt tự thu về đúng cỡ
  const k = Math.max(1, Math.round((maxW * 2) / src.width));
  const c = document.createElement('canvas');
  c.width = src.width * k;
  c.height = src.height * k;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL();
}

export function saleSignTexture(scene) {
  return pixTexture(scene, 'sale_sign', () => {
    const p = new Pix(40, 40);
    p.box(18, 20, 5, 19, WOOD).box(3, 4, 34, 18, TRIM);
    p.stamp(9, 9, ['rrr..rr..r..r', 'r..r.r.r.rr.r', 'rrr..rrr.r.rr', 'r..r.r.r.r..r', 'rrr..r.r.r..r'], { r: '#e2627f' });
    return p.shadow(20, 37, 8, 2.4);
  });
}
