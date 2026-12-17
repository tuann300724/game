// Các cửa sổ lối sống: túi đồ, cửa hàng, chọn hạt giống. Sổ sưu tầm cá nằm ở fishBook.js.
import { audio } from '../systems/audio.js';
import { drawChibiPreview, lookOf } from '../systems/chibi.js';
import { itemIcon } from '../systems/icons.js';
import { vitals } from '../systems/vitals.js';
import { h } from './dom.js';
import { trackCards } from './expTracks.js';
import { gearViews } from './gearViews.js';
import { kg, loadBar } from './loadBar.js';
import { createWardrobeView } from './wardrobePanel.js';
import { closePanel, openPanel } from './panel.js';

const fmt = new Intl.NumberFormat('vi-VN');

/** Độ tươi của một loại cá trong túi, gom theo mức: "Tươi roi rói ×2, Ươn ×1". */
function freshText(units) {
  const count = new Map();
  for (const u of units) count.set(u.state, (count.get(u.state) ?? 0) + 1);
  return count.size === 1 ? units[0].state : [...count].reverse().map(([state, n]) => `${state} ×${n}`).join(', ');
}

function itemCard(gameData, entry, extra) {
  const { units } = entry;
  const weight = units ? units.reduce((sum, u) => sum + u.kg, 0) : gameData.items[entry.item_code].weight * entry.quantity;
  return h(
    'div',
    { class: 'item-card', title: entry.name },
    h('img', { src: itemIcon(entry.item_code, gameData), alt: '' }),
    h('span', { class: 'item-qty' }, `×${entry.quantity}`),
    h('span', { class: 'item-name' }, entry.name),
    h('span', { class: 'item-sub' }, kg(weight)),
    units && h('span', { class: `item-fresh${units[0].freshness < 0.4 ? ' stale' : ''}` }, freshText(units)),
    extra,
  );
}

const BAG_TABS = [
  { id: 'all', icon: '🎒', label: 'Tất cả' },
  { id: 'levels', icon: '⭐', label: 'Cấp độ' },
  { id: 'clothes', icon: '👕', label: 'Quần áo' },
  { id: 'seed', icon: '🌱', label: 'Hạt giống' },
  { id: 'crop', icon: '🥕', label: 'Nông sản' },
  { id: 'fish', icon: '🐟', label: 'Cá' },
  { id: 'bait', icon: '🪱', label: 'Mồi câu' },
  { id: 'treasure', icon: '💎', label: 'Báu vật' },
  { id: 'gear', icon: '🧰', label: 'Dụng cụ vườn' },
  { id: 'medicine', icon: '💊', label: 'Thuốc' },
];
const PREVIEW_DIRS = ['down', 'left', 'up', 'right'];
// Nhớ tab và hướng xoay giữa các lần mở túi (vd. sau khi ăn, túi được mở lại)
export const bagView = { tab: 'all', dir: 0 };
const NO_COUNT = new Set(['clothes', 'levels']);

/**
 * Túi đồ: nhân vật xem trước bên trái, ba loại kinh nghiệm + đồ phân loại theo tab bên phải (có cả quần áo để mặc).
 * @param {(itemCode: string) => Promise<void>} [onUse] ăn nông sản hoặc dùng thuốc
 * @param {(ch: object) => void} onWorn báo cảnh chơi khi vừa thay đồ
 */
export function openInventoryPanel(gameData, character, items, onUse, onWorn) {
  let ch = character;
  const panel = openPanel({ title: '🎒 Túi đồ', content: h('div'), wide: true });

  const canvas = h('canvas', { class: 'bag-avatar-canvas', width: 288, height: 336, role: 'img', 'aria-label': `Nhân vật ${ch.name}` });
  const drawPreview = () => drawChibiPreview(canvas, lookOf(ch), PREVIEW_DIRS[bagView.dir]);
  const rotateBtn = (label, icon, delta) => {
    const b = h('button', { type: 'button', class: 'btn btn-round bag-rotate-btn', 'aria-label': label }, icon);
    b.addEventListener('click', () => {
      audio.click();
      bagView.dir = (bagView.dir + delta + PREVIEW_DIRS.length) % PREVIEW_DIRS.length;
      drawPreview();
    });
    return b;
  };
  const nameEl = h('div', { class: 'bag-avatar-name' });
  const subEl = h('div', { class: 'bag-avatar-sub' });
  const aside = h(
    'aside',
    { class: 'bag-avatar' },
    h('div', { class: 'bag-avatar-stage' }, canvas),
    nameEl,
    subEl,
    h('div', { class: 'bag-rotate' }, rotateBtn('Xoay trái', '↺', -1), rotateBtn('Xoay phải', '↻', 1)),
  );
  const main = h('section', { class: 'bag-main' });

  const clothes = () => createWardrobeView(gameData, {
    character: () => ch,
    onWorn: (next) => {
      ch = next;
      onWorn(next);
      drawPreview();
    },
  });

  const bagMain = () => {
    const { load } = vitals.current;
    const counts = { all: items.length };
    for (const e of items) counts[e.category] = (counts[e.category] || 0) + 1;
    const tabs = h(
      'div',
      { class: 'bag-tabs', role: 'tablist', 'aria-label': 'Phân loại đồ' },
      BAG_TABS.map((t) => {
        const b = h(
          'button',
          { type: 'button', class: 'bag-tab', role: 'tab', 'aria-selected': String(bagView.tab === t.id) },
          `${t.icon} ${t.label}`,
          NO_COUNT.has(t.id) ? null : h('span', { class: 'bag-tab-count' }, String(counts[t.id] || 0)),
        );
        b.addEventListener('click', () => {
          audio.click();
          bagView.tab = t.id;
          render();
        });
        return b;
      }),
    );
    const shown = bagView.tab === 'all' ? items : items.filter((e) => e.category === bagView.tab);
    const cards = shown.map((e) => {
      let extra = null;
      if (onUse && (e.category === 'crop' || e.category === 'medicine')) {
        const { base, per_price: perPrice, max } = gameData.food;
        const gain = Math.floor(Math.min(max, base + (e.sell_price || 0) * perPrice));
        const med = gameData.medicines.medicines.find((m) => `med_${m.id}` === e.item_code);
        const useBtn = h('button', { type: 'button', class: 'btn btn-small item-eat-btn', title: med?.desc }, med ? 'Dùng' : `🍽️ Ăn (+${gain}⚡)`);
        useBtn.addEventListener('click', async () => {
          useBtn.disabled = true;
          await onUse(e.item_code);
          useBtn.disabled = false;
        });
        extra = useBtn;
      }
      return itemCard(gameData, e, extra);
    });
    let emptyText = 'Chưa có món nào thuộc loại này.';
    if (!items.length) emptyText = 'Túi trống trơn. Đi câu cá hoặc trồng cây thôi!';
    return h(
      'div',
      {},
      h('div', { class: 'section-title' }, `${load.name} (${items.length} loại)`),
      loadBar(load, 'Khối lượng mang theo', gameData.carry.load.heavy_from),
      load.heavy ? h('p', { class: 'shop-desc' }, 'Túi đang nặng nên bạn đi chậm và tốn thể lực hơn. Cất bớt vào tủ ở nhà nhé.') : null,
      tabs,
      bagView.tab === 'clothes' ? clothes() : bagView.tab === 'levels' ? trackCards(ch) : shown.length ? h('div', { class: 'item-grid' }, cards) : h('p', { class: 'empty' }, emptyText),
    );
  };

  function render() {
    nameEl.textContent = ch.name;
    subEl.textContent = `Cấp ${ch.level} · ${fmt.format(ch.coins)} xu · ${ch.rod_name}`;
    main.replaceChildren(bagMain());
    drawPreview();
  }

  panel.setContent(h('div', { class: 'bag-layout' }, aside, main));
  render();
}

/**
 * Cửa hàng. ctx cung cấp dữ liệu mới nhất và các hành động (đều trả Promise).
 * @param {object} gameData
 * @param {object} shop cấu hình tiệm từ data/shops.json
 * @param {{character: () => object, items: () => object[], shelf: () => object, sell: Function}} ctx shelf: giá thu mua và hàng bày hôm nay
 */
export function openShopPanel(gameData, shop, ctx) {
  let tab = 'sell';
  const panel = openPanel({ title: `🛍️ ${shop.name}`, content: h('div'), wide: true });

  const run = async (btn, fn) => {
    btn.disabled = true;
    try {
      await fn();
    } finally {
      render();
    }
  };

  const tabs = () => {
    const list = [];
    list.push(['sell', 'Bán']);
    if (shop.sells_rods) {
      const shown = new Set(ctx.shelf().items.map((i) => i.category));
      for (const c of shop.categories) if (shown.has(c.id)) list.push([c.id, c.name]);
      list.push(['repair', 'Sửa cần']);
    }
    return h(
      'div',
      { class: 'tabs tabs-wide', role: 'tablist' },
      list.map(([id, label]) => {
        const b = h('button', { type: 'button', class: `tab${tab === id ? ' active' : ''}`, role: 'tab' }, label);
        b.addEventListener('click', () => {
          audio.click();
          tab = id;
          render();
        });
        return b;
      }),
    );
  };

  const sellView = () => {
    const { buy_mult: mult, wanted, min_freshness: minFresh } = ctx.shelf();
    const sellable = ctx.items().filter((i) => shop.buys_categories.includes(i.category) && i.item_code in mult);
    const notice = wanted.length
      ? h('p', { class: 'shop-desc sell-note' }, `Hôm nay bếp cần: ${wanted.map((w) => w.name).join(', ')}. Trả ×${String(shop.wanted.mult).replace('.', ',')} giá chợ, chỉ nhận cá còn tươi.`)
      : null;
    /** Tiền nhận được cho qty món: cá tính từng con, con kém tươi bán trước (như server). */
    const worth = (e, qty) => {
      const each = (e.units ?? []).slice(0, qty).map((u) => u.value);
      while (each.length < qty) each.push(e.sell_price);
      return each.reduce((sum, v) => sum + Math.floor(v * mult[e.item_code] + 0.5), 0);
    };
    const note = (e) => {
      const m = mult[e.item_code];
      const swing = !wanted.length && Math.abs(m - 1) >= 0.01 ? ` · ${m > 1 ? '▲' : '▼'} ${Math.round(Math.abs(m - 1) * 100)}%` : '';
      if (!e.units) return `${fmt.format(worth(e, 1))} xu / 1${swing}`;
      return `${kg(e.units.reduce((sum, u) => sum + u.kg, 0))} · ${freshText(e.units)}${swing}`;
    };
    if (!sellable.length) {
      if (notice) return h('div', {}, notice, h('p', { class: 'empty' }, 'Bạn chưa có con nào bếp đang cần.'));
      return h('p', { class: 'empty' },
        shop.buys_categories.includes('fish') ? 'Bạn chưa có con cá nào để bán.' : 'Bạn chưa có nông sản nào để bán.');
    }

    const rowStates = sellable.map((e) => ({
      item: e,
      checked: false,
      qty: e.quantity,
      maxQty: e.quantity,
    }));

    const selectAllInput = h('input', { type: 'checkbox', class: 'sell-checkbox' });
    const summaryText = h('span', { class: 'sell-summary' }, 'Chọn mục muốn bán');
    const sellSelectedBtn = h('button', { type: 'button', class: 'btn btn-primary btn-small', disabled: true }, 'Bán đã chọn');

    const syncToolbar = () => {
      const picked = rowStates.filter((r) => r.checked);
      const totalCoins = picked.reduce((sum, r) => sum + worth(r.item, r.qty), 0);
      const totalCount = picked.reduce((sum, r) => sum + r.qty, 0);
      selectAllInput.checked = picked.length === rowStates.length && rowStates.length > 0;
      selectAllInput.indeterminate = picked.length > 0 && picked.length < rowStates.length;
      if (picked.length) {
        summaryText.textContent = `Đã chọn ${picked.length}/${rowStates.length} loại (${totalCount} món)`;
        sellSelectedBtn.textContent = `Bán đã chọn · ${fmt.format(totalCoins)} xu`;
        sellSelectedBtn.disabled = false;
      } else {
        summaryText.textContent = 'Chọn từng món hoặc Chọn tất cả';
        sellSelectedBtn.textContent = 'Bán đã chọn';
        sellSelectedBtn.disabled = true;
      }
    };

    const rowEls = rowStates.map((st) => {
      const e = st.item;
      const check = h('input', { type: 'checkbox', class: 'sell-checkbox', 'aria-label': `Chọn ${e.name}` });
      const minus = h('button', { type: 'button', class: 'btn-qty', 'aria-label': 'Giảm' }, '−');
      const plus = h('button', { type: 'button', class: 'btn-qty', 'aria-label': 'Tăng' }, '+');
      const qtyEl = h('span', { class: 'qty-num' }, String(st.qty));
      const sellBtn = h('button', { type: 'button', class: 'btn btn-primary btn-small' });

      const syncRow = () => {
        qtyEl.textContent = String(st.qty);
        minus.disabled = st.qty <= 1;
        plus.disabled = st.qty >= st.maxQty;
        sellBtn.textContent = `Bán · ${fmt.format(worth(e, st.qty))} xu`;
        check.checked = st.checked;
        syncToolbar();
      };

      check.addEventListener('change', () => {
        audio.pop();
        st.checked = check.checked;
        syncToolbar();
      });
      minus.addEventListener('click', () => {
        audio.pop();
        st.qty = Math.max(1, st.qty - 1);
        syncRow();
      });
      plus.addEventListener('click', () => {
        audio.pop();
        st.qty = Math.min(st.maxQty, st.qty + 1);
        syncRow();
      });
      sellBtn.addEventListener('click', () => run(sellBtn, () => ctx.sell({ [e.item_code]: st.qty })));
      syncRow();

      return {
        syncRow,
        el: h(
          'div',
          { class: 'shop-row sell-row' },
          check,
          h('img', { src: itemIcon(e.item_code, gameData), alt: '' }),
          h(
            'div',
            { class: 'shop-info' },
            h('div', { class: 'shop-name' }, `${e.name} ×${e.quantity}`),
            h('div', { class: 'shop-desc' }, note(e), e.units && minFresh > e.units[0].freshness ? h('b', { class: 'warn' }, ' · có con ươn, bếp không nhận') : null),
          ),
          h('div', { class: 'qty-box' }, minus, qtyEl, plus),
          sellBtn,
        ),
      };
    });

    selectAllInput.addEventListener('change', () => {
      audio.pop();
      const next = selectAllInput.checked;
      for (const st of rowStates) st.checked = next;
      for (const r of rowEls) r.syncRow();
    });

    sellSelectedBtn.addEventListener('click', () =>
      run(sellSelectedBtn, () => ctx.sell(Object.fromEntries(rowStates.filter((r) => r.checked).map((r) => [r.item.item_code, r.qty])))),
    );

    syncToolbar();

    const toolbar = h(
      'div',
      { class: 'sell-toolbar' },
      h('label', { class: 'sell-select-all' }, selectAllInput, h('span', {}, 'Chọn tất cả')),
      summaryText,
      sellSelectedBtn,
    );

    return h('div', { class: 'sell-wrap' }, notice, toolbar, h('div', { class: 'shop-list' }, rowEls.map((r) => r.el)));
  };

  const gear = gearViews(gameData, ctx, run);

  function render() {
    const ch = ctx.character();
    panel.setContent(
      h(
        'div',
        {},
        h('div', { class: 'shop-coins' }, h('span', { class: 'coin-icon', 'aria-hidden': 'true' }), `${fmt.format(ch.coins)} xu`),
        tabs(),
        (gear[tab] ?? sellView)(),
      ),
    );
  }
  render();
}

/**
 * Chọn hạt giống để gieo.
 * @param {(cropId: string) => void} onPick
 * @param {(gearId: string) => void} onGear đặt vòi phun, chong chóng xuống ô trống
 */
export function openSeedPicker(gameData, items, character, onPick, onGear) {
  const seeds = items.filter((i) => i.category === 'seed');
  const farming = character.skills.farming.level;
  const content = seeds.length
    ? h(
        'div',
        { class: 'item-grid' },
        seeds.map((e) => {
          const crop = gameData.crops.crops.find((c) => `seed_${c.id}` === e.item_code);
          const locked = crop && farming < crop.min_farming_level;
          const btn = h('button', { type: 'button', class: 'item-card item-pick', disabled: locked },
            h('img', { src: itemIcon(e.item_code, gameData), alt: '' }),
            h('span', { class: 'item-qty' }, `×${e.quantity}`),
            h('span', { class: 'item-name' }, crop ? crop.name : e.name),
            h('span', { class: 'item-sub' }, locked ? `🔒 Cấp ${crop.min_farming_level}` : `${crop?.grow_minutes} phút`),
          );
          btn.addEventListener('click', () => {
            closePanel();
            onPick(crop.id);
          });
          return btn;
        }),
      )
    : h('p', { class: 'empty' }, 'Bạn hết hạt giống rồi. Ghé quầy cạnh cổng vườn hoặc Tạp Hóa Làng để mua nhé!');
  const placed = gameData.garden.gear.filter((g) => g.radius && items.some((i) => i.item_code === `gear_${g.id}` && i.quantity > 0));
  const gear = placed.length
    ? [h('div', { class: 'section-title' }, 'Đặt dụng cụ xuống ô này'), h('div', { class: 'plant-actions' }, placed.map((g) => h('button', { type: 'button', class: 'btn btn-small plant-gear', title: g.desc, onclick: () => {
      closePanel();
      onGear(g.id);
    } }, h('img', { src: itemIcon(`gear_${g.id}`, gameData), alt: '' }), g.name)))]
    : null;
  openPanel({ title: '🌱 Chọn hạt giống', content: h('div', {}, content, gear) });
}
