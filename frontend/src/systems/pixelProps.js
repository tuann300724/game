// Vật thể pixel ngoài trời: cây, đá, núi tuyết, đồi cỏ, hàng rào, đài phun nước, đèn, ghế, bồn hoa, thuyền, sóng.
import { Pix, bayer, hash, mix, noise, pixTexture, ramp } from './pixelKit.js';

const WOOD = ramp('#c98f62');
const BARK = ramp('#a8765a');
const STONE = ramp('#cfc3da');
const METAL = ramp('#7d6a94');
const CREAM = ramp('#fff2dc');
const PINK = ramp('#f58fb0');
export const PETALS = ['#ff9fc0', '#fff0a0', '#ffffff', '#cfb4ff'];

/* ---------------------------- Tán lá ---------------------------- */
/** Tán lá từ nhiều cụm tròn chồng nhau; mỗi cụm sáng trên-trái, tối dưới-phải, mép răng cưa như lá. */
export function foliage(p, blobs, color, seed) {
  const r = ramp(color);
  const deep = mix(color, '#35506e', 0.42);
  for (const [cx, cy, rad] of blobs) {
    p.area(cx - rad - 2, cy - rad - 2, rad * 2 + 5, rad * 2 + 5, (x, y) => {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const leaf = (hash(x >> 1, y >> 1, seed) - 0.5) * 2;
      const q = Math.hypot(dx, dy) + leaf * 0.9;
      if (q > rad) return null;
      const light = (-dx * 0.5 - dy * 0.85) / rad + leaf * 0.2;
      if (q > rad - 1.3 && light < -0.2) return deep;
      return light > 0.62 ? r.h : light > 0.22 ? r.l : light > -0.32 ? r.b : light > -0.75 ? r.d : deep;
    });
  }
}

function trunk(p, cx, top, bottom, half) {
  p.area(cx - half - 2, top, half * 2 + 4, bottom - top, (x, y) => {
    const flare = y > bottom - 4 ? y - (bottom - 4) : 0;
    const l = x - (cx - half - Math.floor(flare / 2));
    const w = half * 2 + Math.floor(flare / 2) * 2;
    if (l < 0 || l >= w) return null;
    if (l === 0) return BARK.l;
    return l >= w - 2 ? BARK.d : hash(x, y >> 2, 3) > 0.75 ? BARK.d : BARK.b;
  });
}

function roundTree(color, seed, dots) {
  const p = new Pix(56, 72);
  trunk(p, 28, 46, 68, 4);
  foliage(p, [[28, 18, 14], [15, 28, 12], [41, 28, 12], [28, 31, 14], [19, 40, 10], [37, 40, 10], [28, 42, 10]], color, seed);
  if (dots) {
    const d = ramp(dots);
    for (const [x, y] of [[14, 27], [26, 15], [38, 23], [31, 33], [19, 39], [40, 36], [25, 45]]) p.ball(x, y, 2.6, 2.6, d);
  }
  return p.outline('#4b4468').shadow(28, 67, 17, 4.4);
}

function pineTree(color, seed) {
  const p = new Pix(48, 78);
  const r = ramp(color);
  const deep = mix(color, '#35406e', 0.45);
  trunk(p, 24, 60, 74, 3);
  for (const [top, h, half] of [[38, 26, 18], [24, 23, 15], [12, 20, 11], [3, 15, 7]].values()) {
    p.area(0, top, 48, h + 3, (x, y) => {
      const t = (y - top) / h;
      const jag = [0, 1, 2, 3, 2, 1][(x + top) % 6];
      const u = (x + 0.5 - 24) / (half * Math.min(1, t) + 0.8);
      if (Math.abs(u) > 1 || y > top + h - Math.abs(u) * 3 - 3 + jag) return null;
      const n = hash(x >> 1, y >> 1, seed) * 0.5;
      const light = -u * 0.7 + (0.5 - t) * 0.7 + n - 0.2;
      return t > 0.82 ? deep : light > 0.55 ? r.l : light > 0 ? r.b : light > -0.5 ? r.d : deep;
    });
  }
  return p.outline('#3f4368').shadow(24, 73, 14, 4);
}

function palmTree() {
  const p = new Pix(60, 74);
  for (let y = 24; y < 70; y++) {
    const x = Math.round(30 - 6 * Math.sin(((y - 24) / 46) * 1.9));
    const ring = y % 5 === 0;
    p.area(x - 2, y, 5, 1, (ix) => (ring ? BARK.d : ix === x - 2 ? WOOD.l : ix === x + 2 ? BARK.d : WOOD.b));
  }
  const leaf = ramp('#6fc57c');
  for (const [ax, ay, droop] of [[-24, 4, 14], [24, 4, 14], [-20, -10, 10], [20, -10, 10], [-9, 12, 10], [10, 12, 10], [1, -16, 0]]) {
    for (let i = 0; i <= 26; i++) {
      const t = i / 26;
      const x = Math.round(30 + ax * t);
      const y = Math.round(22 + ay * t + droop * t * t - 5 * Math.sin(t * Math.PI));
      const half = Math.round(4.2 * Math.sin(Math.min(1, t + 0.18) * Math.PI)) + 1;
      for (let j = -half; j <= half; j++) if (j < half || i % 4 < 2) p.set(x, y + j, j < -1 ? leaf.h : j < 0 ? leaf.l : j === 0 ? leaf.d : leaf.b);
    }
  }
  for (const [x, y] of [[27, 26], [33, 26], [30, 29]]) p.ball(x, y, 3, 3, ramp('#a86f4c'));
  return p.outline('#4b4468').shadow(31, 70, 13, 3.6);
}

export const TREES = ['tree_oak', 'tree_lime', 'tree_apple', 'tree_pine', 'tree_sakura'];
export function treeTextures(scene) {
  pixTexture(scene, 'tree_oak', () => roundTree('#74c278', 1));
  pixTexture(scene, 'tree_lime', () => roundTree('#97cf6c', 2));
  pixTexture(scene, 'tree_apple', () => roundTree('#69b884', 3, '#ff6f7d'));
  pixTexture(scene, 'tree_pine', () => pineTree('#57a886', 4));
  pixTexture(scene, 'tree_sakura', () => roundTree('#ffacc9', 5));
  pixTexture(scene, 'tree_palm', palmTree);
}

/* ---------------------------- Đá, núi, đồi ---------------------------- */
export function rockTexture(scene, v) {
  return pixTexture(scene, `rock_${v}`, () => {
    const p = new Pix(38, 34);
    const parts = v ? [[14, 19, 11, 10], [25, 23, 9, 7]] : [[19, 18, 14, 12], [9, 26, 6, 4]];
    for (const [cx, cy, rx, ry] of parts) {
      p.area(cx - rx, cy - ry, rx * 2 + 1, ry * 2 + 1, (x, y) => {
        const u = (x + 0.5 - cx) / rx;
        const w = (y + 0.5 - cy) / ry;
        // Khối đá vát cạnh thay vì tròn
        if (Math.max(Math.abs(u), Math.abs(w), (Math.abs(u) + Math.abs(w)) * 0.72) > 1) return null;
        const face = -w * 0.8 - u * 0.45 + (hash(x >> 2, y >> 2, v) - 0.5) * 0.35;
        return face > 0.55 ? STONE.h : face > 0.15 ? STONE.l : face > -0.35 ? STONE.b : face > -0.75 ? STONE.d : mix('#cfc3da', '#4a3566', 0.45);
      });
    }
    p.area(6, 8, 26, 14, (x, y) => (p.get(x, y) && !p.get(x, y - 3) && hash(x >> 1, y, 9) > 0.35 ? '#8fcb7e' : null)); // rêu
    return p.outline('#54446e').shadow(19, 30, 16, 3.4);
  });
}

/** Núi nhiều mặt đá, sườn trái sáng, sườn phải tối, đỉnh phủ tuyết. */
export function peakTexture(scene, big, v) {
  return pixTexture(scene, `peak_${big ? 'b' : 's'}${v}`, () => {
    const W = big ? 92 : 56;
    const H = big ? 104 : 62;
    const p = new Pix(W, H);
    const apex = W * (v ? 0.56 : 0.45);
    const colors = ['#d9cfe2', '#bdb0cd', '#a394b9', '#86759f', '#6b5a88'];
    const snow = ['#ffffff', '#e6eefb', '#bccdea'];
    p.area(0, 2, W, H - 4, (x, y) => {
      const t = (y - 2) / (H - 6);
      const jag = (noise(x, y, 7, 30 + v) - 0.5) * 7;
      const left = apex - apex * t ** 0.92 + jag * 0.6;
      const right = apex + (W - apex) * t ** 0.92 + jag * 0.6;
      if (x < left || x > right || y > H - 5 - Math.round(6 * Math.abs((x - W / 2) / (W / 2)) ** 3 + noise(x, 0, 6, 35 + v) * 2)) return null;
      // Sống núi gấp khúc chia hai sườn; các gờ phụ tạo mặt đá
      const ridge = apex + Math.sin(y * 0.16 + v) * 3 * t + (noise(0, y, 9, 31 + v) - 0.5) * 15 * t;
      const facet = noise(x * 1.6 - y * 0.55, y * 0.5 + x * 0.3, 11, 32 + v) - 0.5;
      const lit = x < ridge;
      const snowLine = 0.36 + (noise(x, 0, 5, 33 + v) - 0.5) * 0.28;
      if (t < snowLine) return snow[lit ? (facet > 0.22 ? 1 : 0) : facet > 0.1 ? 1 : 2];
      if (t < snowLine + 0.025) return colors[3];
      const tone = (lit ? 1 : 3) - facet * 3 + (t > 0.85 ? 0.6 : 0) + (bayer(x, y) - 0.5) * 0.4;
      return colors[Math.max(0, Math.min(4, Math.round(tone)))];
    });
    // Bụi cỏ bám chân núi
    for (let x = 4; x < W - 8; x += 9) if (hash(x, v, 34) > 0.35) foliage(p, [[x + 3, H - 7 - Math.round(5 * Math.abs((x + 3 - W / 2) / (W / 2)) ** 3), 4]], '#8fcb7e', x);
    return p.outline('#54446e').shadow(W / 2, H - 4, W / 2 - 2, 4);
  });
}

/** Đồi cỏ cao: mặt trên phẳng có cỏ hoa, vách đất đá phía trước. w, h tính bằng px của vùng ô bị chặn. */
export const HILL_RISE = 26;
export function hillTexture(scene, w, h) {
  return pixTexture(scene, `hill_${w}x${h}`, () => {
    const W = w + 8;
    const H = h + HILL_RISE;
    const p = new Pix(W, H);
    const r = ramp('#a2d882');
    const cliff = ['#d6a878', '#c08e64', '#a67555', '#8a5d4b', '#6f4843'];
    const inside = (x, y, top, bottom) => {
      const u = Math.abs((x + 0.5 - W / 2) / (W / 2 - 2));
      const v = Math.abs((y - (top + bottom) / 2) / ((bottom - top) / 2));
      return u ** 4 + v ** 4 < 1 + (noise(x, y, 8, 40) - 0.5) * 0.35;
    };
    const topEnd = H - HILL_RISE - 4;
    p.area(0, 0, W, H - 2, (x, y) => {
      if (inside(x, y, 1, topEnd)) {
        const n = noise(x, y, 20, 41) + (0.5 - y / topEnd) * 0.3 + (bayer(x, y) - 0.5) * 0.12;
        return n > 0.68 ? r.h : n > 0.45 ? r.l : r.b;
      }
      for (let k = 1; k <= HILL_RISE; k++) {
        if (!inside(x, y - k, 1, topEnd)) continue;
        if (k <= 3 + hash(x >> 1, 0, 42) * 5) return k < 3 ? '#86c474' : '#62a568'; // cỏ rủ xuống mép
        const layer = Math.floor((k + noise(x, 0, 10, 43) * 5) / 6);
        const seam = Math.floor((k + noise(x, 0, 10, 43) * 5) % 6) === 0 || (hash((x + layer * 5) >> 3, layer, 44) > 0.4 && (x + layer * 5) % 8 === 0);
        const side = Math.abs(x - W / 2) / (W / 2);
        return cliff[Math.min(4, Math.round(layer * 0.5 + side * side * 1.4 + (x > W / 2 ? 0.4 : 0)) + (seam ? 1 : 0))];
      }
      return null;
    });
    for (let i = 0; i < w / 10; i++) {
      const x = 12 + Math.floor(hash(i, 1, 45) * (W - 28));
      const y = 8 + Math.floor(hash(i, 2, 45) * (topEnd - 18));
      if (i % 3 === 0) p.stamp(x, y, ['.p.', 'pyp', '.p.', '.s.'], { p: PETALS[i % 4], y: '#ffc94d', s: '#5fa565' });
      else p.stamp(x, y, ['l..d.', '.l.d.', '.ldd.'], { l: '#d8f5b0', d: '#74b86e' });
    }
    foliage(p, [[16, H - 6, 5], [23, H - 5, 4], [W - 18, H - 6, 5]], '#86c474', 46);
    return p.outline('#4e5a55').shadow(W / 2, H - 5, W / 2 - 2, 4.5);
  });
}

/* ---------------------------- Đồ ngoài phố ---------------------------- */
/** Hàng rào nối sang ô rào bên cạnh (mask 4 bit: trên, phải, dưới, trái). */
export function fenceTexture(scene, mask) {
  return pixTexture(scene, `pfence_${mask}`, () => {
    const p = new Pix(32, 40);
    const rail = (x, y, w) => p.area(x, y, w, 5, (ix, iy) => [WOOD.o, WOOD.h, WOOD.b, (ix >> 2) % 3 ? WOOD.b : WOOD.d, WOOD.o][iy - y]);
    const post = (x, y, w, h) => p.area(x, y, w, h, (ix) => (ix === x || ix === x + w - 1 ? WOOD.o : ix === x + 1 ? WOOD.l : WOOD.b));
    if (mask & 1) post(14, 0, 5, 24);
    if (mask & 4) post(14, 26, 5, 14);
    for (const y of [21, 29]) {
      if (mask & 8) rail(0, y, 16);
      if (mask & 2) rail(16, y, 16);
    }
    // Nan rào nhỏ giữa hai cọc cho hàng rào kín và mềm mắt hơn
    for (const [bit, x] of [[8, 2], [2, 24]]) if (mask & bit) p.box(x, 17, 6, 20, WOOD).area(x + 1, 16, 4, 1, WOOD.o).area(x + 2, 17, 2, 2, WOOD.h);
    p.box(11, 14, 10, 24, WOOD);
    p.ball(16, 13, 5, 4, { ...WOOD, b: WOOD.l }); // đầu cọc tròn
    return p;
  });
}

export function fountainTexture(scene) {
  return pixTexture(scene, 'fountain', () => {
    const p = new Pix(96, 116);
    const basin = (cx, cy, rx, ry, depth, water) => {
      const dark = ['#a596b8', '#93839f', '#7c6c8f'];
      p.area(cx - rx, cy - ry, rx * 2 + 1, ry * 2 + depth + 1, (x, y) => {
        const u = (x + 0.5 - cx) / rx;
        const half = ry * Math.sqrt(Math.max(0, 1 - u * u));
        if (Math.abs(u) > 1 || y < cy - half || y > cy + half + depth) return null;
        if (y > cy + half) return (x + (y > cy + half + depth / 2 ? 6 : 0)) % 12 === 0 ? dark[2] : u < -0.3 ? STONE.b : u < 0.5 ? dark[0] : dark[1];
        const v = (y - cy) / ry;
        const q = u * u + v * v;
        if (q > 0.72) return v < 0 ? STONE.l : STONE.h;
        if (q > 0.64) return dark[2];
        return (y + (x >> 3)) % 7 === 0 && hash(x >> 2, y, 7) > 0.5 ? '#e0fbff' : q > 0.45 ? water[1] : water[0];
      });
    };
    basin(48, 78, 46, 24, 11, ['#8fe0ee', '#62c3e0']);
    p.area(42, 44, 12, 36, (x) => (x < 44 ? STONE.h : x < 49 ? STONE.b : STONE.d));
    basin(48, 42, 21, 8, 5, ['#a5ecf4', '#74cfe6']);
    p.area(45, 24, 6, 16, (x) => (x < 47 ? STONE.h : x < 49 ? STONE.b : STONE.d));
    p.ball(48, 21, 5, 5, PINK);
    return p.outline('#5c4b78');
  });
}

const PROPS = {
  lamp: () => {
    const p = new Pix(24, 66);
    p.area(10, 22, 4, 38, (x) => [METAL.l, METAL.b, METAL.d, METAL.o][x - 10]);
    p.box(7, 58, 10, 5, METAL);
    p.box(9, 34, 6, 4, METAL);
    p.area(6, 10, 12, 13, (x, y) => (x === 6 || x === 17 || y === 22 || x === 12 ? METAL.o : y < 14 ? '#fff9dc' : '#ffe79a'));
    for (let i = 0; i < 6; i++) p.area(10 - i, 4 + i, 4 + i * 2, 1, (x) => (x < 12 ? PINK.l : PINK.b));
    p.area(11, 2, 2, 2, '#ffd76a');
    return p.outline('#4a3a5e').shadow(12, 62, 8, 2.6);
  },
  bench: () => {
    const p = new Pix(38, 30);
    for (const x of [5, 29]) p.box(x, 14, 4, 13, METAL);
    for (const y of [3, 8]) p.box(2, y, 34, 5, WOOD);
    p.box(1, 15, 36, 7, WOOD);
    return p.shadow(19, 26, 17, 2.8);
  },
  planter: () => {
    const p = new Pix(36, 40);
    foliage(p, [[10, 19, 7], [26, 19, 7], [18, 14, 9], [18, 22, 9]], '#7cc878', 8);
    [[9, 15], [17, 8], [25, 16], [14, 20], [22, 21], [28, 23], [7, 23]].forEach(([x, y], i) => p.stamp(x - 2, y - 2, ['.pp.', 'pyyp', 'pyyp', '.pp.'], { p: PETALS[i % 4], y: '#ffc94d' }));
    const clay = ramp('#eeb396');
    p.box(5, 26, 26, 11, clay).box(3, 24, 30, 5, clay);
    return p.outline('#5c4460').shadow(18, 36, 16, 3);
  },
  scarecrow: () => {
    const p = new Pix(46, 66);
    const straw = ramp('#f2cf6a');
    const shirt = ramp('#7fb2e6');
    p.area(21, 30, 4, 34, (x) => [WOOD.l, WOOD.b, WOOD.b, WOOD.d][x - 21]);
    p.area(4, 32, 38, 3, WOOD.b);
    p.area(8, 30, 30, 7, (x, y) => (y === 36 ? shirt.d : (x >> 2) % 3 === 0 ? shirt.l : shirt.b)); // tay áo
    p.area(14, 30, 18, 20, (x, y) => ((x >> 2) % 3 === 0 || (y >> 2) % 3 === 0 ? shirt.l : x > 28 ? shirt.d : shirt.b));
    p.area(17, 41, 5, 5, PINK.b).area(17, 41, 5, 1, PINK.h); // miếng vá
    for (const x of [5, 38]) for (let i = 0; i < 4; i++) p.area(x - 1 + i, 31 + (i & 1), 1, 7, i & 1 ? straw.d : straw.b);
    for (let i = 0; i < 9; i++) p.area(14 + i * 2, 49, 2, 4 + (i % 3), i & 1 ? straw.d : straw.b);
    p.ball(23, 21, 9, 8.5, ramp('#ffe3b0'), false);
    p.area(18, 20, 2, 3, '#4a2a50').area(26, 20, 2, 3, '#4a2a50').area(21, 25, 4, 1, '#b3324c').area(15, 23, 3, 2, '#ffb0b8').area(28, 23, 3, 2, '#ffb0b8');
    p.area(8, 13, 30, 4, (x, y) => (y === 13 ? straw.h : y === 16 ? straw.d : straw.b)).area(14, 5, 18, 8, (x, y) => ((x < 16 || x > 29) && y < 7 ? null : x < 18 ? straw.h : x > 27 ? straw.d : straw.b));
    p.area(14, 11, 18, 2, '#ff7f9a').area(28, 7, 4, 4, '#ff9fc0').set(29, 8, '#fff3a0').set(30, 9, '#fff3a0');
    return p.outline('#5c4460').shadow(23, 63, 11, 2.6);
  },
  garden_stall: () => {
    const p = new Pix(88, 78);
    for (const x of [7, 77]) p.area(x, 22, 4, 50, (px) => [WOOD.l, WOOD.b, WOOD.b, WOOD.d][px - x]);
    p.box(5, 46, 78, 27, WOOD);
    for (const x of [24, 44, 64]) p.area(x, 49, 1, 22, WOOD.d);
    p.box(2, 42, 84, 6, { ...WOOD, b: WOOD.l });
    // Khay cây con và nông sản trên mặt quầy
    for (const [x, c] of [[12, '#ff9a4f'], [20, '#ff6f61'], [60, '#a070e0'], [68, '#ffd95a']]) p.ball(x, 39, 4.4, 4, ramp(c)).area(x - 1, 33, 2, 3, '#6fb863');
    for (const x of [32, 42, 52]) {
      p.box(x - 4, 36, 9, 7, ramp('#e58f6a'));
      p.area(x, 30, 1, 6, '#5fa35c').area(x - 3, 29, 3, 2, '#8fd47a').area(x + 1, 28, 3, 2, '#8fd47a');
    }
    // Mái vải sọc
    p.area(0, 6, 88, 20, (x, y) => {
      const i = Math.floor(x / 11);
      const drop = y - 18 - Math.sqrt(Math.max(0, 30 - ((x % 11) - 5) ** 2)) * 1.2;
      if (drop > 0 || (y < 10 && (x < 10 - y || x > 77 + y))) return null;
      const c = i % 2 ? ['#ffffff', '#f3e6ef'] : ['#8fd47a', '#74bd68'];
      return y < 8 ? c[0] : y > 18 ? c[1] : c[0];
    });
    p.ball(44, 8, 7, 6, ramp('#ff9cc2')).area(43, 1, 3, 4, '#6fb863'); // bông trang trí
    return p.outline('#5c4460').shadow(44, 73, 41, 4);
  },
  water_barrel: () => {
    const p = new Pix(30, 36);
    p.box(4, 9, 22, 24, WOOD);
    for (const x of [9, 14, 20]) p.area(x, 11, 1, 20, WOOD.d);
    for (const y of [14, 26]) p.area(4, y, 22, 3, (_x, iy) => [METAL.l, METAL.b, METAL.d][iy - y]);
    p.ball(15, 9, 11, 4.5, WOOD, false).ball(15, 9, 9, 3.2, ramp('#7fd0ee'), false).area(10, 8, 5, 1, '#ffffff');
    return p.outline('#5c4460').shadow(15, 33, 13, 2.4);
  },
  veggie_crate: () => {
    const p = new Pix(38, 34);
    for (const [x, y, c] of [[9, 13, '#ff9a4f'], [17, 11, '#ff6f61'], [26, 13, '#ffc93c'], [13, 8, '#ff6f61'], [22, 7, '#ff9a4f']]) p.ball(x, y, 5, 5, ramp(c)).area(x - 1, y - 7, 2, 3, '#6fb863');
    p.box(3, 15, 32, 15, WOOD);
    for (const y of [19, 24]) p.area(4, y, 30, 1, WOOD.d);
    p.area(7, 16, 2, 13, WOOD.d).area(29, 16, 2, 13, WOOD.d);
    return p.outline('#5c4460').shadow(19, 30, 17, 2.6);
  },
  stone_bench: () => {
    const p = new Pix(40, 22);
    for (const x of [6, 28]) p.box(x, 9, 7, 10, STONE);
    return p.box(1, 4, 38, 8, STONE).area(4, 6, 20, 1, STONE.h).shadow(20, 18, 18, 2.6);
  },
  table: () => {
    const p = new Pix(54, 34);
    for (const [x, c] of [[8, '#ee8a7c'], [46, '#8fc4f0']]) p.ball(x, 24, 6, 4, ramp(c)).area(x - 1, 27, 3, 5, METAL.o);
    p.area(25, 18, 4, 13, (x) => (x < 27 ? WOOD.b : WOOD.d));
    p.ball(27, 14, 15, 8, WOOD).ball(27, 13, 12, 5.5, CREAM, false);
    return p.stamp(20, 9, ['.rr.', 'rwwr', '.rr.'], { r: '#ee6a7c', w: '#fffaf0' }).stamp(29, 10, ['yyy', 'yyy', '.y.'], { y: '#ffd76a' }).shadow(27, 30, 22, 3);
  },
  laundry: () => {
    const p = new Pix(64, 48);
    for (const x of [3, 58]) p.area(x, 6, 3, 38, (ix) => (ix === x ? WOOD.l : WOOD.d));
    p.area(4, 9, 56, 1, '#8d7f9c');
    [['#ff9fc0', 12, 16], ['#fffaf0', 10, 20], ['#8fc4f0', 12, 14], ['#ffd76a', 9, 12]].reduce((x, [c, w, h]) => {
      p.box(x, 9, w, h, ramp(c)).area(x + 2, 8, 1, 3, WOOD.o).area(x + w - 3, 8, 1, 3, WOOD.o);
      return x + w + 2;
    }, 9);
    return p.shadow(32, 44, 28, 2.4);
  },
  bus_stop: () => {
    const p = new Pix(60, 56);
    const c = ramp('#6fb4e4');
    for (const x of [5, 50]) p.area(x, 10, 4, 42, (ix) => (ix === x ? METAL.l : METAL.d));
    p.area(9, 14, 41, 24, (x, y) => ((x + y) % 18 < 4 ? '#e6f8ff' : '#bfe6f6')).box(10, 36, 40, 6, WOOD);
    for (const x of [13, 44]) p.area(x, 42, 3, 9, WOOD.d);
    p.box(0, 4, 60, 9, c).ball(30, 9, 8, 8, CREAM);
    return p.stamp(26, 5, ['yyyyyyyy', 'ywywwywy', 'yyyyyyyy', 'yyyyyyyy', '.k....k.'], { y: '#ffb347', w: '#8fd0ea', k: '#5c4b78' }).shadow(30, 52, 27, 2.6);
  },
  notice_board: () => {
    const p = new Pix(64, 60);
    for (const x of [9, 50]) p.box(x, 16, 5, 41, WOOD);
    p.box(4, 14, 56, 32, WOOD).area(8, 18, 48, 24, (x, y) => (hash(x, y, 5) > 0.8 ? '#e2b98a' : '#efcda0'));
    // Mái nhỏ che bảng
    p.area(0, 3, 64, 12, (x, y) => (Math.abs(x - 31.5) > 20 + (y - 3) * 1.1 ? null : y === 14 ? PINK.o : y < 5 ? PINK.l : (x + (y >> 2) * 4) % 8 < 1 ? PINK.d : PINK.b));
    for (const [x, y, w, hh, c, pin] of [[11, 20, 13, 17, '#fffdf5', '#e2627f'], [27, 19, 15, 12, '#fff0a0', '#4a9fe0'], [45, 21, 9, 15, '#d8f0ff', '#5fae57'], [28, 33, 13, 7, '#ffd6e4', '#e0a21b']]) {
      p.area(x, y, w, hh, (ix, iy) => (iy === y + hh - 1 ? '#c9a27a' : (iy - y) % 3 === 0 && iy > y + 2 && ix > x + 1 && ix < x + w - 2 ? '#b9a6b8' : c));
      p.area(x + (w >> 1), y, 2, 2, pin);
    }
    return p.shadow(32, 57, 26, 2.6);
  },
  signpost: () => {
    const p = new Pix(44, 48);
    p.box(20, 4, 5, 41, WOOD);
    const board = (x, y, dir) => {
      p.box(x, y, 30, 10, CREAM);
      for (let i = 0; i < 5; i++) p.area(dir > 0 ? x + 29 + i : x - i, y + i, 1, 10 - i * 2, i === 4 ? CREAM.o : CREAM.b);
      p.area(x + 6, y + 4, 12, 1, WOOD.d).area(x + 6, y + 6, 8, 1, WOOD.d);
    };
    board(8, 8, 1);
    board(6, 21, -1);
    return p.shadow(22, 45, 8, 2.4);
  },
};
export function propTexture(scene, type) {
  return PROPS[type] ? pixTexture(scene, `prop_${type}`, PROPS[type]) : null;
}

export function boatTexture(scene) {
  return pixTexture(scene, 'boat', () => {
    const p = new Pix(72, 76);
    p.area(34, 4, 4, 54, (x) => [WOOD.l, WOOD.b, WOOD.b, WOOD.d][x - 34]);
    p.area(40, 8, 28, 42, (x, y) => (x - 40 > (y - 8) * 0.64 ? null : (y - 8) % 14 < 5 ? PINK.b : x - 40 > (y - 8) * 0.64 - 4 ? CREAM.d : '#fffaf0'));
    p.area(14, 18, 18, 32, (x, y) => (32 - x > (y - 18) * 0.56 ? null : y > 46 ? CREAM.d : '#fffaf0'));
    p.area(38, 2, 12, 7, (x, y) => (x - 38 > 11 - Math.abs(y - 5) * 3 ? null : '#ffcf5a'));
    p.area(4, 54, 64, 18, (x, y) => {
      const inset = ((y - 54) ** 2) / 16;
      if (x < 4 + inset || x >= 68 - inset) return null;
      if (y < 57) return y === 54 ? WOOD.h : '#fffaf0';
      return y % 5 === 1 ? WOOD.d : y > 67 ? BARK.d : x < 22 ? WOOD.l : WOOD.b;
    });
    return p.outline('#5a3d4a');
  });
}

/** Gợn sóng 4 khung; trả về key animation. */
export function waveAnim(scene) {
  const key = 'sea_wave';
  if (!scene.textures.exists(key)) {
    const p = new Pix(80, 8);
    [['....ww....'], ['...wwww...', '.ww....ww.'], ['..ww..ww..', 'ww..ww..ww'], ['.w......w.']].forEach((rows, i) => p.stamp(i * 20 + 5, 3, rows, { w: '#ffffff' }));
    const tex = scene.textures.addCanvas(key, p.canvas());
    for (let i = 0; i < 4; i++) tex.add(i, 0, i * 20, 0, 20, 8);
    tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
  }
  if (!scene.anims.exists(key)) scene.anims.create({ key, frames: [0, 1, 2, 3].map((frame) => ({ key, frame })), frameRate: 4, repeat: -1, repeatDelay: 1400, showOnStart: true });
  return key;
}
