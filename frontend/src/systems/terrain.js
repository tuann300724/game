// Vẽ mặt đất pixel cho cả bản đồ: mép các vùng (biển, cát, cỏ, núi, đường) được nội suy giữa tâm các ô
// rồi thêm nhiễu, nên bờ biển và lối đi cong tự nhiên thay vì vuông theo ô.
import { Pix, bayer, hash, noise, pack, ramp } from './pixelKit.js';
import { BEACH, LAKE_PX, LAND, SEA_PX, shoreField } from './shoreWaves.js';

const SEA = 0;
const LAKE = 1;
const SAND = 2;
const ROCK = 3;
const GRASS = 4;
// d, s, l, e, q: nước sâu, nước nông, ao sen, lau sậy, bến thuyền của đầm; x: đá ngầm ngoài khơi
const UNDER = { '~': SEA, x: SEA, w: LAKE, d: LAKE, s: LAKE, l: LAKE, e: LAKE, q: LAKE, ',': SAND, P: SAND, m: ROCK, R: ROCK, '^': ROCK };
const SHALLOW = { s: 0.75, l: 1, e: 1.5 }; // ô lội được thì thấy đáy: độ sâu tối đa để tô màu
const COBBLE = 1;
const DIRT = 2;
const PLAZA = 3;
const ASPHALT = 5;
const OVER = { r: COBBLE, ':': DIRT, p: PLAZA, o: PLAZA, k: PLAZA, F: DIRT, a: ASPHALT, z: ASPHALT, Z: ASPHALT };

export const isWater = (ch) => UNDER[ch] === SEA || UNDER[ch] === LAKE;

const c = (hex) => pack(hex);
const GRASS_C = { h: c('#c6ec9c'), l: c('#b3e28d'), b: c('#a2d882'), d: c('#8cc977'), x: c('#6cae6c') };
const SAND_C = { h: c('#fff3cf'), l: c('#fceabb'), b: c('#f8e2ad'), d: c('#f0d39a'), x: c('#d3ab76') };
const ROCK_C = { h: c('#e2dae6'), l: c('#d3c9da'), b: c('#c2b6cc'), d: c('#aa9cb9'), x: c('#84749a') };
const CLIFF = [c('#e8e0ea'), c('#9e8fb0'), c('#9283a6'), c('#8a7a9f'), c('#7c6c93'), c('#7c6c93'), c('#6d5d86'), c('#5f5078')];
const BANK = [c('#b98a62'), c('#a1734f'), c('#80583f')];
const SEA_C = ['#a5ece2', '#7bd8e2', '#58bfdd', '#46a5d3', '#3c8fc6'].map(c);
const LAKE_C = ['#b0eee8', '#86dbe8', '#66c4e2', '#54afd8', '#54afd8'].map(c);
const MARSH_C = ['#cfe6c4', '#abd3b8', '#86bfae', '#6ba9a2', '#5a9699'].map(c); // nước đầm: xanh ngả rêu
const FOAM = c('#ffffff');
const FOAM2 = c('#d8f8f4');
const DIRT_C = { l: c('#ecca98'), b: c('#e5c08c'), d: c('#dab17c'), x: c('#b28458') };
const STONE_C = ['#ece0e6', '#e2d3dd', '#d8c7d5', '#efe2dc'].map(c);
const STONE_HI = c('#fbf4f4');
const STONE_GAP = c('#b59fb6');
const PLAZA_C = { a: c('#f8e8ea'), b: c('#f0d6df'), hi: c('#fff8f5'), lo: c('#dcbccb'), x: c('#b795b0') };
const ASPHALT_C = { l: c('#a29eb4'), b: c('#9692a9'), d: c('#8a869e'), x: c('#6c6884'), zebra: c('#f6f2fa') };
const PLANK = ramp('#cf9560');
const LOAM = { l: '#bb8761', b: '#ae7a55', d: '#9c6a48', x: '#7a4f38' };

/** Phân lớp từng ô: nền dưới (nước/cát/đá/cỏ) và lớp phủ (đường, quảng trường). */
function classify(world) {
  const { width: W, height: H, rows } = world;
  const under = new Int8Array(W * H).fill(-1);
  const over = new Int8Array(W * H);
  const open = [];
  // Đảo không có đất núi (đảo nhà) thì chân núi là cỏ, khỏi sinh vách đá lẻ loi
  const rocky = rows.some((row) => row.includes('m'));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const ch = rows[y][x];
      const i = y * W + x;
      over[i] = OVER[ch] ?? 0;
      if (ch === 'B') {
        // Nhà nằm trong quảng trường thì nền là gạch, còn lại là cỏ
        let l = x;
        while (rows[y][l] === 'B') l--;
        if (rows[y][l] === 'p') over[i] = PLAZA;
      }
      if (ch === '^' && !rocky) under[i] = GRASS;
      else if (UNDER[ch] !== undefined) under[i] = UNDER[ch];
      else if (!over[i] && ch !== '=') under[i] = GRASS;
      else open.push(i);
    }
  }
  // Ô bị phủ lấy nền theo đa số hàng xóm; cầu gỗ ưu tiên nước
  let todo = open;
  while (todo.length) {
    const found = [];
    for (const i of todo) {
      const x = i % W;
      const y = (i - x) / W;
      const bridge = rows[y][x] === '=';
      const count = new Array(5).fill(0);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const u = under[(y + dy) * W + x + dx];
          if (x + dx < 0 || x + dx >= W || u === undefined || u < 0) continue;
          if (u >= SAND) count[u]++;
          else if (bridge && (!dx || !dy)) count[u] += 10;
        }
      }
      const best = count.indexOf(Math.max(...count));
      if (count[best]) found.push([i, best]);
    }
    if (!found.length) {
      for (const i of todo) under[i] = GRASS;
      break;
    }
    for (const [i, u] of found) under[i] = u;
    todo = todo.filter((i) => under[i] < 0);
  }
  return { under, over };
}

/** Khoảng cách (ô) từ mỗi ô nước tới bờ — để tô nông/sâu. */
function waterDepth(under, W, H) {
  const d = new Float32Array(W * H);
  for (let i = 0; i < d.length; i++) d[i] = under[i] <= LAKE ? 99 : 0;
  const relax = (i, x, y, steps) => {
    for (const [dx, dy, k] of steps) if (x + dx >= 0 && x + dx < W && y + dy >= 0 && y + dy < H) d[i] = Math.min(d[i], d[i + dy * W + dx] + k);
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) relax(y * W + x, x, y, [[-1, 0, 1], [0, -1, 1], [-1, -1, 1.4], [1, -1, 1.4]]);
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) relax(y * W + x, x, y, [[1, 0, 1], [0, 1, 1], [1, 1, 1.4], [-1, 1, 1.4]]);
  return d;
}

/** Đá cuội: tìm viên gần nhất trên lưới xô lệch 9×8. */
function cobble(x, y) {
  const gx = Math.floor(x / 9);
  const gy = Math.floor(y / 8);
  let d1 = 1e9;
  let d2 = 1e9;
  let id = 0;
  let oy = 0;
  for (let j = gy - 1; j <= gy + 1; j++) {
    for (let i = gx - 1; i <= gx + 1; i++) {
      const sx = (i + 0.25 + hash(i, j, 5) * 0.5 + (j & 1) * 0.5) * 9;
      const sy = (j + 0.3 + hash(i, j, 6) * 0.4) * 8;
      const d = Math.hypot(x - sx, (y - sy) * 1.15);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        id = hash(i, j, 7);
        oy = y - sy + (x - sx) * 0.5;
      } else if (d < d2) d2 = d;
    }
  }
  if (d2 - d1 < 1.5) return STONE_GAP;
  return oy < -2.4 ? STONE_HI : STONE_C[Math.floor(id * 4)];
}

/**
 * @returns {{base: HTMLCanvasElement, foam: HTMLCanvasElement, field: HTMLCanvasElement}} mặt đất, viền bọt tĩnh
 *   (khi máy không có WebGL) và khoảng cách tới bờ cho shader sóng (shoreWaves.js)
 */
export function paintGround(world) {
  const { width: W, height: H, tile_size: s, rows } = world;
  const { under, over } = classify(world);
  const depth = waterDepth(under, W, H);
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (SHALLOW[ch]) depth[y * W + x] = Math.min(depth[y * W + x], SHALLOW[ch]);
  }));
  const lakeColors = world.palette === 'marsh' ? MARSH_C : LAKE_C;
  const pix = new Pix(W * s, H * s);
  const foam = new Pix(W * s, H * s);
  const PWID = pix.w;
  const out = pix.data;
  const kind = new Uint8Array(out.length); // 0..4 nền, 10+ lớp phủ
  const wall = new Uint8Array(out.length); // vách đá, bờ đất vẽ đè lên nước
  const clampX = (x) => Math.max(0, Math.min(W - 1, x));
  const clampY = (y) => Math.max(0, Math.min(H - 1, y));

  const texture = (k, x, y) => {
    const big = noise(x, y, 46, 1) * 0.7 + noise(x, y, 13, 2) * 0.3 + (bayer(x, y) - 0.5) * 0.12;
    const C = k === GRASS ? GRASS_C : k === SAND ? SAND_C : ROCK_C;
    return big > 0.66 ? C.l : big < 0.34 ? C.d : C.b;
  };

  // Đi theo từng khối nằm giữa 4 tâm ô; khối đồng nhất thì bỏ qua phần tính mép
  for (let cy = -1; cy < H; cy++) {
    for (let cx = -1; cx < W; cx++) {
      const t = [[cx, cy], [cx + 1, cy], [cx, cy + 1], [cx + 1, cy + 1]].map(([x, y]) => clampY(y) * W + clampX(x));
      const us = t.map((i) => under[i]);
      const os = t.map((i) => over[i]);
      const ds = t.map((i) => depth[i]);
      const lake = us.includes(LAKE);
      const plainU = us.every((u) => u === us[0]);
      const plainO = os.every((o) => o === os[0]);
      const x0 = cx * s + s / 2;
      const y0 = cy * s + s / 2;
      for (let y = Math.max(0, y0); y < Math.min(pix.h, y0 + s); y++) {
        const v = (y - y0 + 0.5) / s;
        for (let x = Math.max(0, x0); x < Math.min(PWID, x0 + s); x++) {
          const u = (x - x0 + 0.5) / s;
          const w = [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v];
          const p = y * PWID + x;
          const wob = plainU && plainO ? 0 : (noise(x, y, 9, 3) - 0.5) * 0.2 + (hash(x >> 1, y >> 1, 4) - 0.5) * 0.04;

          // Lớp phủ
          if (!plainO || os[0]) {
            const f = [0, 0, 0, 0, 0, 0];
            for (let i = 0; i < 4; i++) f[os[i]] += w[i];
            let k = 1;
            for (let i = 2; i < 6; i++) if (f[i] > f[k]) k = i;
            const cover = 1 - f[0] + wob * (k === PLAZA || k === ASPHALT ? 0.15 : 0.6);
            if (cover > 0.5) {
              kind[p] = 10 + k;
              const edge = cover < 0.56;
              if (k === COBBLE) out[p] = edge ? STONE_GAP : cobble(x, y);
              else if (k === DIRT) {
                const n = noise(x, y, 17, 8) + (bayer(x, y) - 0.5) * 0.15;
                out[p] = edge ? DIRT_C.d : n > 0.64 ? DIRT_C.l : n < 0.3 ? DIRT_C.d : DIRT_C.b;
              } else if (k === ASPHALT) {
                const ch = rows[y >> 5]?.[x >> 5];
                const n = hash(x >> 1, y >> 1, 12);
                out[p] = edge ? ASPHALT_C.x : n > 0.9 ? ASPHALT_C.l : n < 0.1 ? ASPHALT_C.d : ASPHALT_C.b;
                // Vạch qua đường nằm dọc theo chiều xe chạy: z cắt đường ngang, Z cắt đường dọc
                const stripe = ch === 'z' ? y % 16 : ch === 'Z' ? x % 16 : 0;
                if (!edge && stripe > 2 && stripe < 12) out[p] = ASPHALT_C.zebra;
              } else {
                const a = x & 15;
                const b = y & 15;
                const odd = ((x >> 4) + (y >> 4)) & 1;
                out[p] = edge ? PLAZA_C.x : a === 15 || b === 15 ? PLAZA_C.lo : a === 0 || b === 0 ? PLAZA_C.hi : odd ? PLAZA_C.a : PLAZA_C.b;
                if (!edge && odd && Math.abs(a - 7) + Math.abs(b - 7) < 3) out[p] = PLAZA_C.lo;
              }
              continue;
            }
          }

          const f = [0, 0, 0, 0, 0];
          for (let i = 0; i < 4; i++) f[us[i]] += w[i];
          const wet = f[SEA] + f[LAKE] + (plainU ? 0 : wob);
          if (wet > 0.5) {
            kind[p] = lake ? LAKE : SEA;
            const C = lake ? lakeColors : SEA_C;
            const d = ds[0] * w[0] + ds[1] * w[1] + ds[2] * w[2] + ds[3] * w[3] + (noise(x, y, 38, 10) - 0.5) * 1.5;
            const band = d < 0.5 ? 0 : d < 1.1 ? (d - 0.5) / 0.6 : d < 2.6 ? 1 + (d - 1.1) / 1.5 : d < 5 ? 2 + (d - 2.6) / 2.4 : 3 + (d - 5) / 3;
            out[p] = C[Math.max(0, Math.min(4, Math.round(band + (bayer(x, y) - 0.5) * 0.5)))];
            if (!plainU) {
              if (wet < 0.57) out[p] = FOAM;
              else if (wet < 0.6) out[p] = FOAM2;
              else if (wet > 0.74 && wet < 0.785 && noise(x, y, 12, 11) > 0.36) foam.data[p] = FOAM;
            }
            continue;
          }
          // Đất liền: vùng nào lấn át thì thắng, mép cỏ có viền tối và bóng
          const g = f[GRASS] + wob;
          const r = f[ROCK] - wob * 0.4;
          const sa = f[SAND];
          const k = g >= r && g >= sa ? GRASS : r >= sa ? ROCK : SAND;
          kind[p] = k;
          out[p] = texture(k, x, y);
          if (plainU) continue;
          const rest = Math.max(sa, r);
          if (k === GRASS && rest > 0.05 && g - rest < 0.12) out[p] = g - rest < 0.05 ? GRASS_C.x : GRASS_C.d;
          else if (k === SAND && g > 0.05 && sa - g < 0.07) out[p] = SAND_C.d;
          else if (k === ROCK && r - Math.max(g, sa) < 0.1) out[p] = ROCK_C.h;
          if (k === SAND && wet > 0.36) out[p] = wet > 0.45 ? SAND_C.x : SAND_C.d;
        }
      }
    }
  }

  // Vách đá phía nam vùng núi (cao 8px) và bờ đất nơi cỏ/đường chạm nước
  for (let y = 1; y < pix.h; y++) {
    for (let x = 0; x < PWID; x++) {
      const p = y * PWID + x;
      const k = kind[p];
      if (k >= 10 || k === ROCK) continue;
      for (let n = 1; n <= 8 && y - n >= 0; n++) {
        const a = kind[p - n * PWID];
        if (a === ROCK) {
          const crack = hash(x >> 2, y >> 3, 12) > 0.7 && (x & 3) === 0;
          out[p] = crack && n > 1 ? CLIFF[7] : CLIFF[n - 1];
          foam.data[p] = 0;
          wall[p] = 1;
          break;
        }
        if (a >= 10) break;
        if (n <= 3 && k <= LAKE && a === GRASS) {
          out[p] = BANK[n - 1];
          wall[p] = 1;
          break;
        }
      }
    }
  }

  const cls = kind.map((k, p) => (wall[p] ? LAND : k === SEA ? SEA_PX : k === LAKE ? LAKE_PX : k === SAND ? BEACH : LAND));
  const field = new Pix(W * s, H * s);
  field.data.set(shoreField(cls, field.w, field.h));

  laneMarks(pix, world);
  decorate(pix, kind, world);
  gardenBeds(pix, rows, s);
  // Nhà dựng trên sàn gỗ (chợ nổi): dưới nhà cũng là ván
  const onDeck = (tx, ty) => {
    let l = tx;
    while (rows[ty][l] === 'B') l--;
    return l !== tx && rows[ty][l] === '=';
  };
  for (let ty = 0; ty < H; ty++) for (let tx = 0; tx < W; tx++) {
    if (rows[ty][tx] !== '=' && !onDeck(tx, ty)) continue;
    bridgeTile(pix, rows, tx, ty, s);
    // Sóng không vẽ đè lên mặt cầu và chân cọc
    const feet = rows[ty + 1]?.[tx] === '=' ? 0 : 7;
    for (let y = ty * s; y < Math.min(pix.h, ty * s + s + feet); y++) {
      foam.data.fill(0, y * PWID + tx * s, y * PWID + tx * s + s);
      field.data.fill(0xff000000, y * PWID + tx * s, y * PWID + tx * s + s);
    }
  }
  return { base: pix.canvas(), foam: foam.canvas(), field: field.canvas() };
}

/** Vạch đứt giữa lòng đường (world.roads), chừa ngã tư và vạch qua đường. */
function laneMarks(pix, world) {
  const { rows, tile_size: s, roads = [] } = world;
  const inside = (r, t) => t >= r.at && t < r.at + r.size;
  for (const r of roads) {
    const crossing = roads.filter((o) => o.dir !== r.dir && r.at + r.size > o.from && r.at < o.to);
    const mid = Math.round((r.at + r.size / 2) * s);
    for (let d = r.from * s; d < r.to * s; d++) {
      const tile = Math.floor(d / s);
      const ch = r.dir === 'h' ? rows[r.at][tile] : rows[tile][r.at];
      if (d % 48 >= 28 || ch !== 'a' || crossing.some((o) => inside(o, tile))) continue;
      if (r.dir === 'h') pix.area(d, mid - 1, 1, 2, '#ffe9a8');
      else pix.area(mid - 1, d, 2, 1, '#ffe9a8');
    }
  }
}

/** Luống trồng: mỗi dải ô F liền nhau là một bồn đất tơi có khung gỗ thấp, ngăn nhẹ theo từng ô để dễ thấy chỗ cuốc. */
function gardenBeds(pix, rows, s) {
  rows.forEach((row, ty) => {
    for (const run of row.matchAll(/F+/g)) {
      const x0 = run.index * s;
      const w = run[0].length * s;
      const y0 = ty * s;
      const above = rows[ty - 1]?.[run.index] === 'F';
      const below = rows[ty + 1]?.[run.index] === 'F';
      const top = above ? y0 : y0 - 3;
      const bottom = below ? y0 + s : y0 + s + 2;
      if (!below) pix.area(x0 - 3, bottom + 5, w + 8, 3, '#c79a66'); // bóng khung đổ xuống lối đi
      pix.area(x0 - 3, top, w + 6, bottom - top, (x, y) => {
        const n = noise(x, y, 14, 31) + (bayer(x, y) - 0.5) * 0.1;
        if (!above && y < top + 6) return y < top + 4 ? LOAM.x : LOAM.d; // khung phía sau đổ bóng lên đất
        const seam = (x - x0) % s;
        if (seam === 0 && x > x0 && x < x0 + w && (y >> 1) % 3) return LOAM.d;
        if (hash(x >> 1, y >> 1, 33) > 0.991) return '#d8b48c';
        return n > 0.62 ? LOAM.l : n < 0.3 ? LOAM.d : LOAM.b;
      });
      // Mầm cỏ lác đác cho đất đỡ trống
      for (let i = 0; i < run[0].length; i++) {
        if (hash(run.index + i, ty, 34) < 0.45) continue;
        const gx = x0 + i * s + 5 + Math.floor(hash(i, ty, 35) * 20);
        const gy = y0 + 8 + Math.floor(hash(i, ty, 36) * 15);
        pix.stamp(gx, gy, ['g.g', '.g.'], { g: '#8fc96f' });
      }
      // Khung gỗ: thanh sau mảnh, thanh trước dày, hai đầu và cọc ở góc
      const rail = (y, h) => pix.area(x0 - 4, y, w + 8, h, (x, yy) => {
        const r = yy - y;
        if (r === 0 || r === h - 1) return PLANK.o;
        if ((x - x0) % (s * 2) === s - 1) return PLANK.d;
        return r === 1 ? PLANK.h : r === h - 2 && h > 4 ? PLANK.d : hash(x >> 3, y, 37) > 0.7 ? PLANK.l : PLANK.b;
      });
      if (!above) rail(top - 2, 4);
      for (const x of [x0 - 5, x0 + w + 1]) pix.area(x, top, 4, bottom - top + 2, (px) => [PLANK.o, PLANK.l, PLANK.b, PLANK.o][px - x]);
      if (below) continue;
      rail(bottom, 7);
      for (const x of [x0 - 7, x0 + w - 1]) for (const y of [top - 4, bottom - 3]) pix.box(x, y, 8, 11, PLANK).area(x + 2, y + 1, 4, 2, PLANK.h);
    }
  });
}

const TUFT = [['l..d.', '.l.d.', '.ldd.'], ['d...l', '.d.l.', '.ddl.'], ['.l.', 'ld.', '.d.']];
const FLOWER = ['.pp.', 'pyyp', 'pyyp', '.pp.', '.s..'];
const DAISY = ['.p.', 'pyp', '.p.', '.s.'];
const PETALS = ['#ff9fc0', '#fff4a3', '#ffffff', '#cfb4ff', '#ff8f9a', '#9fd0ff'];
const SHELL = ['.ww.', 'wpwp', 'pwpw', '.pp.'];
const STAR = ['..o..', 'ooooo', '.ooo.', 'o...o'];
const PEBBLE = ['.ll.', 'lbbd', '.dd.'];

/** Rải chi tiết nhỏ: bụi cỏ, hoa, vỏ sò, sao biển, sỏi, gợn sóng. */
function decorate(pix, kind, world) {
  const { width: W, height: H, tile_size: s, rows } = world;
  const put = (x, y, stamp, colors, k) => {
    const w = stamp[0].length;
    for (const [i, j] of [[0, 0], [w, 0], [0, stamp.length], [w, stamp.length]]) if (kind[(y + j) * pix.w + x + i] !== k) return;
    pix.stamp(x, y, stamp, colors);
  };
  for (let ty = 0; ty < H; ty++) {
    for (let tx = 0; tx < W; tx++) {
      const r = (n) => hash(tx, ty, 50 + n);
      const at = (n) => [tx * s + 2 + Math.floor(r(n) * (s - 8)), ty * s + 2 + Math.floor(r(n + 20) * (s - 8))];
      const ch = rows[ty][tx];
      const k = kind[(ty * s + s / 2) * pix.w + tx * s + s / 2];
      if (k === GRASS) {
        for (let i = 0; i < 3; i++) if (r(i) > 0.25) put(...at(i), TUFT[Math.floor(r(i + 5) * 3)], { l: '#c9ee9f', d: '#74b86e' }, GRASS);
        const n = ch === '*' ? 5 : r(9) > 0.9 ? 1 : 0;
        for (let i = 0; i < n; i++) put(...at(10 + i), r(i + 15) > 0.5 ? FLOWER : DAISY, { p: PETALS[Math.floor(r(i + 40) * PETALS.length)], y: '#ffc94d', s: '#5fa565' }, GRASS);
      } else if (k === SAND) {
        if (r(1) > 0.5) put(...at(1), ['dd', '.d'], { d: '#e0bd82' }, SAND);
        if (r(2) > 0.93) put(...at(2), SHELL, { w: '#fffaf2', p: '#ffb9c9' }, SAND);
        else if (r(3) > 0.95) put(...at(3), STAR, { o: '#ff9d73' }, SAND);
      } else if (k === ROCK) {
        for (let i = 0; i < 2; i++) if (r(i) > 0.5) put(...at(i), PEBBLE, { l: '#ece5ee', b: '#b3a5c1', d: '#8c7ca1' }, ROCK);
        if (r(4) > 0.7) put(...at(4), ['d....', '.dd..', '...dd'], { d: '#a293b3' }, ROCK);
      } else if (k === SEA || k === LAKE) {
        if (r(1) > 0.72) put(...at(1), ['.www..', 'w...ww'], { w: k !== LAKE ? '#8fdcea' : world.palette === 'marsh' ? '#cdeadb' : '#b9eef3' }, k);
      } else if (k === 10 + DIRT && r(1) > 0.6) put(...at(1), PEBBLE, { l: '#f9e6c4', b: '#cfae86', d: '#b08a62' }, k);
    }
  }
}

/** Cầu gỗ: ván vuông góc hướng đi, nẹp hai bên, cọc và bóng dưới nước. */
function bridgeTile(pix, rows, tx, ty, s) {
  const is = (dx, dy) => rows[ty + dy]?.[tx + dx] === '=';
  const wet = (dx, dy) => isWater(rows[ty + dy]?.[tx + dx] ?? '~');
  const run = (dx, dy) => (is(dx, dy) ? 1 + run(dx + Math.sign(dx), dy + Math.sign(dy)) : 0);
  const vertical = is(0, 1) || (is(0, -1) && run(0, -1) > run(-1, 0) + run(1, 0));
  const px = tx * s;
  const py = ty * s;
  const tone = ['#e6b988', '#dcab78', '#e0b17f', '#d2a06e'];
  pix.area(px, py, s, s, (x, y) => {
    const a = vertical ? y - py : x - px;
    const plank = Math.floor(a / 8);
    if (a % 8 === 7) return '#8f6145';
    if (a % 8 === 0) return '#f3d0a4';
    const along = vertical ? x : y;
    if (hash(along >> 2, (vertical ? y : x) >> 1, 21) > 0.9) return '#c08d60';
    return tone[Math.floor(hash(tx * 4 + plank, ty * 4 + plank, 22) * 4)];
  });
  const beam = (x, y, w, h) => pix.area(x, y, w, h, (ix, iy) => (w > h ? iy - y : ix - x) === 0 ? '#c99268' : '#7d5340');
  if (!is(-1, 0) && vertical) beam(px, py, 3, s);
  if (!is(1, 0) && vertical) beam(px + s - 3, py, 3, s);
  if (!is(0, -1) && !vertical) beam(px, py, s, 3);
  if (!is(0, 1) && !vertical) beam(px, py + s - 3, s, 3);
  if (!is(0, 1) && wet(0, 1)) {
    pix.area(px, py + s - 2, s, 2, '#7d5340');
    pix.area(px, py + s, s, 4, (x, y) => (bayer(x, y) < 0.7 ? '#3f8fbd' : null));
    for (const x of [px + 2, px + s - 6]) pix.area(x, py + s - 6, 4, 13, (ix) => (ix === x ? '#b98460' : '#7d5340'));
  }
}
