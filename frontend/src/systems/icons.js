// Icon vật phẩm cho DOM (túi đồ, cửa hàng, sổ cá). Hình pixel nằm ở itemArt.js.
import { baitPix, fishPix, medicinePix, producePix, rodPix, seedPix, tacklePix, treasurePix } from './itemArt.js';
import { gearPix, mutatePix } from './gardenArt.js';
import { upscale } from './pixelKit.js';

const cache = new Map();

/** Hình gốc 24×24 của một item_code, hoặc null. */
export function itemPix(itemCode, gameData) {
  // Rương và đồ cổ không phải vật phẩm trong túi nhưng vẫn có hình để kéo lên khỏi nước
  if (itemCode.startsWith('treasure_')) return treasurePix(gameData.fish.treasures.find((t) => `treasure_${t.id}` === itemCode));
  const item = gameData.items[itemCode];
  if (item?.category === 'fish') return fishPix(item.ref_id, item.color);
  if (item?.category === 'bait') return baitPix(gameData.fish.baits.find((b) => b.id === item.ref_id));
  if (item?.category === 'medicine') return medicinePix(gameData.medicines.medicines.find((m) => m.id === item.ref_id));
  if (item?.category === 'gear') return gearPix(gameData.garden.gear.find((g) => g.id === item.ref_id));
  const crop = gameData.crops.crops.find((c) => c.id === item?.ref_id);
  if (!crop) return null;
  if (item.category === 'seed') return seedPix(crop);
  // crop_tomato__gold__starry: màu và đột biến thời tiết nằm trong mã món
  const marks = itemCode.split('__').slice(1);
  const { colors, weather } = gameData.garden.mutations;
  const pix = mutatePix(producePix(crop), colors.find((m) => marks.includes(m.id))?.id, weather.find((m) => marks.includes(m.id))?.tint);
  // Trái bự: mũi tên hồng ở góc, khổng lồ thì vương miện vàng
  if (marks.includes('giant')) pix.stamp(0, 0, ['o.oo.o', 'oyooyo', 'oyyyyo', 'oooooo'], { y: '#ffd35c', o: '#7a4a1c' });
  else if (marks.includes('big')) pix.stamp(0, 0, ['..oo..', '.oppo.', 'oppppo', 'oooooo'], { p: '#ff8fb0', o: '#8a3a5c' });
  return pix;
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

/** dataURL hình minh họa cần câu theo cấp (1..6). */
export function rodIcon(level) {
  return dataUrl(`rod:${level}`, () => rodPix(level));
}

/** dataURL phụ kiện câu cá (dây, phao, lưới, thùng đá). */
export function tackleIcon(tackle) {
  return dataUrl(`tackle:${tackle.id}`, () => tacklePix(tackle));
}
