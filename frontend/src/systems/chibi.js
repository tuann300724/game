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

const BODY_PRESETS = {
  slim: { torsoW: 13, torsoH: 12, torsoR: 4.5, armRx: 2.4, armOffset: 8.5, legW: 4.2, legGap: 5, headRx: 12.2, headRy: 12.2, blushRx: 2.3, shadowRx: 8.5 },
  normal: { torsoW: 16, torsoH: 12, torsoR: 5, armRx: 3, armOffset: 10, legW: 5, legGap: 6, headRx: 13, headRy: 12.5, blushRx: 2.6, shadowRx: 10 },
  athletic: { torsoW: 19, torsoH: 13, torsoR: 5, armRx: 3.5, armOffset: 11.5, legW: 5.5, legGap: 6.8, headRx: 13.2, headRy: 12.4, blushRx: 2.5, shadowRx: 11 },
  chubby: { torsoW: 20, torsoH: 13, torsoR: 6.5, armRx: 3.7, armOffset: 12, legW: 5.6, legGap: 7, headRx: 13.8, headRy: 12.8, blushRx: 3.1, shadowRx: 11.5 },
};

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
 * @param {{hair: string, shirt: string, gender?: string, bodyType?: string}} colors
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

  const gender = colors.gender || 'neutral';
  const body = BODY_PRESETS[colors.bodyType] || BODY_PRESETS.normal;
  const cx = CHIBI_W / 2;
  const bob = frame === 0 ? 0 : -1;
  const hairLine = shade(colors.hair, -0.3);
  const shirtLine = shade(colors.shirt, -0.25);

  // Bóng dưới chân
  ellipse(ctx, cx, 49, body.shadowRx, 3, 'rgba(60, 40, 80, 0.18)');

  // Chân
  const legY = 39 + bob;
  if (dir === 'left') {
    const swing = frame === 1 ? 3 : frame === 2 ? -3 : 0;
    const lw = body.legW + 0.8;
    for (const dx of [swing, -swing]) {
      ctx.fillStyle = PANTS;
      roundRect(ctx, cx - lw / 2 + dx, legY, lw, 7, 2);
      ctx.fill();
      ctx.fillStyle = SHOES;
      roundRect(ctx, cx - lw / 2 - 0.8 + dx, legY + 6, lw + 1.2, 3, 1.5);
      ctx.fill();
    }
  } else {
    const lift = [frame === 1 ? -2 : 0, frame === 2 ? -2 : 0];
    const leftX = cx - body.legGap;
    const rightX = cx + body.legGap - body.legW;
    [leftX, rightX].forEach((x, i) => {
      ctx.fillStyle = PANTS;
      roundRect(ctx, x, legY + lift[i], body.legW, 7, 2);
      ctx.fill();
      ctx.fillStyle = SHOES;
      roundRect(ctx, x - 0.5, legY + 6 + lift[i], body.legW + 1, 3, 1.5);
      ctx.fill();
    });
  }

  // Tay (đung đưa theo nhịp bước) — vẽ trước thân để thân che vai
  const armSwing = frame === 1 ? 1.5 : frame === 2 ? -1.5 : 0;
  if (dir === 'left') {
    ellipse(ctx, cx + armSwing * 1.5, 35 + bob, body.armRx, 4.5, SKIN, SKIN_LINE);
  } else {
    ellipse(ctx, cx - body.armOffset, 35 + bob + armSwing, body.armRx, 4.5, SKIN, SKIN_LINE);
    ellipse(ctx, cx + body.armOffset, 35 + bob - armSwing, body.armRx, 4.5, SKIN, SKIN_LINE);
  }

  // Thân áo (thay đổi theo thể trạng; nữ có vạt áo xòe nhẹ)
  const torsoLeft = cx - body.torsoW / 2;
  const torsoTop = 29 + bob;
  ctx.fillStyle = colors.shirt;
  ctx.strokeStyle = shirtLine;
  if (gender === 'female') {
    const flare = dir === 'left' ? 1.5 : 2.2;
    ctx.beginPath();
    ctx.moveTo(torsoLeft + 3, torsoTop);
    ctx.lineTo(torsoLeft + body.torsoW - 3, torsoTop);
    ctx.quadraticCurveTo(torsoLeft + body.torsoW, torsoTop, torsoLeft + body.torsoW + flare, torsoTop + body.torsoH);
    ctx.lineTo(torsoLeft - flare, torsoTop + body.torsoH);
    ctx.quadraticCurveTo(torsoLeft, torsoTop, torsoLeft + 3, torsoTop);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    roundRect(ctx, torsoLeft, torsoTop, body.torsoW, body.torsoH, body.torsoR);
    ctx.fill();
    ctx.stroke();
  }

  // Cổ áo nhỏ (nam: chữ V, nữ/trung tính: cổ tròn/lá sen)
  if (dir === 'down') {
    ctx.fillStyle = shade(colors.shirt, 0.45);
    if (gender === 'female') {
      ellipse(ctx, cx - 2.3, torsoTop + 1.5, 2.5, 1.4, shade(colors.shirt, 0.5));
      ellipse(ctx, cx + 2.3, torsoTop + 1.5, 2.5, 1.4, shade(colors.shirt, 0.5));
    } else {
      ctx.beginPath();
      ctx.moveTo(cx - 4, torsoTop + 0.5);
      ctx.lineTo(cx, torsoTop + (gender === 'male' ? 4.2 : 3.2));
      ctx.lineTo(cx + 4, torsoTop + 0.5);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Đầu
  const hy = 18 + bob;
  ellipse(ctx, cx, hy, body.headRx, body.headRy, SKIN, SKIN_LINE);

  // Tóc
  ctx.fillStyle = colors.hair;
  ctx.strokeStyle = hairLine;
  const hairRx = body.headRx + 1;
  if (dir === 'up') {
    // Nhìn từ sau: tóc phủ gần hết đầu
    ctx.beginPath();
    ctx.ellipse(cx, hy - 1, hairRx - 0.5, body.headRy + 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (gender === 'female') {
      // Đuôi tóc nhỏ phía sau cho nữ
      ellipse(ctx, cx, hy + 11, 5.5, 3.5, colors.hair, hairLine);
    }
    ellipse(ctx, cx - 4, hy - 6, 4, 2, shade(colors.hair, 0.3));
  } else if (dir === 'down') {
    ctx.beginPath();
    ctx.ellipse(cx, hy - 2, hairRx, 11.5, 0, Math.PI, Math.PI * 2);
    ctx.lineTo(cx + hairRx, hy + 2);
    // Mái tóc theo giới tính
    if (gender === 'male') {
      ctx.quadraticCurveTo(cx + 9, hy - 3, cx + 5, hy - 1);
      ctx.quadraticCurveTo(cx + 1, hy - 6, cx - 3, hy - 2);
      ctx.quadraticCurveTo(cx - 8, hy - 5, cx - hairRx, hy + 1);
    } else {
      ctx.quadraticCurveTo(cx + 10, hy - 2, cx + 6, hy - 1);
      ctx.quadraticCurveTo(cx + 3, hy - 5, cx, hy - 2);
      ctx.quadraticCurveTo(cx - 3, hy - 5, cx - 6, hy - 1);
      ctx.quadraticCurveTo(cx - 10, hy - 2, cx - hairRx, hy + 2);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Tóc mai hai bên
    if (gender === 'female') {
      ellipse(ctx, cx - hairRx + 1.2, hy + 6, 2.7, 6.2, colors.hair);
      ellipse(ctx, cx + hairRx - 1.2, hy + 6, 2.7, 6.2, colors.hair);
      // Kẹp tóc nhỏ xinh
      ellipse(ctx, cx + 8.5, hy - 4.5, 2.3, 1.3, '#ff8fab', '#e05780');
    } else if (gender === 'neutral') {
      ellipse(ctx, cx - hairRx + 1.5, hy + 4, 2.5, 5, colors.hair);
      ellipse(ctx, cx + hairRx - 1.5, hy + 4, 2.5, 5, colors.hair);
    } else {
      ellipse(ctx, cx - hairRx + 1.6, hy + 2.5, 2.1, 3.2, colors.hair);
      ellipse(ctx, cx + hairRx - 1.6, hy + 2.5, 2.1, 3.2, colors.hair);
    }
    ellipse(ctx, cx - 5, hy - 8, 3.5, 1.6, shade(colors.hair, 0.35));
  } else {
    // Nhìn nghiêng trái: tóc phủ đỉnh và phía sau (bên phải khung)
    ctx.beginPath();
    ctx.ellipse(cx + 1, hy - 2, hairRx, 11.5, 0, Math.PI, Math.PI * 2);
    ctx.lineTo(cx + hairRx, hy + (gender === 'female' ? 10 : 7));
    ctx.quadraticCurveTo(cx + 8, hy + (gender === 'female' ? 9 : 6), cx + 6, hy);
    ctx.quadraticCurveTo(cx - 2, hy - 4, cx - body.headRx, hy + 1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (gender === 'female') {
      ellipse(ctx, cx + 6.5, hy - 4.5, 2.1, 1.2, '#ff8fab', '#e05780');
    }
    ellipse(ctx, cx - 3, hy - 8, 3.5, 1.6, shade(colors.hair, 0.35));
  }

  // Mắt + má hồng
  if (dir === 'down') {
    for (const ex of [cx - 5, cx + 5]) {
      ellipse(ctx, ex, hy + 4, 2, 2.8, EYE);
      ellipse(ctx, ex + 0.7, hy + 3, 0.8, 0.9, '#ffffff');
      if (gender === 'female') {
        ctx.strokeStyle = EYE;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        const lashDir = ex < cx ? -1 : 1;
        ctx.moveTo(ex + lashDir * 1.5, hy + 2.2);
        ctx.lineTo(ex + lashDir * 3.1, hy + 1.4);
        ctx.stroke();
      }
    }
    ellipse(ctx, cx - 8.5, hy + 8, body.blushRx, 1.5, BLUSH);
    ellipse(ctx, cx + 8.5, hy + 8, body.blushRx, 1.5, BLUSH);
    ctx.strokeStyle = '#c0707f';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, hy + 7.5, 1.8, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  } else if (dir === 'left') {
    ellipse(ctx, cx - 7, hy + 4, 1.9, 2.8, EYE);
    ellipse(ctx, cx - 6.4, hy + 3, 0.8, 0.9, '#ffffff');
    if (gender === 'female') {
      ctx.strokeStyle = EYE;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(cx - 8.3, hy + 2.2);
      ctx.lineTo(cx - 9.8, hy + 1.5);
      ctx.stroke();
    }
    ellipse(ctx, cx - 8, hy + 8, body.blushRx - 0.2, 1.4, BLUSH);
  }

  ctx.restore();
}

/** Khóa texture theo cặp màu, giới tính và thể trạng. */
export function chibiKey(hair, shirt, gender = 'neutral', bodyType = 'normal') {
  return `chibi_${hair.replace('#', '')}_${shirt.replace('#', '')}_${gender}_${bodyType}`;
}

/**
 * Tạo (nếu chưa có) spritesheet + animation cho một diện mạo nhân vật. Trả về key texture.
 * Animation: `${key}_walk_${dir}`; khung đứng yên: dirIndex * 3.
 * @param {Phaser.Scene} scene
 */
export function ensureChibiTexture(scene, hair, shirt, gender = 'neutral', bodyType = 'normal') {
  const key = chibiKey(hair, shirt, gender, bodyType);
  if (scene.textures.exists(key)) return key;

  const fw = CHIBI_W * CHIBI_RES;
  const fh = CHIBI_H * CHIBI_RES;
  const canvasTex = scene.textures.createCanvas(key, fw * FRAMES_PER_DIR, fh * DIRS.length);
  const ctx = canvasTex.getContext();
  ctx.scale(CHIBI_RES, CHIBI_RES);
  DIRS.forEach((dir, row) => {
    for (let f = 0; f < FRAMES_PER_DIR; f++) {
      drawChibi(ctx, f * CHIBI_W, row * CHIBI_H, dir, f, { hair, shirt, gender, bodyType });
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
