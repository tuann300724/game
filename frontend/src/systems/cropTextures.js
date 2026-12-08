// Texture ruộng: đất đã cuốc / đất ướt và từng giai đoạn của từng loại cây (vẽ bằng canvas).
import { shade } from './chibi.js';
import { drawProduce } from './icons.js';
import { pixelize, upscale } from './pixelKit.js';

export const CROP_W = 32;
export const CROP_H = 44;

/** Vẽ pixel cỡ gốc rồi phóng đôi (nơi dùng hiển thị ở tỉ lệ 0.5). */
function canvasTexture(scene, key, w, h, draw) {
  if (!scene.textures.exists(key)) scene.textures.addCanvas(key, upscale(pixelize(w, h, draw, { outline: w > 8 }))).setFilter(Phaser.Textures.FilterMode.NEAREST);
  return key;
}

export function soilTexture(scene, wet) {
  return canvasTexture(scene, wet ? 'soil_wet' : 'soil_tilled', 32, 32, (ctx) => {
    const base = wet ? '#8a6448' : '#b98a62';
    ctx.fillStyle = base;
    ctx.beginPath();
    ctx.roundRect(1.5, 1.5, 29, 29, 6);
    ctx.fill();
    ctx.strokeStyle = shade(base, -0.25);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.strokeStyle = shade(base, -0.18);
    ctx.lineWidth = 2;
    for (const y of [9, 16, 23]) {
      ctx.beginPath();
      ctx.moveTo(6, y);
      ctx.quadraticCurveTo(16, y + 2, 26, y);
      ctx.stroke();
    }
    if (wet) {
      ctx.fillStyle = 'rgba(160, 216, 255, 0.45)';
      ctx.beginPath();
      ctx.ellipse(11, 11, 5, 2, -0.4, 0, Math.PI * 2);
      ctx.ellipse(22, 22, 4, 1.6, -0.4, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

function leaf(ctx, x, y, len, angle, color, widthRatio = 0.32) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.strokeStyle = shade(color, -0.3);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(0, -len / 2, len * widthRatio, len / 2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function stem(ctx, x, bottom, height, color) {
  ctx.strokeStyle = shade(color, -0.2);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, bottom);
  ctx.lineTo(x, bottom - height);
  ctx.stroke();
}

/** Vẽ cây ở giai đoạn `stage` (0..n-1). Gốc cây ở (16, 38). */
function drawCropStage(ctx, crop, stage, n) {
  const cx = 16;
  const ground = 38;
  const last = n - 1;
  const t = stage / last; // 0..1
  const leafColor = crop.leaf;

  if (stage === 0) {
    // Hạt giống: ụ đất nhỏ có mấy hạt
    ctx.fillStyle = '#a77b55';
    ctx.beginPath();
    ctx.ellipse(cx, ground - 1, 7, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f3e1b6';
    for (const dx of [-3, 1, 4]) {
      ctx.beginPath();
      ctx.ellipse(cx + dx, ground - 2.5, 1.4, 1, 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  if (stage < last) {
    // Đang lớn: thân + lá to dần; giai đoạn gần chín có nụ/hoa
    const h = 6 + t * 16;
    if (crop.shape === 'grain') {
      for (const dx of [-5, -2, 1, 4, 7]) leaf(ctx, cx + dx - 1, ground, h + 2 - Math.abs(dx), dx * 0.06, leafColor, 0.1);
    } else if (crop.shape === 'pumpkin') {
      leaf(ctx, cx - 4, ground, 8 + t * 6, -1.1, leafColor);
      leaf(ctx, cx + 4, ground, 8 + t * 6, 1.1, leafColor);
      if (stage >= 2) {
        ctx.strokeStyle = shade(leafColor, -0.2);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx - 12, ground - 2);
        ctx.quadraticCurveTo(cx, ground - 10, cx + 12, ground - 3);
        ctx.stroke();
        leaf(ctx, cx - 9, ground - 3, 9, -0.6, leafColor);
        leaf(ctx, cx + 9, ground - 3, 9, 0.6, leafColor);
      }
      if (stage >= 3) {
        ctx.fillStyle = '#ffd23f';
        ctx.beginPath();
        ctx.arc(cx, ground - 10, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      stem(ctx, cx, ground, h, leafColor);
      leaf(ctx, cx, ground - h * 0.35, 7 + t * 5, -0.9, leafColor);
      leaf(ctx, cx, ground - h * 0.35, 7 + t * 5, 0.9, leafColor);
      if (stage >= 2) {
        leaf(ctx, cx, ground - h * 0.75, 6 + t * 4, -0.7, leafColor);
        leaf(ctx, cx, ground - h * 0.75, 6 + t * 4, 0.7, leafColor);
      }
      if (stage === last - 1 && (crop.shape === 'flower' || crop.shape === 'bush')) {
        // Nụ hoa / hoa nhỏ
        ctx.fillStyle = crop.shape === 'flower' ? crop.produce : '#ffffff';
        ctx.strokeStyle = shade(crop.shape === 'flower' ? crop.produce : '#ffe08a', -0.3);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(cx, ground - h - 2, 3, 4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    return;
  }

  // Giai đoạn chín
  switch (crop.shape) {
    case 'root':
      for (const a of [-0.55, -0.2, 0.2, 0.55]) leaf(ctx, cx, ground - 4, 16, a, leafColor, 0.16);
      ctx.fillStyle = crop.produce;
      ctx.strokeStyle = shade(crop.produce, -0.3);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(cx, ground - 2, 6, 4, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    case 'grain':
      for (const dx of [-7, -2, 3, 8]) {
        ctx.strokeStyle = shade(crop.produce, -0.25);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cx + dx, ground);
        ctx.quadraticCurveTo(cx + dx, ground - 18, cx + dx + 4, ground - 26);
        ctx.stroke();
        ctx.fillStyle = crop.produce;
        for (let i = 0; i < 4; i++) {
          ctx.beginPath();
          ctx.ellipse(cx + dx + 2 + i * 0.6, ground - 18 - i * 2.5, 1.8, 2.6, 0.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    case 'flower':
      stem(ctx, cx, ground, 22, leafColor);
      leaf(ctx, cx, ground - 8, 10, -0.9, leafColor);
      leaf(ctx, cx, ground - 8, 10, 0.9, leafColor);
      drawProduce(ctx, cx, ground - 26, 7, crop);
      break;
    case 'pumpkin':
      leaf(ctx, cx - 10, ground - 4, 10, -0.8, leafColor);
      leaf(ctx, cx + 11, ground - 4, 10, 0.8, leafColor);
      drawProduce(ctx, cx, ground - 9, 10, crop);
      break;
    default: {
      // bụi có quả
      ctx.fillStyle = leafColor;
      ctx.strokeStyle = shade(leafColor, -0.3);
      ctx.lineWidth = 1.2;
      for (const [x, y, r] of [[cx - 6, ground - 10, 7], [cx + 6, ground - 10, 7], [cx, ground - 17, 8]]) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      for (const [x, y] of [[cx - 6, ground - 9], [cx + 5, ground - 13], [cx - 1, ground - 19], [cx + 7, ground - 6]]) {
        ctx.fillStyle = crop.produce;
        ctx.beginPath();
        ctx.arc(x, y, 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.beginPath();
        ctx.arc(x - 0.8, y - 0.9, 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

/** Key texture cho cây ở giai đoạn; tạo nếu chưa có. */
export function cropTexture(scene, crop, stage) {
  return canvasTexture(scene, `crop_${crop.id}_${stage}`, CROP_W, CROP_H, (ctx) =>
    drawCropStage(ctx, crop, stage, crop.stages.length),
  );
}

export function witheredTexture(scene) {
  return canvasTexture(scene, 'crop_withered', CROP_W, CROP_H, (ctx) => {
    const c = '#b08a5a';
    ctx.strokeStyle = shade(c, -0.3);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(16, 38);
    ctx.quadraticCurveTo(16, 26, 22, 24);
    ctx.stroke();
    leaf(ctx, 16, 33, 9, -1.9, c);
    leaf(ctx, 17, 30, 8, 2.1, '#9c7a52');
  });
}

/** Ảnh cầm tay: cuốc, bình tưới, cần câu. */
export function toolTextures(scene) {
  canvasTexture(scene, 'tool_hoe', 24, 24, (ctx) => {
    ctx.strokeStyle = '#a87c55';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(4, 21);
    ctx.lineTo(17, 6);
    ctx.stroke();
    ctx.fillStyle = '#c9c4d6';
    ctx.strokeStyle = '#8f88a3';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(14, 3);
    ctx.lineTo(22, 6);
    ctx.lineTo(20, 11);
    ctx.lineTo(15, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });
  canvasTexture(scene, 'tool_can', 24, 24, (ctx) => {
    ctx.fillStyle = '#9fd3f5';
    ctx.strokeStyle = '#5e9fc8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(4, 9, 12, 11, 3);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(16, 12);
    ctx.lineTo(22, 7);
    ctx.lineTo(23, 9);
    ctx.lineTo(16, 16);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(10, 9, 4, Math.PI, 0);
    ctx.stroke();
  });
  canvasTexture(scene, 'tool_rod', 28, 28, (ctx) => {
    ctx.strokeStyle = '#b07d4f';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(3, 25);
    ctx.lineTo(25, 3);
    ctx.stroke();
    ctx.fillStyle = '#ff9eb5';
    ctx.beginPath();
    ctx.arc(8, 20, 3, 0, Math.PI * 2);
    ctx.fill();
  });
  canvasTexture(scene, 'bobber', 12, 14, (ctx) => {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#c0707f';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(6, 8, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ff6b8a';
    ctx.beginPath();
    ctx.arc(6, 8, 4.5, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#5b4a68';
    ctx.fillRect(5.3, 0, 1.4, 4);
  });
  canvasTexture(scene, 'raindrop', 2, 10, (ctx) => {
    ctx.fillStyle = 'rgba(210, 235, 255, 0.85)';
    ctx.fillRect(0, 0, 2, 10);
  });
  canvasTexture(scene, 'spark', 8, 8, (ctx) => {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(4, 4, 3, 0, Math.PI * 2);
    ctx.fill();
  });
}
