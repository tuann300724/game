// Các cửa sổ lối sống: túi đồ, sổ sưu tầm cá, cửa hàng, chọn hạt giống.
import { audio } from '../systems/audio.js';
import { drawChibiPreview, lookOf } from '../systems/chibi.js';
import { fishIcon, itemIcon, rodIcon } from '../systems/icons.js';
import { vitals } from '../systems/vitals.js';
import { h } from './dom.js';
import { kg, loadBar } from './loadBar.js';
import { createWardrobeView } from './wardrobePanel.js';
import { closePanel, openPanel } from './panel.js';

const fmt = new Intl.NumberFormat('vi-VN');

function hoursText(hours) {
  if (hours.some(([a, b]) => a === 0 && b === 24)) return 'Cả ngày';
  return hours.map(([a, b]) => `${a}h–${b}h`).join(', ');
}

function skillBars(character) {
  return h(
    'div',
    { class: 'skill-list' },
    Object.entries(character.skills).map(([code, s]) => {
      const pct = s.exp_to_next ? Math.min(100, (s.exp / s.exp_to_next) * 100) : 100;
      return h(
        'div',
        { class: 'skill-row' },
        h('span', { class: 'skill-icon', 'aria-hidden': 'true' }, code === 'fishing' ? '🎣' : '🌾'),
        h('span', { class: 'skill-name' }, `${s.name} · Cấp ${s.level}`),
        h('div', { class: 'skill-bar' }, h('div', { class: 'skill-fill', style: { width: `${pct}%` } })),
        h('span', { class: 'skill-exp' }, s.exp_to_next ? `${s.exp}/${s.exp_to_next}` : 'Tối đa'),
      );
    }),
  );
}

function itemCard(gameData, entry, extra) {
  return h(
    'div',
    { class: 'item-card', title: entry.name },
    h('img', { src: itemIcon(entry.item_code, gameData), alt: '' }),
    h('span', { class: 'item-qty' }, `×${entry.quantity}`),
    h('span', { class: 'item-name' }, entry.name),
    h('span', { class: 'item-sub' }, kg(gameData.items[entry.item_code].weight * entry.quantity)),
    extra,
  );
}

const BAG_TABS = [
  { id: 'all', icon: '🎒', label: 'Tất cả' },
  { id: 'clothes', icon: '👕', label: 'Quần áo' },
  { id: 'seed', icon: '🌱', label: 'Hạt giống' },
  { id: 'crop', icon: '🥕', label: 'Nông sản' },
  { id: 'fish', icon: '🐟', label: 'Cá' },
  { id: 'medicine', icon: '💊', label: 'Thuốc' },
];
const PREVIEW_DIRS = ['down', 'left', 'up', 'right'];
// Nhớ tab và hướng xoay giữa các lần mở túi (vd. sau khi ăn, túi được mở lại)
const bagView = { tab: 'all', dir: 0 };

/**
 * Túi đồ: nhân vật xem trước bên trái, kỹ năng + đồ phân loại theo tab bên phải (có cả quần áo để mặc).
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
          t.id === 'clothes' ? null : h('span', { class: 'bag-tab-count' }, String(counts[t.id] || 0)),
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
      h('div', { class: 'section-title' }, `Kỹ năng · Cần câu: ${ch.rod_name}`),
      skillBars(ch),
      h('div', { class: 'section-title' }, `${load.name} (${items.length} loại)`),
      loadBar(load, 'Khối lượng mang theo', gameData.carry.load.heavy_from),
      load.heavy ? h('p', { class: 'shop-desc' }, 'Túi đang nặng nên bạn đi chậm và tốn thể lực hơn. Cất bớt vào tủ ở nhà nhé.') : null,
      tabs,
      bagView.tab === 'clothes' ? clothes() : shown.length ? h('div', { class: 'item-grid' }, cards) : h('p', { class: 'empty' }, emptyText),
    );
  };

  function render() {
    nameEl.textContent = ch.name;
    subEl.textContent = `Cấp ${ch.level} · ${fmt.format(ch.coins)} xu`;
    main.replaceChildren(bagMain());
    drawPreview();
  }

  panel.setContent(h('div', { class: 'bag-layout' }, aside, main));
  render();
}

/** Sổ sưu tầm cá. */
export function openCollectionPanel(gameData, book) {
  const rarities = gameData.fish.rarities;
  const locNames = Object.fromEntries(Object.entries(gameData.fish.locations).map(([k, v]) => [k, v.name]));
  const cards = book.fish.map((f) => {
    const r = rarities[f.rarity];
    const weather = f.weather.length ? f.weather.map((w) => ({ rain: '🌧️ mưa', snow: '🌨️ tuyết', cold_wind: '🌬️ gió lạnh' }[w] ?? '☀️ nắng')).join(', ') : 'mọi thời tiết';
    return h(
      'div',
      { class: `fish-card${f.caught ? '' : ' fish-unknown'}` },
      h('img', { src: fishIcon(f.id, f.color, !f.caught), alt: '' }),
      h('div', { class: 'fish-name' }, f.name),
      h('span', { class: 'rarity-tag', style: { background: r.color } }, r.name),
      f.caught
        ? h('div', { class: 'fish-meta' }, `Đã câu ${f.count} · kỷ lục ${f.best_size} cm`)
        : h('div', { class: 'fish-meta' }, 'Chưa câu được'),
      h(
        'div',
        { class: 'fish-hint' },
        `📍 ${f.locations.map((l) => locNames[l]).join(', ')} · 🕒 ${hoursText(f.hours)} · ${weather}`,
        f.min_rod_level > 1 ? ` · cần câu cấp ${f.min_rod_level}+` : '',
      ),
    );
  });
  const pct = Math.round((book.caught / book.total) * 100);
  const content = h(
    'div',
    {},
    h('div', { class: 'book-progress' }, h('div', { class: 'skill-fill', style: { width: `${pct}%` } })),
    h('p', { class: 'book-count' }, `Đã sưu tầm ${book.caught}/${book.total} loài`),
    h('div', { class: 'fish-grid' }, cards),
  );
  openPanel({ title: '📖 Sổ sưu tầm cá', content, wide: true });
}

/**
 * Cửa hàng. ctx cung cấp dữ liệu mới nhất và các hành động (đều trả Promise).
 * @param {object} gameData
 * @param {object} shop cấu hình tiệm từ data/shops.json
 * @param {{character: () => object, items: () => object[], buy: Function, sell: Function, upgradeRod: Function}} ctx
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
    if (shop.sells_rods) list.push(['rod', 'Cần câu']);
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
    const sellable = ctx.items().filter((i) => shop.buys_categories.includes(i.category));
    if (!sellable.length) {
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
      const totalCoins = picked.reduce((sum, r) => sum + r.item.sell_price * r.qty, 0);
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
        sellBtn.textContent = `Bán · ${fmt.format(e.sell_price * st.qty)} xu`;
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
            h('div', { class: 'shop-desc' }, `${fmt.format(e.sell_price)} xu / 1`),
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

    return h('div', { class: 'sell-wrap' }, toolbar, h('div', { class: 'shop-list' }, rowEls.map((r) => r.el)));
  };

  const rodView = () => {
    const ch = ctx.character();
    const rods = gameData.fish.rods;
    const next = rods[ch.rod_level];
    const fishing = ch.skills.fishing.level;

    const statusBar = h(
      'div',
      { class: 'rod-status-bar' },
      h('span', {}, `🎣 Kỹ năng Câu cá: `, h('strong', {}, `Cấp ${fishing}`)),
      h('span', {}, `Đang dùng: `, h('strong', {}, ch.rod_name)),
    );

    const cards = rods.map((r) => {
      const isCurrent = r.level === ch.rod_level;
      const isOwned = r.level < ch.rod_level;
      const isNext = next && r.level === next.level;

      let badgeText = `Cấp ${r.level}`;
      let badgeClass = 'rod-badge';
      if (isCurrent) {
        badgeText = '✓ Đang dùng';
        badgeClass += ' is-current';
      } else if (isOwned) {
        badgeText = 'Đã sở hữu';
        badgeClass += ' is-owned';
      } else if (isNext && fishing >= r.required_fishing_level && ch.coins >= r.price) {
        badgeText = 'Sẵn sàng nâng!';
        badgeClass += ' is-ready';
      } else {
        badgeText = `🔒 Cần Câu cá cấp ${r.required_fishing_level}`;
        badgeClass += ' is-locked';
      }

      let footer;
      if (isCurrent) {
        footer = h('div', { class: 'rod-foot-tag current' }, '✓ Đang trang bị');
      } else if (isOwned) {
        footer = h('div', { class: 'rod-foot-tag owned' }, 'Đã mở khóa');
      } else if (isNext) {
        const needSkill = fishing < r.required_fishing_level;
        const needCoins = ch.coins < r.price;
        const label = needSkill
          ? `🔒 Cần Câu cá cấp ${r.required_fishing_level}`
          : needCoins
            ? `Thiếu xu (${fmt.format(r.price)} xu)`
            : `Nâng cấp · ${fmt.format(r.price)} xu`;
        const btn = h('button', { type: 'button', class: 'btn btn-primary btn-small rod-upgrade-btn' }, label);
        btn.disabled = needSkill || needCoins;
        btn.addEventListener('click', () => run(btn, () => ctx.upgradeRod()));
        footer = btn;
      } else {
        footer = h('div', { class: 'rod-foot-tag locked' }, `${fmt.format(r.price)} xu · Mở sau cần cấp ${r.level - 1}`);
      }

      return h(
        'div',
        { class: `rod-card${isCurrent ? ' current' : ''}${isOwned ? ' owned' : ''}${isNext ? ' next' : ''}` },
        h('div', { class: 'rod-card-top' }, h('span', { class: 'rod-tier' }, `Cấp ${r.level}`), h('span', { class: badgeClass }, badgeText)),
        h('div', { class: 'rod-art-wrap' }, h('img', { class: 'rod-art', src: rodIcon(r.level), alt: r.name })),
        h('div', { class: 'rod-name' }, r.name),
        h(
          'div',
          { class: 'rod-stats' },
          h('span', { class: 'rod-stat' }, `⏱ ${r.bite_seconds[0]}–${r.bite_seconds[1]}s`),
          h('span', { class: 'rod-stat' }, `🟩 ${Math.round(r.zone_size * 100)}%`),
          h('span', { class: 'rod-stat' }, `✨ Hiếm ×${r.rarity_bonus.rare}`),
          h('span', { class: 'rod-stat' }, `🌟 H.Thoại ×${r.rarity_bonus.legendary}`),
        ),
        h('div', { class: 'rod-card-foot' }, footer),
      );
    });

    return h('div', { class: 'rod-view' }, statusBar, h('div', { class: 'rod-list' }, cards));
  };

  function render() {
    const ch = ctx.character();
    panel.setContent(
      h(
        'div',
        {},
        h('div', { class: 'shop-coins' }, h('span', { class: 'coin-icon', 'aria-hidden': 'true' }), `${fmt.format(ch.coins)} xu`),
        tabs(),
        tab === 'buy' ? buyView() : tab === 'rod' ? rodView() : sellView(),
      ),
    );
  }
  render();
}

/**
 * Chọn hạt giống để gieo.
 * @param {(cropId: string) => void} onPick
 */
export function openSeedPicker(gameData, items, character, onPick) {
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
    : h('p', { class: 'empty' }, 'Bạn hết hạt giống rồi. Ghé Tạp Hóa Làng ở làng để mua nhé!');
  openPanel({ title: '🌱 Chọn hạt giống', content });
}
