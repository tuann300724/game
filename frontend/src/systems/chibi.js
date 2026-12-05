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

/** Tóc phía sau thân (vẽ trước tay/áo): tóc dài, đuôi ngựa nhìn từ trước/nghiêng. */
function drawHairBack(ctx, dir, style, cx, hy, hairRx, hair, hairLine) {
  if (dir === 'up') return;
  ctx.fillStyle = hair;
  ctx.strokeStyle = hairLine;
  if (style === 'long') {
    if (dir === 'down') roundRect(ctx, cx - hairRx, hy - 2, hairRx * 2, 20, 6);
    else roundRect(ctx, cx - 1, hy - 4, hairRx + 2, 21, 6);
    ctx.fill();
    ctx.stroke();
  } else if (style === 'ponytail') {
    if (dir === 'down') ellipse(ctx, cx + hairRx + 0.5, hy + 4, 3, 6.5, hair, hairLine);
    else ellipse(ctx, cx + hairRx + 2.5, hy + 4, 3.5, 7.5, hair, hairLine);
  }
}

/** Phần tóc nhô lên trên đầu (vẽ trước mũ tóc để mũ tóc che chân): búi, tóc dựng. */
function drawHairTop(ctx, dir, style, cx, hy, hair, hairLine) {
  if (style === 'buns') {
    const xs = dir === 'left' ? [6] : [-9, 9];
    for (const x of xs) {
      ellipse(ctx, cx + x, hy - 10, 4.6, 4.6, hair, hairLine);
      ellipse(ctx, cx + x - 1.2, hy - 11.5, 1.6, 1.1, shade(hair, 0.35));
    }
  } else if (style === 'spiky') {
    ctx.fillStyle = hair;
    ctx.strokeStyle = hairLine;
    const shift = dir === 'left' ? 1.5 : 0;
    for (const x of [-9, -4.5, 0, 4.5, 9]) {
      ctx.beginPath();
      ctx.moveTo(cx + x + shift - 3.2, hy - 8);
      ctx.lineTo(cx + x + shift + 0.6, hy - 16 + Math.abs(x) * 0.3);
      ctx.lineTo(cx + x + shift + 3.2, hy - 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
}

/**
 * Mũ tóc phủ đầu. kind quyết định mái và tóc mai: 'male' (ngắn), 'female' (mái bằng, tóc mai dài),
 * 'neutral' (vừa), 'bob' (tóc mai chấm cằm).
 */
function drawHairCap(ctx, dir, kind, cx, hy, hairRx, body, hair, hairLine) {
  ctx.fillStyle = hair;
  ctx.strokeStyle = hairLine;
  if (dir === 'up') {
    // Nhìn từ sau: tóc phủ gần hết đầu
    ctx.beginPath();
    ctx.ellipse(cx, hy - 1, hairRx - 0.5, body.headRy + 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (kind === 'female') ellipse(ctx, cx, hy + 11, 5.5, 3.5, hair, hairLine);
    if (kind === 'bob') ellipse(ctx, cx, hy + 9.5, hairRx - 2, 3.6, hair, hairLine);
    ellipse(ctx, cx - 4, hy - 6, 4, 2, shade(hair, 0.3));
  } else if (dir === 'down') {
    ctx.beginPath();
    ctx.ellipse(cx, hy - 2, hairRx, 11.5, 0, Math.PI, Math.PI * 2);
    ctx.lineTo(cx + hairRx, hy + 2);
    if (kind === 'male') {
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
    const locks = {
      female: [1.2, 6, 2.7, 6.2],
      neutral: [1.5, 4, 2.5, 5],
      bob: [1.8, 5.5, 3.4, 7.2],
      male: [1.6, 2.5, 2.1, 3.2],
    }[kind];
    const [inset, dy, rx, ry] = locks;
    ellipse(ctx, cx - hairRx + inset, hy + dy, rx, ry, hair);
    ellipse(ctx, cx + hairRx - inset, hy + dy, rx, ry, hair);
    ellipse(ctx, cx - 5, hy - 8, 3.5, 1.6, shade(hair, 0.35));
  } else {
    // Nhìn nghiêng trái: tóc phủ đỉnh và phía sau (bên phải khung)
    const back = kind === 'female' || kind === 'bob' ? 10 : 7;
    ctx.beginPath();
    ctx.ellipse(cx + 1, hy - 2, hairRx, 11.5, 0, Math.PI, Math.PI * 2);
    ctx.lineTo(cx + hairRx, hy + back);
    ctx.quadraticCurveTo(cx + 8, hy + back - 1, cx + 6, hy);
    ctx.quadraticCurveTo(cx - 2, hy - 4, cx - body.headRx, hy + 1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ellipse(ctx, cx - 3, hy - 8, 3.5, 1.6, shade(hair, 0.35));
  }
}

/** Kiểu tóc → dạng mũ tóc. 'classic' giữ kiểu cũ theo giới tính. */
const HAIR_CAP = { short: 'male', spiky: 'male', bob: 'bob', long: 'female', ponytail: 'neutral', buns: 'neutral' };

/**
 * Vẽ một khung chibi. Hướng 'right' được vẽ bằng cách lật hướng 'left'.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} ox góc trái khung
 * @param {number} oy góc trên khung
 * @param {'down'|'left'|'right'|'up'} dir
 * @param {0|1|2} frame 0 = đứng, 1/2 = hai nhịp bước
 * @param {{hair: string, shirt: string, gender?: string, bodyType?: string, hairStyle?: string, outfit?: string}} colors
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
  const hairStyle = colors.hairStyle || 'classic';
  const outfit = colors.outfit || 'tee';
  const body = BODY_PRESETS[colors.bodyType] || BODY_PRESETS.normal;
  const cx = CHIBI_W / 2;
  const bob = frame === 0 ? 0 : -1;
  const hairLine = shade(colors.hair, -0.3);
  const shirtLine = shade(colors.shirt, -0.25);
  const pants = outfit === 'overalls' ? shade(colors.shirt, -0.12) : PANTS;
  const hy = 18 + bob;
  const hairRx = body.headRx + 1;

  // Bóng dưới chân
  ellipse(ctx, cx, 49, body.shadowRx, 3, 'rgba(60, 40, 80, 0.18)');

  // Chân
  const legY = 39 + bob;
  if (dir === 'left') {
    const swing = frame === 1 ? 3 : frame === 2 ? -3 : 0;
    const lw = body.legW + 0.8;
    for (const dx of [swing, -swing]) {
      ctx.fillStyle = pants;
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
      ctx.fillStyle = pants;
      roundRect(ctx, x, legY + lift[i], body.legW, 7, 2);
      ctx.fill();
      ctx.fillStyle = SHOES;
      roundRect(ctx, x - 0.5, legY + 6 + lift[i], body.legW + 1, 3, 1.5);
      ctx.fill();
    });
  }

  // Tóc dài / đuôi ngựa nằm sau lưng
  drawHairBack(ctx, dir, hairStyle, cx, hy, hairRx, colors.hair, hairLine);

  // Tay (đung đưa theo nhịp bước) — vẽ trước thân để thân che vai. Hoodie có tay áo dài.
  const armSwing = frame === 1 ? 1.5 : frame === 2 ? -1.5 : 0;
  const arm = (x, y) => {
    if (outfit === 'hoodie') {
      ellipse(ctx, x, y, body.armRx + 0.3, 4.6, colors.shirt, shirtLine);
      ellipse(ctx, x, y + 3.6, 1.7, 1.5, SKIN, SKIN_LINE);
    } else {
      ellipse(ctx, x, y, body.armRx, 4.5, SKIN, SKIN_LINE);
    }
  };
  if (dir === 'left') {
    arm(cx + armSwing * 1.5, 35 + bob);
  } else {
    arm(cx - body.armOffset, 35 + bob + armSwing);
    arm(cx + body.armOffset, 35 + bob - armSwing);
  }

  // Thân áo theo trang phục và thể trạng
  const torsoLeft = cx - body.torsoW / 2;
  const torsoTop = 29 + bob;
  const flareShape = (flare, extra) => {
    ctx.beginPath();
    ctx.moveTo(torsoLeft + 3, torsoTop);
    ctx.lineTo(torsoLeft + body.torsoW - 3, torsoTop);
    ctx.quadraticCurveTo(torsoLeft + body.torsoW, torsoTop, torsoLeft + body.torsoW + flare, torsoTop + body.torsoH + extra);
    ctx.lineTo(torsoLeft - flare, torsoTop + body.torsoH + extra);
    ctx.quadraticCurveTo(torsoLeft, torsoTop, torsoLeft + 3, torsoTop);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };
  ctx.fillStyle = colors.shirt;
  ctx.strokeStyle = shirtLine;
  if (outfit === 'dress') {
    flareShape(dir === 'left' ? 3 : 4.5, 4.5);
    // Nơ thắt eo
    ctx.fillStyle = shade(colors.shirt, 0.45);
    ctx.fillRect(torsoLeft + 0.5, torsoTop + 5, body.torsoW - 1, 1.8);
    if (dir === 'down') ellipse(ctx, cx, torsoTop + 5.9, 2.2, 1.6, shade(colors.shirt, -0.15));
  } else if (outfit === 'overalls') {
    // Áo thun trắng bên trong + yếm
    ctx.fillStyle = '#fffaf2';
    ctx.strokeStyle = '#e3d8c8';
    roundRect(ctx, torsoLeft, torsoTop, body.torsoW, body.torsoH, body.torsoR);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = colors.shirt;
    ctx.strokeStyle = shirtLine;
    roundRect(ctx, torsoLeft, torsoTop + body.torsoH - 4.5, body.torsoW, 4.5, 2);
    ctx.fill();
    ctx.stroke();
    ctx.lineWidth = 1.6;
    if (dir === 'up') {
      ctx.beginPath();
      ctx.moveTo(torsoLeft + 3, torsoTop + 0.5);
      ctx.lineTo(torsoLeft + body.torsoW - 3, torsoTop + body.torsoH - 4);
      ctx.moveTo(torsoLeft + body.torsoW - 3, torsoTop + 0.5);
      ctx.lineTo(torsoLeft + 3, torsoTop + body.torsoH - 4);
      ctx.strokeStyle = colors.shirt;
      ctx.stroke();
    } else {
      const bibX = dir === 'left' ? cx - 6 : cx - 5;
      const bibW = dir === 'left' ? 7 : 10;
      roundRect(ctx, bibX, torsoTop + 3.5, bibW, body.torsoH - 3.5, 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = colors.shirt;
      ctx.beginPath();
      ctx.moveTo(bibX + 1, torsoTop + 4);
      ctx.lineTo(dir === 'left' ? cx - 1 : torsoLeft + 3, torsoTop + 0.5);
      if (dir !== 'left') {
        ctx.moveTo(bibX + bibW - 1, torsoTop + 4);
        ctx.lineTo(torsoLeft + body.torsoW - 3, torsoTop + 0.5);
      }
      ctx.stroke();
      if (dir === 'down') {
        ellipse(ctx, bibX + 2, torsoTop + 5, 0.9, 0.9, shade(colors.shirt, 0.55));
        ellipse(ctx, bibX + bibW - 2, torsoTop + 5, 0.9, 0.9, shade(colors.shirt, 0.55));
      }
    }
    ctx.lineWidth = 1.5;
  } else if (outfit === 'hoodie') {
    roundRect(ctx, torsoLeft, torsoTop, body.torsoW, body.torsoH + 0.5, body.torsoR);
    ctx.fill();
    ctx.stroke();
    if (dir === 'down') {
      // Mũ trùm sau gáy, túi trước bụng, dây rút
      ellipse(ctx, cx, torsoTop + 0.8, body.torsoW / 2 - 1, 3, shade(colors.shirt, 0.2), shirtLine);
      ctx.fillStyle = shade(colors.shirt, -0.08);
      roundRect(ctx, cx - body.torsoW / 2 + 3, torsoTop + 7, body.torsoW - 6, 4.5, 2);
      ctx.fill();
      ctx.strokeStyle = shade(colors.shirt, 0.6);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - 2, torsoTop + 2.5);
      ctx.lineTo(cx - 2, torsoTop + 6);
      ctx.moveTo(cx + 2, torsoTop + 2.5);
      ctx.lineTo(cx + 2, torsoTop + 6);
      ctx.stroke();
      ctx.lineWidth = 1.5;
    } else if (dir === 'up') {
      ellipse(ctx, cx, torsoTop + 4, 6, 4.5, shade(colors.shirt, -0.08), shirtLine);
    } else {
      ellipse(ctx, cx + 4, torsoTop + 2.5, 4, 3.5, shade(colors.shirt, -0.08), shirtLine);
    }
  } else if (gender === 'female') {
    flareShape(dir === 'left' ? 1.5 : 2.2, 0);
  } else {
    roundRect(ctx, torsoLeft, torsoTop, body.torsoW, body.torsoH, body.torsoR);
    ctx.fill();
    ctx.stroke();
  }

  // Cổ áo nhỏ cho áo thun / váy (nam: chữ V, nữ/trung tính: cổ tròn/lá sen)
  if (dir === 'down' && (outfit === 'tee' || outfit === 'dress')) {
    ctx.fillStyle = shade(colors.shirt, 0.45);
    if (gender === 'female' || outfit === 'dress') {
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
  ellipse(ctx, cx, hy, body.headRx, body.headRy, SKIN, SKIN_LINE);

  // Tóc
  drawHairTop(ctx, dir, hairStyle, cx, hy, colors.hair, hairLine);
  const capKind = hairStyle === 'classic' ? gender : HAIR_CAP[hairStyle] || gender;
  drawHairCap(ctx, dir, capKind, cx, hy, hairRx, body, colors.hair, hairLine);
  if (dir === 'up') {
    if (hairStyle === 'long') {
      roundRect(ctx, cx - hairRx + 1.5, hy + 2, (hairRx - 1.5) * 2, 16, 6);
      ctx.fillStyle = colors.hair;
      ctx.strokeStyle = hairLine;
      ctx.fill();
      ctx.stroke();
    } else if (hairStyle === 'ponytail') {
      ellipse(ctx, cx, hy + 10, 3.6, 7, colors.hair, hairLine);
      ellipse(ctx, cx, hy + 3.5, 2.6, 1.6, '#ff8fab', '#e05780');
    }
  } else if (hairStyle === 'ponytail' && dir === 'left') {
    ellipse(ctx, cx + hairRx - 0.5, hy - 1, 1.8, 2.2, '#ff8fab', '#e05780');
  }
  // Kẹp tóc nhỏ xinh (kiểu mặc định của nữ)
  if (hairStyle === 'classic' && gender === 'female') {
    if (dir === 'down') ellipse(ctx, cx + 8.5, hy - 4.5, 2.3, 1.3, '#ff8fab', '#e05780');
    else if (dir === 'left') ellipse(ctx, cx + 6.5, hy - 4.5, 2.1, 1.2, '#ff8fab', '#e05780');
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

/**
 * Vẽ nhân vật đứng yên lên một <canvas> DOM (khung xem trước trong túi đồ / tủ đồ).
 * @param {HTMLCanvasElement} canvas
 * @param {{hair: string, shirt: string, gender?: string, bodyType?: string, hairStyle?: string, outfit?: string}} look
 * @param {'down'|'left'|'right'|'up'} dir
 */
export function drawChibiPreview(canvas, look, dir = 'down') {
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const scale = Math.min(canvas.width / CHIBI_W, canvas.height / CHIBI_H);
  ctx.translate((canvas.width - CHIBI_W * scale) / 2, (canvas.height - CHIBI_H * scale) / 2);
  ctx.scale(scale, scale);
  drawChibi(ctx, 0, 0, dir, 0, look);
}

/** Diện mạo từ dữ liệu nhân vật server trả về. */
export function lookOf(ch) {
  return {
    hair: ch.hair_color,
    shirt: ch.shirt_color,
    gender: ch.gender,
    bodyType: ch.body_type,
    hairStyle: ch.hair_style || 'classic',
    outfit: ch.outfit || 'tee',
  };
}

/** Khóa texture theo màu, giới tính, thể trạng, kiểu tóc và trang phục. */
export function chibiKey(hair, shirt, gender = 'neutral', bodyType = 'normal', hairStyle = 'classic', outfit = 'tee') {
  return `chibi_${hair.replace('#', '')}_${shirt.replace('#', '')}_${gender}_${bodyType}_${hairStyle}_${outfit}`;
}

/**
 * Tạo (nếu chưa có) spritesheet + animation cho một diện mạo nhân vật. Trả về key texture.
 * Animation: `${key}_walk_${dir}`; khung đứng yên: dirIndex * 3.
 * @param {Phaser.Scene} scene
 */
export function ensureChibiTexture(scene, hair, shirt, gender = 'neutral', bodyType = 'normal', hairStyle = 'classic', outfit = 'tee') {
  hairStyle = hairStyle || 'classic';
  outfit = outfit || 'tee';
  const key = chibiKey(hair, shirt, gender, bodyType, hairStyle, outfit);
  if (scene.textures.exists(key)) return key;

  const fw = CHIBI_W * CHIBI_RES;
  const fh = CHIBI_H * CHIBI_RES;
  const canvasTex = scene.textures.createCanvas(key, fw * FRAMES_PER_DIR, fh * DIRS.length);
  const ctx = canvasTex.getContext();
  ctx.scale(CHIBI_RES, CHIBI_RES);
  DIRS.forEach((dir, row) => {
    for (let f = 0; f < FRAMES_PER_DIR; f++) {
      drawChibi(ctx, f * CHIBI_W, row * CHIBI_H, dir, f, { hair, shirt, gender, bodyType, hairStyle, outfit });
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
