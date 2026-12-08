// Bộ công cụ vẽ pixel dùng chung cho địa hình, cây cối, nhà cửa, đồ vật.
// Quy ước: 1 điểm ảnh = 1 đơn vị bản đồ (cùng lưới với nhân vật), texture lọc NEAREST, ánh sáng từ trên-trái.

/** Số giả ngẫu nhiên ổn định theo tọa độ (mỗi lần vẽ giống nhau), 0..1. */
export function hash(x, y, seed = 0) {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/** Nhiễu mượt (value noise), 0..1; size = độ rộng một mảng. */
export function noise(x, y, size, seed = 0) {
  const gx = x / size;
  const gy = y / size;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  let u = gx - x0;
  let v = gy - y0;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  const a = hash(x0, y0, seed);
  const b = hash(x0 + 1, y0, seed);
  const c = hash(x0, y0 + 1, seed);
  const d = hash(x0 + 1, y0 + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** Ngưỡng chuyển sắc kiểu dither 4×4, 0..1. */
export const bayer = (x, y) => (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;

/** Nhận '#rrggbb' hoặc 'rgb(r,g,b)' → [r, g, b]. */
export function rgb(color) {
  if (color[0] === '#') return [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return color.match(/\d+/g).slice(0, 3).map(Number);
}
export function mix(a, b, t) {
  const p = rgb(a);
  const q = rgb(b);
  return `#${p.map((v, i) => Math.round(v + (q[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}
const packed = new Map();
/** Màu → số 32 bit ghi thẳng vào ImageData. */
export function pack(color, alpha = 255) {
  const key = alpha === 255 ? color : `${color}/${alpha}`;
  let v = packed.get(key);
  if (v === undefined) {
    const [r, g, b] = rgb(color);
    v = ((alpha << 24) | (b << 16) | (g << 8) | r) >>> 0;
    packed.set(key, v);
  }
  return v;
}

/** Dải 5 sắc độ: h sáng nhất, l sáng, b nền, d tối, o viền — sáng ngả vàng, tối ngả tím. */
export function ramp(base) {
  return {
    h: mix(base, '#fffbe6', 0.6),
    l: mix(base, '#fff6d8', 0.3),
    b: base,
    d: mix(base, '#6a3f86', 0.24),
    o: mix(base, '#3a2148', 0.62),
  };
}

/** Vùng đệm điểm ảnh. */
export class Pix {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.data = new Uint32Array(w * h);
  }

  set(x, y, color, alpha) {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.data[y * this.w + x] = pack(color, alpha);
  }

  get(x, y) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.data[y * this.w + x] : 0;
  }

  /** fill: màu, hoặc hàm (x, y) → màu | null. */
  area(x0, y0, w, h, fill) {
    const [ax, ay] = [Math.floor(x0), Math.floor(y0)];
    for (let y = ay; y < ay + h; y++) {
      for (let x = ax; x < ax + w; x++) {
        const c = typeof fill === 'function' ? fill(x, y) : fill;
        if (c) this.set(x, y, c);
      }
    }
    return this;
  }

  /** Hộp vát góc 1px, có viền và cạnh sáng/tối theo dải màu. */
  box(x0, y0, w, h, r) {
    return this.area(x0, y0, w, h, (x, y) => {
      const l = x - x0;
      const t = y - y0;
      const ri = w - 1 - l;
      const bo = h - 1 - t;
      if (Math.min(l, ri) === 0 && Math.min(t, bo) === 0) return null;
      if (Math.min(l, ri, t, bo) === 0) return r.o;
      if (t === 1 || l === 1) return r.l;
      return bo === 1 || ri === 1 ? r.d : r.b;
    });
  }

  /** Khối elip đổ bóng cầu 4 sắc độ + viền. */
  ball(cx, cy, rx, ry, r, outline = true) {
    return this.area(cx - rx - 1, cy - ry - 1, Math.ceil(rx * 2) + 3, Math.ceil(ry * 2) + 3, (x, y) => {
      const u = (x + 0.5 - cx) / rx;
      const v = (y + 0.5 - cy) / ry;
      const q = u * u + v * v;
      if (q > 1) return null;
      const edge = outline && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([i, j]) => ((x + i + 0.5 - cx) / rx) ** 2 + ((y + j + 0.5 - cy) / ry) ** 2 > 1);
      if (edge) return r.o;
      const light = -u * 0.55 - v * 0.8;
      return light > 0.5 ? r.h : light > 0.1 ? r.l : light > -0.4 ? r.b : r.d;
    });
  }

  /** Bóng đổ bán trong suốt (chỉ tô chỗ trống). */
  shadow(cx, cy, rx, ry, alpha = 56) {
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++) {
      for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
        if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1 && !this.get(x, y)) this.set(x, y, '#3c2850', alpha);
      }
    }
    return this;
  }

  /** Viền 1px quanh mọi phần đặc. */
  outline(color) {
    const src = this.data.slice();
    const solid = (x, y) => x >= 0 && y >= 0 && x < this.w && y < this.h && src[y * this.w + x] >>> 24 === 255;
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (!solid(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) this.set(x, y, color);
      }
    }
    return this;
  }

  /** Dán hình nhỏ viết bằng chuỗi; '.' là trong suốt. */
  stamp(x0, y0, rows, colors) {
    rows.forEach((row, j) => [...row].forEach((ch, i) => colors[ch] && this.set(x0 + i, y0 + j, colors[ch])));
    return this;
  }

  canvas() {
    const c = document.createElement('canvas');
    c.width = this.w;
    c.height = this.h;
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(this.data.buffer), this.w, this.h), 0, 0);
    return c;
  }
}

/** Texture Phaser từ Pix (tạo một lần theo key). */
export function pixTexture(scene, key, build) {
  if (scene.textures.exists(key)) return key;
  scene.textures.addCanvas(key, build().canvas()).setFilter(Phaser.Textures.FilterMode.NEAREST);
  return key;
}

/**
 * Chuyển hình vẽ nét mịn (canvas 2D) thành pixel: vẽ to gấp 4 rồi lấy màu chiếm đa số trong từng ô 4×4,
 * nên mép sắc gọn, không nhòe; thêm viền tối và cạnh sáng cho có khối.
 * @returns {HTMLCanvasElement} canvas w×h
 */
export function pixelize(w, h, draw, { outline = true } = {}) {
  const K = 4;
  const src = document.createElement('canvas');
  src.width = w * K;
  src.height = h * K;
  const ctx = src.getContext('2d', { willReadFrequently: true });
  ctx.scale(K, K);
  draw(ctx);
  const s = ctx.getImageData(0, 0, w * K, h * K).data;
  const out = new Uint8ClampedArray(w * h * 4);
  const solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && out[(y * w + x) * 4 + 3] > 200;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const votes = new Map();
      let best = null;
      for (let j = 0; j < K; j++) {
        for (let i = 0; i < K; i++) {
          const p = ((y * K + j) * w * K + x * K + i) * 4;
          const k = s[p + 3] < 24 ? -1 : ((s[p] >> 4) << 12) | ((s[p + 1] >> 4) << 8) | ((s[p + 2] >> 4) << 4) | (s[p + 3] >> 4);
          const v = votes.get(k) ?? { n: 0, p, k };
          v.n++;
          votes.set(k, v);
          if (!best || v.n > best.n) best = v;
        }
      }
      if (best.k === -1) continue;
      const o = (y * w + x) * 4;
      const a = s[best.p + 3];
      out.set([s[best.p], s[best.p + 1], s[best.p + 2], a > 200 ? 255 : a], o);
    }
  }
  if (outline) {
    const res = out.slice();
    const tint = (o, [r, g, b], t) => {
      res[o] += (r - res[o]) * t;
      res[o + 1] += (g - res[o + 1]) * t;
      res[o + 2] += (b - res[o + 2]) * t;
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!solid(x, y)) continue;
        const o = (y * w + x) * 4;
        if (!solid(x - 1, y) || !solid(x + 1, y) || !solid(x, y - 1) || !solid(x, y + 1)) tint(o, [58, 33, 72], 0.42);
        else if (!solid(x, y - 2) || !solid(x - 2, y)) tint(o, [255, 251, 230], 0.28);
        else if (!solid(x, y + 2) || !solid(x + 2, y)) tint(o, [106, 63, 134], 0.16);
      }
    }
    out.set(res);
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d').putImageData(new ImageData(out, w, h), 0, 0);
  return c;
}

/** Phóng một canvas pixel vào khung size×size cho icon DOM (bội số nguyên khi đủ chỗ). */
export function fitIcon(src, size, pad = 4) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  let k = Math.min((size - pad) / src.width, (size - pad) / src.height);
  if (k >= 1) k = Math.floor(k);
  ctx.imageSmoothingEnabled = k < 1;
  const w = Math.round(src.width * k);
  const h = Math.round(src.height * k);
  ctx.drawImage(src, Math.floor((size - w) / 2), Math.floor((size - h) / 2), w, h);
  return c.toDataURL();
}

/** Icon vuông size×size cho DOM: vẽ bằng điểm ảnh to gấp đôi. draw vẽ theo hệ tọa độ size×size. */
export function pixelIcon(size, draw) {
  const n = Math.ceil(size / 2);
  return upscale(pixelize(n, n, (ctx) => {
    ctx.scale(n / size, n / size);
    draw(ctx);
  }));
}

/** Phóng đôi canvas, giữ cạnh sắc. */
export function upscale(src, k = 2) {
  const c = document.createElement('canvas');
  c.width = src.width * k;
  c.height = src.height * k;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
