// Giao diện chế độ trang trí trong nhà: thanh công cụ, ngăn kho nội thất, bảng sàn/tường/ánh sáng, bảng bố cục.
import { audio } from '../systems/audio.js';
import { furnitureIcon } from '../systems/furnitureArt.js';
import { h } from './dom.js';
import { closePanel, openPanel } from './panel.js';
import { placementName } from './housePanels.js';

function tool(icon, label, onClick, extra = '') {
  const b = h('button', { type: 'button', class: `decor-tool ${extra}`, title: label, 'aria-label': label },
    h('span', { 'aria-hidden': 'true' }, icon), h('small', {}, label));
  b.addEventListener('click', () => {
    audio.click();
    onClick();
  });
  return b;
}

/** Thanh công cụ dưới đáy. handlers: storage, styles, layouts, rotate, store, undo, redo, cancel, save */
export function createDecorToolbar(handlers) {
  const undo = tool('↶', 'Hoàn tác', handlers.undo);
  const redo = tool('↷', 'Làm lại', handlers.redo);
  const rotate = tool('⟳', 'Xoay (R)', handlers.rotate);
  const store = tool('📦', 'Cất', handlers.store);
  const save = tool('💾', 'Lưu', handlers.save, 'decor-save');
  const el = h('div', { class: 'decor-bar', role: 'toolbar', 'aria-label': 'Công cụ trang trí' },
    tool('🧺', 'Kho đồ', handlers.storage),
    tool('🎨', 'Sàn & tường', handlers.styles),
    tool('🗂️', 'Bố cục', handlers.layouts),
    rotate, store, undo, redo,
    tool('✖', 'Hủy', handlers.cancel),
    save);
  return {
    el,
    update({ canUndo, canRedo, hasSelection, dirty, saving }) {
      undo.disabled = !canUndo;
      redo.disabled = !canRedo;
      rotate.disabled = !hasSelection;
      store.disabled = !hasSelection;
      save.disabled = !dirty || saving;
      save.classList.toggle('dirty', dirty);
    },
  };
}

/**
 * Ngăn kho nội thất (bên phải): tìm kiếm + lọc danh mục, bấm để cầm đồ ra đặt.
 * @param {() => Record<string, number>} getStorage
 * @param {(furnitureId: string) => void} onPick
 */
export function createStorageDrawer(gameData, getStorage, onPick, onClose) {
  const fc = gameData.furniture;
  const filter = { q: '', cat: 'all' };
  const search = h('input', { type: 'search', placeholder: 'Tìm trong kho…', 'aria-label': 'Tìm trong kho' });
  const list = h('div', { class: 'drawer-list' });
  const cats = h('div', { class: 'chip-row' }, [['all', 'Tất cả'], ...Object.entries(fc.categories).filter(([id]) => id !== 'vuon')].map(([id, name]) => {
    const b = h('button', { type: 'button', class: `chip${id === 'all' ? ' active' : ''}` }, name);
    b.addEventListener('click', () => {
      filter.cat = id;
      cats.querySelectorAll('.chip').forEach((x) => x.classList.toggle('active', x === b));
      render();
    });
    return b;
  }));
  search.addEventListener('input', () => {
    filter.q = search.value.trim().toLowerCase();
    render();
  });
  const close = h('button', { type: 'button', class: 'btn btn-round btn-mini', 'aria-label': 'Đóng kho' }, '✕');
  close.addEventListener('click', onClose);
  const el = h('aside', { class: 'decor-drawer panel', 'aria-label': 'Kho nội thất' },
    h('div', { class: 'modal-head' }, h('h2', {}, '🧺 Kho nội thất'), close), search, cats, list);

  function render() {
    const storage = getStorage();
    const items = fc.items.filter((f) => f.placement !== 'garden' && (storage[f.id] ?? 0) > 0
      && (filter.cat === 'all' || f.category === filter.cat)
      && (!filter.q || f.name.toLowerCase().includes(filter.q)));
    list.replaceChildren(...(items.length ? items.map((f) => {
      const b = h('button', { type: 'button', class: 'item-card item-pick', title: f.name },
        h('img', { src: furnitureIcon(f, 48), alt: '' }),
        h('span', { class: 'item-qty' }, `×${storage[f.id]}`),
        h('span', { class: 'item-name' }, f.name),
        h('span', { class: 'item-sub' }, `${f.size[0]}×${f.size[1]} · ${placementName(f.placement)}`));
      b.addEventListener('click', () => {
        audio.pop();
        onPick(f.id);
      });
      return b;
    }) : [h('p', { class: 'empty' }, 'Kho trống. Mua nội thất ở Xưởng Mộc trong làng nhé!')]));
  }
  render();
  return { el, render };
}

/** Bảng đổi sàn, giấy dán tường, ánh sáng, bật/tắt đèn (áp vào bản nháp, Lưu mới ghi lên server). */
export function openStylePanel(gameData, interior, onChange) {
  const hs = gameData.housing;
  const group = (title, list, field) => h('div', {},
    h('div', { class: 'section-title' }, title),
    h('div', { class: 'style-grid' }, list.map((o) => {
      const b = h('button', { type: 'button', class: `style-chip${interior[field] === o.id ? ' active' : ''}`, title: o.name },
        h('span', { class: `style-swatch pat-${o.pattern ?? 'plain'}`, style: { '--c': o.color ?? o.tint, '--a': o.accent ?? o.tint } }),
        h('small', {}, o.name));
      b.addEventListener('click', () => {
        audio.pop();
        interior[field] = o.id;
        b.parentElement.querySelectorAll('.style-chip').forEach((x) => x.classList.toggle('active', x === b));
        onChange({ ...interior });
      });
      return b;
    })));
  const lights = h('button', { type: 'button', class: 'btn btn-small' }, interior.lights_on ? '💡 Đang bật đèn' : '🌑 Đang tắt đèn');
  lights.addEventListener('click', () => {
    audio.click();
    interior.lights_on = !interior.lights_on;
    lights.textContent = interior.lights_on ? '💡 Đang bật đèn' : '🌑 Đang tắt đèn';
    onChange({ ...interior });
  });
  openPanel({
    title: '🎨 Sàn, tường & ánh sáng',
    content: h('div', {},
      group('Sàn nhà', hs.floor_styles, 'floor_style'),
      group('Giấy dán tường', hs.wallpapers, 'wallpaper'),
      group('Ánh sáng', hs.lighting.map((l) => ({ ...l, color: l.tint })), 'lighting'),
      h('div', { class: 'section-title' }, 'Đèn trong nhà'), lights,
      h('p', { class: 'shop-desc' }, 'Thay đổi chỉ được ghi lại khi bạn bấm 💾 Lưu.')),
  });
}

/**
 * Bảng bố cục (slot): lưu bố cục đang có trên server, hoặc tải một bố cục.
 * @param {{save: (slot: number, name: string) => Promise<void>, load: (slot: number) => Promise<void>, dirty: boolean}} hooks
 */
export function openLayoutsPanel(gameData, layouts, hooks) {
  const n = gameData.housing.rules.layout_slots;
  const rows = Array.from({ length: n }, (_, i) => {
    const slot = i + 1;
    const info = layouts.find((l) => l.slot === slot);
    const name = h('input', { type: 'text', maxlength: 40, value: info?.name ?? '', placeholder: `Bố cục ${slot}`, 'aria-label': `Tên bố cục ${slot}` });
    const saveBtn = h('button', { type: 'button', class: 'btn btn-small' }, '💾 Lưu vào đây');
    const loadBtn = h('button', { type: 'button', class: 'btn btn-primary btn-small', disabled: !info }, '📥 Dùng');
    saveBtn.addEventListener('click', async () => {
      saveBtn.disabled = true;
      await hooks.save(slot, name.value);
      closePanel();
    });
    loadBtn.addEventListener('click', async () => {
      loadBtn.disabled = true;
      await hooks.load(slot);
      closePanel();
    });
    return h('div', { class: 'layout-row' },
      h('div', { class: 'layout-info' }, h('b', {}, `Slot ${slot}`),
        h('span', { class: 'shop-desc' }, info ? `${info.count} món · ${new Date(info.saved_at).toLocaleString('vi-VN')}` : 'Trống')),
      name, saveBtn, loadBtn);
  });
  openPanel({
    title: '🗂️ Bố cục đã lưu',
    content: h('div', {},
      hooks.dirty ? h('p', { class: 'form-error' }, 'Bạn có thay đổi chưa lưu. "Lưu vào đây" ghi bố cục đã lưu trên máy chủ; "Dùng" sẽ bỏ thay đổi chưa lưu.') : null,
      h('p', { class: 'shop-desc' }, 'Dùng bố cục: mọi món đang bày được cất vào kho rồi bày lại theo bố cục. Món không còn trong kho sẽ được bỏ qua.'),
      ...rows),
  });
}
