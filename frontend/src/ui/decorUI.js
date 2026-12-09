// Giao diện chế độ trang trí trong nhà: thanh chính, thanh ngữ cảnh của món đang chọn,
// và các ngăn kéo từ đáy (kho đồ, sàn & tường, bố cục).
import { audio } from '../systems/audio.js';
import { furnitureIcon } from '../systems/furnitureArt.js';
import { uiIcon } from '../systems/uiIcons.js';
import { h } from './dom.js';
import { placementName } from './housePanels.js';

/** Nút vuông có biểu tượng pixel + nhãn. */
export function iconButton(icon, label, onClick, { cls = 'decor-tool', title = label } = {}) {
  const text = h('small', {}, label);
  const b = h('button', { type: 'button', class: cls, title, 'aria-label': title }, uiIcon(icon), text);
  b.addEventListener('click', (e) => {
    audio.click();
    b.blur(); // để phím cách/Enter không bấm lại nút
    onClick(e);
  });
  b.setLabel = (value, full = value) => {
    text.textContent = value;
    b.title = full;
    b.setAttribute('aria-label', full);
  };
  return b;
}

/**
 * Cụm nút dưới đáy. on: storage, styles, layouts, save, cancel, rotate, move, store, sell, copy, deselect.
 * Thanh ngữ cảnh luôn giữ chỗ (chỉ ẩn đi) để phòng không nhảy cỡ khi chọn đồ.
 */
export function createDecorDock(on) {
  const save = iconButton('save', 'Lưu', on.save, { cls: 'decor-tool decor-save' });
  const tabs = {
    storage: iconButton('storage', 'Kho đồ', on.storage),
    styles: iconButton('paint', 'Sàn/Tường', on.styles, { title: 'Sàn & tường' }),
    layouts: iconButton('layout', 'Bố cục', on.layouts),
  };
  const rotate = iconButton('rotate', 'Xoay', on.rotate, { title: 'Xoay 90° (R)' });
  const move = iconButton('move', 'Di chuyển', on.move);
  const store = iconButton('store', 'Cất kho', on.store, { title: 'Cất vào kho (Delete)' });
  const sell = iconButton('sell', 'Bán', on.sell);
  const copy = iconButton('copy', 'Nhân đôi', on.copy, { title: 'Nhân đôi (lấy thêm một món cùng loại trong kho)' });
  const skin = iconButton('paint', 'Đổi kiểu', on.skin, { title: 'Đổi kiểu dáng thiết bị' });
  const context = h('div', { class: 'decor-bar decor-context', role: 'toolbar', 'aria-label': 'Món đang chọn' },
    rotate, move, store, sell, copy, skin, iconButton('deselect', 'Bỏ chọn', on.deselect, { title: 'Bỏ chọn (Esc)' }));
  const main = h('div', { class: 'decor-bar decor-main', role: 'toolbar', 'aria-label': 'Công cụ trang trí' },
    tabs.storage, tabs.styles, tabs.layouts, iconButton('cancel', 'Hủy', on.cancel), save);
  return {
    el: h('div', { class: 'decor-dock' }, context, main),
    /** item: null | {placed, rotatable, spare, price} | {fixed: true} (thiết bị cố định: chỉ đổi kiểu) */
    update({ item, dirty, saving, sheet }) {
      context.classList.toggle('off', !item);
      rotate.disabled = !item?.rotatable;
      for (const b of [move, store, sell]) b.disabled = !item?.placed;
      copy.hidden = Boolean(item?.fixed);
      skin.hidden = !item?.fixed;
      copy.disabled = !item?.placed || !item.spare;
      sell.setLabel('Bán', item?.price != null ? `Bán (+${item.price} xu khi Lưu)` : 'Bán');
      save.disabled = !dirty || saving;
      save.classList.toggle('dirty', dirty);
      save.setLabel(saving ? 'Đang lưu' : 'Lưu');
      for (const [id, b] of Object.entries(tabs)) b.setAttribute('aria-pressed', String(id === sheet));
    },
  };
}

const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');

/**
 * Ngăn kéo từ đáy: kéo thanh nắm lên/xuống để đổi cỡ, kéo hẳn xuống để đóng. Cao tối đa 45% màn hình.
 * getTabs() → [[id, tên], ...]; renderBody(tab, khớp) → phần tử; khớp(tên) là hàm lọc theo ô tìm kiếm.
 */
function createSheet({ title, search, getTabs, renderBody, onClose }) {
  let tab = null;
  let query = '';
  const body = h('div', { class: 'sheet-body' });
  const tabRow = h('div', { class: 'sheet-tabs', role: 'tablist' });
  const input = search ? h('input', { type: 'search', placeholder: search, 'aria-label': search }) : null;
  input?.addEventListener('input', () => {
    query = norm(input.value.trim());
    render();
  });
  const head = h('div', { class: 'sheet-head' }, h('b', {}, title), input,
    iconButton('close', '', onClose, { cls: 'sheet-close', title: 'Đóng' }));
  const grip = h('div', { class: 'sheet-grip', 'aria-hidden': 'true' });
  const el = h('section', { class: 'decor-sheet', 'aria-label': title }, grip, head, tabRow, body);

  function render() {
    const tabs = getTabs?.() ?? [];
    if (!tabs.some(([id]) => id === tab)) tab = tabs[0]?.[0] ?? null;
    tabRow.hidden = tabs.length < 2;
    tabRow.replaceChildren(...tabs.map(([id, name]) => {
      const b = h('button', { type: 'button', class: `chip${id === tab ? ' active' : ''}`, role: 'tab', 'aria-selected': String(id === tab) }, name);
      b.addEventListener('click', () => {
        tab = id;
        body.scrollTop = 0;
        render();
      });
      return b;
    }));
    const top = body.scrollTop;
    body.replaceChildren(renderBody(tab, (name) => norm(name).includes(query)));
    body.scrollTop = top;
  }

  let drag = null;
  const share = () => el.offsetHeight / el.parentElement.offsetHeight;
  const startDrag = (e) => {
    // Trình duyệt hay "hút" cú chạm vào thanh nắm sang ô tìm kiếm ngay dưới, nên cảm ứng được kéo từ cả ô đó
    if (e.target.closest(e.pointerType === 'mouse' ? 'button, input' : 'button')) return;
    drag = { y: e.clientY, h: el.offsetHeight, moved: false };
  };
  const moveDrag = (e) => {
    if (!drag) return;
    if (!drag.moved) {
      if (Math.abs(e.clientY - drag.y) < 8) return;
      drag.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    el.style.height = `${Math.max(40, drag.h + drag.y - e.clientY)}px`; // CSS chặn trên ở 45%
  };
  const endDrag = () => {
    const { moved } = drag ?? {};
    drag = null;
    if (!moved) return;
    const now = share();
    if (now < 0.22) onClose();
    else el.style.height = now < 0.38 ? '32%' : '';
  };
  for (const part of [grip, head]) {
    part.addEventListener('pointerdown', startDrag);
    part.addEventListener('pointermove', moveDrag);
    part.addEventListener('pointerup', endDrag);
    part.addEventListener('pointercancel', endDrag);
  }
  render();
  return { el, render };
}

/** Kho nội thất: bấm một món để lấy ra đặt. onPick(id, sự kiện click) */
export function createStorageSheet(gameData, getStorage, onPick, onClose) {
  const fc = gameData.furniture;
  const owned = () => fc.items.filter((f) => f.placement !== 'garden' && (getStorage()[f.id] ?? 0) > 0);
  return createSheet({
    title: 'Kho đồ',
    search: 'Tìm trong kho…',
    onClose,
    getTabs: () => {
      const have = new Set(owned().map((f) => f.category));
      return [['all', 'Tất cả'], ...Object.entries(fc.categories).filter(([id]) => have.has(id))];
    },
    renderBody: (tab, match) => {
      const items = owned().filter((f) => (tab === 'all' || f.category === tab) && match(f.name));
      if (!items.length) {
        return h('p', { class: 'empty' }, owned().length ? 'Không có món nào khớp.' : 'Kho trống. Mua nội thất ở Xưởng Mộc trong làng nhé!');
      }
      return h('div', { class: 'sheet-grid' }, items.map((f) => {
        const b = h('button', { type: 'button', class: 'item-card item-pick', title: f.name, dataset: { id: f.id } },
          h('img', { src: furnitureIcon(f, 48), alt: '' }),
          h('span', { class: 'item-qty' }, `×${getStorage()[f.id]}`),
          h('span', { class: 'item-name' }, f.name),
          h('span', { class: 'item-sub' }, `${f.size[0]}×${f.size[1]} · ${f.rooms ? f.rooms.map((r) => gameData.housing.room_types[r].name).join(', ') : placementName(f.placement)}`));
        b.addEventListener('click', (e) => {
          audio.pop();
          onPick(f.id, e);
        });
        return b;
      }));
    },
  });
}

/** Sàn, giấy dán tường, ánh sáng (áp vào bản nháp, Lưu mới ghi lên server). */
export function createStyleSheet(gameData, getInterior, onChange, onClose) {
  const hs = gameData.housing;
  const groups = {
    floor_style: ['Sàn nhà', hs.floor_styles],
    wallpaper: ['Tường', hs.wallpapers],
    lighting: ['Ánh sáng', hs.lighting],
  };
  return createSheet({
    title: 'Sàn & tường',
    search: 'Tìm kiểu…',
    onClose,
    getTabs: () => Object.entries(groups).map(([id, [name]]) => [id, name]),
    renderBody: (field, match) => {
      const interior = getInterior();
      const pick = (patch) => {
        audio.pop();
        onChange({ ...getInterior(), ...patch });
      };
      const chips = groups[field][1].filter((o) => match(o.name)).map((o) => {
        const b = h('button', { type: 'button', class: `style-chip${interior[field] === o.id ? ' active' : ''}`, title: o.name },
          h('span', { class: `style-swatch pat-${o.pattern ?? 'plain'}` }), h('small', {}, o.name));
        b.firstChild.style.setProperty('--c', o.color ?? o.tint);
        b.firstChild.style.setProperty('--a', o.accent ?? o.tint);
        b.addEventListener('click', () => pick({ [field]: o.id }));
        return b;
      });
      const lights = field === 'lighting' && iconButton('lamp', interior.lights_on ? 'Đang bật đèn' : 'Đang tắt đèn',
        () => pick({ lights_on: !interior.lights_on }), { cls: 'style-chip' });
      return h('div', { class: 'sheet-grid' }, lights, chips);
    },
  });
}

/**
 * Bố cục (slot): lưu bố cục đang có trên server, hoặc dùng lại một bố cục.
 * @param {{save: (slot: number, name: string) => Promise<void>, load: (slot: number) => Promise<void>, dirty: () => boolean}} hooks
 */
export function createLayoutSheet(gameData, getLayouts, hooks, onClose) {
  return createSheet({
    title: 'Bố cục đã lưu',
    onClose,
    renderBody: () => h('div', {},
      hooks.dirty() ? h('p', { class: 'form-error' }, 'Có thay đổi chưa lưu: "Lưu vào" chỉ ghi bản đã lưu trên máy chủ, "Dùng" sẽ bỏ thay đổi.') : null,
      ...Array.from({ length: gameData.housing.rules.layout_slots }, (_, i) => {
        const slot = i + 1;
        const info = getLayouts().find((l) => l.slot === slot);
        const name = h('input', { type: 'text', maxlength: 40, value: info?.name ?? '', placeholder: `Bố cục ${slot}`, 'aria-label': `Tên bố cục ${slot}` });
        const button = (text, cls, disabled, run) => {
          const b = h('button', { type: 'button', class: `btn btn-small ${cls}`, disabled }, text);
          b.addEventListener('click', async () => {
            b.disabled = true;
            await run();
            b.disabled = false;
          });
          return b;
        };
        return h('div', { class: 'layout-row' }, name,
          button('Lưu vào', '', false, () => hooks.save(slot, name.value)),
          button('Dùng', 'btn-primary', !info, () => hooks.load(slot)),
          h('span', { class: 'shop-desc' }, info ? `${info.count} món · ${new Date(info.saved_at).toLocaleString('vi-VN')}` : 'Trống'));
      }),
      h('p', { class: 'shop-desc' }, 'Dùng bố cục: đồ đang bày được cất vào kho rồi bày lại. Món không còn trong kho sẽ được bỏ qua.')),
  });
}
