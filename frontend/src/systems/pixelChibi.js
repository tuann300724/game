// Bộ vẽ nhân vật chibi PIXEL: ghép nhiều lớp (tóc, mặt, áo, quần, giày, phụ kiện) trên lưới 48×56 điểm ảnh.
// Thuần JavaScript, không đụng DOM/Phaser: renderPixels(look, dir, pose) → mảng RGBA.
// Thiết kế dựa theo ảnh mẫu trong thư mục model/: đầu to, mắt long lanh, áo in hình mèo/vương miện, tai mèo, nơ, mũ…

import { CLOTHING, LAYER } from './manifest.js';

export const PW = 48;
export const PH = 56;
/** Hàng điểm ảnh của bàn chân (điểm neo của sprite). */
export const FEET_Y = 53;
const CX = 24;

/* ------------------------------ Màu ------------------------------ */
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (c) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
const mix = (a, b, t) => {
  const p = rgb(a);
  const q = rgb(b);
  return toHex(p.map((v, i) => v + (q[i] - v) * t));
};
const luma = (hex) => {
  const [r, g, b] = rgb(hex);
  return (r * 0.3 + g * 0.59 + b * 0.11) / 255;
};
/** Dải 4 sắc độ: sáng, nền, tối, viền — bóng ngả tím cho đúng chất pastel. */
function ramp(base) {
  const dark = luma(base) < 0.3;
  return {
    l: mix(base, dark ? '#a9a3d6' : '#fffdf5', dark ? 0.22 : 0.38),
    b: base,
    d: mix(base, '#4b2a5e', dark ? 0.12 : 0.22),
    o: mix(base, '#2a1636', dark ? 0.6 : 0.58),
  };
}
const SKIN = { l: '#fff1e6', b: '#ffe2cf', d: '#f9c6b0', o: '#b96a5c' };
const K = '#33202e'; // nét mắt
const WHITE = ramp('#fbf8ff');
const PINK = ramp('#f58ab8');
const BLACK = ramp('#34313f');

/* ---------------------------- Lưới & mặt nạ ---------------------------- */
const idx = (x, y) => y * PW + x;
const inside = (x, y) => x >= 0 && y >= 0 && x < PW && y < PH;
const at = (m, x, y) => inside(x, y) && m[idx(x, y)] === 1;

function shape(build) {
  const m = new Uint8Array(PW * PH);
  const each = (test, v = 1) => {
    for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) if (test(x + 0.5, y + 0.5, x, y)) m[idx(x, y)] = v;
  };
  const api = {
    ell: (cx, cy, rx, ry, v) => (each((x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1, v), api),
    rect: (x0, y0, w, h, v) => (each((_a, _b, x, y) => x >= x0 && x < x0 + w && y >= y0 && y < y0 + h, v), api),
    /** Chữ nhật vát góc 1 điểm ảnh. */
    box: (x0, y0, w, h) => {
      each((_a, _b, x, y) => {
        if (x < x0 || x >= x0 + w || y < y0 || y >= y0 + h) return false;
        return !((x === x0 || x === x0 + w - 1) && (y === y0 || y === y0 + h - 1));
      });
      return api;
    },
    poly: (pts, v) => {
      each((x, y) => {
        let hit = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const [xi, yi] = pts[i];
          const [xj, yj] = pts[j];
          if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
        }
        return hit;
      }, v);
      return api;
    },
    cut: (test) => (each(test, 0), api),
    add: (test) => (each(test, 1), api),
    mask: m,
  };
  build(api);
  return m;
}
const mirrorPts = (pts) => pts.map(([x, y]) => [PW - x, y]);

/** Tô một mảng: viền tối quanh mép, sáng phía trên-trái, tối phía dưới-phải. */
function paint(px, m, r, { outline = true, flat = false } = {}) {
  for (let y = 0; y < PH; y++) {
    for (let x = 0; x < PW; x++) {
      if (!at(m, x, y)) continue;
      const edge = !at(m, x - 1, y) || !at(m, x + 1, y) || !at(m, x, y - 1) || !at(m, x, y + 1);
      let c = r.b;
      if (outline && edge) c = r.o;
      else if (!flat && (!at(m, x + 2, y) || !at(m, x, y + 2))) c = r.d;
      else if (!flat && (!at(m, x - 2, y) || !at(m, x, y - 2))) c = r.l;
      px[idx(x, y)] = c;
    }
  }
}
function dot(px, x, y, c, w = 1, h = 1) {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (inside(x + i, y + j)) px[idx(x + i, y + j)] = c;
}
/** Dán hình nhỏ viết bằng chuỗi; ký tự '.' là trong suốt. */
function stamp(px, x, y, rows, colors, flip = false) {
  rows.forEach((row, j) => {
    const line = flip ? [...row].reverse() : [...row];
    line.forEach((ch, i) => {
      if (ch !== '.' && colors[ch]) dot(px, x + i, y + j, colors[ch]);
    });
  });
}

/* ------------------------------ Bảng tra ------------------------------ */
const EYE_COLORS = { brown: '#8a4a3a', red: '#d0485e', purple: '#8d5fd0', blue: '#4a8fd8', green: '#4fa878', pink: '#e86aa6' };
const BOTTOMS = {
  track_navy: { kind: 'pants', color: '#3d4674', stripe: '#f58ab8' },
  track_black: { kind: 'pants', color: '#34313f', stripe: '#fbf8ff' },
  jeans: { kind: 'pants', color: '#4f7fc0', cuff: '#bcd6f2' },
  shorts_denim: { kind: 'shorts', color: '#5a94d6', cuff: '#cfe4f8' },
  shorts_khaki: { kind: 'shorts', color: '#d9ae8c', cuff: '#f2d8c2' },
  shorts_pink: { kind: 'shorts', color: '#f58ab8', cuff: '#ffd0e2' },
  skirt_pink: { kind: 'skirt', color: '#f58ab8' },
  skirt_blue: { kind: 'skirt', color: '#4a72bd' },
  trousers: { kind: 'pants', color: '#454358' },
  cargo: { kind: 'pants', color: '#848a62', cuff: '#666c48', pocket: '#666c48' },
  shorts_sport: { kind: 'shorts', color: '#3f5fae', cuff: '#fbf8ff' },
  leggings: { kind: 'pants', color: '#77639c' },
  skirt_lilac: { kind: 'skirt', color: '#b9a3ee' },
  skirt_plaid: { kind: 'skirt', color: '#454362', plaid: '#8c86b8' },
};
const SHOES = { pink: '#f58ab8', black: '#3a3646', white: '#f4f0fb', red: '#d8434f', blue: '#5a94d6', brown: '#8f5c3e', lilac: '#b9a3ee' };
/** Món vẽ bằng code hoặc món trong clothing.json (art thiếu gì thì dùng nét cơ bản). */
const bottomOf = (id) => BOTTOMS[id] ?? { kind: 'pants', color: '#77728c', ...CLOTHING.get(`bottom:${id}`)?.art };
const shoesOf = (id) => (SHOES[id] ? { color: SHOES[id] } : { color: SHOES.white, ...CLOTHING.get(`shoes:${id}`)?.art });
const BODY_W = { slim: 12, normal: 14, athletic: 16, chubby: 18 };
const LONG_SLEEVES = new Set(['hoodie', 'hoodie_cat', 'hoodie_crown', 'jacket', 'varsity', 'puffer', 'raincoat', 'jumpsuit', 'knit', 'shirt', 'flannel', 'suit', 'blouse', 'cardigan']);
const DRESSES = new Set(['dress', 'dress_bow', 'pinafore']);

const PRINTS = {
  cat: ['W....W', 'WWWWWW', 'WKWWKW', 'WWPPWW', '.WWWW.'],
  bunny: ['.W..W.', '.W..W.', 'WWWWWW', 'WKWWKW', '.WPPW.'],
  crown: ['W.WW.W', 'WWWWWW', 'WWWWWW'],
};

/** Kiểu tóc: mái (fringe), độ dài tóc mai (lock), phần thêm (extra), lộ tai hay không. */
const HAIR = {
  short: { fringe: 'straight', lock: 27, ear: true },
  messy: { fringe: 'messy', lock: 28, extra: 'tufts', ear: true },
  spiky: { fringe: 'messy', lock: 26, extra: 'spikes', ear: true },
  sidepart: { fringe: 'side', lock: 30, ear: true },
  // Tóc nam: fade = hai bên cạo sát (màu nhạt lẫn da), tight = ôm sát đầu
  middlepart: { fringe: 'curtain', lock: 28, extra: 'lift', ear: true },
  mushroom: { fringe: 'bowl', lock: 25, extra: 'bowl', ear: true },
  undercut: { fringe: 'swept', lock: 24, extra: 'quiff', ear: true, fade: true, tight: true },
  buzz: { fringe: 'buzz', lock: 23, ear: true, fade: true, tight: true },
  slick: { fringe: 'slick', lock: 25, extra: 'slick', ear: true, tight: true },
  curly: { fringe: 'curl', lock: 26, extra: 'curls', ear: true },
  mullet: { fringe: 'messy', lock: 29, extra: 'mullet', ear: true },
  mohawk: { fringe: 'buzz', lock: 23, extra: 'crest', ear: true, fade: true, tight: true },
  pixie: { fringe: 'side', lock: 29, extra: 'flick' },
  curtain: { fringe: 'curtain', lock: 32, extra: 'bobback' },
  bob: { fringe: 'straight', lock: 34, extra: 'bobback' },
  wavy: { fringe: 'curtain', lock: 36, extra: 'wavy' },
  long: { fringe: 'straight', lock: 37, extra: 'long' },
  ponytail: { fringe: 'side', lock: 32, extra: 'pony' },
  twintails: { fringe: 'straight', lock: 31, extra: 'twin' },
  buns: { fringe: 'straight', lock: 31, extra: 'buns' },
  topknot: { fringe: 'straight', lock: 30, extra: 'knot' },
};
const CLASSIC = { female: 'ponytail', male: 'messy', neutral: 'short' };

/** Phần ngoại hình mặc định theo giới tính (nhân vật cũ chưa chọn gì vẫn đẹp). */
const LOOK_DEFAULTS = {
  female: { face: 'smile', eyes: 'brown', bottom: 'track_navy', shoes: 'pink', headwear: 'none', accessory: 'clip_bow' },
  male: { face: 'smile', eyes: 'brown', bottom: 'track_black', shoes: 'white', headwear: 'none', accessory: 'none' },
  neutral: { face: 'smile', eyes: 'brown', bottom: 'jeans', shoes: 'white', headwear: 'none', accessory: 'none' },
};

/** Điền đủ mọi lựa chọn; giá trị lạ (dữ liệu mới hơn client) rơi về mặc định. */
export function normalizeLook(look) {
  const gender = LOOK_DEFAULTS[look.gender] ? look.gender : 'neutral';
  const style = !look.hairStyle || look.hairStyle === 'classic' ? CLASSIC[gender] : look.hairStyle;
  const parts = { ...LOOK_DEFAULTS[gender] };
  for (const key of Object.keys(parts)) if (look[key]) parts[key] = look[key];
  return {
    ...parts,
    gender,
    held: HELD[look.held] ? look.held : '',
    hair: (look.hair || '#5b4636').toLowerCase(),
    shirt: (look.shirt || '#ffb3c7').toLowerCase(),
    bodyType: BODY_W[look.bodyType] ? look.bodyType : 'normal',
    hairStyle: HAIR[style] ? style : 'short',
    outfit: look.outfit || 'tee',
    mannequin: Boolean(look.mannequin),
    bottom: BOTTOMS[parts.bottom] || CLOTHING.has(`bottom:${parts.bottom}`) ? parts.bottom : LOOK_DEFAULTS[gender].bottom,
    shoes: SHOES[parts.shoes] || CLOTHING.has(`shoes:${parts.shoes}`) ? parts.shoes : 'white',
    eyes: EYE_COLORS[parts.eyes] ? parts.eyes : 'brown',
  };
}

/* ------------------------------ Tóc ------------------------------ */
/** Hàng điểm ảnh thấp nhất của mái tóc tại cột x; u = khoảng cách tới giữa mặt. */
function fringeY(kind, u, x) {
  const a = Math.abs(u);
  switch (kind) {
    case 'side':
      return Math.round(u < 5 ? 23 - (u + 11) * 0.2 : 19.5 + (u - 5) * 0.7) + [0, 1, 0, -1][x % 4];
    case 'curtain':
      return Math.round(14 + a * 0.85);
    case 'messy':
      return 20 + [1, 2, 3, 1, -1, 0][x % 6];
    case 'bowl':
      return 22 + (a > 8 ? 1 : 0);
    case 'buzz':
      return Math.round(16 + (a > 8 ? (a - 8) * 1.6 : 0));
    case 'slick':
      return Math.round(15.5 + a * 0.28);
    case 'swept':
      return Math.round(20 - (u + 11) * 0.22);
    case 'curl':
      return 20 + [0, 1, 2, 1, 0][(x + 1) % 5];
    default:
      return 21 + [0, 1, 1, 1, 0, -1][x % 6];
  }
}

function hairCap(dir, def, by) {
  const side = dir === 'left';
  const cx = side ? CX + 1 : CX;
  return shape((s) => {
    s.ell(cx, 22 + by, def.tight ? 13.8 : 14.6, def.tight ? 11.6 : 13.2);
    if (dir === 'up') {
      const short = def.lock <= 30;
      s.add((_x, _y, ix, iy) => ix >= 11 && ix < 37 && iy >= 22 + by && iy < (short ? 31 + [0, 2, 3, 1][ix % 4] - Math.max(0, Math.abs(ix - 23.5) - 8) : 34) + by);
    }
    const back = dir === 'up';
    const mid = side ? 19 : CX;
    // Khoét khuôn mặt dưới mái
    if (!back) s.cut((x, y, ix, iy) => {
      const u = x - mid;
      const inFace = side ? ix < 30 : Math.abs(u) < 11;
      return inFace && iy - by > fringeY(def.fringe, u, ix);
    });
    const h = def.lock - 20;
    if (back) {
      // nhìn từ sau: không có tóc mai
    } else if (side) {
      s.poly([[28, 20 + by], [34, 20 + by], [33, 20 + h + by], [29.5, 20 + h + by]]);
      if (def.tight) s.ell(33, 24 + by, 5, 6);
      else s.ell(34, 26 + by, 5.2, 6.5);
    } else {
      const lock = [[9.5, 20 + by], [14, 20 + by], [13, 18 + h + by], [11, 20 + h + by], [9.5, 17 + h + by]];
      s.poly(lock).poly(mirrorPts(lock));
    }
    const tri = (pts) => s.poly(pts.map(([x, y]) => [x + cx - CX, y + by]));
    if (def.extra === 'quiff') tri([[13, 15], [11, 9], [17, 5], [27, 3], [36, 5], [35, 10], [36, 16]]);
    if (def.extra === 'slick') tri([[12, 15], [13, 9], [19, 6], [29, 6], [35, 9], [36, 15]]);
    if (def.extra === 'lift') tri([[11, 15], [13, 10.5], [17, 8], [21, 7.4], [24, 9], [27, 7.4], [31, 8], [35, 10.5], [37, 15], [24, 13]]);
    if (def.extra === 'crest') {
      if (side) tri([[12, 15], [10, 7], [15, 8], [16, 2], [21, 5], [25, 0.5], [28, 5], [34, 2], [34, 8], [40, 9], [37, 17]]);
      else tri([[19, 17], [18, 7], [20.5, 7], [21, 2], [23, 4], [24.5, 0.5], [26, 4], [28, 2], [28, 7], [30, 7], [29, 17]]);
    }
    if (def.extra === 'curls') for (const [x, y] of [[11, 19], [12.5, 13.5], [17, 9.5], [23, 8], [29, 8.8], [34, 12], [37, 17.5]]) s.ell(x + cx - CX, y + by, 3.9, 3.9);
    if (def.extra === 'bowl' && !side && !back) s.rect(9, 18 + by, 3, 7).rect(36, 18 + by, 3, 7);
    if (def.extra === 'flick' && !back) {
      tri([[33, 25], [40.5, 30], [35, 31]]);
      if (!side) tri([[15, 25], [7.5, 30], [13, 31]]);
    }
    if (def.extra === 'tufts' || def.extra === 'spikes') {
      const spiky = def.extra === 'spikes';
      // Rối bồng: lọn to và thấp, nghiêng về một bên; dựng: lọn cao, nhọn
      const locks = spiky
        ? [[13, 14, 9, 8], [18, 11, 16, 2], [24, 10, 25, 1], [30, 11, 33, 3], [35, 15, 40, 9]]
        : [[12, 16, 8, 13], [16, 12, 12.5, 7.5], [22, 10.5, 20, 5], [28, 10.5, 30, 5], [33, 13, 37, 8.5], [36, 17, 40.5, 14]];
      const half = spiky ? 4 : 5;
      for (const [x, y, tx, ty] of locks) s.poly([[x - half, y + 3 + by], [tx, ty + by], [x + half, y + 3 + by]]);
      s.poly([[11, 22 + by], [7.5, 25 + by], [12, 27 + by]]);
      s.poly([[37, 22 + by], [40.5, 25 + by], [36, 27 + by]]);
    }
  });
}

/** Phần tóc nằm sau đầu/thân: đuôi ngựa, hai bím, tóc dài… Nhìn từ sau thì vẽ đè lên lưng. */
function hairExtra(dir, extra, by) {
  const up = dir === 'up';
  const side = dir === 'left';
  const tail = (s, f) => {
    const X = (x) => (f ? PW - x : x);
    s.ell(X(38.5), 15 + by, 4.5, 4.5).ell(X(41), 21 + by, 5, 7).ell(X(41.3), 29 + by, 4.2, 7).ell(X(39.5), 35 + by, 2.4, 4);
  };
  switch (extra) {
    case 'pony':
      return shape((s) => tail(s, up));
    case 'twin':
      return shape((s) => {
        tail(s, false);
        if (!side) tail(s, true);
      });
    case 'long':
      return shape((s) => (side ? s.box(25, 20 + by, 15, 27) : s.box(10, 20 + by, 28, 27)));
    case 'wavy':
      return shape((s) => {
        const x0 = side ? 25 : 9;
        const w = side ? 16 : 30;
        s.add((_x, _y, ix, iy) => {
          const y = iy - by;
          if (y < 20 || y > 41) return false;
          const wob = [0, 1, 1, 0, -1, -1][y % 6];
          const end = y > 39 ? 2 : 0;
          return ix >= x0 - wob + end + 1 && ix < x0 + w + wob - end - 1;
        });
      });
    case 'mullet':
      return shape((s) => s.add((_x, _y, ix, iy) => {
        const y = iy - by;
        const [x0, x1] = side ? [27, 38] : [12, 36];
        const trim = y > 34 ? Math.floor((y - 34) / 2) : 0;
        return y >= 22 && y < 39 + [0, 1, 2, 1][ix % 4] && ix >= x0 + trim && ix < x1 - trim;
      }));
    case 'bobback':
      return shape((s) => (side ? s.box(26, 20 + by, 14, 16) : s.box(9, 20 + by, 30, 16)));
    case 'buns':
      return shape((s) => (side ? s.ell(18, 9 + by, 4, 4).ell(33, 9 + by, 5.2, 5.2) : s.ell(12.5, 10 + by, 5.2, 5.2).ell(35.5, 10 + by, 5.2, 5.2)));
    case 'knot':
      return shape((s) => s.ell(side ? 27 : CX, 7.5 + by, 4.4, 4.4));
    default:
      return null;
  }
}

/** Đổ bóng theo lọn: sáng trên đỉnh, tối dần xuống ngọn, xen các lọn đậm nhạt. */
function strands(px, m, r, top, height) {
  const deep = mix(r.d, r.o, 0.3);
  for (let y = 0; y < PH; y++) {
    for (let x = 0; x < PW; x++) {
      if (!at(m, x, y) || !at(m, x - 1, y) || !at(m, x + 1, y) || !at(m, x, y - 1) || !at(m, x, y + 1)) continue;
      const lock = [0.1, 0.02, -0.2, 0.06, 0.12, -0.06, -0.24, 0][(x + Math.floor(y / 9)) % 8];
      const light = 0.62 - (y - top) / height - (x - CX) * 0.012 + lock;
      px[idx(x, y)] = light > 0.5 ? r.l : light > 0 ? r.b : light > -0.4 ? r.d : deep;
    }
  }
}

/** Vòng sáng bóng mượt quanh đỉnh đầu. */
function hairShine(px, cap, dir, r, by) {
  const cx = dir === 'left' ? CX + 1 : CX;
  const gloss = mix(r.l, '#fffaf0', 0.45);
  for (let x = cx - 10; x <= cx + 9; x++) {
    const u = x + 0.5 - cx;
    const y = Math.round(14 + (u * u) / 24) + by + [0, 0, 1, 1, 0, -1, 0][(x + 14) % 7];
    if ((x + 14) % 7 === 5 || (u > 1 && u < 3)) continue;
    if (!at(cap, x, y + 3) || !at(cap, x - 1, y) || !at(cap, x + 1, y)) continue;
    dot(px, x, y, r.l, 1, 2);
    if (u < 5) dot(px, x, y, gloss);
  }
}

/* ------------------------------ Khuôn mặt ------------------------------ */
const EYE_OPEN = ['.KKKK.', 'KKKKKK', 'KWWDDK', 'KWWDDK', 'KDIIDK', 'KILIWK', '.LLLI.'];
/** Mắt nam: thấp và phẳng hơn, không cong mi. */
const EYE_MALE = ['KKKKKK', 'KWWDDK', 'KWDIDK', 'KILIWK', '.LLLI.'];
const EYE_CALM = ['KKKKKK', 'KWDIDK', '.LIIL.'];
const EYE_STAR = ['.KKKK.', 'KKYYKK', 'KYYYYK', 'KIYYIK', 'KYIIYK', 'KILIWK', '.LLLI.'];
const EYE_HAPPY = ['.KKK.', 'K...K', 'K...K'];
const EYE_HEART = ['H.H..', 'HHHHH', 'HLHHH', '.HHH.', '..H..'];
const EYE_SQUINT = ['K....', '.KK..', '...K.', '.KK..', 'K....'];
const EYE_SLEEPY = ['KKKKK', 'KIIDK', '.IIL.'];
const EYE_CLOSED = ['K...K', '.KKK.'];
const EYE_WIDE = ['.KKK.', 'KWWWK', 'KWKWK', 'KWWWK', '.KKK.'];

const FACES = {
  smile: { eyes: [EYE_OPEN, EYE_OPEN], mouth: 'smile' },
  happy: { eyes: [EYE_HAPPY, EYE_HAPPY], mouth: 'open' },
  wink: { eyes: [EYE_OPEN, EYE_HAPPY], mouth: 'open' },
  love: { eyes: [EYE_HEART, EYE_HEART], mouth: 'open' },
  squint: { eyes: [EYE_SQUINT, EYE_SQUINT], mouth: 'smile' },
  asleep: { eyes: [EYE_CLOSED, EYE_CLOSED], mouth: 'flat', blush: 2 },
  sleepy: { eyes: [EYE_SLEEPY, EYE_SLEEPY], mouth: 'flat' },
  shy: { eyes: [EYE_OPEN, EYE_OPEN], mouth: 'flat', blush: 2 },
  cool: { eyes: [EYE_OPEN, EYE_OPEN], mouth: 'flat', brow: 'angry' },
  smirk: { eyes: [EYE_OPEN, EYE_OPEN], mouth: 'smirk' },
  grin: { eyes: [EYE_OPEN, EYE_OPEN], mouth: 'grin' },
  calm: { eyes: [EYE_CALM, EYE_CALM], mouth: 'flat' },
  sparkle: { eyes: [EYE_STAR, EYE_STAR], mouth: 'open' },
  pout: { eyes: [EYE_OPEN, EYE_OPEN], mouth: 'pout', blush: 2 },
  surprised: { eyes: [EYE_WIDE, EYE_WIDE], mouth: 'o' },
  sad: { eyes: [EYE_OPEN, EYE_OPEN], mouth: 'frown', brow: 'sad', tears: true },
  angry: { eyes: [EYE_OPEN, EYE_OPEN], mouth: 'frown', brow: 'angry' },
  // Sức khỏe (Giai đoạn 6A)
  sick: { eyes: [EYE_SLEEPY, EYE_SLEEPY], mouth: 'frown', blush: 2, runny: true },
  cough: { eyes: [EYE_SQUINT, EYE_SQUINT], mouth: 'o', blush: 2 },
  fever: { eyes: [EYE_SLEEPY, EYE_SLEEPY], mouth: 'wavy', blush: 3 },
  cold: { eyes: [EYE_OPEN, EYE_OPEN], mouth: 'teeth', brow: 'sad', blush: 'cold' },
  tired: { eyes: [EYE_SLEEPY, EYE_SLEEPY], mouth: 'o', brow: 'sad' },
};
const BLUSH = { 2: ['#ff9fa8', 4], 3: ['#f2626e', 5], cold: ['#9fc4f2', 4] };

function drawFace(px, dir, look, faceId, by) {
  const f = FACES[faceId] || FACES.smile;
  const side = dir === 'left';
  const iris = EYE_COLORS[look.eyes];
  const colors = { K, W: '#ffffff', D: mix(iris, '#2a1636', 0.5), I: iris, L: mix(iris, '#ffc2d6', 0.6), H: '#ee4468', Y: '#ffd24f' };
  const male = look.gender === 'male';
  const bottom = 30 + by;
  // Nghiêng 3/4: mắt phía xa hẹp hơn
  const spots = side ? [{ x: 13, narrow: true }, { x: 21 }] : [{ x: 15 }, { x: 28 }];
  spots.forEach(({ x: x0, narrow }, i) => {
    const open = f.eyes[i] === EYE_OPEN;
    let rows = open && male ? EYE_MALE : f.eyes[i];
    const wide = rows[0].length === 6;
    if (narrow) rows = rows.map((r) => r[0] + r[1] + r.slice(3));
    // Mắt mở to 6 điểm, nới ra phía má
    const x = wide && i === 0 ? x0 - 1 : x0;
    const closed = rows.length <= 3 && !wide;
    const y = bottom - rows.length - (closed ? 1 : 0);
    // Mắt ">" "<" đối xứng; các mắt khác giữ nguyên hướng ánh sáng
    stamp(px, x, y, rows, colors, f.eyes[i] === EYE_SQUINT && i === 1);
    if (look.gender === 'female' && wide) dot(px, i === 0 ? x - 1 : x + 6, y + 1, K);
    if (male && !f.brow && wide) dot(px, x + (i === 0 ? 0 : 1), y - 2, mix(look.hair, '#2a1636', 0.5), narrow ? 4 : 5, 1); // lông mày ngang
    if (f.brow) {
      // Vạch chéo 5 điểm: giận thì chúi vào giữa, buồn thì vểnh lên giữa
      const n = narrow ? 4 : 5;
      for (let k = 0; k < n; k++) {
        const t = i === 0 ? k : n - 1 - k;
        const drop = Math.round((t / (n - 1)) * 2);
        dot(px, x + k, y - 3 + (f.brow === 'angry' ? drop : 2 - drop) - (f.brow === 'sad' ? 1 : 0), K);
      }
    }
    if (f.tears) {
      dot(px, x + 1, bottom, '#7cc8f5', 2, 3);
      dot(px, x + 1, bottom, '#d4f0ff');
    }
  });
  // Má hồng
  const bl = BLUSH[f.blush] ?? ['#ffb9b4', 3];
  if (side) {
    dot(px, 13, 30 + by, bl[0], 2, 2);
    dot(px, 24, 30 + by, bl[0], bl[1], 2);
  } else {
    dot(px, 14, 30 + by, bl[0], bl[1], 2);
    dot(px, 34 - bl[1], 30 + by, bl[0], bl[1], 2);
  }
  // Miệng
  const mx = side ? 17 : 22;
  const my = 31 + by;
  if (f.runny) dot(px, side ? 18 : 23, 29 + by, '#9fd8f0', 1, 3);
  const M = { W: '#ffffff', K: '#8d3b44', R: '#d9485f', P: '#ff9aa8' };
  const mouths = {
    smile: ['K..K', '.KK.'],
    flat: ['....', '.KK.'],
    smirk: ['...K', 'KKK.'],
    grin: ['KKKK', 'KWWK', '.KK.'],
    pout: ['.KK.', '.PP.'],
    open: ['KKKK', 'KRRK', '.PP.'],
    o: ['.KK.', 'KRRK', '.KK.'],
    frown: ['....', '.KK.', 'K..K'],
    wavy: ['....', 'K.K.', '.K.K'],
    teeth: ['KKKK', 'KWWK', 'KKKK'],
  };
  stamp(px, mx, my, mouths[f.mouth], M);
}

/* ------------------------------ Quần áo ------------------------------ */
function drawLegs(px, dir, look, frame) {
  const w = BODY_W[look.bodyType];
  const dress = DRESSES.has(look.outfit);
  const bt = bottomOf(look.bottom);
  const overalls = look.outfit === 'overalls' || look.outfit === 'jumpsuit'; // liền quần cùng màu áo
  const pants = overalls ? ramp(look.shirt) : ramp(bt.color);
  const kind = overalls ? 'pants' : dress ? 'skirt' : bt.kind;
  const boots = shoesOf(look.shoes);
  const shoe = ramp(boots.color);
  const legW = w >= 16 ? 6 : 5;
  const swing = frame === 1 ? 1 : frame === 2 ? -1 : 0;
  const legs =
    dir === 'left'
      ? [
          { x: CX - 1 - Math.floor(legW / 2) + swing * 3 + (swing ? 0 : 1), y: 0, far: true },
          { x: CX - 1 - Math.floor(legW / 2) - swing * 3, y: swing ? -1 : 0 },
        ]
      : [
          { x: CX - legW, y: swing === 1 ? -2 : 0 },
          { x: CX, y: swing === -1 ? -2 : 0 },
        ];
  for (const leg of legs) {
    const top = 44;
    const bottomY = 52 + leg.y;
    const skinLeg = kind !== 'pants';
    paint(px, shape((s) => s.rect(leg.x, top, legW, bottomY - top)), skinLeg ? SKIN : pants);
    if (kind === 'shorts') {
      paint(px, shape((s) => s.rect(leg.x, top, legW, 4 + leg.y)), pants);
      dot(px, leg.x, top + 3 + leg.y, bt.cuff ?? bt.color, legW, 1);
    } else if (kind === 'pants' && !overalls) {
      if (bt.stripe) dot(px, dir === 'left' ? leg.x + 2 : leg.x === CX ? leg.x + legW - 2 : leg.x + 1, top + 1, bt.stripe, 1, bottomY - top - 3);
      if (bt.pocket) dot(px, dir === 'left' ? leg.x + 1 : leg.x === CX ? leg.x + legW - 3 : leg.x + 1, top + 2, bt.pocket, 2, 2);
      if (bt.cuff) dot(px, leg.x, bottomY - 4, bt.cuff, legW, 1);
    } else if (kind === 'skirt') {
      dot(px, leg.x + 1, bottomY - 4, '#ffffff', legW - 2, 1); // tất trắng
    }
    // Giày: mũi nhô ra theo hướng đi, đế trắng
    const sx = dir === 'left' ? leg.x - 2 : leg.x - (leg.x === CX ? 0 : 1);
    const sw = dir === 'left' ? legW + 2 : legW + 1;
    if (boots.tall) paint(px, shape((s) => s.rect(leg.x, bottomY - 6, legW, 5)), shoe);
    paint(px, shape((s) => s.box(sx, bottomY - 3, sw, 4)), shoe);
    if (boots.accent) dot(px, sx + 2, bottomY - 2, boots.accent, 2, 1);
    if (look.shoes !== 'white') dot(px, sx + 1, bottomY, '#ffffff', sw - 2, 1);
    if (leg.far) {
      for (let y = top; y < bottomY; y++) for (let x = leg.x; x < leg.x + legW; x++) if (px[idx(x, y)]) px[idx(x, y)] = mix(px[idx(x, y)], '#4b2a5e', 0.18);
    }
  }
  if (kind === 'skirt' && !dress) {
    const flare = dir === 'left' ? 1 : 2;
    const x0 = CX - w / 2 - flare;
    const x1 = CX + w / 2 + flare;
    const m = shape((s) => s.poly([[x0 + flare, 43], [x1 - flare, 43], [x1, 49.6], [x0, 49.6]]));
    const r = ramp(bt.color);
    paint(px, m, r);
    for (let x = x0 + 3; x < x1 - 1; x += 3) for (let y = 45; y < 49; y++) if (at(m, x, y) && at(m, x, y + 1)) dot(px, x, y, r.d);
    if (bt.plaid) for (let x = x0; x < x1; x++) if (at(m, x - 1, 47) && at(m, x + 1, 47)) dot(px, x, 47, bt.plaid);
  }
}

/** Chân khi ngồi: nhìn trước là hai đầu gối và bàn chân chìa ra, nhìn nghiêng đùi duỗi ngang rồi gập xuống, nhìn sau thì khuất. */
function drawSitLegs(px, dir, look) {
  if (dir === 'up') return;
  const overalls = look.outfit === 'overalls' || look.outfit === 'jumpsuit';
  const bt = bottomOf(look.bottom);
  const bare = !overalls && (DRESSES.has(look.outfit) || bt.kind === 'skirt');
  const thigh = ramp(overalls || DRESSES.has(look.outfit) ? look.shirt : bt.color);
  const shin = bare || (!overalls && bt.kind === 'shorts') ? SKIN : thigh;
  const shoe = ramp(shoesOf(look.shoes).color);
  const sole = look.shoes !== 'white';
  if (dir === 'left') {
    paint(px, shape((s) => s.box(CX - 10, 42, 13, 6)), thigh);
    paint(px, shape((s) => s.rect(CX - 10, 46, 5, 4)), shin);
    paint(px, shape((s) => s.box(CX - 12, 48, 7, 4)), shoe);
    if (sole) dot(px, CX - 11, 51, '#ffffff', 5);
    return;
  }
  for (const x of [CX - 7, CX + 1]) {
    paint(px, shape((s) => s.box(x, 42, 6, 6)), thigh);
    paint(px, shape((s) => s.rect(x, 46, 6, 3)), shin);
    paint(px, shape((s) => s.box(x - (x < CX ? 1 : 0), 48, 7, 4)), shoe);
    if (sole) dot(px, x + (x < CX ? 0 : 1), 51, '#ffffff', 5);
  }
}

function sleeveColors(look) {
  const shirt = ramp(look.shirt);
  if (look.outfit === 'varsity' || look.outfit === 'overalls' || look.outfit === 'sailor' || look.outfit === 'pinafore') return WHITE;
  if (look.outfit === 'tank') return SKIN;
  return shirt;
}

/**
 * Vật cầm tay: treo dưới bàn tay phải của bộ vẽ (armR) nên đi theo tay khi bước, và nghiêng ra ngoài khi giơ tay.
 * Mỗi hàng là một dãy điểm ảnh, hàng đầu là quai nằm trong lòng bàn tay.
 */
const HELD = {
  basket: { rows: ['...hhhh...', '..h....h..', '.h......h.', 'oooooooooo', 'owbwbwbwbo', 'obwbwbwbwo', '.oooooooo.'], colors: { h: '#8a5a3c', o: '#7a4a30', b: '#c98a5a', w: '#e8b884' } },
  bag_small: { rows: ['..hhh..', '.h...h.', 'ooooooo', 'olbbbdo', 'olbwbdo', 'olbbbdo', 'ooooooo'], colors: { h: '#b5648a', o: '#a04c74', b: '#f7a1c4', l: '#ffd0e2', d: '#e57fab', w: '#ffffff' } },
  bag_large: { rows: ['...hhhh...', '..h....h..', 'oooooooooo', 'olbbbbbbdo', 'olbwbbwbdo', 'olbwwwwbdo', 'olbbwwbbdo', 'olbbbbbbdo', 'oooooooooo'], colors: { h: '#5a7fb5', o: '#4a6a9c', b: '#9cc4f5', l: '#d4e8ff', d: '#7aa6dc', w: '#ffffff' } },
};

/** hx, hy: tâm bàn tay; tilt: số điểm ảnh mỗi hàng lệch ra theo góc cánh tay. */
function drawHeld(px, id, hx, hy, tilt = 0) {
  const { rows, colors } = HELD[id];
  const x = Math.round(hx - rows[0].length / 2);
  rows.forEach((row, j) => stamp(px, x + Math.round(tilt * j), Math.round(hy) + j, [row], colors));
}

/** arm: 'down' | 'up' (giơ tay) | 'mouth' (che miệng). */
function drawArm(px, x, look, state, dy, outward) {
  const sleeve = sleeveColors(look);
  const long = LONG_SLEEVES.has(look.outfit);
  if (state === 'up') {
    const hx = x + outward * 4;
    const pts = [[x, 41], [x + 4, 41], [hx + 4, 29 + dy], [hx, 29 + dy]];
    paint(px, shape((s) => s.poly(pts)), long ? sleeve : SKIN);
    if (!long) paint(px, shape((s) => s.poly([[x, 42], [x + 4, 42], [x + outward * 1.6 + 4, 36], [x + outward * 1.6, 36]])), sleeve);
    paint(px, shape((s) => s.ell(hx + 2, 27.5 + dy, 2.6, 2.6)), SKIN);
    return;
  }
  if (state === 'mouth') {
    paint(px, shape((s) => s.poly([[x, 43 + dy], [x + 4, 43 + dy], [CX + outward * 3 + 1.5, 33 + dy], [CX + outward * 3 - 2, 35 + dy]])), long ? sleeve : SKIN);
    paint(px, shape((s) => s.ell(CX + outward * 0.5, 33 + dy, 3.4, 2.8)), SKIN);
    return;
  }
  paint(px, shape((s) => s.box(x, 36 + dy, 4, 10)), SKIN);
  paint(px, shape((s) => s.box(x, 36 + dy, 4, long ? 8 : 5)), sleeve);
}

/**
 * Chỗ hai tay nắm cán cần câu, theo hướng nhìn (nhìn phải là ảnh lật của nhìn trái).
 * back: lấy đà / ghì cá, throw: vung tới, hold: cầm chờ.
 */
export const FISH_GRIPS = {
  left: { back: [13, 38], throw: [8, 39], hold: [10, 42] },
  down: { back: [31, 38], throw: [29, 42], hold: [28, 43] },
  up: { back: [36, 37], throw: [35, 39], hold: [35, 41] },
};

/** Hai tay cùng vươn tới điểm nắm [gx, gy]. */
function drawGripArms(px, dir, look, w, [gx, gy], by) {
  const long = LONG_SLEEVES.has(look.outfit);
  const sleeve = sleeveColors(look);
  const shoulders = dir === 'left' ? [CX + 2] : [CX - w / 2, CX + w / 2];
  const sy = 39 + by;
  for (const sx of shoulders) {
    const [dx, dy] = [gx - sx, gy - sy];
    const len = Math.hypot(dx, dy) || 1;
    const [nx, ny] = [(-dy / len) * 2.2, (dx / len) * 2.2];
    const limb = (k) => shape((s) => s.poly([[sx + nx, sy + ny], [sx + dx * k + nx, sy + dy * k + ny], [sx + dx * k - nx, sy + dy * k - ny], [sx - nx, sy - ny]]));
    paint(px, limb(1), SKIN);
    paint(px, limb(long ? 0.85 : 0.55), sleeve);
  }
  paint(px, shape((s) => s.ell(gx, gy, 2.6, 2.6)), SKIN);
}

function drawTorso(px, dir, look, by) {
  const base = BODY_W[look.bodyType];
  const side = dir === 'left';
  const w = side ? base - 2 : base;
  const x0 = CX - w / 2;
  const shirt = ramp(look.shirt);
  const o = look.outfit;
  const top = 34 + by;
  const front = dir === 'down';
  const light = luma(look.shirt) > 0.82;
  const inkW = light ? '#f58ab8' : '#ffffff';
  const print = (name, y) => {
    if (dir === 'up') return;
    const rows = PRINTS[name];
    // Nghiêng: chỉ thấy nửa hình in ở mép trước ngực
    stamp(px, side ? x0 + 1 : CX - 3, y, side ? rows.map((r) => r.slice(3)) : rows, { W: inkW, K: light ? '#ffffff' : K, P: '#ff8fab' });
  };

  if (DRESSES.has(o)) {
    const flare = side ? 2 : 4;
    const m = shape((s) => s.poly([[x0 + 1, top], [x0 + w - 1, top], [x0 + w, 41 + by], [x0 + w + flare, 50], [x0 - flare, 50], [x0, 41 + by]]));
    paint(px, m, shirt);
    for (let x = x0 - flare + 3; x < x0 + w + flare - 1; x += 4) for (let y = 44; y < 49; y++) if (at(m, x, y + 1) && at(m, x - 1, y)) dot(px, x, y, shirt.d);
    for (let x = 0; x < PW; x++) if (at(m, x - 1, 48) && at(m, x + 1, 48)) dot(px, x, 48, light ? PINK.l : mix(look.shirt, '#ffffff', 0.6));
    if (o === 'pinafore') {
      // Áo trắng bên trong, váy yếm bên ngoài
      paint(px, shape((s) => s.box(x0, top, w, 8)), WHITE);
      dot(px, x0 + 2, top + 1, shirt.b, 2, 7);
      dot(px, x0 + w - 4, top + 1, shirt.b, 2, 7);
    }
    const waist = 41 + by;
    for (let x = x0; x < x0 + w; x++) if (at(m, x - 1, waist) && at(m, x + 1, waist)) dot(px, x, waist, shirt.d);
    if (o === 'dress_bow' && dir !== 'up') stamp(px, side ? CX - 7 : CX - 4, 37 + by, ['BB....BB', 'BBBKKBBB', 'BB.KK.BB'], { B: light ? '#f58ab8' : '#ffd9e8', K: '#d9578f' });
    if (o === 'dress_bow' && dir === 'up') stamp(px, CX - 4, 40 + by, ['BB....BB', 'BBBKKBBB', 'BB.KK.BB'], { B: light ? '#f58ab8' : '#ffd9e8', K: '#d9578f' });
    if (o === 'dress' && front) {
      dot(px, CX - 4, 36 + by, '#ffffff', 3, 1);
      dot(px, CX + 1, 36 + by, '#ffffff', 3, 1);
    }
    return;
  }

  const long = LONG_SLEEVES.has(o);
  // Vai xuôi, gấu hơi bo lại
  const body = shape((s) => s.box(x0, top, w, 12 - by).cut((_x, _y, ix, iy) => (ix === x0 || ix === x0 + w - 1) && iy < top + 4));
  if (o === 'sailor' || o === 'overalls') paint(px, body, WHITE);
  else paint(px, body, shirt);

  // Nếp vải
  const fold = o === 'sailor' || o === 'overalls' ? WHITE.d : shirt.d;
  dot(px, x0 + 2, 42 + by, fold, 2, 1);
  dot(px, x0 + w - 4, 40 + by, fold, 2, 1);
  if (o === 'overalls') {
    paint(px, shape((s) => s.rect(x0, 43, w, 3)), shirt, { outline: false });
    if (dir === 'up') {
      dot(px, x0 + 3, top + 1, shirt.b, 2, 9 - by);
      dot(px, x0 + w - 5, top + 1, shirt.b, 2, 9 - by);
    } else {
      paint(px, shape((s) => s.box(CX - (side ? 5 : 4), 38 + by, 8, 7 - by)), shirt);
      dot(px, x0 + 2, 36 + by, shirt.b, 2, 3);
      if (!side) dot(px, x0 + w - 4, 36 + by, shirt.b, 2, 3);
      dot(px, CX - (side ? 4 : 3), 39 + by, '#ffd76a');
      dot(px, CX + (side ? 1 : 2), 39 + by, '#ffd76a');
    }
  } else if (o === 'sailor') {
    if (dir === 'up') {
      paint(px, shape((s) => s.box(x0 + 1, top, w - 2, 7)), shirt);
      dot(px, x0 + 3, top + 5, '#ffffff', w - 6, 1);
    } else {
      const c = side ? CX - 3 : CX;
      dot(px, c - 5, 36 + by, shirt.b, 3, 2);
      dot(px, c + 2, 36 + by, shirt.b, 3, 2);
      dot(px, c - 3, 37 + by, shirt.b, 2, 2);
      dot(px, c + 1, 37 + by, shirt.b, 2, 2);
      stamp(px, c - 2, 39 + by, ['BBBB', '.BB.', 'B..B'], { B: shirt.d });
    }
    dot(px, x0 + 1, 44, shirt.b, w - 2, 1);
  } else if (o === 'jumpsuit') {
    // Đồ liền quần: khóa kéo, túi ngực, thắt lưng; màu chạy thẳng xuống quần
    dot(px, x0 + 1, 44, shirt.b, w - 2, 2);
    dot(px, x0 + 1, 42 + by, mix(look.shirt, '#2a1636', 0.4), w - 2, 1);
    if (front) {
      dot(px, CX, 36 + by, shirt.o, 1, 9 - by);
      dot(px, CX + 2, 38 + by, shirt.o, 3, 1);
      dot(px, CX - 1, 42 + by, '#ffd76a', 2, 1);
    }
  } else if (o === 'knit') {
    // Áo len: cổ lọ, vân dệt, gấu bo
    dot(px, CX - 4, 35 + by, shirt.l, 8, 2);
    for (let y = 38; y < 43; y++) for (let x = x0 + 2; x < x0 + w - 2; x++) if ((x + (y >> 1)) % 4 === 0) dot(px, x, y + by, y % 2 ? shirt.d : shirt.l);
    for (let x = x0 + 1; x < x0 + w - 1; x++) dot(px, x, 44, x % 2 ? shirt.d : shirt.o);
  } else if (o === 'puffer') {
    // Áo phao: cổ dày, các múi phồng ngang, khóa kéo
    for (const y of [38, 41]) dot(px, x0 + 1, y + by, shirt.o, w - 2, 1);
    for (const y of [36, 39, 42]) dot(px, x0 + 2, y + by, shirt.l, w - 5, 1);
    if (front) dot(px, CX - 1, 36 + by, '#fbf8ff', 1, 9 - by);
    dot(px, x0 + 1, 44, shirt.o, w - 2, 1);
  } else if (o === 'raincoat') {
    // Áo mưa: mũ trùm sau lưng, hàng cúc, viền phản quang
    if (dir === 'up') paint(px, shape((s) => s.ell(CX, 36.5 + by, 6, 4.2)), shirt);
    if (front) {
      dot(px, CX, 36 + by, shirt.o, 1, 9 - by);
      for (const y of [37, 40]) dot(px, CX - 3, y + by, '#ffffff', 2, 1);
    }
    dot(px, x0 + 1, 43, '#fbf8ff', w - 2, 1);
  } else if (o === 'shirt' || o === 'polo' || o === 'blouse') {
    // Cổ bẻ, nẹp cúc; blouse thêm nơ cổ
    const collar = light ? shirt.d : '#ffffff';
    const c = side ? CX - 4 : CX;
    if (dir !== 'up') {
      dot(px, c - 4, 36 + by, collar, 3, 2);
      dot(px, c + 1, 36 + by, collar, 3, 2);
      dot(px, c - 1, 37 + by, shirt.o, 1, o === 'polo' ? 3 : 8 - by);
      if (o !== 'polo') for (const y of [39, 41, 43]) dot(px, c, y + by, collar);
      if (o === 'shirt' && !side) dot(px, c + 2, 39 + by, shirt.d, 3, 2);
      if (o === 'blouse') stamp(px, c - 4, 37 + by, ['BB...BB', 'BBBKBBB', '.B.K.B.'], { B: light ? '#f58ab8' : '#ffd9e8', K: '#d9578f' });
    } else dot(px, CX - 4, 35 + by, collar, 8, 2);
    if (o === 'polo') dot(px, x0 + 1, 43, collar, w - 2, 1);
  } else if (o === 'tank') {
    // Ba lỗ: hở vai, viền cổ
    for (const x of [x0, x0 + w - 2]) dot(px, x, 35 + by, SKIN.b, 2, 4);
    if (dir !== 'up') dot(px, CX - (side ? 5 : 3), 36 + by, SKIN.b, 6, 1);
    dot(px, x0 + 2, 44, shirt.d, w - 4, 1);
  } else if (o === 'jersey') {
    const trim = light ? '#4a72bd' : '#ffffff';
    dot(px, x0 + 1, 38 + by, trim, 1, 7 - by);
    dot(px, x0 + w - 2, 38 + by, trim, 1, 7 - by);
    if (dir !== 'up') dot(px, CX - (side ? 5 : 2), 36 + by, trim, 4, 1);
    if (!side) stamp(px, CX - 3, 38 + by, ['W.WWW', 'W.W.W', 'W.W.W', 'W.WWW'], { W: trim });
  } else if (o === 'flannel') {
    for (let y = 36; y < 45; y++) for (let x = x0 + 1; x < x0 + w - 1; x++) {
      const v = (x - x0) % 4 === 1;
      const z = y % 3 === 0;
      if (v || z) dot(px, x, y + (y < 43 ? by : 0), v && z ? shirt.o : shirt.d);
    }
    if (dir !== 'up') dot(px, side ? CX - 5 : CX - 1, 36 + by, '#fbf8ff', 2, 9 - by);
  } else if (o === 'suit') {
    // Vest: ve áo, sơ mi trắng, cà vạt
    if (dir !== 'up') {
      const c = side ? CX - 4 : CX;
      stamp(px, c - 3, 36 + by, ['WWTTWW', 'WWTTWW', '.WTTW.', '.WTTW.', '..TT..'], { W: '#ffffff', T: luma(look.shirt) < 0.45 ? '#d8434f' : '#3d4674' });
      dot(px, c - 1, 41 + by, shirt.o, 1, 4 - by);
      dot(px, c + 1, 42 + by, '#ffd76a');
      if (!side) dot(px, c + 4, 39 + by, '#ffffff', 2, 1);
    } else dot(px, CX, 41 + by, shirt.o, 1, 4 - by);
  } else if (o === 'cardigan') {
    if (dir !== 'up') {
      const c = side ? CX - 4 : CX;
      stamp(px, c - 3, 36 + by, ['WWWWWW', 'WWWWWW', '.WWWW.', '..WW..'], { W: '#ffffff' });
      dot(px, c - 1, 40 + by, shirt.o, 1, 5 - by);
      for (const y of [40, 42]) dot(px, c + 1, y + by, '#ffd76a');
      if (!side) for (const x of [c - 6, c + 3]) dot(px, x, 42 + by, shirt.d, 3, 1);
    }
    for (let x = x0 + 1; x < x0 + w - 1; x++) dot(px, x, 44, x % 2 ? shirt.d : shirt.b);
  } else if (long) {
    const hem = mix(look.shirt, '#2a1636', 0.28);
    if (o === 'jacket' || o === 'varsity') {
      if (dir !== 'up') {
        const c = side ? CX - 4 : CX;
        dot(px, c - 2, 36 + by, '#fbf8ff', 4, 9 - by);
        dot(px, c - 3, 36 + by, shirt.o, 1, 9 - by);
        dot(px, c + 2, 36 + by, shirt.o, 1, 9 - by);
        if (!side) dot(px, c - 5, 40 + by, '#ffd76a');
      }
      dot(px, x0 + 1, 44, o === 'varsity' ? '#fbf8ff' : hem, w - 2, 1);
      if (dir !== 'up') dot(px, side ? CX - 6 : CX - 2, 44, '#fbf8ff', 4, 1);
    } else {
      // Hoodie: mũ trùm, dây rút, túi bụng
      if (dir === 'up') paint(px, shape((s) => s.ell(CX, 36.5 + by, 6, 4.2)), shirt);
      else if (!side && o === 'hoodie') {
        dot(px, CX - 3, 36 + by, '#ffffff', 1, 2);
        dot(px, CX + 2, 36 + by, '#ffffff', 1, 2);
      }
      if (o === 'hoodie' && front) {
        dot(px, CX - 4, 41 + by, shirt.d, 8, 3);
        dot(px, CX - 3, 41 + by, shirt.o, 6, 1);
      }
      if (o === 'hoodie_cat') print('cat', 38 + by);
      if (o === 'hoodie_crown') print('crown', 39 + by);
      dot(px, x0 + 1, 44, hem, w - 2, 1);
    }
  } else {
    if (front) dot(px, CX - 3, 36 + by, shirt.l, 6, 1);
    if (o === 'tee_cat') print('cat', 38 + by);
    if (o === 'tee_bunny') print('bunny', 38 + by);
    if (o === 'tee_crown') print('crown', 39 + by);
  }
}

/** Chi tiết phối màu của đồ trong clothing.json (art.accent): cầu vai áo phao, hoặc túi ngực và viền gấu. */
function drawAccent(px, dir, look, by, color) {
  const w = BODY_W[look.bodyType] - (dir === 'left' ? 2 : 0);
  const x0 = CX - w / 2;
  if (look.outfit === 'puffer') dot(px, x0 + 1, 35 + by, color, w - 2, 3);
  else {
    dot(px, x0 + 1, 43, color, w - 2, 1);
    if (dir === 'down') dot(px, CX + 2, 38 + by, color, 3, 2);
  }
}

/** Dán ảnh PNG của món đồ (clothing.json → layer). Ảnh vẽ cho dáng thường; dáng khác thì co giãn ngang, riêng mũ giữ nguyên. */
function drawLayer(px, slot, id, dir, frame, by, width) {
  const sheet = CLOTHING.get(`${slot}:${id}`)?.pixels;
  if (!sheet) return;
  const top = LAYER.views.indexOf(dir) * LAYER.h;
  const k = slot === 'headwear' ? 1 : BODY_W.normal / width;
  for (let y = 0; y < PH; y++) {
    for (let x = 0; x < PW; x++) {
      const sx = Math.floor(CX + (x + 0.5 - CX) * k);
      const c = sx >= 0 && sx < PW ? sheet[(top + y) * LAYER.w * LAYER.frames + frame * LAYER.w + sx] : null;
      if (c) dot(px, x, y + by, c);
    }
  }
}

/* ------------------------------ Phụ kiện ------------------------------ */
function band(px, dir, color, by) {
  const cx = dir === 'left' ? CX + 1 : CX;
  for (let x = cx - 14; x < cx + 14; x++) {
    const u = (x + 0.5 - cx) / 14.6;
    const y = Math.round(22 - 13.2 * Math.sqrt(Math.max(0, 1 - u * u))) + by;
    if (y < 19 + by) dot(px, x, y, color, 1, 2);
  }
}

function drawHeadwear(px, dir, id, by) {
  const side = dir === 'left';
  const back = dir === 'up';
  const ears = (l, r, inner, innerColor) => {
    paint(px, l.mask, r);
    if (!back && inner) paint(px, inner, { b: innerColor, l: innerColor, d: innerColor, o: innerColor }, { flat: true });
  };
  const cat = (base, innerColor) => {
    const r = ramp(base);
    band(px, dir, r.b, by);
    const L = side ? [[14, 13], [13.5, 2], [22, 9.5]] : [[10, 15], [10.5, 2.5], [20, 9.5]];
    const R = side ? [[28, 9.5], [37, 2], [38, 14]] : mirrorPts(L);
    for (const pts of [L, R]) {
      const p = pts.map(([x, y]) => [x, y + by]);
      const c = [0, 1].map((i) => (p[0][i] + p[1][i] + p[2][i]) / 3);
      const small = p.map(([x, y]) => [c[0] + (x - c[0]) * 0.5, c[1] + (y - c[1]) * 0.5 + 0.5]);
      ears({ mask: shape((s) => s.poly(p)) }, r, shape((s) => s.poly(small)), innerColor);
    }
  };
  const round = (base, innerColor) => {
    const r = ramp(base);
    band(px, dir, r.b, by);
    for (const x of side ? [17, 34] : [12.5, 35.5]) {
      ears({ mask: shape((s) => s.ell(x, 8 + by, 4.8, 4.8)) }, r, shape((s) => s.ell(x, 8.5 + by, 2.2, 2.2)), innerColor);
    }
  };
  const bow = (base) => {
    const r = ramp(base);
    band(px, dir, r.b, by);
    const x = side ? 25 : CX;
    paint(px, shape((s) => s.poly([[x, 8.5 + by], [x - 9, 2.5 + by], [x - 10, 13 + by]]).poly([[x, 8.5 + by], [x + 9, 2.5 + by], [x + 10, 13 + by]])), r);
    paint(px, shape((s) => s.box(x - 2, 6 + by, 4, 5)), r);
  };
  const cap = (base, panel, print) => {
    const r = ramp(base);
    const cx = side ? CX + 1 : CX;
    const dome = shape((s) => s.ell(cx, 20.5 + by, 15, 14.2).cut((_x, y) => y > 17.5 + by));
    paint(px, dome, r);
    if (panel) for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) if (at(dome, x, y) && at(dome, x - 1, y) && at(dome, x + 1, y) && at(dome, x, y - 1) && at(dome, x, y + 1) && (side ? x > cx + 4 : Math.abs(x + 0.5 - cx) > 8)) dot(px, x, y, panel);
    if (back) {
      dot(px, CX - 4, 15 + by, r.o, 8, 1);
      return;
    }
    paint(px, shape((s) => (side ? s.box(5, 16 + by, 23, 4) : s.box(10, 16 + by, 28, 4))), ramp(mix(base, '#2a1636', 0.12)));
    stamp(px, side ? 15 : CX - 3, 10 + by, PRINTS[print], { W: '#ffffff', K, P: '#ff8fab' });
  };
  switch (id) {
    case 'cat_black': return cat('#3a3646', '#f58ab8');
    case 'cat_pink': return cat('#f58ab8', '#ffd9e8');
    case 'bear': return round('#8a5a44', '#f2c6a8');
    case 'bunny': {
      band(px, dir, WHITE.d, by);
      for (const x of side ? [18, 30] : [16, 32]) {
        ears({ mask: shape((s) => s.ell(x, 6.5 + by, 3.6, 6.4)) }, WHITE, shape((s) => s.ell(x, 7 + by, 1.6, 4)), '#ffb3cf');
      }
      return undefined;
    }
    case 'bow_pink': return bow('#f58ab8');
    case 'bow_purple': return bow('#9a6ad0');
    case 'bow_black': return bow('#3a3646');
    case 'cap_black': return cap('#34313f', '#fbf8ff', 'crown');
    case 'cap_pink': return cap('#f58ab8', null, 'cat');
    case 'headphones': {
      const r = ramp('#d9c8f2');
      band(px, dir, r.o, by - 1);
      band(px, dir, r.b, by);
      for (const x of side ? [31] : [9.5, 38.5]) paint(px, shape((s) => s.ell(x, 25 + by, side ? 4.2 : 3.4, 5)), r);
      return undefined;
    }
    default: return undefined;
  }
}

function drawAccessoryFront(px, dir, id, by) {
  const side = dir === 'left';
  if (dir === 'up') return;
  if (id === 'clip_bow') stamp(px, side ? 25 : 30, 15 + by, ['BB...BB', 'BBBKBBB', 'BBBKBBB', 'BB...BB'], { B: '#ff8fbc', K: '#d9578f' });
  else if (id === 'clip_star') stamp(px, side ? 26 : 31, 15 + by, ['..S..', 'SSSSS', '.SSS.', 'S...S'], { S: '#ffd24f' });
  else if (id === 'glasses') {
    const G = { G: '#4d3b57' };
    const lens = ['.GGGGGG.', 'G......G', 'G......G', 'G......G', 'G......G', 'G......G', '.GGGGGG.'];
    if (side) {
      stamp(px, 11, 24 + by, lens.map((r) => r.slice(0, 6) + r[7]), G);
      stamp(px, 20, 24 + by, lens, G);
      dot(px, 18, 26 + by, G.G, 2, 1);
    } else {
      stamp(px, 13, 24 + by, lens, G);
      stamp(px, 27, 24 + by, lens, G);
      dot(px, 21, 26 + by, G.G, 6, 1);
    }
  }
}

/** Ba lô: nhìn trước thấy quai, nhìn nghiêng thấy sau lưng, nhìn sau thấy cả ba lô. */
function drawBackpack(px, dir, look, by, layer) {
  if (!look.accessory.startsWith('backpack_')) return;
  const cat = look.accessory === 'backpack_cat';
  const r = cat ? PINK : BLACK;
  const w = BODY_W[look.bodyType];
  if (dir === 'up' && layer === 'over') {
    if (cat) paint(px, shape((s) => s.poly([[17, 37 + by], [17.5, 32 + by], [22, 35 + by]]).poly([[31, 37 + by], [30.5, 32 + by], [26, 35 + by]])), r);
    paint(px, shape((s) => s.box(17, 35 + by, 14, 12)), r);
    if (cat) stamp(px, CX - 3, 39 + by, ['K....K', '..PP..'], { K, P: '#d9578f' });
    else dot(px, 19, 41 + by, '#8a84a8', 10, 1);
  } else if (dir === 'left' && layer === 'under') {
    paint(px, shape((s) => s.box(CX + w / 2 - 4, 35 + by, 8, 11)), r);
  } else if (dir === 'down' && layer === 'over') {
    dot(px, CX - w / 2 + 2, 36 + by, r.b, 2, 6);
    dot(px, CX + w / 2 - 4, 36 + by, r.b, 2, 6);
  }
}

/** Hiệu ứng nhỏ vẽ đè lên nhân vật: [x, y, hình]. breath = khói trắng khi thở, sweat = giọt mồ hôi. */
const FX = {
  breath1: [13, 33, ['.ww.', 'wwww', '.ww.']],
  breath2: [7, 31, ['..ww..', '.wwwwb', 'wwwwww', 'bwwww.']],
  breath3: [2, 29, ['.ww...', 'wwb.w.', '...www', '.w..b.']],
  sweat1: [34, 18, ['.u.', 'uuu', 'uwu', '.u.']],
  sweat2: [35, 21, ['.u.', 'uuu', 'uwu', '.u.']],
  cough: [8, 32, ['b..b.', '.w..w', 'b.w..', '..b.w']],
};
const FX_COLORS = { w: '#ffffff', b: '#c4ddf2', u: '#62b4ea' };

/** Ma-nơ-canh trong tiệm: da và tóc thành gỗ sáng, không có mặt. */
const MANNEQUIN = '#ecdcc8';
const WOOD_LINE = '#9a7a68';
const SKIN_TONES = new Set(Object.values(SKIN));

/** Nằm giường chỉ thấy tới vai, phần dưới nằm trong chăn. */
export const BED_CUT = 39;

/* ------------------------------ Ghép nhân vật ------------------------------ */
/**
 * @param {object} rawLook diện mạo (xem normalizeLook)
 * @param {'down'|'left'|'right'|'up'} dir
 * @param {{frame?: 0|1|2, arms?: [string, string], face?: string, hop?: number, wiggle?: number, dip?: number,
 *   shift?: number, fx?: string[], lean?: boolean, sit?: boolean, bed?: boolean, fish?: 'back'|'throw'|'hold'}} [pose] fish: hai tay cầm cần câu, sit: ngồi, bed: nằm trong chăn, lean: chúi người về trước khi nhìn nghiêng (mang nặng), dip: khom người xuống, shift: lệch ngang (run), fx: hiệu ứng trong FX
 * @returns {Uint8ClampedArray} RGBA PW×PH
 */
export function renderPixels(rawLook, dir, pose = {}) {
  const look = normalizeLook(rawLook);
  const wornOutfit = look.outfit;
  const outfitArt = CLOTHING.get(`outfit:${wornOutfit}`)?.art;
  if (outfitArt) look.outfit = outfitArt.base ?? 'tee';
  if (outfitArt?.color) look.shirt = outfitArt.color; // đồng phục có màu riêng, không theo màu áo đã chọn
  if (look.mannequin) look.hair = MANNEQUIN;
  const px = new Array(PW * PH).fill(null);
  const flip = dir === 'right';
  const d = flip ? 'left' : dir;
  const frame = pose.frame || 0;
  const by = (frame ? -1 : 0) + (pose.dip || 0);
  const def = HAIR[look.hairStyle];
  const hair = ramp(look.hair);
  const w = BODY_W[look.bodyType];
  const [armL, armR] = pose.arms || ['down', 'down'];
  const grip = pose.fish && FISH_GRIPS[d][pose.fish];
  const swing = frame === 1 ? 1 : frame === 2 ? -1 : 0;
  const extra = def.extra ? hairExtra(d, def.extra, by) : null;
  // Nhìn từ sau thì tay phải nằm bên kia màn hình
  const carry = (hx, hy, tilt) => look.held && drawHeld(px, look.held, d === 'up' ? PW - hx : hx, hy, d === 'up' ? -tilt : tilt);
  const onTop = def.extra === 'buns' || def.extra === 'knot';

  const paintHair = (m, top, height) => {
    paint(px, m, hair);
    strands(px, m, hair, top + by, height);
  };
  if (extra && (d !== 'up' || onTop)) paintHair(extra, onTop ? 3 : 12, onTop ? 14 : 34);
  drawBackpack(px, d, look, by, 'under');
  if (!pose.sit) drawLegs(px, d, look, frame);
  if (!pose.sit && look.outfit !== 'jumpsuit' && look.outfit !== 'overalls' && !DRESSES.has(look.outfit)) drawLayer(px, 'bottom', look.bottom, d, frame, 0, w);
  if (!pose.sit) drawLayer(px, 'shoes', look.shoes, d, frame, 0, w);
  if (grip && d === 'up') drawGripArms(px, d, look, w, grip, by);
  if (d !== 'left' && !grip) {
    if (armL === 'down') drawArm(px, CX - w / 2 - 3, look, armL, by + swing, -1);
    if (armR === 'down') drawArm(px, CX + w / 2 - 1, look, armR, by - swing, 1);
  }
  drawTorso(px, d, look, by);
  if (outfitArt?.accent) drawAccent(px, d, look, by, outfitArt.accent);
  if (pose.sit) drawSitLegs(px, d, look);
  if (d === 'left' && !grip) drawArm(px, CX - 1 + swing * 2, look, 'down', by, 0);
  drawLayer(px, 'outfit', wornOutfit, d, frame, by, w);
  const onFace = CLOTHING.get(`accessory:${look.accessory}`)?.art.over === 'head';
  if (!onFace) drawLayer(px, 'accessory', look.accessory, d, frame, by, w);
  if (armR === 'down' || d === 'left') {
    const side = d === 'left';
    carry(side ? CX + 1 + swing * 2 : CX + w / 2 + 2, 44 + by - (side ? 0 : d === 'up' ? -swing : swing), side ? -swing * 0.2 : 0);
  }
  drawBackpack(px, d, look, by, 'over');

  // Đầu
  const hx = d === 'left' ? CX - 1 : CX;
  paint(px, shape((s) => s.ell(hx, 24.5 + by, 13, 11.3)), SKIN, { flat: true });
  if (d === 'down') {
    for (const x of [11, 37]) paint(px, shape((s) => s.ell(x, 27 + by, 2.4, 3)), SKIN, { flat: true });
  }
  if (d !== 'up' && !look.mannequin) drawFace(px, d, look, pose.face || look.face, by);
  const cap = hairCap(d, def, by);
  // Nhìn từ sau, tóc dài/bob liền một khối với đỉnh đầu (không có đường viền cắt ngang)
  const merged = d === 'up' && ['bobback', 'long', 'wavy', 'mullet'].includes(def.extra);
  if (merged) for (let i = 0; i < cap.length; i++) cap[i] |= extra[i];
  // Tóc mái đổ bóng xuống trán
  if (d !== 'up') for (let i = PW * 2; i < px.length; i++) if (!cap[i] && (px[i] === SKIN.b) && cap[i - PW]) px[i] = SKIN.d;
  paintHair(cap, 8, merged ? 40 : 26);
  if (def.fade) {
    // Hai bên (và cả đầu đinh) cạo sát: tóc lẫn màu da, phần tóc dài trên đỉnh giữ nguyên
    const tone = mix(look.hair, SKIN.d, 0.3);
    const cx = d === 'left' ? CX + 1 : CX;
    for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
      if (!at(cap, x, y) || !at(cap, x - 1, y) || !at(cap, x + 1, y) || !at(cap, x, y - 1) || !at(cap, x, y + 1)) continue;
      const shaved = def.extra === 'quiff' ? y - by > 18 && (d === 'up' || Math.abs(x + 0.5 - cx) > 10 || (d === 'left' && x > 27))
        : def.extra === 'crest' ? (d === 'left' ? y - by > 15 : Math.abs(x + 0.5 - cx) > 5)
        : y - by > 18;
      if (shaved) dot(px, x, y, (x + y) % 2 || y - by > 24 ? tone : mix(tone, look.hair, 0.5));
    }
  }
  if (!def.fade) hairShine(px, cap, d, hair, by);
  if (d === 'left' && def.ear) paint(px, shape((s) => s.ell(30.5, 27 + by, 2.4, 3)), SKIN, { flat: true });
  if (extra && d === 'up' && !onTop && !merged) paintHair(extra, 12, 34);
  // Dây buộc tóc
  if (def.extra === 'pony' || def.extra === 'twin') {
    const ties = d === 'up' ? (def.extra === 'twin' ? [10, 35] : [10]) : def.extra === 'twin' && d === 'down' ? [10, 35] : [35];
    for (const x of ties) dot(px, x, 14 + by, '#f58ab8', 3, 3);
  }
  // Lông mày biểu cảm hiện trên mái tóc như truyện tranh
  if (d !== 'up' && !look.mannequin && FACES[pose.face || look.face]?.brow) drawFace(px, d, { ...look }, pose.face || look.face, by);
  drawHeadwear(px, d, look.headwear, by);
  drawLayer(px, 'headwear', look.headwear, d, frame, by, w);
  drawAccessoryFront(px, d, look.accessory, by);
  if (onFace) drawLayer(px, 'accessory', look.accessory, d, frame, by, BODY_W.normal);
  if (grip && d !== 'up') drawGripArms(px, d, look, w, grip, by);
  if (d !== 'left') {
    const wig = pose.wiggle || 0;
    if (armL === 'up') drawArm(px, CX - w / 2 - 3 - wig, look, 'up', by, -1);
    if (armR === 'up') drawArm(px, CX + w / 2 - 1 + wig, look, 'up', by, 1);
    if (armR === 'mouth') drawArm(px, CX + w / 2 - 1, look, 'mouth', by, 1);
    if (armR === 'up') carry(CX + w / 2 + 5 + wig, 28 + by, 0.35);
    if (armR === 'mouth') carry(CX + 3, 35 + by, 0);
  }
  for (const id of pose.fx || []) stamp(px, FX[id][0], FX[id][1] + by, FX[id][2], FX_COLORS);

  const out = new Uint8ClampedArray(PW * PH * 4);
  const hop = pose.hop || 0;
  const shift = pose.shift || 0;
  // Bóng dưới chân (không nhảy theo)
  const shadow = shape((s) => s.ell(CX, FEET_Y - 0.5, w / 2 + 4 - hop * 0.4, 2.2));
  if (!pose.bed) for (let i = 0; i < shadow.length; i++) if (shadow[i]) out.set([60, 40, 80, 46], i * 4);
  for (let y = 0; y < (pose.bed ? BED_CUT : PH); y++) {
    for (let x = 0; x < PW; x++) {
      let c = px[idx(x, y)];
      if (look.mannequin && SKIN_TONES.has(c)) c = c === SKIN.o ? WOOD_LINE : MANNEQUIN;
      const ty = y - hop;
      // Nhìn nghiêng luôn vẽ mặt hướng trái rồi mới lật: đầu chúi 2 điểm ảnh, thân 1
      const sx = x - (pose.lean && d === 'left' ? (y < 37 ? 2 : y < 44 ? 1 : 0) : 0);
      const tx = (flip ? PW - 1 - sx : sx) + shift;
      if (!c || !inside(tx, ty)) continue;
      out.set([...rgb(c), 255], idx(tx, ty) * 4);
    }
  }
  return out;
}

/** Hành động/biểu cảm: mỗi cái gồm vài khung chạy lặp. */
export const EMOTES = {
  wave: { name: 'Vẫy tay', icon: '👋', fps: 5, frames: [{ arms: ['down', 'up'], face: 'happy' }, { arms: ['down', 'up'], face: 'happy', wiggle: 2 }] },
  cheer: { name: 'Nhảy mừng', icon: '🎉', fps: 6, frames: [{ arms: ['up', 'up'], face: 'happy' }, { arms: ['up', 'up'], face: 'happy', hop: 4, frame: 1 }, { arms: ['up', 'up'], face: 'happy' }, { arms: ['up', 'up'], face: 'happy', hop: 4, frame: 2 }] },
  love: { name: 'Thả tim', icon: '💖', symbol: '💖', fps: 3, frames: [{ face: 'love' }, { face: 'love', frame: 1 }] },
  laugh: { name: 'Cười', icon: '😆', fps: 7, frames: [{ face: 'squint' }, { face: 'happy', hop: 1 }] },
  sad: { name: 'Khóc', icon: '😢', symbol: '💧', fps: 2, frames: [{ face: 'sad' }, { face: 'sad', frame: 1 }] },
  angry: { name: 'Giận', icon: '😠', symbol: '💢', fps: 5, frames: [{ face: 'angry' }, { face: 'angry', hop: 1 }] },
  wow: { name: 'Ngạc nhiên', icon: '😲', symbol: '❗', fps: 3, frames: [{ face: 'surprised' }, { face: 'surprised', hop: 2 }] },
  // Sức khỏe: tự chạy khi lạnh/ốm/mệt. svg = biểu tượng trong ui/vitalsHud.js
  cough: { name: 'Ho', svg: 'cough', fps: 6, frames: [
    { arms: ['down', 'mouth'], face: 'cough' }, { arms: ['down', 'mouth'], face: 'cough', dip: 1, fx: ['cough'] },
    { arms: ['down', 'mouth'], face: 'cough' }, { arms: ['down', 'mouth'], face: 'cough', dip: 1, fx: ['cough'] },
    { face: 'sick' }, { face: 'sick' }, { face: 'sick' },
  ] },
  fever: { name: 'Sốt', svg: 'fever', fps: 3, frames: [{ face: 'fever', fx: ['sweat1'] }, { face: 'fever', dip: 1, fx: ['sweat2'] }] },
  shiver: { name: 'Run vì lạnh', svg: 'shiver', fps: 12, frames: [[], [], ['breath1'], ['breath1'], ['breath2'], ['breath2'], ['breath2'], ['breath3'], ['breath3'], []].map((fx, i) => ({ face: 'cold', shift: i % 2, dip: 1, fx })) },
  tired: { name: 'Thở dốc', svg: 'tired', fps: 4, frames: [{ face: 'tired', dip: 1, fx: ['sweat1'] }, { face: 'tired', dip: 2, fx: ['sweat1'] }, { face: 'tired', dip: 2, fx: ['sweat2', 'breath1'] }, { face: 'tired', dip: 1, fx: ['sweat2', 'breath2'] }] },
};

/** Tình trạng sức khỏe từ server (vitals.emotion) → nét mặt thường trực và clip tự chạy khi đứng yên. */
export const MOODS = {
  cough: { face: 'sick', clip: 'cough' },
  fever: { face: 'fever', clip: 'fever' },
  cold: { face: 'cold', clip: 'shiver' },
  tired: { face: 'tired', clip: 'tired' },
};
