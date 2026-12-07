// Bảng chọn ngoại hình nhân vật pixel, dùng chung cho màn tạo nhân vật và tủ đồ.
// Mỗi lựa chọn là một ảnh xem thử vẽ bằng chính diện mạo đang chọn.
import { audio } from '../systems/audio.js';
import { drawChibiPreview } from '../systems/chibi.js';
import { normalizeLook } from '../systems/pixelChibi.js';
import { h } from './dom.js';

// Vùng xem thử (điểm ảnh trên lưới 48×56)
const HEAD = { x: 0, y: 0, w: 48, h: 40 };
const FACE = { x: 8, y: 14, w: 32, h: 24 };
const BODY = { x: 8, y: 35, w: 32, h: 21 };
const FULL = { x: 0, y: 0, w: 48, h: 56 };

/**
 * @param {object} palette gameData.character
 * @param {object} look diện mạo đang chỉnh (bị sửa trực tiếp)
 * @param {{withBody?: boolean, onChange: () => void}} opts withBody: có tab giới tính/thể trạng (lúc tạo nhân vật)
 */
export function createLookPicker(palette, look, { withBody = false, onChange }) {
  const lo = palette.look_options || {};
  const group = (key, crop) => ({ type: 'grid', field: key, label: lo[key]?.name || key, options: lo[key]?.options || [], crop });
  const tabs = [
    withBody && { name: 'Dáng', sections: [
      { type: 'grid', field: 'gender', label: 'Giới tính', options: palette.genders, crop: FULL },
      { type: 'grid', field: 'bodyType', label: 'Thể trạng', options: palette.body_types, crop: BODY },
    ] },
    { name: 'Tóc', sections: [
      { type: 'grid', field: 'hairStyle', label: 'Kiểu tóc', options: palette.hair_styles, crop: HEAD, bare: true },
      { type: 'colors', field: 'hair', label: 'Màu tóc', options: palette.hair_colors },
    ] },
    { name: 'Mặt', sections: [group('face', FACE), group('eyes', FACE)] },
    { name: 'Áo', sections: [
      { type: 'grid', field: 'outfit', label: 'Trang phục', options: palette.outfits, crop: BODY },
      { type: 'colors', field: 'shirt', label: 'Màu áo', options: palette.shirt_colors },
    ] },
    { name: 'Quần & giày', sections: [group('bottom', BODY), group('shoes', BODY)] },
    { name: 'Phụ kiện', sections: [group('headwear', HEAD), group('accessory', FULL)] },
  ].filter(Boolean);
  let active = 0;
  const nav = h('div', { class: 'look-tabs', role: 'tablist', 'aria-label': 'Nhóm ngoại hình' });
  const body = h('div', { class: 'look-body' });

  const current = (sec) => (sec.field === 'hairStyle' || sec.field === 'outfit' ? look[sec.field] : normalizeLook(look)[sec.field]);

  const choose = (sec, value) => {
    audio.pop();
    look[sec.field] = value;
    render();
    onChange();
    body.querySelector(`[data-pick="${sec.field}:${value}"]`)?.focus();
  };

  const section = (sec) => {
    const value = current(sec);
    const colors = sec.type === 'colors';
    const selected = sec.options.find((o) => (colors ? o.hex.toLowerCase() : o.id) === value);
    const items = sec.options.map((opt) => {
      const id = colors ? opt.hex.toLowerCase() : opt.id;
      const attrs = { type: 'button', 'aria-pressed': String(id === value), 'aria-label': `${sec.label}: ${opt.name}`, title: opt.name, 'data-pick': `${sec.field}:${id}` };
      let b;
      if (colors) {
        b = h('button', { ...attrs, class: 'swatch', style: { background: opt.hex } });
      } else {
        const canvas = h('canvas', { class: 'look-thumb', width: sec.crop.w * 2, height: sec.crop.h * 2, 'aria-hidden': 'true' });
        const sample = { ...look, [sec.field]: id };
        if (sec.crop === BODY) sample.hairStyle = 'short'; // tóc dài không che quần áo
        if (sec.bare) sample.headwear = 'none'; // xem kiểu tóc thì tạm bỏ mũ
        if (sec.field === 'bottom' && ['dress', 'dress_bow', 'pinafore', 'overalls'].includes(sample.outfit)) sample.outfit = 'tee';
        drawChibiPreview(canvas, sample, id.startsWith('backpack') ? 'up' : 'down', sec.crop);
        b = h('button', { ...attrs, class: 'look-option' }, canvas, h('span', {}, opt.name));
      }
      b.addEventListener('click', () => choose(sec, id));
      return b;
    });
    const noBottom = sec.field === 'bottom' && ['dress', 'dress_bow', 'pinafore', 'overalls'].includes(look.outfit);
    return h('div', { class: 'field' },
      h('span', {}, sec.label, ' · ', h('span', { class: 'swatch-name' }, selected?.name ?? '')),
      noBottom ? h('p', { class: 'wardrobe-hint' }, 'Đang mặc váy liền/quần yếm nên phần này chưa hiện trên người.') : null,
      h('div', { class: colors ? 'swatches look-swatches' : 'look-grid', role: 'group', 'aria-label': sec.label }, items));
  };

  function render() {
    nav.replaceChildren(...tabs.map((t, i) => {
      const b = h('button', { type: 'button', class: 'bag-tab', role: 'tab', 'aria-selected': String(i === active) }, t.name);
      b.addEventListener('click', () => {
        audio.click();
        active = i;
        render();
      });
      return b;
    }));
    body.replaceChildren(...tabs[active].sections.map(section));
  }
  render();
  return { el: h('div', { class: 'look-picker' }, nav, body), render };
}
