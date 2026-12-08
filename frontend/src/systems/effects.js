// Hiệu ứng nhỏ trong thế giới: bụi đất, nước bắn, chữ bay lên, vật phẩm nảy ra, vung dụng cụ.
import { pixelIcon } from './pixelKit.js';
import { drawFish, drawProduce } from './icons.js';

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
  const item = gameData.items[itemCode];
  const canvas = pixelIcon(64, (ctx) => {
    if (item?.category === 'fish') {
      drawFish(ctx, 32, 32, 56, item.color);
    } else {
      const crop = gameData.crops.crops.find((c) => c.id === item?.ref_id);
      if (crop) drawProduce(ctx, 32, 34, 18, crop);
    }
  });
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
export function swingTool(scene, x, y, facing, toolKey) {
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
    duration: 180,
    yoyo: true,
    ease: 'Back.easeIn',
    onComplete: () => img.destroy(),
  });
}
