// Quần áo đã có, dùng như vật dụng: chạm một món là mặc (chỉ khi đang ở nhà). Nằm trong Túi đồ và trong tủ quần áo ở nhà.
import { api } from '../api/client.js';
import { audio } from '../systems/audio.js';
import { drawChibiPreview, lookOf } from '../systems/chibi.js';
import { h } from './dom.js';
import { gearText } from './lookPicker.js';
import { openPanel } from './panel.js';
import { toast } from './toast.js';

const CLOTHES = [['outfit', '👕 Áo & đồ liền'], ['bottom', '👖 Quần & váy'], ['shoes', '👟 Giày'], ['headwear', '🧢 Mũ'], ['accessory', '🎀 Phụ kiện']];
// Vùng xem thử từng loại (điểm ảnh trên lưới 48×56)
const CROPS = {
  hair_color: { x: 4, y: 0, w: 40, h: 40 },
  hair_style: { x: 4, y: 0, w: 40, h: 40 },
  headwear: { x: 4, y: 0, w: 40, h: 40 },
  outfit: { x: 12, y: 32, w: 24, h: 24 },
  bottom: { x: 12, y: 32, w: 24, h: 24 },
  shoes: { x: 14, y: 36, w: 20, h: 20 },
  accessory: { x: 0, y: 4, w: 48, h: 52 },
};

/** Diện mạo khi mặc bộ đồ server trả về (slots: hair_style, outfit, bottom, shoes, headwear, accessory). */
export function lookWith(look, slots, shirt = look.shirt) {
  const { hair_style: hairStyle, outfit, ...rest } = slots;
  const { bottom: _, ...base } = look;
  return { ...base, ...rest, hairStyle, outfit, shirt };
}

/** Các lựa chọn của một chỗ mặc, vd. "outfit", "hair_color". */
export const wearOptions = (palette, slot) => ({ hair_style: palette.hair_styles, outfit: palette.outfits, hair_color: [...palette.hair_colors, ...palette.hair_dyes] }[slot]
  ?? palette.look_options[slot]?.options ?? []);

/** Ảnh món đồ mặc, vẽ trên chính nhân vật. */
export function wearThumb(palette, character, code) {
  const [slot, id] = code.split(':');
  const canvas = h('canvas', { class: 'store-thumb', width: 120, height: 120, 'aria-hidden': 'true' });
  const look = { ...lookOf(character), held: '', [slot === 'hair_style' ? 'hairStyle' : slot]: id };
  if (slot === 'hair_color') look.hair = wearOptions(palette, slot).find((o) => o.id === id).hex;
  if (slot.startsWith('hair_')) look.headwear = 'none';
  else if (slot !== 'headwear') look.hairStyle = 'short'; // tóc dài không che quần áo
  if (slot === 'bottom') look.outfit = palette.outfits[0].id;
  drawChibiPreview(canvas, look, id.startsWith('backpack') ? 'up' : 'down', CROPS[slot]);
  return canvas;
}

/** Món đã có của một chỗ mặc. */
export const ownedOptions = (palette, owned, slot) => wearOptions(palette, slot).filter((o) => o.id !== 'none' && owned.includes(`${slot}:${o.id}`));

/** Thẻ vật dụng cho một món mặc. */
export function wearCard(palette, character, code, option, { on, onclick, ...attrs }) {
  return h('button', { type: 'button', class: 'item-card item-pick wear-card', 'data-wear': code, 'aria-pressed': String(on), onclick, ...attrs },
    wearThumb(palette, character, code),
    h('span', { class: 'item-name' }, option.name),
    h('span', { class: 'item-sub' }, on ? '✓ Đang dùng' : gearText(option)));
}

/**
 * @param {object} gameData
 * @param {{character: () => object, onWorn: (ch: object) => void}} ctx onWorn: nhân vật mới từ server sau khi thay đồ
 */
export function createWardrobeView(gameData, ctx) {
  const palette = gameData.character;
  const root = h('div', { class: 'wardrobe' }, h('p', { class: 'empty' }, 'Đang lấy quần áo…'));
  let season = '';
  let data = null;

  const act = async (fn) => {
    if (root.inert) return;
    root.inert = true;
    try {
      const res = await fn();
      if (res.character) {
        ctx.onWorn(res.character);
        audio.success();
      }
      data = res.wardrobe;
      render();
    } catch (err) {
      audio.error();
      toast(err?.message ?? 'Không làm được, thử lại nhé.', 'error');
      if (!data) root.replaceChildren(h('p', { class: 'empty' }, 'Chưa lấy được quần áo, thử lại sau nhé.'));
    } finally {
      root.inert = false;
    }
  };
  const btn = (cls, label, fn, attrs = {}) => h('button', { type: 'button', class: `btn btn-small ${cls}`, onclick: () => {
    audio.click();
    fn();
  }, ...attrs }, label);

  const group = ([slot, title]) => {
    const all = ownedOptions(palette, data.owned, slot);
    const shown = all.filter((o) => !season || !o.seasons?.length || o.seasons.includes(season) || data.worn[slot] === o.id);
    if (!shown.length) return null;
    const removable = slot === 'headwear' || slot === 'accessory';
    return [h('div', { class: 'section-title' }, title), h('div', { class: 'item-grid' }, shown.map((o) => {
      const on = data.worn[slot] === o.id;
      return wearCard(palette, ctx.character(), `${slot}:${o.id}`, o, {
        on,
        disabled: !data.at_home,
        title: on && removable ? `Cởi ${o.name}` : `Mặc ${o.name}`,
        onclick: () => {
          if (!on || removable) act(() => api.wear([`${slot}:${on ? 'none' : o.id}`]));
        },
      });
    }))];
  };

  const presetCard = (slot) => {
    const p = data.presets.find((x) => x.slot === slot);
    const name = h('input', { class: 'preset-name', maxlength: 24, value: p?.name ?? '', placeholder: `Bộ ${slot}`, 'aria-label': `Tên bộ ${slot}` });
    const save = () => act(async () => {
      const res = await api.savePreset(slot, name.value);
      toast(`Đã lưu vào ô ${slot}.`, 'success', 1800);
      return res;
    });
    if (!p) return h('div', { class: 'preset-card preset-empty' }, name, btn('', 'Lưu bộ đang mặc', save));
    const canvas = h('canvas', { class: 'preset-thumb', width: 96, height: 112, 'aria-hidden': 'true' });
    drawChibiPreview(canvas, { ...lookWith(lookOf(ctx.character()), p.slots, p.shirt_color), held: '' });
    return h('div', { class: 'preset-card' }, canvas, name,
      h('div', { class: 'preset-gear' }, gearText(p.gear) || 'Không có chỉ số'),
      btn('btn-primary', 'Mặc', () => act(() => api.wearPreset(slot)), { 'aria-label': `Mặc ${p.name}`, disabled: !data.at_home }),
      h('div', { class: 'preset-tools' },
        btn('', 'Ghi đè', save, { 'aria-label': `Ghi đè ${p.name} bằng bộ đang mặc` }),
        btn('', 'Xóa', () => act(() => api.deletePreset(slot)), { 'aria-label': `Xóa ${p.name}` })));
  };

  function render() {
    const focus = root.contains(document.activeElement) ? document.activeElement.dataset.wear : null;
    const seasons = [{ id: '', name: 'Cả năm' }, ...gameData.environment.seasons];
    root.replaceChildren(...[
      h('p', { class: `wardrobe-hint${data.at_home ? '' : ' wardrobe-away'}` }, data.at_home
        ? `Chạm một món để mặc, mua thêm ở các tiệm. Bộ đang mặc: ${gearText(data.gear) || 'không có chỉ số'}.`
        : '🏠 Về nhà mới thay đồ được nhé. Muốn đổi tóc thì ghé Kéo Vàng Salon ở thành phố.'),
      h('div', { class: 'season-filter', role: 'group', 'aria-label': 'Lọc theo mùa' }, seasons.map((s) => btn('season-btn', s.name, () => {
        season = s.id;
        render();
      }, { 'aria-pressed': String(season === s.id) }))),
      ...CLOTHES.flatMap(group),
      h('div', { class: 'section-title' }, `Bộ đã lưu (${data.presets.length}/${data.max_presets})`),
      h('div', { class: 'preset-grid' }, Array.from({ length: data.max_presets }, (_, i) => presetCard(i + 1))),
    ].filter(Boolean));
    if (focus) root.querySelector(`[data-wear="${focus}"]`)?.focus({ preventScroll: true });
  }

  act(() => api.wardrobe());
  return root;
}

/** Mở tủ quần áo trong nhà: nhân vật bên trái, quần áo bên phải. */
export function openWardrobePanel(gameData, title, ctx) {
  const canvas = h('canvas', { class: 'bag-avatar-canvas', width: 288, height: 336, role: 'img', 'aria-label': 'Nhân vật của bạn' });
  const draw = () => drawChibiPreview(canvas, lookOf(ctx.character()));
  draw();
  openPanel({
    title: `👕 ${title}`,
    wide: true,
    content: h('div', { class: 'bag-layout' },
      h('aside', { class: 'bag-avatar' }, h('div', { class: 'bag-avatar-stage' }, canvas)),
      h('section', { class: 'bag-main' }, createWardrobeView(gameData, {
        ...ctx,
        onWorn: (ch) => {
          ctx.onWorn(ch);
          draw();
        },
      }))),
  });
}
