// Nhà cao tầng, quầy hàng, màn hình quảng cáo, đèn giao thông của Thành phố Mây Xanh (pixel).
// Mỗi tòa trả kèm danh sách cửa sổ để cityView.js bật đèn dần từng ô khi trời tối.
import { Pix, hash, mix, pack, pixTexture, ramp } from './pixelKit.js';
import { PETALS, foliage } from './pixelProps.js';

const FLOOR = 16; // px mỗi tầng
const LOBBY = 34; // tầng trệt có cửa
const METAL = ramp('#b9b6cc');
const CREAM = ramp('#fff2dc');
const WOOD = ramp('#c98f62');
const PANE = ['#7fb4d8', '#a9d6ee', '#dff4fd'];
const DARK_PANE = '#6f93b4';

/** Cửa sổ tối đèn, ghi lại vị trí để thắp sau. */
function pane(p, wins, x, y, w, h, frame) {
  p.area(x, y, w, h, (ix, iy) => {
    if (ix === x || iy === y || ix === x + w - 1 || iy === y + h - 1) return frame;
    return ix - x + iy - y < 4 ? PANE[2] : iy < y + h / 2 ? PANE[0] : DARK_PANE;
  });
  wins.push([x + 1, y + 1, w - 2, h - 2]);
}

/** Cột chia đều: tâm của n cột trong bề ngang W. */
const columns = (W, pad, size) => {
  const n = Math.max(1, Math.floor((W - pad * 2) / size));
  return Array.from({ length: n }, (_, i) => Math.round(pad + ((i + 0.5) * (W - pad * 2)) / n));
};

function lobby(p, W, H, wall, roof, wins) {
  const cx = W / 2;
  const top = H - LOBBY;
  p.box(0, top, W, LOBBY, wall);
  p.area(1, top + 1, W - 2, 3, roof.b).area(1, top + 4, W - 2, 1, roof.o);
  for (const x0 of [6, W - 6 - Math.floor(cx - 26)]) pane(p, wins, x0, top + 9, Math.floor(cx - 26), 17, wall.o);
  p.box(cx - 16, top + 6, 32, LOBBY - 6, roof);
  p.area(cx - 13, top + 10, 26, LOBBY - 10, (x, y) => (x === cx - 1 || x === cx ? METAL.o : (x + y) % 14 < 3 ? PANE[2] : PANE[1]));
  p.area(cx - 4, H - 14, 2, 5, '#ffe08a').area(cx + 2, H - 14, 2, 5, '#ffe08a');
  p.area(2, H - 3, W - 4, 3, (x, y) => (Math.abs(x - cx) < 15 ? null : y === H - 3 ? METAL.l : METAL.d));
}

const STYLES = {
  /** Vách kính ghép ô, vệt phản chiếu chéo chạy suốt mặt nhà. */
  glass: { cap: 14, draw(p, W, H, top, wall, roof, wins) {
    const body = H - LOBBY - top;
    p.box(2, top, W - 4, body + 2, wall);
    for (let y = top + 4; y + 12 < H - LOBBY; y += FLOOR) {
      columns(W, 5, 13).forEach((cx) => {
        p.area(cx - 6, y, 12, 13, (x, iy) => {
          const g = (x * 1.2 + iy) % 120;
          return x === cx - 6 || iy === y ? mix(wall.b, '#ffffff', 0.45) : g > 44 && g < 60 ? PANE[2] : g > 66 && g < 72 ? PANE[1] : iy < y + 6 ? wall.l : wall.b;
        });
        wins.push([cx - 5, y + 1, 11, 11]);
      });
    }
    p.box(6, top - 6, W - 12, 8, roof).box(W / 2 - 14, top - 12, 28, 8, roof).area(W - 20, 0, 2, top - 6, METAL.o);
  } },
  /** Căn hộ: mỗi ô một ban công có lan can, chậu cây hoặc dây phơi đồ. */
  apartment: { cap: 10, draw(p, W, H, top, wall, roof, wins, t) {
    p.box(2, top, W - 4, H - LOBBY - top + 2, wall);
    let k = 0;
    for (let y = top + 3; y + 14 < H - LOBBY; y += FLOOR) {
      p.area(3, y + 13, W - 6, 1, wall.d);
      columns(W, 6, 30).forEach((cx, i) => {
        pane(p, wins, cx - 11, y, 9, 11, wall.o);
        pane(p, wins, cx + 1, y, 9, 13, wall.o);
        const r = hash(i + t.x, k++, 61);
        if (r > 0.66) ['#ff9fc0', '#fffaf0', '#8fc4f0', '#ffd76a'].forEach((c, n) => p.area(cx - 11 + n * 5, y + 5, 4, 5, c));
        p.area(cx - 13, y + 9, 26, 1, roof.o);
        p.area(cx - 13, y + 10, 26, 4, (x) => ((x - cx + 13) % 3 === 0 ? roof.d : roof.l));
        p.area(cx - 13, y + 14, 26, 1, roof.o);
        if (r < 0.4) p.stamp(cx - 12 + Math.floor(r * 40), y + 6, ['.g.g.', 'gGgGg', '.ggg.'], { g: '#62b46c', G: r > 0.2 ? '#ff9fc0' : '#8fd884' });
      });
    }
    p.box(0, top - 4, W, 7, roof).box(10, top - 10, 18, 8, CREAM);
  } },
  /** Khách sạn: vữa sáng, mái hiên từng cửa sổ, bảng hiệu dọc. */
  hotel: { cap: 18, draw(p, W, H, top, wall, roof, wins) {
    p.box(2, top, W - 4, H - LOBBY - top + 2, wall);
    let n = 0;
    for (let y = top + 4; y + 13 < H - LOBBY; y += FLOOR, n++) {
      columns(W - 22, 6, 18).forEach((cx) => {
        pane(p, wins, cx - 5, y + 2, 11, 11, roof.o);
        p.area(cx - 6, y, 13, 3, (x, iy) => (iy === y + 2 ? roof.d : (x - cx + 6) % 4 < 2 ? '#fffaf0' : roof.b));
      });
      if (n % 3 === 2) p.area(3, y + 14, W - 26, 2, wall.d);
    }
    const signH = Math.min(96, H - LOBBY - top - 12);
    p.box(W - 22, top + 8, 17, signH, roof).area(W - 20, top + 10, 13, signH - 4, mix(roof.b, '#3a2148', 0.35));
    for (let y = top + 14, i = 0; y < top + signH - 6; y += 12, i++) p.stamp(W - 18, y, i % 2 ? ['..y..', '.yyy.', 'yyyyy', '.yyy.', '.y.y.'] : ['.ww..', 'wwww.', 'wwwww', '.....'], { y: '#ffd76a', w: '#fffaf0' });
    p.box(0, top - 4, W, 7, roof);
    for (let x = 8; x < W - 8; x += 16) p.ball(x, top - 8, 4, 4, ramp('#ffe08a'));
    p.box(W / 2 - 20, top - 16, 40, 12, roof);
  } },
  /** Tháp đồng hồ: đá xếp, mặt đồng hồ lớn, mái nhọn. */
  clock: { cap: 44, draw(p, W, H, top, wall, roof, wins) {
    p.box(6, top + 4, W - 12, H - LOBBY - top, wall);
    p.area(7, top + 6, W - 14, H - LOBBY - top - 4, (x, y) => (y % 8 === 0 || (x + (Math.floor(y / 8) % 2) * 8) % 16 === 0 ? wall.d : null));
    for (const x of [2, W - 12]) p.box(x, top, 10, H - LOBBY - top + 2, wall);
    for (let y = top + 52; y + 14 < H - LOBBY; y += FLOOR) columns(W, 14, 22).forEach((cx) => {
      pane(p, wins, cx - 4, y, 9, 13, wall.o);
      p.area(cx - 2, y - 1, 5, 1, wall.o);
    });
    for (let i = 0; i < 38; i++) {
      const half = ((i + 2) / 40) * (W / 2);
      p.area(W / 2 - half, i + 4, half * 2, 1, (x) => (x < W / 2 - half + 2 ? roof.o : i % 7 === 6 ? roof.d : x < W / 2 ? roof.l : roof.b));
    }
    p.ball(W / 2, 5, 3, 3, ramp('#ffd76a')).box(0, top - 4, W, 8, roof);
    const r = Math.min(20, W / 2 - 22);
    p.ball(W / 2, top + 26, r, r, roof).ball(W / 2, top + 26, r - 3, r - 3, ramp('#fff8e6'), false);
    for (let a = 0; a < 12; a++) p.area(W / 2 - 1 + Math.round(Math.sin((a / 6) * Math.PI) * (r - 5)), top + 25 - Math.round(Math.cos((a / 6) * Math.PI) * (r - 5)), 2, 2, '#5c4b78');
  } },
  /** Nhà vườn: lùi dần theo bậc, mỗi bậc và sân thượng trồng cây. */
  garden: { cap: 24, draw(p, W, H, top, wall, roof, wins, t) {
    const body = H - LOBBY - top;
    const step = Math.round(body / 3 / FLOOR) * FLOOR;
    const tiers = [[20, top, step], [10, top + step, step], [2, top + step * 2, body - step * 2 + 2]];
    for (const [inset, y0, h] of tiers) {
      p.box(inset, y0, W - inset * 2, h, wall);
      for (let y = y0 + 5; y + 11 < y0 + h; y += FLOOR) columns(W - inset * 2, 4, 20).forEach((cx) => pane(p, wins, inset + cx - 7, y, 14, 10, roof.o));
    }
    tiers.forEach(([inset, y0], i) => {
      p.box(inset - 2, y0 - 3, W - inset * 2 + 4, 6, roof);
      const spots = [];
      const from = i ? tiers[i - 1][0] : W / 2;
      for (let x = inset + 2; x < (i ? from : W - inset); x += 8) spots.push([x, y0 - 6, 5 + (hash(x, i, t.x) > 0.5 ? 2 : 0)]);
      if (i) for (const [x, y, r] of [...spots]) spots.push([W - x, y, r]);
      foliage(p, spots, i % 2 ? '#8fd08a' : '#6fbf7c', t.x + i);
      spots.forEach(([x, y], n) => n % 2 && p.stamp(x - 1, y - 2, ['.p.', 'pyp', '.p.'], { p: PETALS[n % 4], y: '#ffc94d' }));
      for (let x = inset + 4; x < W - inset - 4; x += 12) if (hash(x, i, 62) > 0.45) p.area(x, y0 + 2, 1, 5 + Math.floor(hash(x, i, 63) * 6), '#5fae6c');
    });
    foliage(p, [[W / 2 - 8, top - 14, 8], [W / 2 + 8, top - 13, 7]], '#86cf84', 5);
  } },
  /** Tháp Mây: thân trắng tím thon dần, đỉnh là cụm mây ôm đài ngắm cảnh. */
  cloud: { cap: 58, draw(p, W, H, top, wall, roof, wins) {
    const inset = (y) => Math.round(26 - 22 * ((y - top) / (H - LOBBY - top)) ** 0.6);
    p.area(0, top, W, H - LOBBY - top + 2, (x, y) => {
      const i = inset(y);
      if (x < i || x >= W - i) return null;
      if (x === i || x === W - i - 1) return wall.o;
      const u = (x - i) / (W - 2 * i);
      return u < 0.06 ? wall.h : u > 0.88 ? wall.d : wall.b;
    });
    for (let y = top + 5; y + 12 < H - LOBBY; y += FLOOR) {
      const i = inset(y) + 5;
      p.area(i - 4, y + 12, W - i * 2 + 8, 2, roof.l);
      columns(W - i * 2, 0, 16).forEach((cx) => pane(p, wins, i + cx - 7, y, 14, 11, roof.d));
    }
    const white = ramp('#fdfaff');
    p.box(8, top - 8, W - 16, 10, roof);
    for (const [x, y, r] of [[26, top - 16, 13], [W - 26, top - 16, 13], [W / 2, top - 22, 20], [44, top - 24, 14], [W - 44, top - 24, 14]]) p.ball(x, y, r * 1.3, r, white, false);
    p.area(W / 2 - 34, top - 18, 68, 9, (x, y) => (x % 9 === 0 || y === top - 18 || y === top - 10 ? roof.o : PANE[x % 9 < 4 ? 2 : 1]));
    wins.push([W / 2 - 33, top - 17, 66, 7]);
    p.area(W / 2 - 1, 4, 3, top - 44, (x) => (x === W / 2 - 1 ? METAL.l : METAL.o)).ball(W / 2 + 0.5, 4, 4, 4, ramp('#ffd76a'));
  } },
};

const cache = new Map();

/** Hình một tòa nhà cao tầng. @returns {{key: string, windows: number[][], w: number, h: number}} */
export function towerArt(scene, t, tile) {
  const key = `tower_${t.name}`;
  let art = cache.get(key);
  if (!art) {
    const style = STYLES[t.style];
    const W = t.w * tile;
    const H = t.floors * FLOOR + LOBBY + style.cap;
    const p = new Pix(W, H);
    const windows = [];
    const [wall, roof] = [ramp(t.wall), ramp(t.roof)];
    style.draw(p, W, H, style.cap, wall, roof, windows, t);
    lobby(p, W, H, wall, roof, windows);
    art = { key, windows, w: W, h: H, canvas: p.canvas() };
    cache.set(key, art);
  }
  pixTexture(scene, key, () => ({ canvas: () => art.canvas }));
  return art;
}

/* ---------------- Phố ẩm thực ---------------- */
const GOODS = {
  noodle: ['.kkk.', 'ryryr', 'rrrrr', '.rrr.'],
  grill: ['b.o.b', 'bobob', 'bobob', '..b..'],
  icecream: ['.pp..', 'pwpp.', '.oo..', '..o..'],
  bun: ['.www.', 'wwwww', 'wwwww', '.bbb.'],
  fruit: ['.r.g.', 'rryyg', 'wwwww', '.www.'],
  fish: ['ob.bo', '.oob.', 'wwwww', '.www.'],
  cake: ['ooooo', 'oyryo', 'ogyoo', 'ooooo'],
  soup: ['.ggg.', 'ypypy', 'wwwww', '.www.'],
};
const GOOD_COLORS = { r: '#ee6a7c', y: '#ffd76a', o: '#e0a064', b: '#a8704c', p: '#ff9fc0', w: '#fffaf0', g: '#72bd78', k: '#dcd6e8' };

/** Quầy ăn vặt: mái bạt sọc, quầy gỗ bày món, bảng tên món treo giữa. */
export function stallTexture(scene, st, tile) {
  return pixTexture(scene, `stall_${st.kind}`, () => {
    const W = st.w * tile;
    const H = 66;
    const p = new Pix(W, H);
    const c = ramp(st.color);
    for (const x of [3, W - 7]) p.area(x, 16, 4, H - 20, (ix) => (ix === x ? WOOD.l : WOOD.d));
    p.area(7, 24, W - 14, 18, mix(c.b, '#4a3458', 0.55));
    p.box(1, 40, W - 2, 24, WOOD).area(2, 48, W - 4, 2, WOOD.d).area(2, 56, W - 4, 2, WOOD.d).area(2, 41, W - 4, 3, CREAM.b);
    for (let x = 6; x < W - 9; x += 8) p.stamp(x, 37, GOODS[st.kind], GOOD_COLORS);
    for (let y = 4; y < 22; y++) {
      const i = Math.max(0, 5 - Math.floor((y - 4) / 3));
      p.area(i, y, W - i * 2, 1, (x) => (y === 4 || x === i || x === W - i - 1 ? c.o : Math.floor(x / 8) % 2 ? '#fffaf0' : y < 9 ? c.l : c.b));
    }
    for (let x = 0; x < W; x++) if (x % 8 > 0 && x % 8 < 7) p.set(x, 22, Math.floor(x / 8) % 2 ? '#e8dccb' : c.d);
    p.ball(W / 2, 50, 8, 8, CREAM).stamp(W / 2 - 3, 48, GOODS[st.kind], GOOD_COLORS);
    return p.shadow(W / 2, H - 2, W / 2, 2);
  });
}

/** Dây đèn lồng võng xuống giữa hai cột; trả về vị trí từng chiếc để thắp sáng. */
export function lanternString(scene, width) {
  const key = `lanterns_${width}`;
  const bulbs = [];
  for (let x = 18; x < width - 12; x += 30) bulbs.push([x, Math.round(8 + Math.sin((x / width) * Math.PI) * 12), bulbs.length % 3]);
  pixTexture(scene, key, () => {
    const p = new Pix(width, 54);
    for (const x of [0, width - 3]) p.area(x, 2, 3, 52, (ix) => (ix === x ? WOOD.l : WOOD.d));
    for (let x = 0; x < width; x++) p.set(x, Math.round(4 + Math.sin((x / width) * Math.PI) * 12), '#6a4a5c');
    for (const [x, y, c] of bulbs) {
      p.area(x - 2, y, 5, 2, '#6a4a5c').ball(x + 0.5, y + 8, 7, 6, ramp(['#f2616c', '#ffb347', '#ff9fc0'][c]));
      p.area(x - 2, y + 14, 5, 2, '#6a4a5c').area(x, y + 16, 1, 4, '#ffd76a');
    }
    return p;
  });
  return { key, bulbs };
}

/** Khung màn hình quảng cáo lớn ở trung tâm. */
export function screenTexture(scene, w) {
  return pixTexture(scene, 'ad_screen', () => {
    const p = new Pix(w, 112);
    for (const x of [14, w - 20]) p.area(x, 74, 6, 36, (ix) => [METAL.l, METAL.b, METAL.b, METAL.d, METAL.o, METAL.o][ix - x]);
    p.box(8, 102, w - 16, 9, METAL).box(0, 0, w, 78, ramp('#6a5f8c'));
    return p.area(5, 5, w - 10, 68, '#2c2748').shadow(w / 2, 109, w / 2 - 4, 2);
  });
}

/** Các hình quảng cáo lần lượt chiếu trên màn hình (80×64 mỗi hình). */
const ADS = [
  ['#ffd3e4', ['...ppp...', '..pwppp..', '..ppppp..', '..ooooo..', '...ooo...', '....o....']],
  ['#c8ecff', ['..uuuuu..', '.uwwwwwu.', '.uwwwwwu.', '.uuuuuuu.', '..k...k..']],
  ['#fff0b8', ['.....r...', '....r....', '.wwwwwww.', '..ooooo..', '..okoko..', '...kok...']],
  ['#d8f4d4', ['...uuu...', 'u.uuuuuu.', 'uuuuuuwku', 'u.uuuuuu.', '...uuu...']],
];
const AD_COLORS = { r: '#ee6a7c', p: '#ff7fb0', o: '#d08a4c', u: '#4a9ad0', k: '#5c4b78', w: '#ffffff' };
export function adTexture(scene, w, i) {
  const n = i % ADS.length;
  return pixTexture(scene, `ad_${n}`, () => {
    const p = new Pix(w - 10, 68);
    const [bg, stamp] = ADS[n];
    p.area(0, 0, p.w, p.h, (x, y) => ((x + y) % 20 < 10 ? bg : mix(bg, '#ffffff', 0.35)));
    const k = 5;
    const x0 = Math.floor((p.w - stamp[0].length * k) / 2);
    const y0 = Math.floor((p.h - stamp.length * k) / 2);
    stamp.forEach((row, j) => [...row].forEach((ch, q) => AD_COLORS[ch] && p.area(x0 + q * k, y0 + j * k, k, k, AD_COLORS[ch])));
    return p;
  });
}

/** Cột đèn giao thông (ba bóng tắt; bóng sáng vẽ chồng lên sau). */
export const trafficLightTexture = (scene) => pixTexture(scene, 'traffic_light', () => {
  const p = new Pix(18, 60);
  p.area(7, 26, 4, 30, (x) => [METAL.l, METAL.b, METAL.d, METAL.o][x - 7]).box(4, 53, 10, 5, METAL);
  p.box(2, 0, 14, 30, ramp('#5c5478'));
  for (const y of [6, 14, 22]) p.ball(9, y + 0.5, 3.4, 3.4, ramp('#4a4464'));
  return p.shadow(9, 57, 8, 2);
});

/* ---------------- Tuyết trên mái ---------------- */
/** Lớp tuyết phủ mọi mép trên của một hình đã có (mái nhà, quầy, cây). */
export function snowCap(scene, key) {
  const out = `${key}_snow`;
  if (scene.textures.exists(out)) return out;
  const src = scene.textures.get(key).getSourceImage();
  const p = new Pix(src.width, src.height);
  const raw = src.getContext('2d').getImageData(0, 0, src.width, src.height).data;
  const solid = (x, y) => raw[(y * src.width + x) * 4 + 3] > 200;
  for (let x = 0; x < src.width; x++) {
    for (let y = 0; y < src.height; y++) {
      if (!solid(x, y)) continue;
      const deep = 4 + Math.round(hash(x >> 2, 3, 71) * 4);
      for (let i = 0; i < deep && solid(x, y + i); i++) p.data[(y + i) * p.w + x] = pack(i < deep - 2 ? '#ffffff' : i === deep - 1 ? '#b9cdea' : '#e2ecfa');
      break;
    }
  }
  scene.textures.addCanvas(out, p.canvas()).setFilter(Phaser.Textures.FilterMode.NEAREST);
  return out;
}
