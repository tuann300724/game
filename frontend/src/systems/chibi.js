// Cầu nối giữa bộ vẽ pixel (pixelChibi.js) và Phaser/DOM: spritesheet 4 hướng × 3 khung, biểu cảm, khung xem trước.
import { EMOTES, FEET_Y, FISH_GRIPS, MOODS, PH, PW, normalizeLook, renderPixels } from './pixelChibi.js';

export { EMOTES, MOODS };
export const CHIBI_W = PW;
export const CHIBI_H = PH;
export const DIRS = ['down', 'left', 'right', 'up'];
const FRAMES_PER_DIR = 3;
/** 1 điểm ảnh của nhân vật = 1 đơn vị bản đồ; texture lọc NEAREST nên phóng to vẫn vuông nét. */
export const CHIBI_SCALE = 1;
/** Điểm neo dọc của sprite: đúng bàn chân. */
export const CHIBI_ORIGIN_Y = FEET_Y / PH;
/** Khung tư thế nghỉ trong spritesheet: ngồi theo 4 hướng, nằm giường (chỉ thấy đầu và vai). */
export const sitFrame = (dir) => `sit_${dir}`;
export const SLEEP_FRAME = 'sleep';
/** Hướng của người trên ghế/giường theo số lần xoay 90° của món đồ (lưng ghế, gối quay theo). */
export const REST_FACING = ['down', 'left', 'up', 'right'];
/** Khoảng cách từ chân lên tên / bong bóng chat (chừa chỗ cho tai mèo, nơ). */
export const TAG_Y = 51;
export const BUBBLE_Y = 68;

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

/**
 * Diện mạo từ dữ liệu nhân vật: nhận cả dạng REST (hair_color) lẫn realtime (hair).
 * @param {string|null} [mood] tình trạng sức khỏe server tính (cough, fever, cold, tired): đổi nét mặt tương ứng
 * @param {boolean} [heavy] túi đang nặng: dáng đi khom, bước chậm (người chơi khác: cờ `w` của gói realtime)
 */
export function lookOf(ch, mood, heavy = Boolean(ch.w)) {
  return {
    ...(ch.look || {}),
    heavy,
    ...(MOODS[mood] ? { face: MOODS[mood].face } : {}),
    held: ch.held ?? ch.h ?? '', // vật cầm tay: basket | bag_small | bag_large
    hair: ch.hair_color || ch.hair,
    shirt: ch.shirt_color || ch.shirt,
    gender: ch.gender || 'neutral',
    bodyType: ch.body_type || 'normal',
    hairStyle: ch.hair_style || 'classic',
    outfit: ch.outfit || 'tee',
  };
}

/**
 * Hai khung thở ra của mỗi khung hình: [tên, hàng điểm ảnh bị ép]. Phần trên hàng đó hạ xuống 1 điểm ảnh,
 * chân đứng yên — đầu hạ trước (cổ), rồi tới vai và ngực.
 */
const BREATHS = [['neck', 38], ['chest', 44]];
const BREATH_MS = 2800;
const SLEEP_BREATH_MS = 4200;

function exhale(pixels, cut) {
  const out = pixels.slice();
  const row = PW * 4;
  out.copyWithin(row, 0, cut * row);
  return out.fill(0, 0, row);
}

/** Nhịp thở của một nhân vật chibi: chạy suốt cả khi đứng, ngồi, nằm lẫn đi bộ. Trả về chính sprite. */
export function breathe(sprite) {
  const { events } = sprite.scene;
  const offset = Math.random(); // mỗi người thở một nhịp riêng
  // Đổi khung sau update() của cảnh nên không đụng tới anims (anims.isPlaying vẫn nghĩa là đang đi)
  const tick = (time) => {
    const { texture, frame } = sprite;
    const name = String(frame.name).split('|')[0];
    const t = (time / (name === SLEEP_FRAME ? SLEEP_BREATH_MS : BREATH_MS) + offset) % 1;
    const step = t < 0.48 ? '' : t < 0.55 || t > 0.93 ? '|neck' : '|chest';
    const want = name + step;
    if (want !== String(frame.name) && texture.has(want)) sprite.setFrame(want);
  };
  events.on('postupdate', tick);
  sprite.once('destroy', () => events.off('postupdate', tick));
  return sprite;
}

/** Khung cầm cần câu trong ensureFishingTexture. @param {'back'|'throw'|'hold'} pose */
export const fishFrame = (pose, dir) => `fish_${pose}_${dir}`;

/** Chỗ nắm cần so với bàn chân, khớp với khung hình fishFrame(pose, dir). */
export function fishGrip(pose, dir) {
  const [x, y] = FISH_GRIPS[dir === 'right' ? 'left' : dir][pose];
  return { x: dir === 'right' ? PW / 2 - x : x - PW / 2, y: y - FEET_Y };
}

function putFrame(ctx, pixels, x, y) {
  ctx.putImageData(new ImageData(pixels, PW, PH), x, y);
}

/**
 * Vẽ nhân vật lên <canvas> DOM, phóng to theo số nguyên cho nét pixel.
 * @param {{x: number, y: number, w: number, h: number}} [crop] vùng cần xem (điểm ảnh), mặc định cả người
 */
export function drawChibiPreview(canvas, look, dir = 'down', crop = { x: 0, y: 0, w: PW, h: PH }, pose = {}) {
  const src = document.createElement('canvas');
  src.width = PW;
  src.height = PH;
  putFrame(src.getContext('2d'), renderPixels(look, dir, pose), 0, 0);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;
  const k = Math.max(1, Math.floor(Math.min(canvas.width / crop.w, canvas.height / crop.h)));
  const w = crop.w * k;
  const h = crop.h * k;
  ctx.drawImage(src, crop.x, crop.y, crop.w, crop.h, Math.floor((canvas.width - w) / 2), Math.floor((canvas.height - h) / 2), w, h);
}

/** Khóa texture: gộp mọi lựa chọn ngoại hình. */
function chibiKey(look) {
  const l = normalizeLook(look);
  return `px_${['hair', 'shirt', 'gender', 'bodyType', 'hairStyle', 'outfit', 'face', 'eyes', 'bottom', 'shoes', 'headwear', 'accessory', 'held', 'mannequin'].map((k) => l[k]).join('_').replaceAll('#', '')}${look.heavy ? '_heavy' : ''}`;
}

/** Khung đi bộ; mang nặng thì khom lưng và nhún xuống mỗi bước thay vì nhấc lên. */
function walkPose(look, frame) {
  return look.heavy ? { frame, dip: frame ? 3 : 1, lean: true } : { frame };
}

/**
 * Tạo (nếu chưa có) spritesheet + animation đi bộ cho một diện mạo. Trả về key texture.
 * Animation: `${key}_walk_${dir}`; khung đứng yên: idleFrame(dir).
 * @param {Phaser.Scene} scene
 */
export function ensureChibiTexture(scene, look) {
  const key = chibiKey(look);
  if (scene.textures.exists(key)) return key;
  const cols = FRAMES_PER_DIR + 1;
  const tex = scene.textures.createCanvas(key, PW * cols * (BREATHS.length + 1), PH * (DIRS.length + 1));
  const ctx = tex.getContext();
  // Khung gốc ở khối bên trái, các khung thở cùng vị trí ở những khối kế bên
  const put = (name, pixels, col, row) => {
    [['', pixels], ...BREATHS.map(([step, cut]) => [`|${step}`, exhale(pixels, cut)])].forEach(([suffix, px], i) => {
      const x = (col + i * cols) * PW;
      putFrame(ctx, px, x, row * PH);
      tex.add(suffix ? name + suffix : name, 0, x, row * PH, PW, PH);
    });
  };
  DIRS.forEach((dir, row) => {
    for (let f = 0; f < FRAMES_PER_DIR; f++) {
      put(row * FRAMES_PER_DIR + f, renderPixels(look, dir, walkPose(look, f)), f, row);
    }
    put(sitFrame(dir), renderPixels(look, dir, { sit: true }), FRAMES_PER_DIR, row);
  });
  put(SLEEP_FRAME, renderPixels({ ...look, held: '' }, 'down', { bed: true, face: 'asleep' }), 0, DIRS.length);
  tex.refresh();
  tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
  DIRS.forEach((dir, row) => {
    const base = row * FRAMES_PER_DIR;
    scene.anims.create({
      key: `${key}_walk_${dir}`,
      frames: [1, 0, 2, 0].map((f) => ({ key, frame: base + f })),
      frameRate: look.heavy ? 5 : 8,
      repeat: -1,
    });
  });
  return key;
}

/** Animation biểu cảm (vẫy tay, nhảy mừng…) — chỉ dựng khi dùng tới. Trả về key animation. */
export function ensureEmoteAnim(scene, look, emoteId) {
  const emote = EMOTES[emoteId];
  const key = `${chibiKey(look)}_e_${emoteId}`;
  if (scene.textures.exists(key)) return key;
  const tex = scene.textures.createCanvas(key, PW * emote.frames.length, PH);
  emote.frames.forEach((pose, i) => {
    putFrame(tex.getContext(), renderPixels(look, 'down', pose), i * PW, 0);
    tex.add(i, 0, i * PW, 0, PW, PH);
  });
  tex.refresh();
  tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
  scene.anims.create({ key, frames: emote.frames.map((_, frame) => ({ key, frame })), frameRate: emote.fps, repeat: -1 });
  return key;
}

/** Spritesheet tư thế câu cá (có cả khung thở) — chỉ dựng khi dùng tới. Trả về key texture. */
export function ensureFishingTexture(scene, rawLook) {
  const look = { ...rawLook, held: '' }; // hai tay bận cầm cần
  const key = `${chibiKey(look)}_fish`;
  if (scene.textures.exists(key)) return key;
  const poses = Object.keys(FISH_GRIPS.down);
  const steps = [['', 0], ...BREATHS.map(([step, cut]) => [`|${step}`, cut])];
  const tex = scene.textures.createCanvas(key, PW * poses.length * steps.length, PH * DIRS.length);
  const ctx = tex.getContext();
  DIRS.forEach((dir, row) => poses.forEach((fish, col) => {
    const pixels = renderPixels(look, dir, { fish });
    steps.forEach(([suffix, cut], i) => {
      const x = (col * steps.length + i) * PW;
      putFrame(ctx, cut ? exhale(pixels, cut) : pixels, x, row * PH);
      tex.add(fishFrame(fish, dir) + suffix, 0, x, row * PH, PW, PH);
    });
  }));
  tex.refresh();
  tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
  return key;
}

/** Chỉ số khung đứng yên theo hướng. */
export function idleFrame(dir) {
  return DIRS.indexOf(dir) * FRAMES_PER_DIR;
}
