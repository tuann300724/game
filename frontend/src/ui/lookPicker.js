// Bảng chọn ngoại hình nhân vật pixel, dùng ở màn tạo nhân vật.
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

/** Nam, nữ có danh sách riêng; trung tính chọn được cả hai (giống luật trên server). */
export const suits = (gender, opt) => !['female', 'male'].includes(gender) || !opt.gender || opt.gender === 'unisex' || opt.gender === gender;

/** Chỉ số món đồ, vd. "Giữ ấm 15 · Chống nước 30%". */
export function gearText(o) {
  return [
    o?.insulation > 0 && `Giữ ấm ${o.insulation}`,
    o?.waterproof > 0 && `Chống nước ${o.waterproof}%`,
    o?.breathability > 0 && `Thoáng mát ${o.breathability}`,
  ].filter(Boolean).join(' · ');
}

/**
 * @param {object} palette gameData.character
 * @param {object} look diện mạo đang chỉnh (bị sửa trực tiếp)
 * @param {{onChange: () => void}} opts
 */
export function createLookPicker(palette, look, { onChange }) {
  let tab = 0;
  const lo = palette.look_options || {};
  const group = (key, crop) => ({ type: 'grid', field: key, label: lo[key]?.name || key, options: lo[key]?.options || [], crop });
  const tabs = [
    { name: 'Dáng', sections: [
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
  ];
  const nav = h('div', { class: 'look-tabs', role: 'tablist', 'aria-label': 'Nhóm ngoại hình' });
  const body = h('div', { class: 'look-body' });

  const onePiece = (id) => Boolean(palette.outfits.find((o) => o.id === id)?.one_piece);
  look.onePiece = onePiece(look.outfit);
  const current = (sec) => (sec.field === 'hairStyle' || sec.field === 'outfit' ? look[sec.field] : normalizeLook(look)[sec.field]);

  /** Đổi giới tính: món không hợp trở về mặc định của giới mới. */
  const dropOthers = () => {
    for (const { field, options, type } of tabs.flatMap((t) => t.sections)) {
      const opt = type === 'grid' && options.find((o) => o.id === look[field]);
      if (opt && !suits(look.gender, opt)) look[field] = { hairStyle: 'classic', outfit: palette.outfits[0].id }[field];
    }
  };

  const choose = (sec, value) => {
    audio.pop();
    look[sec.field] = value;
    if (sec.field === 'gender') dropOthers();
    // Mặc quần thì cởi đồ một mảnh, thay bằng áo cơ bản (giống luật trên server)
    if (sec.field === 'bottom' && onePiece(look.outfit)) look.outfit = palette.outfits[0].id;
    look.onePiece = onePiece(look.outfit);
    render();
    onChange();
    body.querySelector(`[data-pick="${sec.field}:${value}"]`)?.focus();
  };

  const section = (sec) => {
    const value = current(sec);
    const noBottom = sec.field === 'bottom' && onePiece(look.outfit);
    const colors = sec.type === 'colors';
    const selected = sec.options.find((o) => (colors ? o.hex.toLowerCase() : o.id) === value);
    const items = sec.options.filter((opt) => colors || (suits(look.gender, opt) && !opt.shop_only)).map((opt) => {
      const id = colors ? opt.hex.toLowerCase() : opt.id;
      const attrs = { type: 'button', 'aria-pressed': String(id === value && !noBottom), 'aria-label': `${sec.label}: ${opt.name}`, title: [opt.name, gearText(opt)].filter(Boolean).join(': '), 'data-pick': `${sec.field}:${id}` };
      let b;
      if (colors) {
        b = h('button', { ...attrs, class: 'swatch', style: { background: opt.hex } });
      } else {
        const canvas = h('canvas', { class: 'look-thumb', width: sec.crop.w * 2, height: sec.crop.h * 2, 'aria-hidden': 'true' });
        const sample = { ...look, [sec.field]: id };
        if (sec.crop === BODY) sample.hairStyle = 'short'; // tóc dài không che quần áo
        if (sec.bare) sample.headwear = 'none'; // xem kiểu tóc thì tạm bỏ mũ
        sample.held = '';
        if (sec.field === 'bottom' && onePiece(sample.outfit)) sample.outfit = palette.outfits[0].id;
        drawChibiPreview(canvas, sample, id.startsWith('backpack') ? 'up' : 'down', sec.crop);
        b = h('button', { ...attrs, class: 'look-option' }, canvas, h('span', {}, opt.name));
      }
      b.addEventListener('click', () => choose(sec, id));
      return b;
    });
    return h('div', { class: 'field' },
      h('span', {}, sec.label, ' · ', h('span', { class: 'swatch-name' }, noBottom ? 'Đồ một mảnh' : selected?.name ?? '')),
      gearText(selected) && !noBottom ? h('p', { class: 'wardrobe-hint' }, gearText(selected)) : null,
      noBottom ? h('p', { class: 'wardrobe-hint' }, 'Đồ một mảnh chiếm cả chỗ quần. Chọn quần ở đây thì áo sẽ đổi về áo thun.') : null,
      h('div', { class: colors ? 'swatches look-swatches' : 'look-grid', role: 'group', 'aria-label': sec.label }, items));
  };

  function render() {
    nav.replaceChildren(...tabs.map((t, i) => {
      const b = h('button', { type: 'button', class: 'bag-tab', role: 'tab', 'aria-selected': String(i === tab) }, t.name);
      b.addEventListener('click', () => {
        audio.click();
        tab = i;
        render();
      });
      return b;
    }));
    body.replaceChildren(...tabs[tab].sections.map(section));
  }
  render();
  return { el: h('div', { class: 'look-picker' }, nav, body) };
}
