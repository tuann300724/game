// Hình của khu vườn: đổi màu cây đột biến, dụng cụ (icon và vật đặt trên đất), luống chưa mở.
import { Pix, hash, mix, noise, pack, pixTexture, ramp, rgb } from './pixelKit.js';

const INK = '#5b3f58';
const WHITE = '#ffffff';
const GOLD = ['#8a5a1c', '#c98a1e', '#f2b92f', '#ffdb5c', '#fff3ad'];
const RAINBOW = ['#ff7f9a', '#ffb45f', '#ffe36b', '#8fdc8c', '#7fc4f5', '#b79cf2'];

/** Sơn lại hình theo màu đột biến nhưng giữ nguyên sáng tối và viền, rồi phủ sắc của đột biến thời tiết. */
export function mutatePix(p, color, tint) {
  if (!color && !tint) return p;
  const tone = tint && rgb(tint);
  for (let y = 0; y < p.h; y++) {
    for (let x = 0; x < p.w; x++) {
      const v = p.data[y * p.w + x];
      if (!v) continue;
      let [r, g, b] = [v & 255, (v >> 8) & 255, (v >> 16) & 255];
      const light = (r * 0.3 + g * 0.59 + b * 0.11) / 255;
      if (light < 0.36) continue; // viền
      if (color === 'gold') [r, g, b] = rgb(GOLD[Math.min(4, Math.floor((light - 0.3) * 6.4))]);
      else if (color === 'rainbow') [r, g, b] = rgb(mix(RAINBOW[Math.floor((x * 0.6 + y) / 3.4) % 6], light > 0.6 ? WHITE : '#6a3f86', Math.abs(light - 0.6) * 0.9));
      if (tone) [r, g, b] = [r, g, b].map((c, i) => Math.round(c + (tone[i] - c) * 0.3));
      p.data[y * p.w + x] = ((v & 0xff000000) | (b << 16) | (g << 8) | r) >>> 0;
    }
  }
  return p;
}

/* ---------- Dụng cụ 24×24 ---------- */
const GEAR = {
  fertilizer(p, r) {
    p.box(4, 6, 16, 17, r).area(6, 3, 12, 4, (x, y) => (y === 3 && x % 3 === 0 ? null : x < 10 ? r.l : r.b)).area(5, 7, 14, 2, '#ff8fab');
    p.ball(12, 15.5, 5, 5, ramp('#fff6e6'), false).area(11, 14, 2, 5, '#6fb863');
    return p.area(8, 12, 4, 3, '#8fd47a').area(13, 11, 4, 3, '#8fd47a');
  },
  sprinkler(p, r) {
    p.area(11, 12, 3, 10, (x) => ['#c4c8dc', '#9aa3b8', '#7f88a0'][x - 11]).box(6, 20, 13, 3, r).box(7, 9, 11, 5, r);
    for (const [x, y] of [[4, 8], [2, 12], [7, 4], [12, 2], [17, 4], [20, 8], [22, 12]]) p.area(x, y, 2, 2, '#7fd0f5');
    return p;
  },
  gold_spray(p, r) {
    p.box(6, 9, 12, 14, r).area(8, 11, 2, 8, r.h).area(9, 4, 6, 5, '#b9aec6').area(4, 4, 6, 3, '#8a7a96');
    for (const [x, y] of [[1, 2], [1, 6], [3, 8]]) p.set(x, y, '#ffe98a').set(x + 1, y, '#fff6c8');
    return p.stamp(10, 13, ['.w..', 'wwww', '.ww.', 'w..w'], { w: WHITE });
  },
  weather_vane(p, r) {
    p.area(11, 11, 2, 12, '#b98a62');
    const c = [r.b, '#7fc4f5', '#ffe36b', '#8fdc8c'];
    [[12, 2, 5, 8], [13, 10, 8, 5], [7, 12, 5, 7], [3, 5, 8, 5]].forEach(([x, y, w, hgt], i) => p.area(x, y, w, hgt, (px, py) => ((px + py) % 7 === 0 ? mix(c[i], WHITE, 0.4) : c[i])));
    return p.ball(12, 10.5, 2.4, 2.4, ramp('#ffd35c'), false);
  },
  big_sprinkler(p, r) {
    GEAR.sprinkler(p, r);
    ['#ff9fc0', '#ffd35c', '#8fdc8c', '#7fc4f5', '#b79cf2'].forEach((c, i) => p.area(3 + i * 4, 6 - [0, 3, 4, 3, 0][i], 3, 2, c));
    return p;
  },
};

export function gearPix(gear) {
  return (GEAR[gear.id] ?? GEAR.fertilizer)(new Pix(24, 24), ramp(gear.color)).outline(INK);
}

/** Vật đặt trên đất: cột nước hoặc chong chóng cao hơn icon một chút. */
export function deviceTexture(scene, gear) {
  return pixTexture(scene, `garden_dev_${gear.id}`, () => {
    const p = new Pix(28, 38);
    const r = ramp(gear.color);
    if (gear.kind === 'luck') {
      p.area(13, 14, 3, 21, (x) => ['#d8a870', '#b98a62', '#94683f'][x - 13]);
      const c = [r.b, '#7fc4f5', '#ffe36b', '#8fdc8c'];
      [[14, 2, 6, 10], [16, 12, 10, 6], [8, 14, 6, 9], [3, 6, 10, 6]].forEach(([x, y, w, hgt], i) => p.area(x, y, w, hgt, (px, py) => ((px + py) % 8 === 0 ? mix(c[i], WHITE, 0.45) : c[i])));
      p.ball(14.5, 12.5, 3, 3, ramp('#ffd35c'), false);
    } else {
      p.area(12, 16, 4, 18, (x) => ['#e2e6f2', '#c4c8dc', '#9aa3b8', '#7f88a0'][x - 12]);
      p.box(6, 31, 16, 5, r).box(8, 12, 12, 6, r).area(10, 10, 8, 2, r.h);
      if (gear.radius > 1) ['#ff9fc0', '#ffd35c', '#8fdc8c', '#7fc4f5'].forEach((c, i) => p.area(8 + i * 3, 14, 3, 2, c));
    }
    return p.outline(INK).shadow(14, 35, 10, 2.4);
  });
}

/** Luống chưa mua: cỏ dại và đá mọc đầy, kèm tấm biển. */
export function lockedBedTexture(scene, tiles) {
  return pixTexture(scene, `garden_locked_${tiles}`, () => {
    const p = new Pix(tiles * 32, 44);
    const g = [pack('#8cc977'), pack('#a2d882'), pack('#6cae6c')];
    for (let x = 0; x < p.w; x++) {
      for (let y = 12; y < 44; y++) {
        const edge = Math.min(x, p.w - 1 - x, y - 12, 43 - y);
        if (hash(x >> 2, y >> 2, 51) + Math.min(0, edge - 4) * 0.12 > 0.28) p.data[y * p.w + x] = g[noise(x, y, 9, 52) + (hash(x, y, 54) - 0.5) * 0.25 > 0.6 ? 1 : noise(x, y, 7, 55) < 0.34 ? 2 : 0];
      }
    }
    for (let i = 0; i < tiles * 3; i++) {
      const x = 6 + Math.floor(hash(i, 1, 53) * (p.w - 14));
      const y = 16 + Math.floor(hash(i, 2, 53) * 20);
      if (hash(i, 3, 53) < 0.25) p.ball(x, y + 2, 4, 3, ramp('#cfc3da'));
      else p.stamp(x, y - 4, ['l..d.', '.l.dl', 'dl.d.', '.ldd.', '.ddd.'], { l: '#b3e28d', d: '#5c9e5e' });
    }
    return p;
  });
}

export function bedSignTexture(scene) {
  return pixTexture(scene, 'garden_sign', () => {
    const wood = ramp('#d9a56c');
    const p = new Pix(40, 40);
    p.area(18, 22, 4, 16, (x) => [wood.l, wood.b, wood.b, wood.d][x - 18]).box(2, 4, 36, 20, wood);
    p.box(14, 12, 12, 9, ramp('#ffcf5a')).area(16, 8, 8, 5, (x, y) => (x > 17 && x < 22 && y > 9 ? null : '#b9aec6')).area(19, 15, 2, 3, INK);
    return p.outline(INK);
  });
}
