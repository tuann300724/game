// Gió: cây cối, bụi cỏ, hoa, cây trồng đung đưa theo từng đợt gió lướt qua bản đồ; khói bếp bay theo gió.
// Mỗi vật được vẽ sẵn một dải khung nghiêng theo từng hàng điểm ảnh nên vẫn sắc nét pixel, lúc chạy chỉ đổi khung.
import { Pix, hash, pixTexture, ramp } from './pixelKit.js';
import { getSettings } from './settings.js';

export const MIN_LEAN = -6; // gió thổi sang trái
export const MAX_LEAN = 2;
const LEANS = (MAX_LEAN - MIN_LEAN) * 2 + 1; // mỗi nấc nửa điểm ảnh
const UPRIGHT = -MIN_LEAN * 2; // khung đứng thẳng
const TICK_MS = 90;

/** Người chơi tắt "Cây cối, sinh vật chuyển động theo gió" trong Cài đặt. */
export const natureStill = () => getSettings().nature === false;

/** Máy bật "giảm chuyển động": chỉ dùng để tắt thứ chói mắt như tia chớp. */
export const calmMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Độ nghiêng của ngọn cây (px, âm = sang trái) tại vị trí x, y.
 * @param {number} clock đồng hồ gió (chạy nhanh hơn khi gió mạnh)
 * @param {number} wind sức gió 0..2
 */
export function leanAt(clock, x, y, wind) {
  const own = hash(Math.round(x), Math.round(y), 71) * 2.4; // mỗi cây lệch nhịp một chút
  const wave = 0.65 * Math.sin(clock + x * 0.014 + y * 0.006 + own * 0.5) + 0.35 * Math.sin(clock * 2.3 + own * 3);
  return Math.max(MIN_LEAN, Math.min(MAX_LEAN, wind * (wave * 2.1 - 1)));
}

/** Xô nhẹ các cụm lá bên trong tán (không đụng viền) để lá lấp lánh khi có gió. */
function rustled(img, bottom) {
  const { width: w, height: h } = img;
  const src = new Uint32Array(img.data.buffer);
  const out = new ImageData(w, h);
  const dst = new Uint32Array(out.data.buffer);
  dst.set(src);
  const solid = (i) => src[i] >>> 24 === 255;
  for (let y = 2; y < bottom - 2; y++) {
    for (let x = 3; x < w - 3; x++) {
      const i = y * w + x;
      if (![i, i - 3, i + 3, i - w * 2, i + w * 2].every(solid)) continue;
      const n = hash(x >> 2, y >> 2, 72);
      dst[i] = src[i + (n > 0.66 ? 1 : n < 0.33 ? -1 : 0)];
    }
  }
  return out;
}

/** Dải khung nghiêng của một texture có sẵn: hàng trên = lá thường, hàng dưới = lá xô. */
function swaySheet(scene, key, root, unit) {
  const name = `sway_${key}`;
  if (scene.textures.exists(name)) return name;
  const src = scene.textures.get(key).getSourceImage();
  const { width: w, height: h } = src;
  const pad = -MIN_LEAN * unit;
  const fw = w + pad * 2;
  const foot = h - root;
  const copy = () => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const still = copy();
  const sctx = still.getContext('2d', { willReadFrequently: true });
  sctx.drawImage(src, 0, 0);
  const moved = copy();
  moved.getContext('2d').putImageData(rustled(sctx.getImageData(0, 0, w, h), foot), 0, 0);

  const sheet = document.createElement('canvas');
  sheet.width = fw * LEANS;
  sheet.height = h * 2;
  const ctx = sheet.getContext('2d');
  [still, moved].forEach((pic, row) => {
    for (let i = 0; i < LEANS; i++) {
      const lean = MIN_LEAN + i / 2;
      for (let y = 0; y < h; y += unit) {
        const up = Math.max(0, (foot - y) / foot) ** 1.3; // gốc đứng yên, càng lên ngọn càng nghiêng
        ctx.drawImage(pic, 0, y, w, unit, i * fw + pad + Math.round(lean * up) * unit, row * h + y, w, unit);
      }
    }
  });
  const tex = scene.textures.addCanvas(name, sheet);
  for (let i = 0; i < LEANS * 2; i++) tex.add(i, 0, (i % LEANS) * fw, Math.floor(i / LEANS) * h, fw, h);
  tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
  return name;
}

export class Breeze {
  /** @param {Phaser.Scene} scene */
  constructor(scene) {
    this.scene = scene;
    this.items = new Map(); // ảnh → khung đang hiện
    this.trees = []; // {x, y, tint}: nơi lá có thể rơi
    this.wind = 0.6;
    this.target = 0.6;
    this.clock = 0;
    this.wait = 0;
    this.gust = 0; // cơn gió giật 0..1, dâng lên rồi lắng xuống
    this.gustTo = 0;
    this.gustWait = 3000;
    const tick = (_time, delta) => this.update(delta);
    scene.events.on('update', tick);
    scene.events.once('shutdown', () => scene.events.off('update', tick));
  }

  setWind(wind) {
    this.target = wind;
  }

  /** Sức gió lúc này, tính cả cơn giật. */
  get force() {
    return this.wind * (1 + this.gust * 0.75);
  }

  /**
   * Cho một ảnh đung đưa; gọi lại khi ảnh đổi texture.
   * @param {Phaser.GameObjects.Image} img
   * @param {string} key texture gốc (một khung)
   * @param {{root?: number, unit?: number}} [opts] root: số px ở chân đứng yên; unit: cỡ một điểm ảnh trong texture
   */
  sway(img, key, { root = 4, unit = 1 } = {}) {
    img.setTexture(swaySheet(this.scene, key, root, unit), UPRIGHT);
    if (!this.items.has(img)) img.once('destroy', () => this.items.delete(img));
    this.items.set(img, UPRIGHT);
    return img;
  }

  /** Ảnh sắp đổi sang texture không đung đưa. */
  still(img) {
    this.items.delete(img);
  }

  update(delta) {
    this.wind += (this.target - this.wind) * Math.min(1, delta / 2500);
    this.gustWait -= delta;
    if (this.gustWait <= 0) {
      const rising = this.gustTo === 0;
      this.gustTo = rising ? 0.45 + Math.random() * 0.55 : 0;
      this.gustWait = rising ? 1100 + Math.random() * 1700 : (2500 + Math.random() * 6000) / (0.5 + this.wind);
    }
    this.gust += (this.gustTo - this.gust) * Math.min(1, delta / 650);
    const { force } = this;
    this.clock += (delta / 1000) * (0.9 + force * 0.9);
    this.wait -= delta;
    if (this.wait > 0) return;
    const still = natureStill();
    this.wait = TICK_MS;
    const v = this.scene.cameras.main.worldView;
    const flutter = this.clock * (1 + force);
    for (const [img, old] of this.items) {
      if (!img.visible || img.x < v.x - 60 || img.x > v.right + 60 || img.y < v.y - 10 || img.y > v.bottom + 90) continue;
      const lean = still ? 0 : leanAt(this.clock, img.x, img.y, force) * (img.flipX ? -1 : 1);
      const at = Math.round((Math.max(MIN_LEAN, Math.min(MAX_LEAN, lean)) - MIN_LEAN) * 2);
      const rustle = still ? 0 : Math.floor(flutter + hash(Math.round(img.x), Math.round(img.y), 73) * 2) % 2;
      const frame = at + rustle * LEANS;
      if (frame === old) continue;
      img.setFrame(frame, false, false);
      this.items.set(img, frame);
    }
  }

  /** Khói bếp bay lên từ ống khói. */
  smoke(x, y, depth) {
    pixTexture(this.scene, 'puff', () => new Pix(8, 8).area(2, 0, 4, 8, '#ffffff').area(0, 2, 8, 4, '#ffffff').area(1, 1, 6, 6, '#ffffff'));
    return this.scene.add.particles(x, y, 'puff', {
      speedY: { min: -20, max: -13 },
      speedX: { onEmit: () => -2 - this.wind * 10 + Math.random() * 5 },
      x: { min: -2, max: 2 },
      lifespan: { min: 2600, max: 3800 },
      frequency: 420,
      scale: { start: 0.6, end: 1.9 },
      alpha: { start: 0.85, end: 0 },
      tint: [0xf4eef8, 0xddd3e6, 0xc9bed6],
    }).setDepth(depth);
  }
}

/* ---------------------------- Cỏ cao và hoa mọc trên bãi cỏ ---------------------------- */
const BLADES = ['#5fa565', '#74b86e', '#8fd07e', '#b5e596'];
const BLOOMS = ['#ff9fc0', '#fff0a0', '#ffffff', '#cfb4ff', '#ff8f9a', '#9fd0ff'];

function tallGrass(v) {
  const p = new Pix(16, 13);
  for (let i = 0; i < 6; i++) {
    const tall = 5 + Math.floor(hash(i, v, 74) * 6);
    for (let k = 0; k < tall; k++) p.set(Math.round(3 + i * 1.8 + (i - 2.5) * (k / tall) ** 2), 11 - k, BLADES[Math.floor((k / tall) * 4)]);
  }
  return p.shadow(8, 11, 6, 1.4, 34);
}

function flower(v) {
  const p = new Pix(16, 16);
  const r = ramp(BLOOMS[v]);
  [[5, 5], [10, 2], [13, 8]].slice(0, 2 + (v % 2)).forEach(([x, y]) => {
    for (let k = y; k < 14; k++) p.set(Math.round(x + ((8 - x) * (k - y)) / 14), k, k % 5 === 4 ? '#8fd07e' : '#5fa565');
    p.stamp(x - 2, y - 2, ['.hh.', 'hyyb', 'byyb', '.bb.'], { h: r.h, b: r.b, y: '#ffc94d' });
  });
  return p.area(5, 11, 2, 2, '#74b86e').area(9, 12, 3, 1, '#74b86e').shadow(8, 14, 5, 1.3, 34);
}

/** Rải cỏ cao và hoa đung đưa trên các ô cỏ. */
export function growMeadow(scene, world, breeze) {
  const s = world.tile_size;
  world.rows.forEach((row, ty) => {
    for (let tx = 0; tx < row.length; tx++) {
      const meadow = row[tx] === '*';
      if (!meadow && row[tx] !== '.') continue;
      for (let i = 0; i < (meadow ? 3 : 1); i++) {
        const r = (n) => hash(tx * 3 + i, ty, 75 + n);
        if (r(0) > (meadow ? 0.9 : 0.34)) continue;
        const bloom = r(1) > (meadow ? 0.45 : 0.82);
        const v = Math.floor(r(2) * (bloom ? BLOOMS.length : 4));
        const key = bloom ? pixTexture(scene, `bloom_${v}`, () => flower(v)) : pixTexture(scene, `tall_grass_${v}`, () => tallGrass(v));
        const x = tx * s + 7 + Math.floor(r(3) * (s - 14));
        const y = ty * s + 14 + Math.floor(r(4) * (s - 15));
        breeze.sway(scene.add.image(x, y, key).setOrigin(0.5, 1).setDepth(y - 2), key, { root: 2 });
      }
    }
  });
}
