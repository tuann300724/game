// Vẽ nhân vật chibi bằng Canvas 2D thành spritesheet: 4 hướng × 3 khung (đứng, bước trái, bước phải).

export const CHIBI_W = 40;
export const CHIBI_H = 52;
export const DIRS = ['down', 'left', 'right', 'up'];
const FRAMES_PER_DIR = 3;
// Vẽ ở độ phân giải gấp 3 để phóng to (màn tạo nhân vật, camera zoom) vẫn nét.
// Sprite hiển thị phải nhân scale với CHIBI_SCALE.
export const CHIBI_RES = 3;
export const CHIBI_SCALE = 1 / CHIBI_RES;

const SKIN = '#ffe3cc';
const SKIN_LINE = '#e9b796';
const PANTS = '#8f7fb0';
const SHOES = '#5d4d73';
const EYE = '#3b2f40';
const BLUSH = 'rgba(255, 140, 160, 0.55)';

/** Làm sáng/tối màu hex theo tỉ lệ (-1..1). */
export function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  const t = amount < 0 ? 0 : 255;
  const p = Math.abs(amount);
  r = Math.round((t - r) * p + r);
  g = Math.round((t - g) * p + g);
  b = Math.round((t - b) * p + b);
  return `rgb(${r},${g},${b})`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function ellipse(ctx, x, y, rx, ry, fill, stroke) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

/**
 * Vẽ một khung chibi. Hướng 'right' được vẽ bằng cách lật hướng 'left'.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} ox góc trái khung
 * @param {number} oy góc trên khung
 * @param {'down'|'left'|'right'|'up'} dir
 * @param {0|1|2} frame 0 = đứng, 1/2 = hai nhịp bước
 * @param {{hair: string, shirt: string}} colors
 */
export function drawChibi(ctx, ox, oy, dir, frame, colors) {
  ctx.save();
  ctx.translate(ox, oy);
  if (dir === 'right') {
    ctx.translate(CHIBI_W, 0);
    ctx.scale(-1, 1);
    dir = 'left';
  }
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';

  const cx = CHIBI_W / 2;
  const bob = frame === 0 ? 0 : -1;
  const hairLine = shade(colors.hair, -0.3);
  const shirtLine = shade(colors.shirt, -0.25);

  // Bóng dưới chân
  ellipse(ctx, cx, 49, 10, 3, 'rgba(60, 40, 80, 0.18)');

  // Chân
  const legY = 39 + bob;
  if (dir === 'left') {
    const swing = frame === 1 ? 3 : frame === 2 ? -3 : 0;
    for (const dx of [swing, -swing]) {
      ctx.fillStyle = PANTS;
      roundRect(ctx, cx - 3 + dx, legY, 6, 7, 2);
      ctx.fill();
      ctx.fillStyle = SHOES;
      roundRect(ctx, cx - 4 + dx, legY + 6, 7, 3, 1.5);
      ctx.fill();
    }
  } else {
    const lift = [frame === 1 ? -2 : 0, frame === 2 ? -2 : 0];
    [cx - 6, cx + 1].forEach((x, i) => {
      ctx.fillStyle = PANTS;
      roundRect(ctx, x, legY + lift[i], 5, 7, 2);
      ctx.fill();
      ctx.fillStyle = SHOES;
      roundRect(ctx, x - 0.5, legY + 6 + lift[i], 6, 3, 1.5);
      ctx.fill();
    });
  }

  // Tay (đung đưa theo nhịp bước) — vẽ trước thân để thân che vai
  const armSwing = frame === 1 ? 1.5 : frame === 2 ? -1.5 : 0;
  if (dir === 'left') {
    ellipse(ctx, cx + armSwing * 1.5, 35 + bob, 3, 4.5, SKIN, SKIN_LINE);
  } else {
    ellipse(ctx, cx - 10, 35 + bob + armSwing, 3, 4.5, SKIN, SKIN_LINE);
    ellipse(ctx, cx + 10, 35 + bob - armSwing, 3, 4.5, SKIN, SKIN_LINE);
  }

  // Thân áo
  ctx.fillStyle = colors.shirt;
  ctx.strokeStyle = shirtLine;
  roundRect(ctx, cx - 8, 29 + bob, 16, 12, 5);
  ctx.fill();
  ctx.stroke();
  // Cổ áo nhỏ
  if (dir === 'down') {
    ctx.fillStyle = shade(colors.shirt, 0.45);
    ctx.beginPath();
    ctx.moveTo(cx - 4, 29.5 + bob);
    ctx.lineTo(cx, 33 + bob);
    ctx.lineTo(cx + 4, 29.5 + bob);
    ctx.closePath();
    ctx.fill();
  }

  // Đầu
  const hy = 18 + bob;
  ellipse(ctx, cx, hy, 13, 12.5, SKIN, SKIN_LINE);

  // Tóc
  ctx.fillStyle = colors.hair;
  ctx.strokeStyle = hairLine;
  if (dir === 'up') {
    // Nhìn từ sau: tóc phủ gần hết đầu
    ctx.beginPath();
    ctx.ellipse(cx, hy - 1, 13.5, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ellipse(ctx, cx - 4, hy - 6, 4, 2, shade(colors.hair, 0.3));
  } else if (dir === 'down') {
    ctx.beginPath();
    ctx.ellipse(cx, hy - 2, 14, 11.5, 0, Math.PI, Math.PI * 2);
    ctx.lineTo(cx + 14, hy + 2);
    // Mái tóc lượn sóng
    ctx.quadraticCurveTo(cx + 10, hy - 2, cx + 6, hy - 1);
    ctx.quadraticCurveTo(cx + 3, hy - 5, cx, hy - 2);
    ctx.quadraticCurveTo(cx - 3, hy - 5, cx - 6, hy - 1);
    ctx.quadraticCurveTo(cx - 10, hy - 2, cx - 14, hy + 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Tóc mai hai bên
    ellipse(ctx, cx - 12.5, hy + 4, 2.5, 5, colors.hair);
    ellipse(ctx, cx + 12.5, hy + 4, 2.5, 5, colors.hair);
    ellipse(ctx, cx - 5, hy - 8, 3.5, 1.6, shade(colors.hair, 0.35));
  } else {
    // Nhìn nghiêng trái: tóc phủ đỉnh và phía sau (bên phải khung)
    ctx.beginPath();
    ctx.ellipse(cx + 1, hy - 2, 14, 11.5, 0, Math.PI, Math.PI * 2);
    ctx.lineTo(cx + 14, hy + 7);
    ctx.quadraticCurveTo(cx + 8, hy + 6, cx + 6, hy);
    ctx.quadraticCurveTo(cx - 2, hy - 4, cx - 13, hy + 1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ellipse(ctx, cx - 3, hy - 8, 3.5, 1.6, shade(colors.hair, 0.35));
  }

  // Mắt + má hồng
  if (dir === 'down') {
    for (const ex of [cx - 5, cx + 5]) {
      ellipse(ctx, ex, hy + 4, 2, 2.8, EYE);
      ellipse(ctx, ex + 0.7, hy + 3, 0.8, 0.9, '#ffffff');
    }
    ellipse(ctx, cx - 8.5, hy + 8, 2.6, 1.5, BLUSH);
    ellipse(ctx, cx + 8.5, hy + 8, 2.6, 1.5, BLUSH);
    ctx.strokeStyle = '#c0707f';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, hy + 7.5, 1.8, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  } else if (dir === 'left') {
    ellipse(ctx, cx - 7, hy + 4, 1.9, 2.8, EYE);
    ellipse(ctx, cx - 6.4, hy + 3, 0.8, 0.9, '#ffffff');
    ellipse(ctx, cx - 8, hy + 8, 2.4, 1.4, BLUSH);
  }

  ctx.restore();
}

/** Khóa texture theo cặp màu. */
export function chibiKey(hair, shirt) {
  return `chibi_${hair.replace('#', '')}_${shirt.replace('#', '')}`;
}

/**
 * Tạo (nếu chưa có) spritesheet + animation cho một cặp màu. Trả về key texture.
 * Animation: `${key}_walk_${dir}`; khung đứng yên: dirIndex * 3.
 * @param {Phaser.Scene} scene
 */
export function ensureChibiTexture(scene, hair, shirt) {
  const key = chibiKey(hair, shirt);
  if (scene.textures.exists(key)) return key;

  const fw = CHIBI_W * CHIBI_RES;
  const fh = CHIBI_H * CHIBI_RES;
  const canvasTex = scene.textures.createCanvas(key, fw * FRAMES_PER_DIR, fh * DIRS.length);
  const ctx = canvasTex.getContext();
  ctx.scale(CHIBI_RES, CHIBI_RES);
  DIRS.forEach((dir, row) => {
    for (let f = 0; f < FRAMES_PER_DIR; f++) {
      drawChibi(ctx, f * CHIBI_W, row * CHIBI_H, dir, f, { hair, shirt });
      canvasTex.add(row * FRAMES_PER_DIR + f, 0, f * fw, row * fh, fw, fh);
    }
  });
  canvasTex.refresh();

  DIRS.forEach((dir, row) => {
    const base = row * FRAMES_PER_DIR;
    scene.anims.create({
      key: `${key}_walk_${dir}`,
      frames: [1, 0, 2, 0].map((f) => ({ key, frame: base + f })),
      frameRate: 8,
      repeat: -1,
    });
  });
  return key;
}

/** Chỉ số khung đứng yên theo hướng. */
export function idleFrame(dir) {
  return DIRS.indexOf(dir) * FRAMES_PER_DIR;
}
