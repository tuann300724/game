// Các cửa sổ lối sống: túi đồ, sổ sưu tầm cá, cửa hàng, chọn hạt giống.
import { audio } from '../systems/audio.js';
import { fishIcon, itemIcon } from '../systems/icons.js';
import { h } from './dom.js';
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
    h('img', { src: itemIcon(entry.item_code, gameData, 48), alt: '' }),
    h('span', { class: 'item-qty' }, `×${entry.quantity}`),
    h('span', { class: 'item-name' }, entry.name),
    extra,
  );
}

/** Túi đồ + kỹ năng. */
export function openInventoryPanel(gameData, character, items) {
  const content = h(
    'div',
    {},
    h('div', { class: 'section-title' }, `Kỹ năng · Cần câu: ${character.rod_name}`),
    skillBars(character),
    h('div', { class: 'section-title' }, `Túi đồ (${items.length} loại)`),
    items.length
      ? h('div', { class: 'item-grid' }, items.map((e) => itemCard(gameData, e)))
      : h('p', { class: 'empty' }, 'Túi trống trơn. Đi câu cá hoặc trồng cây thôi!'),
  );
  openPanel({ title: '🎒 Túi đồ', content });
}

/** Sổ sưu tầm cá. */
export function openCollectionPanel(gameData, book) {
  const rarities = gameData.fish.rarities;
  const locNames = Object.fromEntries(Object.entries(gameData.fish.locations).map(([k, v]) => [k, v.name]));
  const cards = book.fish.map((f) => {
    const r = rarities[f.rarity];
    const weather = f.weather.length ? f.weather.map((w) => (w === 'rain' ? '🌧️ mưa' : '☀️ nắng')).join(', ') : 'mọi thời tiết';
    return h(
      'div',
      { class: `fish-card${f.caught ? '' : ' fish-unknown'}` },
      h('img', { src: fishIcon(f.color, 64, !f.caught), alt: '' }),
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
  let tab = shop.sells_seeds ? 'buy' : 'sell';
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
    if (shop.sells_seeds) list.push(['buy', 'Mua hạt giống']);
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

  const buyView = () => {
    const ch = ctx.character();
    const farming = ch.skills.farming.level;
    const rows = gameData.crops.crops.map((crop) => {
      const code = `seed_${crop.id}`;
      const item = gameData.items[code];
      const locked = farming < crop.min_farming_level;
      let qty = 1;
      const qtyEl = h('span', { class: 'qty' }, '1');
      const minus = h('button', { type: 'button', class: 'btn btn-round btn-mini', 'aria-label': 'Bớt' }, '−');
      const plus = h('button', { type: 'button', class: 'btn btn-round btn-mini', 'aria-label': 'Thêm' }, '+');
      const buyBtn = h('button', { type: 'button', class: 'btn btn-primary btn-small' }, `Mua · ${item.buy_price} xu`);
      const sync = () => {
        qtyEl.textContent = String(qty);
        buyBtn.textContent = `Mua · ${fmt.format(item.buy_price * qty)} xu`;
        buyBtn.disabled = locked || item.buy_price * qty > ch.coins;
      };
      minus.addEventListener('click', () => {
        qty = Math.max(1, qty - 1);
        sync();
      });
      plus.addEventListener('click', () => {
        qty = Math.min(99, qty + 1);
        sync();
      });
      buyBtn.addEventListener('click', () => run(buyBtn, () => ctx.buy(code, qty)));
      sync();
      return h(
        'div',
        { class: `shop-row${locked ? ' locked' : ''}` },
        h('img', { src: itemIcon(code, gameData, 40), alt: '' }),
        h(
          'div',
          { class: 'shop-info' },
          h('div', { class: 'shop-name' }, item.name),
          h('div', { class: 'shop-desc' },
            locked
              ? `🔒 Cần Làm nông cấp ${crop.min_farming_level}`
              : `Lớn trong ${crop.grow_minutes} phút · bán ${crop.sell_price} xu/quả`),
        ),
        locked ? null : h('div', { class: 'qty-box' }, minus, qtyEl, plus),
        buyBtn,
      );
    });
    return h('div', { class: 'shop-list' }, rows);
  };

  const sellView = () => {
    const sellable = ctx.items().filter((i) => shop.buys_categories.includes(i.category));
    if (!sellable.length) {
      return h('p', { class: 'empty' },
        shop.buys_categories.includes('fish') ? 'Bạn chưa có con cá nào để bán.' : 'Bạn chưa có nông sản nào để bán.');
    }
    return h(
      'div',
      { class: 'shop-list' },
      sellable.map((e) => {
        const one = h('button', { type: 'button', class: 'btn btn-small' }, `Bán 1 · ${e.sell_price} xu`);
        const all = h('button', { type: 'button', class: 'btn btn-primary btn-small' },
          `Bán hết · ${fmt.format(e.sell_price * Math.min(99, e.quantity))} xu`);
        one.addEventListener('click', () => run(one, () => ctx.sell(e.item_code, 1)));
        all.addEventListener('click', () => run(all, () => ctx.sell(e.item_code, Math.min(99, e.quantity))));
        return h(
          'div',
          { class: 'shop-row' },
          h('img', { src: itemIcon(e.item_code, gameData, 40), alt: '' }),
          h('div', { class: 'shop-info' }, h('div', { class: 'shop-name' }, `${e.name} ×${e.quantity}`)),
          one,
          all,
        );
      }),
    );
  };

  const rodView = () => {
    const ch = ctx.character();
    const rods = gameData.fish.rods;
    const next = rods[ch.rod_level];
    const fishing = ch.skills.fishing.level;
    const btn = h('button', { type: 'button', class: 'btn btn-primary' }, next ? `Nâng cấp · ${fmt.format(next.price)} xu` : 'Đã tối đa');
    btn.disabled = !next || fishing < next.required_fishing_level || ch.coins < next.price;
    btn.addEventListener('click', () => run(btn, () => ctx.upgradeRod()));
    return h(
      'div',
      { class: 'rod-view' },
      h('div', { class: 'rod-list' },
        rods.map((r) =>
          h('div', { class: `rod-card${r.level === ch.rod_level ? ' current' : ''}${r.level < ch.rod_level ? ' owned' : ''}` },
            h('div', { class: 'shop-name' }, `${r.level === ch.rod_level ? '🎣 ' : ''}${r.name}`),
            h('div', { class: 'shop-desc' },
              `Cá cắn sau ${r.bite_seconds[0]}–${r.bite_seconds[1]} giây · vùng xanh ${Math.round(r.zone_size * 100)}% · ` +
              `cá hiếm ×${r.rarity_bonus.rare}, huyền thoại ×${r.rarity_bonus.legendary}`),
            r.level > 1 ? h('div', { class: 'shop-desc' }, `Cần Câu cá cấp ${r.required_fishing_level} · ${fmt.format(r.price)} xu`) : null,
          ),
        ),
      ),
      next && fishing < next.required_fishing_level
        ? h('p', { class: 'form-error' }, `Kỹ năng Câu cá của bạn mới cấp ${fishing}.`)
        : null,
      btn,
    );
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
            h('img', { src: itemIcon(e.item_code, gameData, 48), alt: '' }),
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
    : h('p', { class: 'empty' }, 'Bạn hết hạt giống rồi. Ghé Tiệm Tạp Hóa ở làng để mua nhé!');
  openPanel({ title: '🌱 Chọn hạt giống', content });
}
