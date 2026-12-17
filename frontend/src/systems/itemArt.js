// Hình vật phẩm pixel 24×24: cá (mỗi loài một dáng), nông sản, túi hạt giống, thuốc, cần câu.
// Cá mới trong data/fish.json chưa có hình riêng thì dùng dáng cá thường với màu của loài đó.
import { Pix, mix, ramp } from './pixelKit.js';

export const ITEM = 24;
const INK = '#33202e';
const WHITE = '#ffffff';
const CREAM = ramp('#fff6e6');

/** Tô đa giác; fill: màu hoặc hàm (x, y) → màu. */
function poly(p, pts, fill) {
  return p.area(0, 0, p.w, p.h, (x, y) => {
    let hit = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i];
      const [xj, yj] = pts[j];
      if (yi > y + 0.5 !== yj > y + 0.5 && x + 0.5 < ((xj - xi) * (y + 0.5 - yi)) / (yj - yi) + xi) hit = !hit;
    }
    if (!hit) return null;
    return typeof fill === 'function' ? fill(x, y) : fill;
  });
}

/** Đường cong dày: pts là hàm t (0..1) → [x, y, bán kính]. */
function tube(p, at, fill) {
  for (let i = 0; i <= 90; i++) {
    const [cx, cy, r] = at(i / 90);
    p.area(cx - r - 1, cy - r - 1, r * 2 + 3, r * 2 + 3, (x, y) => {
      const u = x + 0.5 - cx;
      const v = y + 0.5 - cy;
      return u * u + v * v <= r * r ? (typeof fill === 'function' ? fill(x, y, i / 90, v / r) : fill) : null;
    });
  }
  return p;
}

function eye(p, x, y, blush = '#ff9fb0') {
  p.area(x, y, 2, 3, INK).set(x, y, WHITE);
  if (blush) p.area(x - 1, y + 4, 2, 1, blush);
  return p;
}

const spark = (p, x, y, c) => p.stamp(x - 1, y - 1, ['.c.', 'cwc', '.c.'], { w: WHITE, c });
/** Đốm lấp lánh: ghi lại để vẽ sau khi viền hình, nên không bị viền tối bao quanh. */
function twinkle(p, x, y, c = '#ffd35c') {
  (p.sparks ??= []).push([x, y, c]);
  return p;
}

/* ------------------------------ Cá ------------------------------ */
/** Thân cá nhìn ngang, đầu bên phải: lưng sẫm, bụng sáng. pat(x, y, t, v) trả màu hoa văn; t: -1 đuôi..1 đầu, v: -1 lưng..1 bụng. */
function body(p, r, { cx = 13, cy = 12, rx = 8, ry = 5, belly = r.h, pat } = {}) {
  return p.area(cx - rx, cy - ry - 1, rx * 2, ry * 2 + 2, (x, y) => {
    const t = (x + 0.5 - cx) / rx;
    const half = ry * (1 - Math.abs(t) ** 2.3) ** 0.62 * (t < 0 ? 1 + t * 0.3 : 1);
    const v = (y + 0.5 - cy) / half;
    if (Math.abs(v) > 1) return null;
    const mark = pat?.(x, y, t, v);
    if (mark) return mark;
    if (v > 0.42) return belly;
    if (v < -0.5) return r.d;
    return v < -0.15 && t > -0.4 && t < 0.35 ? r.l : r.b;
  });
}

const TAILS = {
  fork: (x, y, s) => [[x + 2, y], [x - 4 * s, y - 5 * s], [x - 2 * s, y], [x - 4 * s, y + 5 * s]],
  round: (x, y, s) => [[x + 2, y - 1], [x - 2 * s, y - 4 * s], [x - 4 * s, y - 2 * s], [x - 4 * s, y + 2 * s], [x - 2 * s, y + 4 * s], [x + 2, y + 1]],
  veil: (x, y, s) => [[x + 2, y - 1], [x - 2 * s, y - 6 * s], [x - 5 * s, y - 5 * s], [x - 3 * s, y], [x - 5 * s, y + 6 * s], [x - 1 * s, y + 6 * s], [x + 2, y + 1]],
};
/** Vây có gân sọc. */
const rays = (r, k = 2) => (x, y) => ((x + y) % (k + 1) === 0 ? r.o2 ?? r.d : r.b);
const finRamp = (c) => {
  const r = ramp(c);
  return { ...r, o2: mix(c, '#6a3f86', 0.32) };
};

/** Cá thường: đuôi, vây lưng, vây bụng, thân, vây bơi, mắt. */
function fish(p, color, { fin = mix(color, '#d05a8a', 0.22), tail = 'fork', ts = 1, dorsal = [[9, 8], [11, 4], [16, 6], [16, 9]], anal = [[9, 15], [8, 19], [13, 16]], eyeAt, side = true, ...b } = {}) {
  const r = ramp(color);
  const f = finRamp(fin);
  const { cx = 13, cy = 12, rx = 8 } = b;
  poly(p, TAILS[tail](cx - rx + 1, cy, ts), rays(f));
  if (dorsal) poly(p, dorsal, rays(f));
  if (anal) poly(p, anal, rays(f));
  body(p, r, b);
  if (side) poly(p, [[cx + 1, cy + 1], [cx - 3, cy + 1], [cx - 2, cy + 4], [cx + 1, cy + 3]], f.o2);
  const [ex, ey] = eyeAt ?? [cx + Math.round(rx * 0.45), cy - 2];
  return eye(p, ex, ey);
}

const scales = (r) => (x, y, t, v) => (t < 0.35 && Math.abs(v) < 0.6 && (x + (y % 4 < 2 ? 0 : 2)) % 4 === 0 && y % 2 === 0 ? r.d : null);
const barbels = (p, x, y, c) => p.area(x, y, 1, 3, c).set(x + 1, y + 2, c).set(x - 2, y + 2, c).set(x - 2, y + 1, c);

const FISH = {
  ro_phi_hong: (p, c) => fish(p, c, { ry: 6, tail: 'round', dorsal: [[7, 8], [8, 3], [10, 5], [11, 2], [13, 4], [14, 2], [17, 8]], pat: (x, y, t, v) => (v < 0.3 && t < 0.4 && x % 4 === 0 ? mix(c, '#c2477c', 0.35) : null) }),
  diec_bac: (p, c) => fish(p, c, { fin: '#a9b4cf', ry: 5.5, pat: scales(ramp('#b9bfd8')) }),
  chep_keo: (p, c) => {
    fish(p, c, { fin: '#ff8fb0', tail: 'round', ts: 1.1, ry: 5.5, pat: (x, y, t) => (t < 0.35 && (x + y) % 6 < 2 ? '#fffaf0' : t < 0.35 && (x + y) % 6 === 2 ? '#ff8fb0' : null) });
    return barbels(p, 20, 14, '#e0964a');
  },
  bong_sua: (p, c) => fish(p, '#ffd9e2', { fin: '#f7a8bf', cx: 13, cy: 14, rx: 8, ry: 4, tail: 'round', ts: 0.8, dorsal: [[7, 12], [7, 8], [10, 10], [11, 7], [15, 11]], anal: [[8, 16], [7, 19], [12, 17]], eyeAt: [17, 11], pat: (x, y, t, v) => (v < 0.2 && t < 0.3 && (x * 3 + y * 5) % 11 === 0 ? mix(c, '#b96a5c', 0.5) : null) }),
  trau_xanh: (p, c) => fish(p, c, { fin: '#5fae8a', cx: 13, rx: 10, ry: 3.6, tail: 'round', ts: 0.7, dorsal: [[5, 10], [6, 6], [16, 6], [17, 10]], anal: [[5, 14], [6, 17], [13, 17], [14, 14]], eyeAt: [19, 10], pat: (x, y, t, v) => (v < 0.4 && t < 0.5 && x % 5 < 2 && v > -0.6 ? '#4f9a78' : null) }),
  sac_buom: (p, c) => {
    p.area(13, 17, 1, 5, '#f0b860').area(15, 17, 1, 4, '#f0b860').set(12, 21, '#f0b860');
    return fish(p, c, { fin: '#7a9df0', cx: 13, rx: 7, ry: 6.4, ts: 0.9, dorsal: [[7, 8], [6, 2], [15, 5], [15, 9]], anal: [[7, 15], [6, 21], [13, 18]], pat: (x, y, t) => (Math.hypot(x - 9, y - 11) < 1.6 ? INK : t < 0.4 && x % 4 === 3 ? '#7fb2f2' : null) });
  },
  com_lap_lanh: (p, c) => {
    const one = (cx, cy) => fish(p, c, { fin: '#8fb8de', cx, cy, rx: 7, ry: 2.6, ts: 0.6, dorsal: null, anal: null, side: false, eyeAt: [cx + 3, cy - 1], belly: WHITE, pat: (x, y, t, v) => (Math.abs(v) < 0.3 ? '#5f9fd8' : null) });
    one(10, 7);
    one(14, 16);
    twinkle(p, 19, 5);
    return twinkle(p, 4, 14);
  },
  thu_may: (p) => {
    fish(p, '#8fb4f4', { fin: '#6a8fd8', cx: 13, rx: 9, ry: 4.4, ts: 1.1, belly: WHITE, dorsal: [[12, 9], [13, 4], [17, 9]], anal: [[11, 15], [9, 19], [14, 15]], pat: (x, y, t, v) => (v < -0.05 && (x + (y % 4 < 2 ? 0 : 1)) % 3 === 0 ? '#4f72b8' : null) });
    for (const x of [6, 8, 10]) p.set(x, 8 - (x > 8 ? 1 : 0), '#6a8fd8');
    return p;
  },
  noc_bong: (p) => {
    const r = ramp('#ffe07a');
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      for (const d of [8, 9]) p.set(Math.round(12.5 + Math.cos(a) * d), Math.round(12 + Math.sin(a) * d), '#f0b840');
    }
    poly(p, TAILS.round(5, 12, 0.7), '#f0b040');
    p.ball(13, 12, 7.5, 7.5, r, false).area(8, 14, 11, 5, (x, y) => (Math.hypot(x - 13, y - 10.5) < 8 && p.get(x, y) ? '#fffdf0' : null));
    for (const [x, y] of [[9, 8], [12, 6], [8, 11], [13, 9]]) p.set(x, y, '#d89a3a');
    poly(p, [[11, 12], [7, 11], [7, 15], [11, 14]], '#f0b040');
    return eye(p, 16, 9).area(19, 13, 1, 2, '#d9485f');
  },
  trich_bac: (p, c) => fish(p, c, { fin: '#8fb0b8', rx: 9, ry: 3.8, belly: WHITE, dorsal: [[10, 9], [11, 5], [14, 9]], anal: [[10, 14], [9, 17], [13, 15]], pat: (x, y, t, v) => (v < -0.4 ? '#5f8fa8' : y === 11 && x % 3 === 0 && t < 0.3 ? '#4f7488' : null) }),
  chuon_bien: (p, c) => {
    const w = finRamp('#bfe6ff');
    poly(p, [[14, 11], [5, 1], [10, 2], [17, 10]], rays(w));
    fish(p, c, { fin: '#4f9cc8', cx: 13, cy: 14, rx: 9, ry: 3.2, ts: 0.9, belly: WHITE, dorsal: null, anal: null, side: false, eyeAt: [18, 12], pat: (x, y, t, v) => (v < -0.35 ? '#4a8fc0' : null) });
    return poly(p, [[15, 14], [5, 21], [10, 22], [17, 15]], rays(w));
  },
  so_hong: (p) => {
    const r = ramp('#ff9fc0');
    p.area(1, 3, 22, 17, (x, y) => {
      const u = x + 0.5 - 12;
      const v = 19 - (y + 0.5);
      const d = Math.hypot(u, v * 1.05);
      const a = Math.atan2(v, u);
      if (v < 0 || d > 12 + Math.abs(Math.sin(a * 4)) * 1.2 || a < 0.5 || a > Math.PI - 0.5) return null;
      if (Math.abs(Math.sin(a * 4)) < 0.28) return r.d;
      return d > 10.4 ? CREAM.b : d > 5 && u < 1 ? r.l : r.b;
    });
    p.area(8, 18, 8, 3, r.d).area(9, 18, 6, 1, r.l);
    p.ball(12, 17, 2.4, 2.4, ramp('#f6eefc'));
    return twinkle(p, 18, 6);
  },
  koi_dao: (p) => {
    fish(p, '#fff4ea', { fin: '#ffc4a8', cx: 13, rx: 9, ry: 4.8, tail: 'veil', ts: 0.85, belly: WHITE, pat: (x, y, t, v) => (Math.hypot(x - 18, y - 8) < 2.6 || Math.hypot((x - 12) * 0.8, y - 9) < 2.8 || Math.hypot(x - 7, y - 12) < 2.2 ? (v < -0.5 ? '#e0603f' : '#ff7d55') : null) });
    return barbels(p, 21, 14, '#e8a080');
  },
  tre_dem: (p, c) => {
    const k = '#4d3f60';
    fish(p, c, { fin: '#5f4f78', cx: 13, cy: 12, rx: 9, ry: 4.4, tail: 'round', ts: 0.8, belly: '#c9b8d8', dorsal: [[5, 10], [6, 6], [14, 6], [15, 9]], anal: [[5, 14], [6, 18], [13, 17]], eyeAt: [18, 10], pat: (x, y, t, v) => (v < 0 && t < 0.4 && (x * 5 + y * 3) % 13 === 0 ? k : null) });
    for (const [x, y] of [[20, 9], [21, 8], [22, 7], [21, 14], [22, 15], [22, 16], [19, 16], [19, 17], [18, 18]]) p.set(x, y, k);
    return twinkle(p, 4, 4, '#ffe9a0');
  },
  tai_tuong: (p) => fish(p, '#ff9cc0', { fin: '#e8699a', cx: 13, cy: 12, rx: 8.5, ry: 7.4, tail: 'round', ts: 0.9, belly: '#ffe2ec', dorsal: [[6, 7], [7, 2], [13, 2], [15, 6]], anal: [[6, 16], [7, 22], [14, 19]], eyeAt: [17, 9], pat: (x, y, t, v) => (t < 0.35 && Math.abs(v) < 0.65 && (x + (y % 4 < 2 ? 0 : 2)) % 4 === 0 && y % 2 === 0 ? '#e8699a' : null) }),
  luon_vang: (p) => {
    const r = ramp('#ffd94f');
    tube(p, (t) => [3 + t * 16, 12 + Math.sin(t * Math.PI * 2.1 + 0.4) * 6 * (1 - t * 0.35), 1.2 + t * 1.9], (x, y, t, v) => (v > 0.35 ? '#fff6c0' : v < -0.45 ? '#e0a52e' : r.b));
    for (const t of [0.2, 0.34, 0.48, 0.62, 0.76]) p.area(3 + t * 16, 11 + Math.sin(t * Math.PI * 2.1 + 0.4) * 6 * (1 - t * 0.35), 1, 2, '#d0902a');
    return eye(p, 19, Math.round(12 + Math.sin(2.5 * Math.PI * 0.84 + 0.4) * 3.9) - 1, null);
  },
  he_cam: (p) => fish(p, '#ff8f3a', { fin: '#ff8f3a', ry: 5.6, tail: 'round', ts: 0.9, belly: '#ffb56b', dorsal: [[7, 8], [8, 4], [11, 5], [13, 3], [16, 7]], pat: (x) => ([8, 9, 14, 15].includes(x) ? WHITE : [7, 10, 13, 16].includes(x) ? INK : null), eyeAt: [18, 10] }),
  muc_dau: (p, c) => {
    const r = ramp(c);
    for (const [x, len, dx] of [[7, 5, -1], [9, 7, 0], [12, 8, 0], [14, 7, 0], [16, 5, 1]]) {
      for (let i = 0; i < len; i++) p.area(x + (i > len - 3 ? dx : 0), 14 + i, 2, 1, i % 3 === 2 ? '#ffd9e4' : i & 1 ? r.d : r.b);
    }
    poly(p, [[12, 1], [4, 7], [8, 9], [16, 9], [20, 7]], r.d);
    p.area(6, 1, 13, 15, (x, y) => {
      const half = y < 8 ? (y - 0.5) * 0.75 : 5.5 - Math.max(0, y - 13);
      const u = x + 0.5 - 12.5;
      return Math.abs(u) > half ? null : u < -2 ? r.l : u > 2.6 ? r.d : r.b;
    });
    for (const [x, y] of [[12, 4], [10, 7], [14, 6], [12, 8]]) p.set(x, y, '#ffe08a');
    return eye(eye(p, 9, 10, null), 14, 10, null).area(8, 13, 1, 1, '#ff5f88').area(16, 13, 1, 1, '#ff5f88').area(12, 13, 1, 1, '#c03a5c');
  },
  kiem_bac: (p) => {
    p.area(17, 12, 6, 1, '#8f9cc0').area(15, 11, 4, 1, '#aab6d4');
    return fish(p, '#b4c2e6', { fin: '#6f86c4', cx: 11, cy: 13, rx: 8, ry: 3.9, ts: 1, belly: WHITE, dorsal: [[5, 10], [7, 2], [11, 4], [15, 10]], anal: [[9, 16], [7, 20], [12, 16]], eyeAt: [14, 11], pat: (x, y, t, v) => (v < -0.35 ? '#5f74b0' : null) });
  },
  ngua_bien: (p) => {
    const r = ramp('#ffc94a');
    tube(p, (t) => (t < 0.62 ? [13 - Math.sin((t / 0.62) * Math.PI) * 2.2, 6 + t * 18, 3.1 - Math.abs(t - 0.32) * 2.2] : [13 + Math.sin((t - 0.62) * 9) * 2.6, 17 + Math.sin((t - 0.62) * 8.2) * 3.4, 1.5 - (t - 0.62)]), (x, y) => (y % 3 === 0 ? r.d : x > 12 ? '#fff0b8' : r.b));
    poly(p, [[9, 9], [4, 10], [5, 14], [9, 14]], rays(finRamp('#ff9f6a')));
    p.ball(13.5, 5.5, 3.6, 3.4, r, false).area(16, 6, 5, 2, r.b).area(20, 5, 1, 4, r.d);
    p.area(11, 1, 1, 2, '#ff9f6a').area(13, 0, 1, 3, '#ff9f6a').area(15, 1, 1, 2, '#ff9f6a');
    return twinkle(eye(p, 14, 4, null), 19, 14);
  },
  duoi_lam: (p) => {
    const r = ramp('#5fd8cf');
    tube(p, (t) => [12 + Math.sin(t * 4) * 2, 16 + t * 6, 0.8], r.d);
    poly(p, [[12, 3], [17, 6], [23, 11], [17, 15], [12, 19], [7, 15], [1, 11], [7, 6]], (x, y) => (x + y < 17 ? r.l : y > 14 || x > 19 ? r.d : r.b));
    for (const [x, y] of [[6, 11], [17, 11], [9, 14], [14, 14], [11, 11], [4, 10], [19, 10]]) p.set(x, y, '#e8fffb').set(x, y + 1, '#2fa39c');
    return eye(eye(p, 9, 6, null), 14, 6, null);
  },
  cau_vong: (p) => {
    const bands = ['#ff7f9a', '#ffb45f', '#ffe36b', '#8fdc8c', '#7fc4f5', '#b79cf2'];
    const band = (x, y) => bands[Math.min(5, Math.max(0, Math.floor((y - 6) / 2)))];
    poly(p, TAILS.veil(6, 12, 0.95), (x, y) => bands[Math.min(5, Math.max(0, Math.floor((y - 6) / 2.1)))]);
    fish(p, '#b9a3ee', { fin: '#d9b8ff', ts: 0.1, ry: 6, pat: (x, y, t, v) => (t < 0.45 ? band(x, y) : v > 0.4 ? WHITE : '#e9dcff') });
    return twinkle(twinkle(p, 20, 4), 9, 3);
  },
  rong_ngoc: (p) => {
    const r = ramp('#5fcba4');
    fish(p, '#5fcba4', { fin: '#f2c14a', cx: 12, rx: 10, ry: 5, tail: 'round', ts: 0.7, belly: '#d8fff0', dorsal: [[4, 10], [4, 5], [11, 6], [12, 9]], anal: [[4, 14], [4, 19], [12, 17]], eyeAt: [17, 9], pat: (x, y, t, v) => (t < 0.45 && (x + (y % 6 < 3 ? 0 : 2)) % 4 === 0 && v > -0.7 ? '#f2d774' : t < 0.45 && y % 3 === 0 && Math.abs(v) < 0.7 ? r.d : null) });
    for (const [x, y] of [[21, 11], [22, 10], [22, 9], [21, 14], [22, 15]]) p.set(x, y, '#f2c14a');
    return twinkle(p, 15, 4);
  },
  thien_nga: (p) => {
    const f = finRamp('#e6ddf8');
    poly(p, [[13, 9], [4, 0], [9, 1], [14, 3], [17, 9]], rays(f));
    fish(p, '#fbf3fb', { fin: '#e6ddf8', cx: 13, cy: 13, rx: 8, ry: 4.8, tail: 'veil', ts: 0.95, belly: WHITE, dorsal: null, anal: [[9, 16], [5, 22], [13, 18]], eyeAt: [17, 11], side: false, pat: (x, y, t, v) => (v < -0.5 ? '#e0d4f2' : null) });
    poly(p, [[13, 14], [7, 14], [6, 18], [11, 18]], rays(f));
    p.stamp(15, 4, ['g.g.g', 'ggggg', 'gpgpg'], { g: '#f7cf4e', p: '#ff7fa8' });
    return p.area(21, 13, 2, 1, '#ff9f5a');
  },
  mat_trang: (p) => {
    const r = ramp('#e9e3c8');
    const f = finRamp('#b8b4d0');
    poly(p, [[9, 7], [7, 0], [11, 1], [14, 6]], rays(f));
    poly(p, [[9, 17], [7, 23], [11, 22], [14, 18]], rays(f));
    poly(p, [[7, 6], [3, 7], [2, 12], [3, 17], [7, 18]], rays(f));
    p.ball(13, 12, 8.2, 7.6, { ...r, h: '#fffdf0', l: '#f6f1da' }, false);
    for (const [x, y, s] of [[8, 9, 3], [12, 15, 2], [11, 6, 2], [8, 14, 2]]) p.area(x, y, s, s - (s > 2 ? 1 : 0), '#cfc7a8');
    return twinkle(eye(p, 17, 9).area(20, 13, 1, 2, '#c9818f'), 20, 3, '#ffe9a0');
  },
  nang_tien: (p) => {
    const coral = '#ff6f7f';
    for (const [x, y, w, h] of [[10, 2, 1, 6], [8, 3, 1, 3], [9, 5, 1, 1], [13, 1, 1, 7], [15, 3, 1, 3], [14, 5, 1, 1], [16, 2, 1, 2], [7, 2, 1, 2]]) p.area(x, y, w, h, coral);
    fish(p, '#ff8fc4', { fin: '#b79cf2', cx: 13, cy: 13, ry: 5, tail: 'veil', ts: 1, belly: '#ffe6f4', dorsal: null, anal: [[9, 16], [6, 22], [13, 18]], pat: (x, y, t, v) => (t < 0.35 && Math.abs(v) < 0.65 && (x + (y % 4 < 2 ? 0 : 2)) % 4 === 0 && y % 2 === 0 ? '#8fe0dc' : null) });
    return twinkle(p, 20, 5);
  },
  // Giai đoạn 8A: cá đầm và cá khơi
  ro_dam: (p, c) => fish(p, c, { fin: '#8f8a4a', ry: 6, tail: 'round', ts: 0.9, dorsal: [[6, 8], [7, 4], [9, 6], [11, 3], [13, 5], [16, 4], [17, 8]], pat: (x, y, t, v) => (v < 0.4 && t < 0.4 && x % 5 < 2 ? '#a39c58' : null) }),
  la_sen: (p, c) => fish(p, c, { fin: '#7fc08c', cx: 13, rx: 7, ry: 6.6, tail: 'veil', ts: 0.8, belly: '#fff0f5', dorsal: [[8, 7], [5, 2], [14, 3], [16, 8]], anal: [[8, 16], [5, 22], [14, 19]], pat: (x, y, t, v) => (Math.abs(v) < 0.5 && (x + y * 2) % 7 === 0 ? '#fff0f5' : null) }),
  chach_bun: (p, c) => {
    const r = ramp(c);
    tube(p, (t) => [3 + t * 16, 13 + Math.sin(t * 5.6) * 4 * (1 - t * 0.4), 1.5 + t * 1.5], (x, y, t, v) => (v > 0.35 ? '#f0dcc0' : (x * 3 + y) % 7 === 0 ? '#8a6a48' : v < -0.4 ? r.d : r.b));
    return barbels(eye(p, 19, 10, null), 21, 14, '#8a6a48');
  },
  loc_reu: (p, c) => fish(p, c, { fin: '#5f7f52', cx: 13, rx: 10, ry: 4.2, tail: 'round', ts: 0.8, dorsal: [[5, 10], [6, 5], [17, 6], [18, 10]], anal: [[6, 14], [7, 18], [15, 17]], eyeAt: [19, 9], pat: (x, y, t, v) => (v < 0.3 && t < 0.6 && (x + (y >> 1)) % 6 < 2 ? '#6f8f5f' : null) }),
  chep_suong: (p, c) => twinkle(barbels(fish(p, c, { fin: '#a9c8e8', cx: 13, rx: 9, ry: 5.4, tail: 'veil', ts: 0.95, belly: WHITE, pat: scales(ramp('#a8c8d8')) }), 21, 14, '#8fb4c8'), 5, 4, '#e8f6ff'),
  lang_tram: (p, c) => barbels(fish(p, c, { fin: '#62648c', cx: 13, rx: 10, ry: 4.4, ts: 1.1, belly: '#d8d8ea', dorsal: [[13, 8], [15, 2], [17, 8]], anal: [[7, 15], [7, 19], [13, 16]], eyeAt: [18, 10] }), 22, 13, '#4a4c70'),
  rong_suong: (p) => FISH.hai_long(p, '#9fb4f0'),
  nuc_song: (p, c) => fish(p, c, { fin: '#ffd98a', rx: 9, ry: 3.6, belly: WHITE, dorsal: [[10, 9], [12, 5], [15, 9]], anal: [[10, 14], [9, 18], [13, 15]], pat: (x, y, t, v) => (v < -0.3 ? '#5f93c4' : y === 12 && t < 0.5 ? '#ffe08a' : null) }),
  mu_san_ho: (p, c) => fish(p, c, { fin: '#d0684e', ry: 6.6, tail: 'round', ts: 1.1, dorsal: [[6, 8], [7, 3], [9, 5], [11, 2], [13, 4], [15, 2], [17, 8]], pat: (x, y, t, v) => (t < 0.6 && v < 0.5 && (x * 5 + y * 7) % 12 < 2 ? '#fff0e0' : null) }),
  hong_nguyet: (p, c) => fish(p, c, { fin: '#c85a74', cx: 13, rx: 8.5, ry: 6.6, tail: 'fork', ts: 1.1, belly: '#ffe2e8', dorsal: [[6, 8], [8, 2], [16, 4], [17, 8]], pat: (x, y) => (Math.hypot(x - 9, y - 11) < 2.2 && Math.hypot(x - 10.5, y - 10.5) > 1.7 ? '#fff3b0' : null) }),
  ngu_xanh: (p, c) => fish(p, c, { fin: '#ffcf5a', cx: 13, rx: 10, ry: 5, ts: 1.2, belly: '#eef6ff', dorsal: [[12, 8], [12, 3], [16, 8]], anal: [[11, 16], [10, 21], [14, 16]], pat: (x, y, t, v) => (v < -0.25 ? '#3f6fb4' : null) }),
  co_buom: (p, c) => {
    p.area(18, 12, 6, 1, '#5f74a8');
    poly(p, [[4, 10], [5, 1], [14, 2], [17, 9]], (x, y) => (x % 3 === 0 ? '#3f58a0' : (x + y) % 7 === 0 ? '#cfe0ff' : '#5f7fd0'));
    return fish(p, c, { fin: '#4f68b0', cx: 12, cy: 13, rx: 8, ry: 3.6, ts: 1.1, belly: WHITE, dorsal: null, anal: [[9, 16], [7, 20], [12, 16]], eyeAt: [16, 11] });
  },
  den_bien_sau: (p, c) => {
    fish(p, c, { fin: '#4f5488', cx: 12, cy: 14, rx: 8, ry: 6, tail: 'round', ts: 0.9, belly: '#9a9ed0', dorsal: null, eyeAt: [15, 11] });
    for (const [x, y] of [[15, 7], [16, 5], [17, 4], [19, 3], [20, 4]]) p.set(x, y, '#4f5488');
    p.area(15, 17, 4, 1, WHITE);
    p.ball(20.5, 6.5, 2, 2, ramp('#ffe88a'), false);
    return twinkle(p, 4, 5, '#ffe88a');
  },
  cua_da: (p, c) => {
    const r = ramp(c);
    for (const side of [-1, 1]) {
      for (const [i, y] of [[0, 14], [1, 16], [2, 18]]) for (let n = 0; n < 5; n++) p.area(12 + side * (6 + n) - (side < 0 ? 1 : 0), y + Math.abs(n - 2) - 1 + (i > 1 ? 1 : 0), 1, 2, r.d);
      p.ball(12 + side * 8.5, 7.5, 3.2, 3, r, false).area(12 + side * 9 - 1, 5, 2, 2, '#fffaf0'); // càng
      p.area(12 + side * 7 - (side < 0 ? 1 : 0), 9, 2, 4, r.d);
      p.area(12 + side * 3 - (side < 0 ? 1 : 0), 7, 1, 4, r.d);
    }
    p.ball(12, 14.5, 7.4, 5.4, r, false).area(8, 16, 8, 1, r.d);
    for (const [x, y] of [[9, 12], [15, 13], [12, 11]]) p.set(x, y, r.h);
    return p.area(8, 6, 2, 2, INK).area(14, 6, 2, 2, INK).set(8, 6, WHITE).set(14, 6, WHITE);
  },
  tom_den_long: (p, c) => {
    const r = ramp(c);
    tube(p, (t) => [17 - Math.sin(t * 2.7) * 9 + t * 2, 7 + t * 12 - Math.sin(t * 3) * 2, 4 - t * 2], (x, y, t, v) => (Math.floor(t * 18) % 3 === 0 ? r.d : v < -0.3 ? r.l : r.b));
    for (let i = 0; i < 4; i++) p.area(10 + i * 2, 14 + i, 1, 4, r.d);
    poly(p, [[14, 18], [21, 16], [22, 20], [18, 22]], r.d);
    p.area(17, 4, 6, 1, r.d).area(20, 2, 3, 1, r.d).area(22, 1, 1, 2, r.d);
    p.ball(6, 16, 3.4, 3.8, ramp('#ffd35c'), false); // bụng phát sáng như đèn lồng
    return twinkle(twinkle(eye(p, 18, 6, null), 4, 10), 8, 21, '#ffe9a0');
  },
  bach_tuoc_tim: (p, c) => {
    const r = ramp(c);
    for (const [x, dx] of [[5, -2], [8, -1], [11, 0], [14, 1], [17, 2]]) {
      for (let i = 0; i < 8; i++) p.area(x + Math.round(Math.sin(i * 0.9 + x) * 1.2 + (dx * i) / 5), 14 + i, 3, 1, i % 3 === 2 ? '#f0e0ff' : i & 1 ? r.d : r.b);
    }
    p.ball(12.5, 9, 8, 7.4, r, false);
    for (const [x, y] of [[8, 5], [17, 6], [12, 3]]) p.area(x, y, 2, 1, r.h);
    return eye(eye(p, 8, 9), 15, 9).area(12, 13, 2, 1, '#7a4f9c');
  },
  rua_suong: (p, c) => {
    const r = ramp(c);
    const skin = ramp('#b9d8a8');
    p.ball(20, 11, 3.2, 3, skin, false);
    for (const [x, y] of [[6, 18], [16, 18], [4, 12]]) p.ball(x, y, 3, 2.4, { ...skin, h: skin.l }, false);
    p.ball(11, 11.5, 8.4, 6.8, r, false);
    for (const [x, y] of [[8, 8], [13, 8], [6, 12], [11, 12], [15, 12]]) p.area(x, y, 3, 2, r.d).area(x, y, 2, 1, r.h);
    p.area(4, 15, 15, 2, (x, y) => (p.get(x, y) ? '#e8f4dc' : null));
    return twinkle(eye(p, 20, 9, null), 4, 5, '#cfeaff');
  },
  hai_long: (p, c) => {
    const r = ramp(c);
    const at = (t) => [3 + t * 15, 14 + Math.sin(t * 6.6 + 0.6) * 5.2 * (1 - t * 0.3), 1.4 + t * 2];
    for (let i = 1; i < 9; i++) {
      const [x, y, rad] = at(i / 9);
      p.area(x - 1, y - rad - 2, 2, 3, i % 2 ? '#fff3b0' : '#ffd98a');
    }
    tube(p, at, (x, y, t, v) => (v > 0.35 ? '#f4faff' : (x + y) % 4 === 0 ? r.d : v < -0.4 ? r.l : r.b));
    p.ball(19, 9, 3.8, 3.4, r, false).area(21, 10, 3, 2, r.l);
    p.area(17, 3, 1, 4, '#ffd98a').area(20, 3, 1, 4, '#ffd98a').area(16, 2, 1, 2, '#ffd98a').area(21, 2, 1, 2, '#ffd98a');
    return twinkle(twinkle(eye(p, 19, 7, '#ffb9d0'), 5, 6, '#fff3b0'), 12, 21, '#cfe3ff');
  },
  voi_bong: (p) => {
    const r = ramp('#ffb3d0');
    p.ball(13, 3.5, 3.5, 2.8, ramp('#bfe3ff'), false).ball(16.5, 4.2, 2.6, 2.2, ramp('#ffd9ea'), false).ball(9.8, 4.4, 2.4, 2, ramp('#ffd9ea'), false).area(13, 6, 1, 3, '#bfe3ff');
    poly(p, [[5, 14], [1, 7], [4, 8], [6, 10], [9, 8], [9, 12]], r.d);
    p.area(3, 8, 20, 14, (x, y) => {
      const u = (x + 0.5 - 13.5) / 9;
      const v = (y + 0.5 - 14.5) / (u < 0 ? 6 + u * 2.6 : 6.2);
      if (u * u * u * u + v * v > 1) return null;
      if (v > 0.35) return x % 3 === 0 ? '#f2cfe0' : '#fff8fb';
      return v < -0.55 ? r.l : u < -0.6 ? r.d : r.b;
    });
    poly(p, [[12, 16], [9, 21], [13, 21], [15, 17]], r.d);
    return eye(p, 18, 12, '#ff7fa8');
  },
};

/** @returns {Pix} hình cá 24×24; chưa câu được thì chỉ hiện bóng và dấu hỏi. */
export function fishPix(id, color, silhouette = false) {
  const p = new Pix(ITEM, ITEM);
  (FISH[id] ?? fish)(p, color);
  p.outline(mix(color, '#3a2148', 0.72));
  if (!silhouette) {
    for (const s of p.sparks ?? []) spark(p, ...s);
    return p;
  }
  p.area(0, 0, ITEM, ITEM, (x, y) => (p.get(x, y) ? '#b3a8c2' : null));
  return p.stamp(10, 8, ['.www.', 'w...w', '....w', '..ww.', '..w..', '.....', '..w..'], { w: WHITE });
}

/* ------------------------------ Nông sản ------------------------------ */
function leafy(p, cx, y, leaf, n = 5) {
  const r = ramp(leaf);
  for (let i = 0; i < n; i++) {
    const d = i - (n - 1) / 2;
    p.area(Math.round(cx + d * 2 - 1), y + Math.abs(Math.round(d)), 2, 2, i % 2 ? r.b : r.l);
  }
  return p.area(cx - 1, y - 2, 2, 3, r.d);
}

/** Bông hoa tròn (hướng dương) tâm (cx, cy). */
export function sunHead(p, cx, cy, s, crop) {
  const r = ramp(crop.produce);
  p.area(cx - s - 1, cy - s - 1, s * 2 + 3, s * 2 + 3, (x, y) => {
    const u = x + 0.5 - cx;
    const v = y + 0.5 - cy;
    const d = Math.hypot(u, v);
    const petal = Math.cos(Math.atan2(v, u) * (s > 6 ? 10 : 8));
    if (d > s * (0.86 + petal * 0.16)) return null;
    if (d < s * 0.46) return (x + y) & 1 ? '#7a4a24' : '#96602f';
    if (d < s * 0.56) return '#5f3820';
    return petal < -0.45 ? r.d : d > s * 0.8 ? r.l : r.b;
  });
  return p;
}

/** Bông tulip, đáy bông ở (cx, bottom). */
export function tulipHead(p, cx, bottom, crop) {
  const r = ramp(crop.produce);
  return p.stamp(cx - 4, bottom - 8, ['b...b...b', 'lb.lbb.bd', 'llblbbbbd', 'hlblbbdbd', 'hllbbbdbd', 'lllbbbddd', '.lbbbbdd.', '..bbddd..'], r);
}

export function pumpkinBody(p, cx, cy, rx, ry, crop) {
  const r = ramp(crop.produce);
  p.ball(cx - rx * 0.48, cy, rx * 0.54, ry * 0.92, r).ball(cx + rx * 0.48, cy, rx * 0.54, ry * 0.92, { ...r, h: r.l });
  return p.ball(cx, cy + 0.5, rx * 0.48, ry, r);
}

export function berry(p, cx, cy, crop, big = false) {
  const r = ramp(crop.produce);
  if (crop.id !== 'strawberry') return p.ball(cx, cy, big ? 3.2 : 2.6, big ? 3.2 : 2.6, r, false).set(Math.round(cx - 2), Math.round(cy - 2), WHITE);
  return p.stamp(Math.round(cx - 2), Math.round(cy - 2), ['lbbbd', 'hbybd', 'lybbd', '.bbd.', '..d..'], { ...r, y: '#ffe08a' });
}

const PRODUCE = {
  root(p, crop) {
    const r = ramp(crop.produce);
    const g = ramp(crop.leaf);
    for (const [x0, x1, top, c] of [[11, 7, 3, g.d], [13, 18, 3, g.d], [12, 9, 1, g.b], [12, 15, 1, g.b], [12, 12, 0, g.l]]) {
      for (let i = 0; i <= 8; i++) p.area(Math.round(x0 + ((x1 - x0) * i) / 8), Math.round(9 - ((9 - top) * i) / 8), 2, 2, c);
    }
    return p.area(6, 8, 13, 15, (x, y) => {
      const k = (y - 8) / 14;
      const half = 5.6 * (1 - k ** 1.5) + (y === 8 ? -1.2 : 0.4);
      const u = x + 0.5 - 12.5;
      if (Math.abs(u) > half) return null;
      if ((y === 12 && u > 0) || (y === 15 && u < -0.5) || (y === 18 && u > 0)) return r.d;
      return u < -half * 0.35 ? (y < 13 ? r.h : r.l) : u > half * 0.45 ? r.d : r.b;
    });
  },
  grain(p, crop) {
    const r = ramp(crop.produce);
    const g = ramp(mix(crop.leaf, crop.produce, 0.35));
    for (const [tx, bend] of [[4, -1], [12, 0], [20, 1]]) {
      for (let y = 22; y > 5; y--) p.set(Math.round(12 + (tx - 12) * ((22 - y) / 17) ** 1.2), y, g.d);
      for (let i = 0; i < 5; i++) {
        const y = 3 + i * 2 + Math.abs(bend);
        const x = Math.round(12 + (tx - 12) * ((22 - y) / 17) ** 1.2);
        p.area(x - 2, y, 2, 2, i & 1 ? r.b : r.l).area(x + 1, y, 2, 2, r.d).set(x, y - 1, r.h);
      }
    }
    return p.area(9, 16, 7, 2, '#ff8fab').area(9, 18, 2, 2, '#e0688c').area(14, 18, 2, 2, '#e0688c');
  },
  flower(p, crop) {
    const g = ramp(crop.leaf);
    const tulip = crop.id !== 'sunflower';
    p.area(11, 12, 2, 11, g.d).area(11, 12, 1, 11, g.b);
    poly(p, [[11, 21], [4, 17], [5, 13], [10, 17]], g.b);
    poly(p, [[13, 21], [20, 17], [19, 13], [14, 17]], g.d);
    return tulip ? tulipHead(p, 12, 12, crop) : sunHead(p, 12, 9, 8, crop);
  },
  pumpkin(p, crop) {
    const g = ramp(mix(crop.leaf, '#4f7a3c', 0.5));
    pumpkinBody(p, 12, 14.5, 10.5, 7.5, crop).area(11, 3, 3, 5, g.b).area(13, 3, 2, 2, g.l).area(11, 6, 1, 2, g.d);
    return poly(p, [[14, 8], [17, 4], [22, 5], [20, 9]], ramp(crop.leaf).b);
  },
  bush(p, crop) {
    const r = ramp(crop.produce);
    if (crop.id !== 'strawberry') {
      p.ball(12, 14, 9, 8, r, false).area(6, 10, 3, 2, WHITE).set(6, 12, WHITE);
      return leafy(p, 12, 6, crop.leaf, 7);
    }
    p.area(2, 6, 20, 17, (x, y) => {
      const k = (y - 6) / 16;
      const half = 8.6 * Math.sqrt(Math.max(0, 1 - k ** 1.9)) * (k < 0.12 ? 0.85 : 1);
      const u = x + 0.5 - 12;
      if (Math.abs(u) > half) return null;
      if ((y - 8) % 4 === 0 && (x + ((y - 8) % 8 ? 2 : 0)) % 4 === 1 && Math.abs(u) < half - 1) return '#ffe9a0';
      return u < -half * 0.45 && y < 14 ? r.l : u > half * 0.5 ? r.d : r.b;
    });
    return leafy(p, 12, 4, crop.leaf, 7);
  },
};

/** @returns {Pix} nông sản 24×24. */
export function producePix(crop) {
  return (PRODUCE[crop.shape] ?? PRODUCE.bush)(new Pix(ITEM, ITEM), crop).outline(mix(crop.produce, '#3a2148', 0.72));
}

/** Túi hạt giống: hình nhỏ của cây trên nhãn. */
export function seedPix(crop) {
  const p = new Pix(ITEM, ITEM);
  const paper = ramp('#f3dcb4');
  const tie = ramp(crop.produce);
  p.box(4, 7, 16, 16, paper).area(6, 2, 12, 4, (x, y) => ((x & 1) && y === 2 ? null : x < 10 ? paper.l : paper.b));
  p.area(5, 6, 14, 2, tie.b).area(5, 7, 14, 1, tie.d).area(17, 8, 2, 3, tie.d);
  p.ball(12, 15, 5.4, 5.4, CREAM, false);
  const r = { ...ramp(crop.produce), g: ramp(crop.leaf).d };
  const marks = {
    root: ['..g.g..', '...g...', '..lbd..', '..lbd..', '..lbd..', '...b...', '...d...'],
    grain: ['...b...', '.l.b.b.', '.lbbbd.', '.l.b.d.', '..lbd..', '...g...', '...g...'],
    pumpkin: ['...g...', '..bgb..', '.lbdbd.', 'lbbdbbd', 'lbbdbbd', '.bbdbd.', '.......'],
    tulip: ['.b.b.b.', '.lbbbd.', '.lbbbd.', '..bbd..', '...g...', '.g.g.g.', '..ggg..'],
    sunflower: ['..b.b..', '.bbbbb.', '..oob..', '.bood..', '.bbbdb.', '..b.b..', '.......'],
    bush: ['..ggg..', '.lbgbd.', '.hlbbd.', '.lbbbd.', '.bbbbd.', '..bdd..', '.......'],
  };
  p.stamp(9, 12, marks[crop.shape] ?? marks[crop.id] ?? marks.bush, r);
  return p.outline('#7a5238');
}

/* ------------------------------ Thuốc ------------------------------ */
const cross = (p, x, y, c) => p.area(x, y - 2, 2, 6, c).area(x - 2, y, 6, 2, c);
const MEDICINE = {
  bottle(p, r) {
    p.box(8, 1, 8, 5, CREAM).area(10, 2, 1, 3, '#e0cfc0').area(13, 2, 1, 3, '#e0cfc0');
    p.box(5, 6, 14, 17, r).area(7, 8, 2, 12, r.h).area(7, 11, 11, 8, '#fffaf2');
    return cross(p, 11, 14, r.d);
  },
  pills(p, r) {
    p.box(2, 4, 20, 16, ramp('#dfe5f2'));
    for (const x of [4, 10, 16]) for (const y of [6, 13]) p.ball(x + 2, y + 2, 2.6, 2.6, r, false).set(x + 1, y + 1, WHITE);
    return p;
  },
  mask(p, r) {
    for (const s of [0, 1]) for (const [x, y] of [[3, 7], [2, 8], [1, 9], [1, 10], [1, 11], [1, 12], [2, 13], [3, 14]]) p.set(s ? 23 - x : x, y, '#b9aec6');
    p.box(4, 6, 16, 12, r);
    for (const y of [9, 12, 15]) p.area(6, y, 12, 1, y === 9 ? r.h : r.d);
    return p;
  },
  patch(p, r) {
    p.box(1, 7, 22, 10, r).area(8, 8, 8, 8, '#fff6e6');
    for (const x of [3, 5, 18, 20]) for (const y of [10, 13]) p.set(x, y, r.o);
    return cross(p, 11, 11, '#e0524c');
  },
  cup(p, r) {
    for (const x of [8, 13]) p.area(x, 5, 1, 2, '#d9cde8').area(x + 1, 3, 1, 2, '#d9cde8').area(x, 1, 1, 2, '#d9cde8');
    p.box(15, 11, 7, 8, CREAM).area(17, 13, 3, 4, (x, y) => (p.data[y * ITEM + x] = 0, null));
    p.box(3, 9, 14, 13, CREAM).area(4, 10, 12, 3, r.b).area(5, 10, 6, 1, r.l);
    return p.area(8, 16, 4, 2, '#ff8fab').area(9, 18, 2, 1, '#ff8fab');
  },
};
/** Thuốc và đồ giữ ấm, theo shape trong data/medicines.json. */
export function medicinePix(med) {
  return (MEDICINE[med.shape] ?? MEDICINE.cup)(new Pix(ITEM, ITEM), ramp(med.color)).outline('#5b3f58');
}

/* ------------------------------ Mồi câu ------------------------------ */
const BAITS = {
  worm: (p, r) => tube(p, (t) => [4 + t * 16, 12 + Math.sin(t * 6.3) * 4.5, 2.7], (x, y, t, v) => (t > 0.4 && t < 0.55 ? r.l : (t * 14) % 2 < 0.35 ? r.d : v < -0.3 ? r.l : r.b)),
  dough: (p, r) => p.ball(8, 14, 5, 5, r).ball(16, 13, 4.5, 4.5, r).ball(12, 8, 4.5, 4.5, r),
  shrimp: (p, r) => {
    tube(p, (t) => [12 + Math.cos(0.6 + t * 4.2) * 6.5, 12 + Math.sin(0.6 + t * 4.2) * 6.5, 4 - t * 2.2], (x, y, t) => ((t * 9) % 1.5 < 0.35 ? r.d : t < 0.5 ? r.b : r.l));
    return p.area(14, 18, 2, 1, r.d).area(10, 20, 1, 2, r.d).area(13, 20, 1, 2, r.d);
  },
  sparkle: (p, r) => {
    poly(p, [[12, 2], [20, 10], [12, 22], [4, 10]], (x, y) => (y < 9 ? (x < 12 ? r.h : r.l) : x < 10 ? r.l : x < 14 ? r.b : r.d));
    return p.area(8, 7, 2, 2, WHITE);
  },
};
/** Mồi câu, theo id trong data/fish.json; mồi lạ dùng dáng viên bột. */
export function baitPix(bait) {
  const p = (BAITS[bait.id] ?? BAITS.dough)(new Pix(ITEM, ITEM), ramp(bait.color)).outline('#5b3f58');
  if (bait.glow) for (const [x, y] of [[4, 4], [20, 18]]) spark(p, x, y, '#ffd35c');
  return p;
}

/* ------------------------------ Cần câu ------------------------------ */
export const RODS = {
  1: { shaft: ['#8fbf62'], grip: '#9c6b49', reel: '#d9b382', bob: '#ff6f8f' },
  2: { shaft: ['#d08a50'], grip: '#6e472b', reel: '#f2c14a', bob: '#ff6b8b' },
  3: { shaft: ['#a8c0e6'], grip: '#4c5b7c', reel: '#7ec8e3', bob: '#5fb4e0' },
  4: { shaft: ['#ff8fab', '#ffd166', '#8ecae6', '#c77dff'], grip: '#8a6fd0', reel: '#ffd94f', bob: '#d97dff' },
};
/** Thân cần chéo từ trái dưới lên phải trên; line: kèm dây và phao. */
export function rodPix(level, { line = true, size = ITEM } = {}) {
  const t = RODS[level] ?? RODS[1];
  const p = new Pix(size, size);
  const n = size - 5;
  for (let i = 0; i <= n; i++) {
    const c = ramp(t.shaft[Math.min(t.shaft.length - 1, Math.floor((i / (n + 1)) * t.shaft.length))]);
    const x = 2 + i;
    const y = size - 3 - i;
    const grip = i < 6;
    p.area(x, y, i > n * 0.65 ? 1 : 2, 1, grip ? ramp(t.grip).l : c.l).set(x, y + 1, grip ? t.grip : c.d);
    if (grip) p.set(x + 1, y + 1, ramp(t.grip).d);
  }
  p.ball(10, size - 7, 2.6, 2.6, ramp(t.reel), false).set(9, size - 8, WHITE);
  p.outline('#4b3350');
  if (line) {
    p.area(size - 3, 3, 1, 10, '#a79bb8');
    p.area(size - 5, 13, 5, 3, t.bob).area(size - 5, 16, 5, 2, WHITE).area(size - 4, 12, 3, 1, t.bob).area(size - 4, 18, 3, 1, '#d9cde8');
    if (level >= 3) for (const [x, y] of [[6, 6], [12, 3]]) spark(p, x, y, level === 4 ? '#ffc93c' : '#8fd0f5');
  }
  return p;
}
