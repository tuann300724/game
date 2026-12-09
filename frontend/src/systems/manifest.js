// Danh mục hình quần áo trong data/clothing.json: nét vẽ bằng code (art) và ảnh PNG (layer, quy cách ở ASSET_SPEC.md).
// Không phải sửa file này khi thêm món: server gửi kèm danh sách trong /game-data.
export const CLOTHING_DIR = '/assets/clothing/';
export const LAYER = { frames: 3, views: ['down', 'left', 'up'], w: 48, h: 56 };

/** "<chỗ>:<id>" → { art, pixels } ; pixels: mảng màu '#rrggbb' | null của cả tấm ảnh. */
export const CLOTHING = new Map();

async function readPixels(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const w = LAYER.w * LAYER.frames;
  const h = LAYER.h * LAYER.views.length;
  if (img.width !== w || img.height !== h) throw new Error(`cần ảnh ${w}×${h}, đang là ${img.width}×${img.height}`);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, w, h).data;
  return Array.from({ length: w * h }, (_, i) => (d[i * 4 + 3] < 128 ? null : `#${[0, 1, 2].map((k) => d[i * 4 + k].toString(16).padStart(2, '0')).join('')}`));
}

/** Nạp trước khi vẽ nhân vật đầu tiên. Ảnh hỏng thì món đó dùng nét vẽ bằng code. */
export async function loadClothing(gameData) {
  const { outfits, look_options: groups } = gameData.character;
  const slots = { outfit: outfits, bottom: groups.bottom.options, shoes: groups.shoes.options, headwear: groups.headwear.options, accessory: groups.accessory.options };
  const jobs = [];
  for (const [slot, options] of Object.entries(slots)) {
    for (const o of options.filter((x) => x.shop_only)) {
      const entry = { art: o.art ?? {}, pixels: null };
      CLOTHING.set(`${slot}:${o.id}`, entry);
      if (!o.layer) continue;
      jobs.push(readPixels(`${CLOTHING_DIR}${o.layer}?v=${gameData.version}`)
        .then((px) => {
          entry.pixels = px;
        })
        .catch((err) => console.warn(`Ảnh quần áo ${o.layer}: ${err.message}`)));
    }
  }
  await Promise.all(jobs);
}
