// Hiệu ứng nhỏ trong thế giới: bụi đất, nước bắn, chữ bay lên, vật phẩm nảy ra, vung dụng cụ.
import { Pix, upscale } from './pixelKit.js';
import { itemPix } from './icons.js';
import { reducedMotion } from './waterFx.js';

const FX_DEPTH = 9e5;

/** Một chùm hạt nhỏ bắn ra rồi tắt. */
export function burst(scene, x, y, { tint = 0xffffff, count = 10, speed = 70, gravityY = 160, lifespan = 500, scale = 0.6 } = {}) {
  const emitter = scene.add.particles(x, y, 'spark', {
    speed: { min: speed * 0.4, max: speed },
    angle: { min: 200, max: 340 },
    gravityY,
    lifespan,
    scale: { start: scale, end: 0 },
    tint,
    emitting: false,
  });
  emitter.setDepth(FX_DEPTH);
  emitter.explode(count);
  scene.time.delayedCall(lifespan + 100, () => emitter.destroy());
}

export function dust(scene, x, y) {
  burst(scene, x, y, { tint: [0xb98a62, 0xd8b48c, 0x8a6448], count: 12, speed: 80 });
}

export function splash(scene, x, y) {
  burst(scene, x, y, { tint: [0xbfeaff, 0x9ad7f0, 0xffffff], count: 14, speed: 90, gravityY: 260 });
}

export function sparkle(scene, x, y) {
  burst(scene, x, y, { tint: [0xfff6a8, 0xffffff, 0xffb3c7], count: 16, speed: 110, gravityY: 40, lifespan: 700 });
}

/** Chữ nổi lên rồi mờ dần (ví dụ "+2 Cà rốt"). */
/** Vòng sáng lan ra dưới chân lúc lên cấp. big: cấp Tổng. */
export function levelRing(scene, x, y, color, big) {
  if (reducedMotion()) return;
  const tint = parseInt(color.slice(1), 16);
  const rings = big ? 3 : 1;
  const g = scene.add.graphics().setDepth(y - 1);
  scene.tweens.addCounter({
    from: 0,
    to: 1,
    duration: big ? 1100 : 600,
    onUpdate: (tween) => {
      g.clear();
      for (let i = 0; i < rings; i++) {
        const t = Math.max(0, Math.min(1, tween.getValue() * (1 + (rings - 1) * 0.25) - i * 0.25));
        if (t <= 0 || t >= 1) continue;
        g.lineStyle(4 * (1 - t) + 1, tint, 1 - t);
        g.strokeEllipse(x, y, t * (big ? 150 : 70), t * (big ? 66 : 30));
      }
    },
    onComplete: () => g.destroy(),
  });
  if (big) for (let i = 0; i < 4; i++) scene.time.delayedCall(i * 160, () => sparkle(scene, x + (i - 1.5) * 18, y - 20 - (i % 2) * 18));
  else sparkle(scene, x, y - 20);
}

export function floatText(scene, x, y, text, color = '#ffffff', stroke = '#c06c8c') {
  const t = scene.add
    .text(x, y, text, {
      fontFamily: 'Quicksand, "Segoe UI", sans-serif',
      fontSize: '13px',
      fontStyle: 'bold',
      color,
      stroke,
      strokeThickness: 4,
    })
    .setOrigin(0.5, 1)
    .setDepth(FX_DEPTH + 10)
    .setResolution(2);
  scene.tweens.add({ targets: t, y: y - 34, alpha: { from: 1, to: 0 }, duration: 1300, ease: 'Cubic.easeOut', onComplete: () => t.destroy() });
}

/** Texture icon vật phẩm trong thế giới (vẽ lại cùng kiểu với icon DOM). */
export function itemTexture(scene, itemCode, gameData) {
  const key = `item_${itemCode}`;
  if (scene.textures.exists(key)) return key;
  const canvas = upscale((itemPix(itemCode, gameData) ?? new Pix(1, 1)).canvas());
  scene.textures.addCanvas(key, canvas).setFilter(Phaser.Textures.FilterMode.NEAREST);
  return key;
}

/** Vật phẩm nảy lên khỏi mặt đất rồi bay về phía nhân vật. */
export function itemPop(scene, fromX, fromY, toTarget, textureKey) {
  const img = scene.add.image(fromX, fromY, textureKey).setScale(0.4).setDepth(FX_DEPTH + 5);
  scene.tweens.add({
    targets: img,
    y: fromY - 26,
    scale: 0.55,
    duration: 260,
    ease: 'Quad.easeOut',
    onComplete: () => {
      scene.tweens.add({
        targets: img,
        x: toTarget.x,
        y: toTarget.y - 30,
        scale: 0.2,
        alpha: 0.2,
        duration: 380,
        delay: 160,
        ease: 'Quad.easeIn',
        onComplete: () => img.destroy(),
      });
    },
  });
}

/** Vung dụng cụ cạnh tay nhân vật (cuốc, bình tưới). */
/** ms: thời lượng cả cú vung, bằng thời gian chờ của thao tác. */
export function swingTool(scene, x, y, facing, toolKey, ms) {
  const dir = facing === 'left' ? -1 : 1;
  const img = scene.add
    .image(x + dir * 10, y - 18, toolKey)
    .setScale(0.5 * (facing === 'left' ? -1 : 1), 0.5)
    .setDepth(y + 1)
    .setAngle(-50 * dir);
  scene.tweens.add({
    targets: img,
    angle: 35 * dir,
    y: y - 8,
    duration: ms / 2,
    yoyo: true,
    ease: 'Back.easeIn',
    onComplete: () => img.destroy(),
  });
}
