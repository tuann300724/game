// Bộ vẽ nhân vật chibi PIXEL: ghép nhiều lớp (tóc, mặt, áo, quần, giày, phụ kiện) trên lưới 48×56 điểm ảnh.
// Thuần JavaScript, không đụng DOM/Phaser: renderPixels(look, dir, pose) → mảng RGBA.
// Thiết kế dựa theo ảnh mẫu trong thư mục model/: đầu to, mắt long lanh, áo in hình mèo/vương miện, tai mèo, nơ, mũ…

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
  skirt_plaid: { kind: 'skirt', color: '#454362', plaid: '#8c86b8' },
};
const SHOES = { pink: '#f58ab8', black: '#3a3646', white: '#f4f0fb', red: '#d8434f', blue: '#5a94d6' };
const BODY_W = { slim: 12, normal: 14, athletic: 16, chubby: 18 };
const LONG_SLEEVES = new Set(['hoodie', 'hoodie_cat', 'hoodie_crown', 'jacket', 'varsity']);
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
    hair: (look.hair || '#5b4636').toLowerCase(),
    shirt: (look.shirt || '#ffb3c7').toLowerCase(),
    bodyType: BODY_W[look.bodyType] ? look.bodyType : 'normal',
    hairStyle: HAIR[style] ? style : 'short',
    outfit: look.outfit || 'tee',
    bottom: BOTTOMS[parts.bottom] ? parts.bottom : LOOK_DEFAULTS[gender].bottom,
    shoes: SHOES[parts.shoes] ? parts.shoes : 'white',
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
    default:
      return 21 + [0, 1, 1, 1, 0, -1][x % 6];
  }
}

function hairCap(dir, def, by) {
  const side = dir === 'left';
  const cx = side ? CX + 1 : CX;
  return shape((s) => {
    s.ell(cx, 22 + by, 14.6, 13.2);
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
      s.ell(34, 26 + by, 5.2, 6.5);
    } else {
      const lock = [[9.5, 20 + by], [14, 20 + by], [13, 18 + h + by], [11, 20 + h + by], [9.5, 17 + h + by]];
      s.poly(lock).poly(mirrorPts(lock));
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
const EYE_HAPPY = ['.KKK.', 'K...K', 'K...K'];
const EYE_HEART = ['H.H..', 'HHHHH', 'HLHHH', '.HHH.', '..H..'];
const EYE_SQUINT = ['K....', '.KK..', '...K.', '.KK..', 'K....'];
const EYE_SLEEPY = ['KKKKK', 'KIIDK', '.IIL.'];
const EYE_WIDE = ['.KKK.', 'KWWWK', 'KWKWK', 'KWWWK', '.KKK.'];

const FACES = {
  smile: { eyes: [EYE_OPEN, EYE_OPEN], mouth: 'smile' },
  happy: { eyes: [EYE_HAPPY, EYE_HAPPY], mouth: 'open' },
  wink: { eyes: [EYE_OPEN, EYE_HAPPY], mouth: 'open' },
  love: { eyes: [EYE_HEART, EYE_HEART], mouth: 'open' },
  squint: { eyes: [EYE_SQUINT, EYE_SQUINT], mouth: 'smile' },
  sleepy: { eyes: [EYE_SLEEPY, EYE_SLEEPY], mouth: 'flat' },
  shy: { eyes: [EYE_OPEN, EYE_OPEN], mouth: 'flat', blush: 2 },
  cool: { eyes: [EYE_OPEN, EYE_OPEN], mouth: 'flat', brow: 'angry' },
  surprised: { eyes: [EYE_WIDE, EYE_WIDE], mouth: 'o' },
  sad: { eyes: [EYE_OPEN, EYE_OPEN], mouth: 'frown', brow: 'sad', tears: true },
  angry: { eyes: [EYE_OPEN, EYE_OPEN], mouth: 'frown', brow: 'angry' },
};

function drawFace(px, dir, look, faceId, by) {
  const f = FACES[faceId] || FACES.smile;
  const side = dir === 'left';
  const iris = EYE_COLORS[look.eyes];
  const colors = { K, W: '#ffffff', D: mix(iris, '#2a1636', 0.5), I: iris, L: mix(iris, '#ffc2d6', 0.6), H: '#ee4468' };
  const bottom = 30 + by;
  // Nghiêng 3/4: mắt phía xa hẹp hơn
  const spots = side ? [{ x: 13, narrow: true }, { x: 21 }] : [{ x: 15 }, { x: 28 }];
  spots.forEach(({ x: x0, narrow }, i) => {
    let rows = f.eyes[i];
    if (narrow) rows = rows.map((r) => r[0] + r[1] + r.slice(3));
    // Mắt mở to 6 điểm, nới ra phía má
    const x = f.eyes[i] === EYE_OPEN && i === 0 ? x0 - 1 : x0;
    const closed = rows.length <= 3;
    const y = bottom - rows.length - (closed ? 1 : 0);
    // Mắt ">" "<" đối xứng; các mắt khác giữ nguyên hướng ánh sáng
    stamp(px, x, y, rows, colors, f.eyes[i] === EYE_SQUINT && i === 1);
    if (look.gender === 'female' && f.eyes[i] === EYE_OPEN) dot(px, i === 0 ? x - 1 : x + 6, y + 1, K);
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
  const bl = f.blush === 2 ? ['#ff9fa8', 4] : ['#ffb9b4', 3];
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
  const M = { K: '#8d3b44', R: '#d9485f', P: '#ff9aa8' };
  const mouths = {
    smile: ['K..K', '.KK.'],
    flat: ['....', '.KK.'],
    open: ['KKKK', 'KRRK', '.PP.'],
    o: ['.KK.', 'KRRK', '.KK.'],
    frown: ['....', '.KK.', 'K..K'],
  };
  stamp(px, mx, my, mouths[f.mouth], M);
}

/* ------------------------------ Quần áo ------------------------------ */
function drawLegs(px, dir, look, frame) {
  const w = BODY_W[look.bodyType];
  const dress = DRESSES.has(look.outfit);
  const bt = BOTTOMS[look.bottom];
  const overalls = look.outfit === 'overalls';
  const pants = overalls ? ramp(look.shirt) : ramp(bt.color);
  const kind = overalls ? 'pants' : dress ? 'skirt' : bt.kind;
  const shoe = ramp(SHOES[look.shoes]);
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
      dot(px, leg.x, top + 3 + leg.y, bt.cuff, legW, 1);
    } else if (kind === 'pants' && !overalls) {
      if (bt.stripe) dot(px, dir === 'left' ? leg.x + 2 : leg.x === CX ? leg.x + legW - 2 : leg.x + 1, top + 1, bt.stripe, 1, bottomY - top - 3);
      if (bt.cuff) dot(px, leg.x, bottomY - 4, bt.cuff, legW, 1);
    } else if (kind === 'skirt') {
      dot(px, leg.x + 1, bottomY - 4, '#ffffff', legW - 2, 1); // tất trắng
    }
    // Giày: mũi nhô ra theo hướng đi, đế trắng
    const sx = dir === 'left' ? leg.x - 2 : leg.x - (leg.x === CX ? 0 : 1);
    const sw = dir === 'left' ? legW + 2 : legW + 1;
    paint(px, shape((s) => s.box(sx, bottomY - 3, sw, 4)), shoe);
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

function sleeveColors(look) {
  const shirt = ramp(look.shirt);
  if (look.outfit === 'varsity' || look.outfit === 'overalls' || look.outfit === 'sailor' || look.outfit === 'pinafore') return WHITE;
  return shirt;
}

/** arm: 'down' | 'up' (giơ tay). */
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
  paint(px, shape((s) => s.box(x, 36 + dy, 4, 10)), SKIN);
  paint(px, shape((s) => s.box(x, 36 + dy, 4, long ? 8 : 5)), sleeve);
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
  if (!look.accessory.startsWith('backpack')) return;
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

/* ------------------------------ Ghép nhân vật ------------------------------ */
/**
 * @param {object} rawLook diện mạo (xem normalizeLook)
 * @param {'down'|'left'|'right'|'up'} dir
 * @param {{frame?: 0|1|2, arms?: [string, string], face?: string, hop?: number, wiggle?: number}} [pose]
 * @returns {Uint8ClampedArray} RGBA PW×PH
 */
export function renderPixels(rawLook, dir, pose = {}) {
  const look = normalizeLook(rawLook);
  const px = new Array(PW * PH).fill(null);
  const flip = dir === 'right';
  const d = flip ? 'left' : dir;
  const frame = pose.frame || 0;
  const by = frame ? -1 : 0;
  const def = HAIR[look.hairStyle];
  const hair = ramp(look.hair);
  const w = BODY_W[look.bodyType];
  const [armL, armR] = pose.arms || ['down', 'down'];
  const swing = frame === 1 ? 1 : frame === 2 ? -1 : 0;
  const extra = def.extra ? hairExtra(d, def.extra, by) : null;
  const onTop = def.extra === 'buns' || def.extra === 'knot';

  const paintHair = (m, top, height) => {
    paint(px, m, hair);
    strands(px, m, hair, top + by, height);
  };
  if (extra && (d !== 'up' || onTop)) paintHair(extra, onTop ? 3 : 12, onTop ? 14 : 34);
  drawBackpack(px, d, look, by, 'under');
  drawLegs(px, d, look, frame);
  if (d !== 'left') {
    if (armL === 'down') drawArm(px, CX - w / 2 - 3, look, armL, by + swing, -1);
    if (armR === 'down') drawArm(px, CX + w / 2 - 1, look, armR, by - swing, 1);
  }
  drawTorso(px, d, look, by);
  if (d === 'left') drawArm(px, CX - 1 + swing * 2, look, 'down', by, 0);
  drawBackpack(px, d, look, by, 'over');

  // Đầu
  const hx = d === 'left' ? CX - 1 : CX;
  paint(px, shape((s) => s.ell(hx, 24.5 + by, 13, 11.3)), SKIN, { flat: true });
  if (d === 'down') {
    for (const x of [11, 37]) paint(px, shape((s) => s.ell(x, 27 + by, 2.4, 3)), SKIN, { flat: true });
  }
  if (d !== 'up') drawFace(px, d, look, pose.face || look.face, by);
  const cap = hairCap(d, def, by);
  // Nhìn từ sau, tóc dài/bob liền một khối với đỉnh đầu (không có đường viền cắt ngang)
  const merged = d === 'up' && ['bobback', 'long', 'wavy'].includes(def.extra);
  if (merged) for (let i = 0; i < cap.length; i++) cap[i] |= extra[i];
  // Tóc mái đổ bóng xuống trán
  if (d !== 'up') for (let i = PW * 2; i < px.length; i++) if (!cap[i] && (px[i] === SKIN.b) && cap[i - PW]) px[i] = SKIN.d;
  paintHair(cap, 8, merged ? 40 : 26);
  hairShine(px, cap, d, hair, by);
  if (d === 'left' && def.ear) paint(px, shape((s) => s.ell(30.5, 27 + by, 2.4, 3)), SKIN, { flat: true });
  if (extra && d === 'up' && !onTop && !merged) paintHair(extra, 12, 34);
  // Dây buộc tóc
  if (def.extra === 'pony' || def.extra === 'twin') {
    const ties = d === 'up' ? (def.extra === 'twin' ? [10, 35] : [10]) : def.extra === 'twin' && d === 'down' ? [10, 35] : [35];
    for (const x of ties) dot(px, x, 14 + by, '#f58ab8', 3, 3);
  }
  // Lông mày biểu cảm hiện trên mái tóc như truyện tranh
  if (d !== 'up' && FACES[pose.face || look.face]?.brow) drawFace(px, d, { ...look }, pose.face || look.face, by);
  drawHeadwear(px, d, look.headwear, by);
  drawAccessoryFront(px, d, look.accessory, by);
  if (d !== 'left') {
    const wig = pose.wiggle || 0;
    if (armL === 'up') drawArm(px, CX - w / 2 - 3 - wig, look, 'up', by, -1);
    if (armR === 'up') drawArm(px, CX + w / 2 - 1 + wig, look, 'up', by, 1);
  }

  const out = new Uint8ClampedArray(PW * PH * 4);
  const hop = pose.hop || 0;
  // Bóng dưới chân (không nhảy theo)
  const shadow = shape((s) => s.ell(CX, FEET_Y - 0.5, w / 2 + 4 - hop * 0.4, 2.2));
  for (let i = 0; i < shadow.length; i++) if (shadow[i]) out.set([60, 40, 80, 46], i * 4);
  for (let y = 0; y < PH; y++) {
    for (let x = 0; x < PW; x++) {
      const c = px[idx(x, y)];
      const ty = y - hop;
      if (!c || ty < 0) continue;
      out.set([...rgb(c), 255], idx(flip ? PW - 1 - x : x, ty) * 4);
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
};
