// Icon vật phẩm cho DOM (túi đồ, cửa hàng, sổ cá). Hình pixel nằm ở itemArt.js.
import { baitPix, fishPix, medicinePix, producePix, rodPix, seedPix } from './itemArt.js';
import { upscale } from './pixelKit.js';

const cache = new Map();

/** Hình gốc 24×24 của một item_code, hoặc null. */
export function itemPix(itemCode, gameData) {
  const item = gameData.items[itemCode];
  if (item?.category === 'fish') return fishPix(item.ref_id, item.color);
  if (item?.category === 'bait') return baitPix(gameData.fish.baits.find((b) => b.id === item.ref_id));
  if (item?.category === 'medicine') return medicinePix(gameData.medicines.medicines.find((m) => m.id === item.ref_id));
  const crop = gameData.crops.crops.find((c) => c.id === item?.ref_id);
  if (!crop) return null;
  return item.category === 'seed' ? seedPix(crop) : producePix(crop);
}

/** Phóng ×5 rồi để trình duyệt thu về cỡ cần dùng: cạnh đều ở mọi kích thước. */
function dataUrl(key, build) {
  if (!cache.has(key)) cache.set(key, upscale(build().canvas(), 5).toDataURL());
  return cache.get(key);
}

/** dataURL icon cho một item_code. */
export function itemIcon(itemCode, gameData) {
  return dataUrl(itemCode, () => itemPix(itemCode, gameData) ?? fishPix('', '#d8d2e2', true));
}

/** dataURL icon cá (kể cả bóng "?" cho cá chưa câu được). */
export function fishIcon(id, color, silhouette = false) {
  return dataUrl(`fish:${id}:${color}:${silhouette}`, () => fishPix(id, color, silhouette));
}

/** dataURL hình minh họa cần câu theo cấp (1..4). */
export function rodIcon(level) {
  return dataUrl(`rod:${level}`, () => rodPix(level));
}
