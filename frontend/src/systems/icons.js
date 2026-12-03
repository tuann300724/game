// Icon vật phẩm tự vẽ bằng canvas (cá, nông sản, hạt giống) — dùng cho DOM (túi đồ, cửa hàng, sổ cá).
import { shade } from './chibi.js';

const cache = new Map();

function makeCanvas(size) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return c;
}

/** Vẽ con cá hướng sang phải vào ctx, tâm (cx, cy), dài len. */
export function drawFish(ctx, cx, cy, len, color, { silhouette = false } = {}) {
  const body = silhouette ? '#b9aec6' : color;
  const line = silhouette ? '#8f84a0' : shade(color, -0.35);
  ctx.save();
  ctx.lineWidth = Math.max(1.5, len / 22);
  ctx.strokeStyle = line;
  // Đuôi
  ctx.fillStyle = silhouette ? body : shade(color, -0.12);
  ctx.beginPath();
  ctx.moveTo(cx - len * 0.3, cy);
  ctx.lineTo(cx - len * 0.5, cy - len * 0.2);
  ctx.quadraticCurveTo(cx - len * 0.42, cy, cx - len * 0.5, cy + len * 0.2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Thân
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.ellipse(cx + len * 0.05, cy, len * 0.36, len * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (!silhouette) {
    ctx.fillStyle = shade(color, 0.45);
    ctx.beginPath();
    ctx.ellipse(cx, cy + len * 0.07, len * 0.22, len * 0.08, 0, 0, Math.PI * 2);
    ctx.fill();
    // Mắt
    ctx.fillStyle = '#3b2f40';
    ctx.beginPath();
    ctx.arc(cx + len * 0.24, cy - len * 0.04, len * 0.045, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(cx + len * 0.255, cy - len * 0.055, len * 0.018, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = '#fff';
    ctx.font = `bold ${len * 0.3}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', cx + len * 0.05, cy + 1);
  }
  ctx.restore();
}

/** Vẽ nông sản theo hình dạng cây (dùng cho icon và cây chín ngoài ruộng). */
export function drawProduce(ctx, cx, cy, r, crop) {
  const c = crop.produce;
  const line = shade(c, -0.35);
  ctx.save();
  ctx.lineWidth = Math.max(1.2, r / 8);
  ctx.strokeStyle = line;
  ctx.fillStyle = c;
  switch (crop.shape) {
    case 'root': {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.55, cy - r * 0.45);
      ctx.quadraticCurveTo(cx, cy - r * 0.75, cx + r * 0.55, cy - r * 0.45);
      ctx.lineTo(cx, cy + r);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = crop.leaf;
      for (const dx of [-0.25, 0, 0.25]) {
        ctx.beginPath();
        ctx.ellipse(cx + dx * r, cy - r * 0.85, r * 0.13, r * 0.35, dx * 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'grain': {
      ctx.strokeStyle = shade(crop.leaf, -0.2);
      ctx.beginPath();
      ctx.moveTo(cx, cy + r);
      ctx.lineTo(cx, cy - r * 0.2);
      ctx.stroke();
      ctx.fillStyle = c;
      for (let i = 0; i < 5; i++) {
        const y = cy - r * 0.9 + i * r * 0.3;
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(cx + s * r * 0.18, y, r * 0.14, r * 0.22, s * 0.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = line;
          ctx.stroke();
        }
      }
      break;
    }
    case 'flower': {
      ctx.fillStyle = c;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ctx.beginPath();
        ctx.ellipse(cx + Math.cos(a) * r * 0.5, cy + Math.sin(a) * r * 0.5, r * 0.38, r * 0.26, a, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = crop.id === 'sunflower' ? '#8a5a2b' : '#ffe08a';
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.36, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'pumpkin': {
      for (const dx of [-0.45, 0.45, 0]) {
        ctx.beginPath();
        ctx.ellipse(cx + dx * r, cy + r * 0.1, r * 0.55, r * 0.75, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = '#6b8e4e';
      ctx.fillRect(cx - r * 0.1, cy - r * 0.85, r * 0.2, r * 0.3);
      break;
    }
    case 'bush':
      if (crop.id === 'strawberry') {
        // Quả dâu: hình giọt ngược, chấm hạt vàng, cuống lá xanh
        ctx.beginPath();
        ctx.moveTo(cx, cy + r);
        ctx.bezierCurveTo(cx - r * 1.1, cy + r * 0.2, cx - r * 0.9, cy - r * 0.7, cx, cy - r * 0.5);
        ctx.bezierCurveTo(cx + r * 0.9, cy - r * 0.7, cx + r * 1.1, cy + r * 0.2, cx, cy + r);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffe08a';
        for (const [dx, dy] of [[-0.35, -0.1], [0.3, -0.15], [0, 0.2], [-0.2, 0.45], [0.22, 0.42], [0, -0.3]]) {
          ctx.beginPath();
          ctx.ellipse(cx + dx * r, cy + dy * r, r * 0.06, r * 0.1, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = crop.leaf;
        for (let i = 0; i < 5; i++) {
          const a = Math.PI + (i / 4) * Math.PI;
          ctx.beginPath();
          ctx.ellipse(cx + Math.cos(a) * r * 0.3, cy - r * 0.55 + Math.sin(a) * r * 0.12, r * 0.24, r * 0.09, a, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
    // falls through
    default: {
      // bush: quả tròn (cà chua)
      ctx.beginPath();
      ctx.arc(cx, cy + r * 0.1, r * 0.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = shade(c, 0.5);
      ctx.beginPath();
      ctx.ellipse(cx - r * 0.3, cy - r * 0.15, r * 0.2, r * 0.12, -0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = crop.leaf;
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i - 2) * 0.5;
        ctx.beginPath();
        ctx.ellipse(cx + Math.cos(a) * r * 0.3, cy - r * 0.65 + Math.sin(a) * r * 0.1, r * 0.25, r * 0.1, a, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

function drawSeedBag(ctx, size, crop) {
  const w = size * 0.7;
  const h = size * 0.78;
  const x = (size - w) / 2;
  const y = size * 0.14;
  ctx.fillStyle = '#f6e3c4';
  ctx.strokeStyle = '#c9a77c';
  ctx.lineWidth = size / 20;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, size * 0.1);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#c9a77c';
  ctx.fillRect(x + w * 0.15, y + h * 0.1, w * 0.7, size * 0.05);
  drawProduce(ctx, size / 2, y + h * 0.6, size * 0.2, crop);
}

/** dataURL icon cho một item_code. */
export function itemIcon(itemCode, gameData, size = 48) {
  const key = `${itemCode}@${size}`;
  if (cache.has(key)) return cache.get(key);
  const item = gameData.items[itemCode];
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  if (item?.category === 'fish') {
    drawFish(ctx, size / 2, size / 2, size * 0.9, item.color);
  } else if (item?.category === 'crop' || item?.category === 'seed') {
    const crop = gameData.crops.crops.find((x) => x.id === item.ref_id);
    if (item.category === 'crop') drawProduce(ctx, size / 2, size / 2, size * 0.32, crop);
    else drawSeedBag(ctx, size, crop);
  } else {
    ctx.fillStyle = '#ddd';
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 3, 0, Math.PI * 2);
    ctx.fill();
  }
  const url = c.toDataURL();
  cache.set(key, url);
  return url;
}

/** dataURL icon cá (kể cả bóng "???" cho cá chưa câu được). */
export function fishIcon(color, size = 56, silhouette = false) {
  const key = `fish:${color}:${size}:${silhouette}`;
  if (cache.has(key)) return cache.get(key);
  const c = makeCanvas(size);
  drawFish(c.getContext('2d'), size / 2, size / 2, size * 0.9, color, { silhouette });
  const url = c.toDataURL();
  cache.set(key, url);
  return url;
}
