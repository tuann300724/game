// Hiệu ứng dịch chuyển của một nhân vật (mình hoặc người khác): vòng sáng, sao xoay, tan thành điểm ảnh rồi tụ lại.
import { CHIBI_ORIGIN_Y, DIRS, idleFrame } from './chibi.js';
import { sparkle } from './effects.js';
import { pixTexture, Pix } from './pixelKit.js';
import { reducedMotion } from './waterFx.js';

const PASTEL = [0xffb3d1, 0xfff0b8, 0xb79cf0, 0x8fc9f5, 0xb8f0d0];
const SPIN = ['down', 'left', 'up', 'right', 'down'].filter((d) => DIRS.includes(d));
export const VANISH_MS = 620;
export const APPEAR_MS = 480;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v) => Math.max(0, Math.min(1, v));

/** Chạy fn(0..1) trong ms. Cảnh tắt hay tab bị ẩn giữa chừng thì vẫn xong đúng giờ, không treo. */
function play(scene, ms, fn) {
  const tween = scene.tweens.addCounter({ from: 0, to: 1, duration: ms, onUpdate: (t) => fn(t.getValue()) });
  return Promise.race([new Promise((r) => tween.once('complete', r)), wait(ms + 250)]);
}

/** Các khối 2×2 điểm ảnh của khung hình đang hiện: {x, y (so với chân), c}. */
function blocksOf(sprite) {
  const { frame } = sprite;
  const probe = document.createElement('canvas');
  const [w, h] = [frame.cutWidth, frame.cutHeight];
  probe.width = w;
  probe.height = h;
  const ctx = probe.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(frame.source.image, frame.cutX, frame.cutY, w, h, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const out = [];
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4;
      if (data[i + 3] > 128) out.push({ x: x - w / 2, y: y - h * CHIBI_ORIGIN_Y, c: (data[i] << 16) | (data[i + 1] << 8) | data[i + 2], r: Math.random(), s: Math.random() * 2 - 1 });
    }
  }
  return out;
}

/** Vẽ nhân vật đã tan một phần. k: 0 = nguyên vẹn, 1 = bay hết. */
function drawBlocks(g, blocks, at, k) {
  g.clear();
  for (const b of blocks) {
    // Phần đầu tan trước, chân tan sau
    const t = clamp(k * 1.7 - b.r * 0.35 - clamp(1 + b.y / 46) * 0.35);
    if (t >= 1) continue;
    g.fillStyle(b.c, 1 - t * t);
    g.fillRect(Math.round(at.x + b.x + b.s * 26 * t + Math.sin(t * 7 + b.r * 6) * 5 * t), Math.round(at.y + b.y - t * (34 + b.r * 46)), 2, 2);
  }
}

const starTexture = (scene) => pixTexture(scene, 'warp_star', () => new Pix(5, 5).area(2, 0, 1, 5, '#ffffff').area(0, 2, 5, 1, '#ffffff').area(1, 1, 3, 3, '#ffffff'));

/** Vòng sáng dưới chân và sao, kẹo xoay quanh người. */
function halo(scene, sprite) {
  const g = scene.add.graphics().setDepth(sprite.depth - 0.5);
  const key = starTexture(scene);
  const stars = Array.from({ length: 10 }, (_, i) => scene.add.image(0, 0, key).setTint(PASTEL[i % PASTEL.length]));
  return {
    draw(t, strength) {
      const { x, y } = sprite;
      g.clear();
      PASTEL.slice(0, 3).forEach((c, i) => {
        const grow = clamp(t * 3 - i * 0.25);
        g.lineStyle(3, c, 0.85 * strength * grow);
        g.strokeEllipse(x, y, (22 + i * 13) * grow, (10 + i * 6) * grow);
      });
      g.fillStyle(0xffffff, 0.3 * strength);
      g.fillEllipse(x, y, 34, 15);
      stars.forEach((s, i) => {
        const a = (i / stars.length) * Math.PI * 2 + t * 9;
        const high = ((i * 0.37 + t * 0.9) % 1) * 46;
        s.setPosition(x + Math.cos(a) * 24, y - high + Math.sin(a) * 8).setDepth(sprite.depth + Math.sin(a)).setAlpha(strength * (1 - high / 60));
      });
    },
    destroy() {
      g.destroy();
      stars.forEach((s) => s.destroy());
    },
  };
}

/** Nhún, xoay một vòng rồi tan thành điểm ảnh bay lên. Xong thì sprite đang ẩn. */
export async function vanish(scene, sprite, tag) {
  sprite.anims.stop();
  if (reducedMotion()) {
    await play(scene, 260, (t) => sprite.active && sprite.setAlpha(1 - t));
    if (sprite.active) sprite.setVisible(false).setAlpha(1);
    tag?.setVisible(false);
    return;
  }
  sprite.setFrame(idleFrame('down'));
  const ring = halo(scene, sprite);
  let blocks = null;
  let g = null;
  await play(scene, VANISH_MS, (t) => {
    if (!sprite.active) return;
    ring.draw(t, t < 0.75 ? 1 : (1 - t) * 4);
    if (t < 0.5) {
      const squash = Math.sin(clamp(t / 0.22) * Math.PI) * 0.16;
      sprite.setScale(1 + squash, 1 - squash).setFrame(idleFrame(SPIN[Math.floor(clamp((t - 0.2) / 0.3) * (SPIN.length - 1))]));
      return;
    }
    if (!blocks) {
      blocks = blocksOf(sprite.setScale(1));
      g = scene.add.graphics().setDepth(sprite.depth + 1);
      sprite.setVisible(false);
      tag?.setVisible(false);
    }
    drawBlocks(g, blocks, sprite, (t - 0.5) * 2);
  });
  if (sprite.active) sprite.setVisible(false).setScale(1);
  tag?.setVisible(false);
  g?.destroy();
  ring.destroy();
}

/** Điểm ảnh tụ lại thành nhân vật, tiếp đất nhún nhẹ, bụi sao tỏa ra. */
export async function appear(scene, sprite, tag) {
  sprite.setVisible(false);
  tag?.setAlpha(0);
  if (reducedMotion()) {
    sprite.setVisible(true).setAlpha(0);
    await play(scene, 260, (t) => sprite.active && sprite.setAlpha(t));
    if (sprite.active) sprite.setAlpha(1);
    if (tag?.active) tag.setAlpha(1).setVisible(true);
    return;
  }
  const blocks = blocksOf(sprite);
  const g = scene.add.graphics().setDepth(sprite.depth + 1);
  const ring = halo(scene, sprite);
  let landed = false;
  await play(scene, APPEAR_MS, (t) => {
    if (!sprite.active) return;
    ring.draw(1 - t * 0.6, 1 - t);
    if (t < 0.6) {
      drawBlocks(g, blocks, sprite, 1 - t / 0.6);
      return;
    }
    if (!landed) {
      landed = true;
      g.clear();
      sprite.setVisible(true);
      sparkle(scene, sprite.x, sprite.y - 4);
    }
    const squash = Math.sin(((t - 0.6) / 0.4) * Math.PI) * 0.14;
    sprite.setScale(1 + squash, 1 - squash);
    tag?.setAlpha((t - 0.6) / 0.4);
  });
  g.destroy();
  ring.destroy();
  if (sprite.active) sprite.setVisible(true).setScale(1);
  if (tag?.active) tag.setAlpha(1).setVisible(true);
}
