// Kho đồ ở nhà: hai ngăn (túi và tủ). Bấm hoặc kéo thả để chuyển; server kiểm tra khối lượng, số ô và quyền sở hữu.
import { api } from '../api/client.js';
import { audio } from '../systems/audio.js';
import { itemIcon } from '../systems/icons.js';
import { vitals } from '../systems/vitals.js';
import { h } from './dom.js';
import { kg, loadBar } from './loadBar.js';
import { openPanel } from './panel.js';
import { toast } from './toast.js';

const SORTS = { type: 'Theo loại', name: 'Theo tên', weight: 'Nặng nhất', quantity: 'Nhiều nhất' };
const AMOUNTS = [[1, '1 món'], [10, '10 món'], [Infinity, 'Tất cả']];
// Nhớ lựa chọn giữa các lần mở kho
const prefs = { sort: 'type', amount: Infinity };

/** Bỏ dấu để gõ "ca rot" cũng tìm ra "Cà rốt". */
const plain = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('đ', 'd').trim();

/**
 * @param {object} gameData
 * @param {number} placedId món nội thất vừa mở
 */
export function openStoragePanel(gameData, placedId) {
  const { load: rules } = gameData.carry;
  const order = Object.keys(gameData.items);
  let containers = [];
  let bag = []; // [{item_code, quantity}]
  let current = null;
  let query = '';
  let dragged = null;
  const body = h('div', { class: 'stash' }, h('p', { class: 'empty' }, 'Đang mở tủ…'));
  openPanel({ title: '📦 Kho đồ', content: body, wide: true });

  const box = () => containers.find((c) => c.id === current) ?? containers[0];
  const qtyIn = (list, code) => list.find((i) => i.item_code === code)?.quantity ?? 0;
  /** Bên nhận còn chứa được bao nhiêu món này (chỉ để khỏi gửi số quá tay, server vẫn kiểm tra lại). */
  const roomFor = (load, list, code) => {
    const { stack } = gameData.items[code]; // cá to xếp được ít con hơn mỗi ô
    const spare = (stack - (qtyIn(list, code) % stack)) % stack;
    const bySlot = spare + Math.max(0, load.max_slots - load.slots) * stack;
    return Math.max(0, Math.min(bySlot, Math.floor((load.max_weight - load.weight) / gameData.items[code].weight + 1e-6)));
  };

  const act = async (fn) => {
    if (body.inert) return;
    const focus = document.activeElement?.getAttribute('aria-label')?.split(',')[0];
    body.inert = true;
    try {
      const res = await fn();
      containers = res.storage.containers;
      for (const c of res.inventory) bag = [...bag.filter((i) => i.item_code !== c.item_code), ...(c.quantity > 0 ? [c] : [])];
      vitals.set(res.character.vitals);
      audio.pop();
      toast(res.message, 'success', 1600);
    } catch (err) {
      audio.fail();
      toast(err.message, 'error', 2800);
    } finally {
      body.inert = false;
      render();
      // Giữ chỗ cho người dùng bàn phím
      if (focus) [...panes.querySelectorAll('.item-pick')].find((x) => x.getAttribute('aria-label').split(',')[0] === focus)?.focus({ preventScroll: true });
    }
  };

  const move = (direction, code) => {
    const store = direction === 'store';
    const c = box();
    const have = qtyIn(store ? bag : c.items, code);
    const room = store ? roomFor(c, c.items, code) : roomFor(vitals.current.load, bag, code);
    // Hết chỗ thì vẫn gửi 1 món để nhận đúng lý do từ server
    return act(() => api.storageTransfer(c.id, direction, code, Math.max(1, Math.min(prefs.amount, have, room))));
  };

  const compare = {
    type: (a, b) => order.indexOf(a.item_code) - order.indexOf(b.item_code),
    name: (a, b) => gameData.items[a.item_code].name.localeCompare(gameData.items[b.item_code].name, 'vi'),
    weight: (a, b) => b.quantity * gameData.items[b.item_code].weight - a.quantity * gameData.items[a.item_code].weight,
    quantity: (a, b) => b.quantity - a.quantity,
  };

  // Dùng div thay vì button vì Firefox không cho kéo thả <button>
  const card = (direction, { item_code: code, quantity }) => {
    const item = gameData.items[code];
    return h('div', {
      class: 'item-card item-pick',
      role: 'button',
      tabindex: 0,
      draggable: 'true',
      'aria-label': `${direction === 'store' ? 'Cất' : 'Lấy'} ${item.name}, có ${quantity}`,
      onclick: () => move(direction, code),
      onkeydown: (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        move(direction, code);
      },
      ondragstart: (e) => {
        dragged = { direction, code };
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', item.name);
      },
      ondragend: () => {
        dragged = null;
      },
    },
    h('img', { src: itemIcon(code, gameData), alt: '', draggable: 'false' }),
    h('span', { class: 'item-qty' }, `×${quantity}`),
    h('span', { class: 'item-name' }, item.name),
    h('span', { class: 'item-sub' }, kg(item.weight * quantity)));
  };

  /** Một ngăn: direction là chiều chuyển khi bấm vào món trong ngăn đó. */
  const pane = (direction, title, load, list, action) => {
    const q = plain(query);
    const shown = list.filter((i) => plain(gameData.items[i.item_code].name).includes(q)).sort(compare[prefs.sort]);
    const accepts = () => dragged && dragged.direction !== direction;
    const el = h('section', {
      class: 'stash-pane',
      'aria-label': title,
      ondragover: (e) => {
        if (!accepts()) return;
        e.preventDefault();
        el.classList.add('drop');
      },
      ondragleave: (e) => {
        if (!el.contains(e.relatedTarget)) el.classList.remove('drop');
      },
      ondrop: (e) => {
        e.preventDefault();
        el.classList.remove('drop');
        if (accepts()) move(dragged.direction, dragged.code);
      },
    },
    h('div', { class: 'stash-head' }, h('h3', {}, title), action),
    loadBar(load, `Sức chứa ${title}`, direction === 'store' ? rules.heavy_from : 1),
    shown.length
      ? h('div', { class: 'item-grid' }, shown.map((i) => card(direction, i)))
      : h('p', { class: 'empty' }, list.length ? 'Không có món nào khớp.' : 'Đang trống.'));
    return el;
  };

  const tabs = h('div', { class: 'bag-tabs', role: 'tablist', 'aria-label': 'Chọn tủ' });
  const panes = h('div', { class: 'stash-panes' });
  const search = h('input', { type: 'search', placeholder: 'Tìm đồ…', 'aria-label': 'Tìm đồ', oninput: () => {
    query = search.value;
    render();
  } });
  const sort = h('select', { 'aria-label': 'Sắp xếp', onchange: () => {
    prefs.sort = sort.value;
    render();
  } }, Object.entries(SORTS).map(([id, label]) => h('option', { value: id, selected: id === prefs.sort }, label)));
  const amount = h('div', { class: 'stash-amount', role: 'group', 'aria-label': 'Mỗi lần chuyển' }, h('span', {}, 'Mỗi lần chuyển:'),
    AMOUNTS.map(([n, label]) => h('button', { type: 'button', class: 'chip', onclick: () => {
      prefs.amount = n;
      audio.click();
      render();
    } }, label)));

  function render() {
    if (!containers.length) {
      body.replaceChildren(h('p', { class: 'empty' }, 'Chưa mở được kho, thử lại sau nhé.'));
      return;
    }
    const c = box();
    current = c.id;
    const seen = {};
    tabs.hidden = containers.length < 2;
    tabs.replaceChildren(...containers.map((x) => {
      seen[x.name] = (seen[x.name] ?? 0) + 1;
      return h('button', { type: 'button', class: 'bag-tab', role: 'tab', 'aria-selected': String(x === c), onclick: () => {
        audio.click();
        current = x.id;
        render();
      } }, seen[x.name] > 1 ? `${x.name} ${seen[x.name]}` : x.name, h('span', { class: 'bag-tab-count' }, `${Math.round((x.weight / x.max_weight) * 100)}%`));
    }));
    [...amount.querySelectorAll('button')].forEach((b, i) => {
      const on = AMOUNTS[i][0] === prefs.amount;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const { load } = vitals.current;
    panes.replaceChildren(
      pane('store', load.name, load, bag,
        h('button', { type: 'button', class: 'btn btn-primary btn-small', disabled: !bag.length, onclick: () => act(() => api.storeAll(c.id)) }, 'Cất tất cả')),
      pane('take', c.name, c, c.items));
    if (!body.contains(panes)) {
      body.replaceChildren(tabs, h('div', { class: 'filter-row' }, search, sort), amount,
        h('p', { class: 'shop-desc' }, 'Bấm vào món đồ hoặc kéo sang ngăn bên kia để chuyển.'), panes);
    }
  }

  Promise.all([api.storage(), api.inventory()]).then(([st, inv]) => {
    containers = st.storage.containers;
    current = containers.find((c) => c.placed_id === placedId)?.id ?? null;
    bag = inv.items.map(({ item_code, quantity }) => ({ item_code, quantity }));
    vitals.set(inv.character.vitals);
    render();
  }).catch((err) => {
    toast(err.message, 'error');
    render();
  });
}
