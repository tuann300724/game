// Cửa sổ nhà ở: mua lô, menu nhà, nâng cấp, trang trí ngoại thất, cửa hàng nội thất, bạn bè, sổ lưu bút.
import { api } from '../api/client.js';
import { audio } from '../systems/audio.js';
import { furnitureIcon } from '../systems/furnitureArt.js';
import { housePreview } from '../systems/houseArt.js';
import { h } from './dom.js';
import { closePanel, openPanel } from './panel.js';
import { toast } from './toast.js';

const fmt = new Intl.NumberFormat('vi-VN');

function btn(label, cls, onClick, attrs = {}) {
  const b = h('button', { type: 'button', class: `btn ${cls}`, ...attrs }, label);
  b.addEventListener('click', () => {
    audio.click();
    onClick(b);
  });
  return b;
}

function rarityTag(gameData, rarity) {
  const r = gameData.furniture.rarities[rarity];
  return h('span', { class: 'rarity-tag', style: { background: r.color } }, r.name);
}

function templateCard(gameData, tpl, lotW, colors, footer) {
  return h(
    'div',
    { class: 'house-card' },
    h('img', { src: housePreview(tpl.style, lotW, colors, 140), alt: '' }),
    h('div', { class: 'shop-name' }, tpl.name),
    h('div', { class: 'shop-desc' }, tpl.description),
    h('div', { class: 'house-specs' },
      h('span', {}, `📐 ${tpl.room[0]}×${tpl.room[1]} ô${tpl.floors > 1 ? ` · ${tpl.floors} tầng` : ''}`),
      h('span', {}, `🛋️ ${tpl.furniture_limit} món`),
      h('span', {}, `🌷 ${tpl.garden_slots} ô vườn`),
      h('span', {}, `⭐ Cấp ${tpl.required_level}+`),
    ),
    footer,
  );
}

/** Xem lô đất đang bán và chọn mẫu nhà để mua. */
export function openLotPanel(gameData, lot, character, hasHouse, onBuy) {
  const d = gameData.housing.defaults;
  const cards = gameData.housing.templates.map((tpl) => {
    const lacks = character.level < tpl.required_level ? `Cần cấp ${tpl.required_level}` : character.coins < tpl.price ? 'Chưa đủ xu' : null;
    const b = btn(`Mua · ${fmt.format(tpl.price)} xu`, 'btn-primary btn-small', (el) => {
      el.disabled = true;
      onBuy(tpl.id).finally(() => {
        el.disabled = false;
      });
    });
    b.disabled = Boolean(lacks) || hasHouse;
    return templateCard(gameData, tpl, lot.w, d, h('div', { class: 'house-buy' }, b, lacks ? h('span', { class: 'form-error' }, lacks) : null));
  });
  openPanel({
    title: `🏡 Lô đất số ${lot.index + 1}`,
    wide: true,
    content: h(
      'div',
      {},
      hasHouse
        ? h('p', { class: 'form-error' }, 'Mỗi cư dân chỉ sở hữu một căn nhà. Bạn có thể nâng cấp nhà hiện tại.')
        : h('p', { class: 'subtitle' }, 'Chọn một mẫu nhà có sẵn để dọn vào ở ngay. Nhà có thể nâng cấp sau, nội thất được giữ nguyên.'),
      h('div', { class: 'house-grid' }, cards),
    ),
  });
}

/** Menu nhà của tôi. */
export function openHouseMenu(gameData, lot, actions) {
  const house = lot.house;
  const tpl = gameData.housing.templates.find((t) => t.id === house.template_id);
  openPanel({
    title: `🏠 ${house.sign_text || tpl.name}`,
    content: h(
      'div',
      { class: 'house-menu' },
      h('div', { class: 'house-stats' },
        h('span', {}, `✨ Độ đẹp ${fmt.format(house.beauty_score)}`),
        h('span', {}, `🏷️ ${tpl.name}`),
      ),
      btn('🚪 Vào nhà', 'btn-primary btn-block', () => {
        closePanel();
        actions.enter();
      }),
      h('div', { class: 'menu-row' },
        btn('🎨 Trang trí ngoài nhà', '', () => {
          closePanel();
          actions.exterior();
        }),
        btn('⬆️ Nâng cấp nhà', '', () => {
          closePanel();
          actions.upgrade();
        }),
      ),
      h('p', { class: 'hint' }, '🏝️ Nhà nằm trên đảo riêng — chỉ mình bạn vào được. Bạn bè ở Sảnh chính có thể đứng gần bạn và bấm “Ngắm đảo” để xem đảo (chỉ xem).'),
    ),
  });
}

export function openUpgradePanel(gameData, lot, character, onUpgrade) {
  const house = lot.house;
  const cur = gameData.housing.templates.find((t) => t.id === house.template_id);
  const ratio = gameData.housing.rules.upgrade_refund_ratio;
  const options = gameData.housing.templates.filter((t) => t.tier > cur.tier);
  const content = options.length
    ? h('div', { class: 'house-grid' }, options.map((tpl) => {
        const cost = Math.max(0, tpl.price - Math.floor(cur.price * ratio));
        const lacks = character.level < tpl.required_level ? `Cần cấp ${tpl.required_level}` : character.coins < cost ? 'Chưa đủ xu' : null;
        const b = btn(`Nâng cấp · ${fmt.format(cost)} xu`, 'btn-primary btn-small', (el) => {
          el.disabled = true;
          onUpgrade(tpl.id).finally(() => {
            el.disabled = false;
          });
        });
        b.disabled = Boolean(lacks);
        return templateCard(gameData, tpl, lot.w, house, h('div', { class: 'house-buy' }, b, lacks ? h('span', { class: 'form-error' }, lacks) : null));
      }))
    : h('p', { class: 'empty' }, 'Nhà của bạn đã là loại lớn nhất rồi!');
  openPanel({
    title: '⬆️ Nâng cấp nhà',
    wide: true,
    content: h('div', {},
      h('p', { class: 'subtitle' }, `Được trừ ${Math.round(ratio * 100)}% giá nhà cũ. Nội thất giữ nguyên, món nào không vừa sẽ vào kho.`),
      content),
  });
}

/**
 * Trang trí ngoại thất: màu tường/mái, hàng rào, hộp thư, biển tên, vườn — có xem trước trực tiếp.
 * @param {{preview: (state: object) => void, save: (state: object) => Promise<boolean>, cancel: () => void}} hooks
 */
export function openExteriorEditor(gameData, lot, storage, hooks) {
  const hs = gameData.housing;
  const house = lot.house;
  const tpl = hs.templates.find((t) => t.id === house.template_id);
  const catalog = Object.fromEntries(gameData.furniture.items.map((f) => [f.id, f]));
  const state = {
    wall_color: house.wall_color,
    roof_color: house.roof_color,
    fence_style: house.fence_style,
    mailbox_style: house.mailbox_style,
    sign_text: house.sign_text,
    garden: Array.from({ length: tpl.garden_slots }, (_, i) => house.garden.find((g) => g.slot === i)?.furniture_id ?? null),
  };
  // Kho khả dụng cho vườn = kho + đồ đang ở vườn
  const avail = { ...storage };
  for (const g of house.garden) avail[g.furniture_id] = (avail[g.furniture_id] ?? 0) + 1;
  let saved = false;

  const push = () => hooks.preview({ ...house, ...state, garden: state.garden.map((f, slot) => (f ? { slot, furniture_id: f } : null)).filter(Boolean) });

  const swatches = (list, field) =>
    h('div', { class: 'swatches' }, list.map((c) => {
      const b = h('button', { type: 'button', class: 'swatch', title: c.name, 'aria-label': c.name, style: { background: c.hex }, 'aria-pressed': String(state[field] === c.hex.toLowerCase()) });
      b.addEventListener('click', () => {
        audio.pop();
        state[field] = c.hex.toLowerCase();
        b.parentElement.querySelectorAll('.swatch').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        push();
      });
      return b;
    }));
  const choices = (list, field) =>
    h('div', { class: 'chip-row' }, list.map((o) => {
      const b = h('button', { type: 'button', class: `chip${state[field] === o.id ? ' active' : ''}` }, o.name);
      b.addEventListener('click', () => {
        audio.pop();
        state[field] = o.id;
        b.parentElement.querySelectorAll('.chip').forEach((x) => x.classList.toggle('active', x === b));
        push();
      });
      return b;
    }));

  const sign = h('input', { type: 'text', maxlength: hs.rules.sign_max_length, value: state.sign_text, placeholder: 'vd: Tổ Ấm Của Mèo' });
  sign.addEventListener('input', () => {
    state.sign_text = sign.value;
    push();
  });

  const gardenItems = gameData.furniture.items.filter((f) => f.placement === 'garden');
  const gardenRow = h('div', { class: 'garden-slots' });
  const renderGarden = () => {
    const used = {};
    state.garden.forEach((f) => f && (used[f] = (used[f] ?? 0) + 1));
    gardenRow.replaceChildren(...state.garden.map((fid, slot) => {
      const sel = h('select', { 'aria-label': `Ô vườn ${slot + 1}` },
        h('option', { value: '' }, '— Trống —'),
        gardenItems
          .filter((f) => f.id === fid || (avail[f.id] ?? 0) - (used[f.id] ?? 0) > 0)
          .map((f) => h('option', { value: f.id, selected: f.id === fid }, `${f.name} (${(avail[f.id] ?? 0) - (used[f.id] ?? 0) + (f.id === fid ? 1 : 0)})`)));
      sel.addEventListener('change', () => {
        state.garden[slot] = sel.value || null;
        renderGarden();
        push();
      });
      return h('label', { class: 'garden-slot' },
        fid ? h('img', { src: furnitureIcon(catalog[fid], 40), alt: '' }) : h('span', { class: 'garden-empty' }, '🌱'),
        sel);
    }));
  };
  renderGarden();

  const saveBtn = btn('💾 Lưu ngoại thất', 'btn-primary btn-block', async (b) => {
    b.disabled = true;
    if (await hooks.save({ ...state })) {
      saved = true;
      closePanel();
    }
    b.disabled = false;
  });

  openPanel({
    title: '🎨 Trang trí ngoài nhà',
    onClose: () => {
      if (!saved) hooks.cancel();
    },
    content: h('div', { class: 'exterior-editor' },
      h('div', { class: 'section-title' }, 'Màu tường'), swatches(hs.wall_colors, 'wall_color'),
      h('div', { class: 'section-title' }, 'Màu mái'), swatches(hs.roof_colors, 'roof_color'),
      h('div', { class: 'section-title' }, 'Hàng rào'), choices(hs.fence_styles, 'fence_style'),
      h('div', { class: 'section-title' }, 'Hộp thư'), choices(hs.mailbox_styles, 'mailbox_style'),
      h('label', { class: 'field' }, h('span', {}, 'Biển tên nhà'), sign),
      h('div', { class: 'section-title' }, `Vườn trước nhà (${tpl.garden_slots} ô) — mua đồ sân vườn ở Xưởng Mộc`),
      gardenRow,
      saveBtn,
    ),
  });
  push();
}

/** Cửa hàng nội thất (Xưởng Mộc) với tìm kiếm và bộ lọc. */
export function openFurnitureShop(gameData, ctx) {
  const fc = gameData.furniture;
  const filter = { q: '', category: 'all', style: 'all', rarity: 'all' };
  const panel = openPanel({ title: '🪑 Xưởng Mộc — Nội thất', wide: true, content: h('div') });
  const search = h('input', { type: 'search', placeholder: 'Tìm đồ nội thất…', 'aria-label': 'Tìm kiếm' });
  search.addEventListener('input', () => {
    filter.q = search.value.trim().toLowerCase();
    renderList();
  });
  const select = (field, options, label) => {
    const s = h('select', { 'aria-label': label }, h('option', { value: 'all' }, label), Object.entries(options).map(([id, v]) => h('option', { value: id }, typeof v === 'string' ? v : v.name)));
    s.addEventListener('change', () => {
      filter[field] = s.value;
      renderList();
    });
    return s;
  };
  const cats = h('div', { class: 'chip-row' },
    [['all', 'Tất cả'], ...Object.entries(fc.categories)].map(([id, name]) => {
      const b = h('button', { type: 'button', class: `chip${id === 'all' ? ' active' : ''}` }, name);
      b.addEventListener('click', () => {
        filter.category = id;
        cats.querySelectorAll('.chip').forEach((x) => x.classList.toggle('active', x === b));
        renderList();
      });
      return b;
    }));
  const coins = h('div', { class: 'shop-coins' });
  const list = h('div', { class: 'furn-grid' });

  function renderList() {
    const ch = ctx.character();
    const storage = ctx.storage();
    coins.replaceChildren(h('span', { class: 'coin-icon', 'aria-hidden': 'true' }), `${fmt.format(ch.coins)} xu`);
    const items = fc.items.filter((f) =>
      (filter.category === 'all' || f.category === filter.category) &&
      (filter.style === 'all' || f.style === filter.style) &&
      (filter.rarity === 'all' || f.rarity === filter.rarity) &&
      (!filter.q || f.name.toLowerCase().includes(filter.q)));
    list.replaceChildren(...(items.length ? items.map((f) => {
      const locked = ch.level < f.min_level;
      const b = btn(locked ? `🔒 Cấp ${f.min_level}` : `${fmt.format(f.price)} xu`, 'btn-primary btn-small', async (el) => {
        el.disabled = true;
        await ctx.buy(f.id);
        renderList();
      });
      b.disabled = locked || ch.coins < f.price;
      return h('div', { class: 'furn-card' },
        h('img', { src: furnitureIcon(f, 64), alt: '' }),
        h('div', { class: 'shop-name' }, f.name),
        h('div', { class: 'furn-tags' }, rarityTag(gameData, f.rarity), h('span', { class: 'style-tag' }, fc.styles[f.style])),
        h('div', { class: 'shop-desc' }, `${f.size[0]}×${f.size[1]} ô · ${placementName(f.placement)}${storage[f.id] ? ` · kho: ${storage[f.id]}` : ''}`),
        b);
    }) : [h('p', { class: 'empty' }, 'Không có món nào khớp bộ lọc.')]));
  }

  panel.setContent(h('div', {},
    coins,
    h('div', { class: 'filter-row' }, search, select('style', fc.styles, 'Mọi phong cách'), select('rarity', fc.rarities, 'Mọi độ hiếm')),
    cats,
    list));
  renderList();
}

export function placementName(p) {
  return { floor: 'đặt sàn', rug: 'thảm', wall: 'treo tường', tabletop: 'để bàn', garden: 'sân vườn' }[p] ?? p;
}

/** Bạn bè: danh sách, lời mời, thêm bạn theo tên. */
export async function openFriendsPanel() {
  const panel = openPanel({ title: '👥 Bạn bè', content: h('p', { class: 'empty' }, 'Đang tải…') });
  const render = async () => {
    let data;
    try {
      data = await api.friends();
    } catch (err) {
      panel.setContent(h('p', { class: 'form-error' }, err.message));
      return;
    }
    const name = h('input', { type: 'text', placeholder: 'Tên nhân vật', maxlength: 32 });
    const add = btn('Gửi lời mời', 'btn-primary btn-small', async () => {
      try {
        toast((await api.requestFriend(name.value)).message, 'success');
        render();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    const row = (f, extra) => h('div', { class: 'friend-row' }, h('span', {}, f.name), extra);
    panel.setContent(h('div', {},
      h('div', { class: 'filter-row' }, name, add),
      data.incoming.length ? h('div', { class: 'section-title' }, 'Lời mời đang chờ') : null,
      ...data.incoming.map((f) => row(f, btn('Đồng ý', 'btn-small', async () => {
        await api.acceptFriend(f.request_id);
        render();
      }))),
      h('div', { class: 'section-title' }, `Bạn bè (${data.friends.length})`),
      data.friends.length ? null : h('p', { class: 'empty' }, 'Chưa có bạn nào. Mời hàng xóm làm quen nhé!'),
      ...data.friends.map((f) => row(f, btn('Xóa', 'btn-small', async () => {
        await api.removeFriend(f.character_id);
        render();
      }))),
      data.outgoing.length ? h('div', { class: 'section-title' }, 'Đã gửi lời mời') : null,
      ...data.outgoing.map((f) => row(f, h('span', { class: 'shop-desc' }, 'đang chờ…'))),
    ));
  };
  render();
}

/** Sổ lưu bút của một căn nhà. */
export async function openGuestbook(houseId, canWrite) {
  const panel = openPanel({ title: '📖 Sổ lưu bút', content: h('p', { class: 'empty' }, 'Đang tải…') });
  const render = async () => {
    let data;
    try {
      data = await api.guestbook(houseId);
    } catch (err) {
      panel.setContent(h('p', { class: 'form-error' }, err.message));
      return;
    }
    const text = h('textarea', { maxlength: 140, rows: 2, placeholder: 'Để lại lời nhắn dễ thương…' });
    const send = btn('Gửi', 'btn-primary btn-small', async (b) => {
      b.disabled = true;
      try {
        await api.postGuestbook(houseId, text.value);
        audio.success();
        render();
      } catch (err) {
        toast(err.message, 'error');
        b.disabled = false;
      }
    });
    panel.setContent(h('div', {},
      canWrite ? h('div', { class: 'guestbook-form' }, text, send) : null,
      data.entries.length ? null : h('p', { class: 'empty' }, 'Chưa có lời nhắn nào.'),
      ...data.entries.map((e) => h('div', { class: 'guest-entry' },
        h('div', { class: 'guest-head' }, h('b', {}, e.author), h('span', {}, new Date(e.created_at).toLocaleString('vi-VN')),
          e.can_delete ? btn('✕', 'btn-mini btn-round', async () => {
            await api.deleteGuestbook(e.id);
            render();
          }, { 'aria-label': 'Xóa lời nhắn' }) : null),
        h('p', {}, e.message))),
    ));
  };
  render();
}
