// Cá nhìn từ trên xuống, vẽ bằng điểm ảnh: đầu bên trái, đuôi bên phải (ảnh được uốn theo thân lúc bơi).
import { Pix, hash, mix, noise, pixTexture, ramp } from './pixelKit.js';

const RAINBOW = ['#ff8f9f', '#ffb870', '#ffe37a', '#9fe0a0', '#86cdf5', '#c3a4f5'];
const BODY_END = { fork: 0.78, round: 0.78, veil: 0.56, taper: 1, stub: 0.84, whip: 0.6 };

/** Hàm t (0 mũi .. 1 chót đuôi) → {w: nửa bề rộng, gap: khe hở giữa đuôi, tail: là vây đuôi}. */
function profile(style, hw) {
  const end = BODY_END[style.tail] ?? 1;
  const eel = style.tail === 'taper';
  return (t) => {
    if (style.tail === 'whip') {
      // Cá đuối: thân hình thoi, đuôi roi
      if (t > end) return { w: 0.6, tail: true };
      const u = t / end;
      return { w: Math.max(0.6, hw * (u < 0.45 ? (u / 0.45) ** 0.8 : 1 - ((u - 0.45) / 0.55) ** 1.3)) };
    }
    if (t <= end) {
      const u = t / end;
      const head = eel ? 0.12 : 0.34;
      const w = u < head ? Math.sqrt(Math.max(0, 1 - ((head - u) / head) ** 2)) : 1 - ((u - head) / (1 - head)) ** 1.5 * (eel ? 0.75 : 0.8);
      return { w: Math.max(0.6, hw * w) };
    }
    const u = (t - end) / (1 - end);
    if (style.tail === 'fork') return { w: hw * (0.2 + 0.85 * u), gap: u > 0.35 ? hw * (u - 0.35) * 1.15 : 0, tail: true };
    if (style.tail === 'veil') return { w: hw * (0.22 + 1.15 * Math.sin(Math.min(1, u * 1.15) * 1.7)), gap: u > 0.62 ? hw * (u - 0.62) * 1.6 : 0, tail: true };
    if (style.tail === 'stub') return { w: hw * 0.34, tail: true };
    return { w: hw * (0.2 + 0.72 * Math.sin(u * 2.4)), tail: true };
  };
}

/** Hoa văn: hàm (x, v, t, y) → màu | null; v: -1..1 ngang thân. */
function pattern(kind, mark, len) {
  switch (kind) {
    case 'bands':
      return (x, v, t) => (t > 0.2 && Math.floor(x / Math.max(2, len * 0.09)) % 2 === 0 ? mark : null);
    case 'dots':
      return (x, v, t, y) => (t > 0.18 && hash(x >> 1, (y + 40) >> 1, 31) > 0.8 ? mark : null);
    case 'patches':
      return (x, v, t, y) => (noise(x + 7, y + 40, len * 0.17, 33) > 0.56 ? mark : null);
    case 'scales':
      return (x, v, t, y) => (t > 0.22 && (x + (y & 1) * 2) % 4 === 0 ? mark : null);
    case 'line':
      return (x, v) => (Math.abs(v) < 0.3 ? mark : null);
    case 'rainbow':
      return (x, v, t) => RAINBOW[Math.floor(t * 9) % RAINBOW.length];
    default:
      return () => null;
  }
}

/**
 * Ảnh cá nhìn từ trên, dài đúng `len` điểm ảnh, kèm ảnh bóng trắng cùng dáng.
 * @param {{id: string, color: string}} fish loài trong fish.json
 * @param {object} sp pond.json → species
 * @param {object} style pond.json → styles
 */
export function fishTextures(scene, fish, sp, style, len) {
  const hw = Math.max(2.2, (len * style.width) / 2);
  const H = Math.ceil(hw * 1.5) * 2 + 5;
  const cy = (H - 1) / 2;
  const key = `pond_${fish.id}_${len}`;
  const shape = profile(style, hw);
  const base = sp.base ?? fish.color;
  const r = ramp(base);
  const marks = pattern(sp.pattern, sp.mark ?? mix(base, '#c2477c', 0.4), len);
  const fin = mix(base, '#b04a86', 0.28);
  const finDark = mix(fin, '#5a2f6b', 0.35);
  const sideFins = !['whip', 'taper'].includes(style.tail) && !style.fin_beat;

  const build = (flat) => {
    const p = new Pix(len, H);
    // Vây ngực xòe hai bên
    if (sideFins) {
      const x0 = Math.round(len * 0.3);
      const reach = Math.max(2, Math.round((sp.fins ?? 1) * hw * 0.75));
      for (let i = 0; i < reach; i++) {
        const y = Math.round(hw * 0.75) + i;
        const w = Math.round((reach - i) * 0.9) + 1;
        for (const side of [-1, 1]) p.area(x0 + i, Math.round(cy + side * y), w, 1, flat ? '#ffffff' : i % 2 ? fin : finDark);
      }
    }
    for (let x = 0; x < len; x++) {
      const t = (x + 0.5) / len;
      const s = shape(t);
      for (let y = 0; y < H; y++) {
        const d = y - cy;
        const v = Math.abs(d) / s.w;
        if (v > 1 || Math.abs(d) < (s.gap ?? 0)) continue;
        const row = Math.round(Math.abs(d));
        if (flat) p.set(x, y, '#ffffff');
        else if (s.tail) {
          const color = sp.pattern === 'rainbow' ? RAINBOW[(x + row) % RAINBOW.length] : row % 2 ? finDark : fin;
          p.set(x, y, color, style.tail === 'veil' ? Math.round(235 - 90 * t) : 255);
        } else {
          // Sống lưng sẫm, hai bên sườn sáng
          p.set(x, y, marks(x, v, t, Math.round(d)) ?? (v > 0.72 || v < 0.22 ? r.d : v < 0.5 ? r.b : r.l));
        }
      }
    }
    if (flat) return p;
    const ray = style.tail === 'whip';
    if (!ray) p.area(Math.round(len * 0.36), Math.round(cy), Math.max(3, Math.round(len * 0.22)), 1, r.o); // vây lưng
    const ex = Math.max(1, Math.round(len * (ray ? 0.16 : 0.13)));
    const ey = Math.max(1, Math.round(shape((ex + 0.5) / len).w * (ray ? 0.3 : 0.7)));
    for (const side of [-1, 1]) {
      const y = Math.round(cy + side * ey);
      p.set(ex, y, '#2c2038').set(ex + 1, y, len > 24 ? '#ffffff' : '#2c2038');
    }
    return p.outline(mix(base, '#4a2a5c', 0.6));
  };

  pixTexture(scene, key, () => build(false));
  pixTexture(scene, `${key}_s`, () => build(true));
  return { key, shadow: `${key}_s`, halfWidth: hw };
}

/** Vây ngực rời cho cá nóc, cá ngựa (vẫy nhanh). */
export function finTexture(scene, color) {
  const c = mix(color, '#d08a3a', 0.4);
  return pixTexture(scene, `pond_fin_${color}`, () => new Pix(8, 7).stamp(1, 1, ['..f...', '.ffff.', 'ffffff', '.ffff.', '..f...'], { f: c }).outline(mix(c, '#4a2a5c', 0.5)));
}

/** Viên thức ăn cho cá. */
export function pelletTexture(scene) {
  return pixTexture(scene, 'pond_pellet', () => new Pix(3, 3).area(0, 0, 3, 3, '#b9793f').set(0, 0, '#e0aa68').set(1, 0, '#e0aa68').set(2, 2, '#7d4c28'));
}
