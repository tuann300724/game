// Cửa sổ nhà ở: mua lô, menu nhà, nâng cấp, trang trí ngoại thất, cửa hàng nội thất, bạn bè, sổ lưu bút.
import { api } from '../api/client.js';
import { audio } from '../systems/audio.js';
import { furnitureIcon } from '../systems/furnitureArt.js';
import { itemIcon } from '../systems/icons.js';
import { housePreview } from '../systems/houseArt.js';
import { h } from './dom.js';
import { planView } from './housePlan.js';
import { closePanel, openPanel } from './panel.js';
import { profileLink } from './profilePanel.js';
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
      h('span', {}, `📐 ${tpl.floors.reduce((n, f) => n + f.rooms.length, 0)} phòng${tpl.floors.length > 1 ? ` · ${tpl.floors.length} tầng` : ''}`),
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
  const levels = gameData.housing.access_levels;
  const access = levels.map((a) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(a.id === house.access) }, a.name));
  const mark = (id) => access.forEach((b, i) => {
    b.classList.toggle('active', levels[i].id === id);
    b.setAttribute('aria-pressed', String(levels[i].id === id));
  });
  access.forEach((b, i) => b.addEventListener('click', async () => {
    audio.click();
    access.forEach((x) => { x.disabled = true; });
    if (await actions.setAccess(levels[i].id)) mark(levels[i].id);
    access.forEach((x) => { x.disabled = false; });
  }));
  mark(house.access);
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
      h('div', { class: 'section-title' }, 'Ai được vào nhà?'),
      h('div', { class: 'chip-row', role: 'group', 'aria-label': 'Ai được vào nhà' }, access),
      btn('👥 Bạn bè', '', () => actions.friends()),
      h('p', { class: 'hint' }, '🏠 Khách chỉ xem, ngồi nghỉ, trò chuyện, thả tim và viết lưu bút; không mở được kho hay dời đồ của bạn.'),
    ),
  });
}

/** Xem trước nâng cấp: sơ đồ nhà mới, món nào về phòng nào, món nào vào kho; bấm xác nhận mới đổi. */
function openUpgradePreview(gameData, tpl, plan, lacks, back, onUpgrade) {
  const catalog = Object.fromEntries(gameData.furniture.items.map((f) => [f.id, f]));
  const rooms = new Map();
  for (const k of plan.kept) rooms.set(k.to, [...(rooms.get(k.to) ?? []), k]);
  const chips = (list) => h('div', { class: 'preview-items' }, list.map((k) => h('span', { title: `${catalog[k.furniture_id].name}: ${k.from}${k.to ? ` → ${k.to}` : ' → kho'}` },
    h('img', { src: furnitureIcon(catalog[k.furniture_id], 32), alt: catalog[k.furniture_id].name }))));
  const ok = btn(`Nâng cấp · ${fmt.format(plan.cost)} xu`, 'btn-primary', (el) => {
    el.disabled = true;
    onUpgrade(tpl.id).finally(() => {
      el.disabled = false;
    });
  });
  ok.disabled = Boolean(lacks);
  openPanel({
    title: `Xem trước: ${tpl.name}`,
    wide: true,
    content: h('div', { class: 'upgrade-preview' },
      h('div', { class: 'preview-plans' }, tpl.floors.map((f, i) => h('figure', {}, planView(gameData.housing, tpl, i, { width: 120 }), h('figcaption', {}, f.name)))),
      h('p', { class: 'subtitle' }, `Giữ lại ${plan.kept.length} món, ${plan.stored.length ? `${plan.stored.length} món hết chỗ sẽ vào kho` : 'không món nào phải cất kho'}. Tối đa ${plan.furniture_limit} món.`),
      [...rooms].map(([name, list]) => h('div', { class: 'preview-room' }, h('b', {}, `${name} (${list.length})`), chips(list))),
      plan.stored.length ? h('div', { class: 'preview-room preview-stored' }, h('b', {}, `Vào kho (${plan.stored.length})`), chips(plan.stored)) : null,
      lacks ? h('p', { class: 'form-error' }, lacks) : null,
      h('div', { class: 'menu-row preview-actions' }, btn('Quay lại', '', back), ok)),
  });
}

/** Chọn nông sản hoặc cá trong túi để nấu ở bếp. */
export async function openCookPanel(gameData, onCook) {
  let items;
  try {
    items = (await api.inventory()).items.filter((i) => i.quantity > 0 && ['crop', 'fish'].includes(gameData.items[i.item_code]?.category));
  } catch (err) {
    toast(err.message, 'error');
    return;
  }
  openPanel({
    title: '🍲 Nấu món ấm',
    content: h('div', {},
      h('p', { class: 'subtitle' }, 'Món nóng hồi thể lực nhiều hơn ăn sống và làm ấm người. Mỗi lần nấu dùng một món.'),
      items.length ? h('div', { class: 'sheet-grid' }, items.map((i) => {
        const b = h('button', { type: 'button', class: 'item-card item-pick', dataset: { id: i.item_code } },
          h('img', { src: itemIcon(i.item_code, gameData), alt: '' }),
          h('span', { class: 'item-qty' }, `×${i.quantity}`),
          h('span', { class: 'item-name' }, gameData.items[i.item_code].name));
        b.addEventListener('click', () => {
          closePanel();
          onCook(i.item_code);
        });
        return b;
      })) : h('p', { class: 'empty' }, 'Túi chưa có nông sản hay cá. Đi trồng rau hoặc câu cá rồi quay lại nhé!')),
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
        const b = btn(`Xem trước · ${fmt.format(cost)} xu`, 'btn-primary btn-small', async (el) => {
          el.disabled = true;
          try {
            openUpgradePreview(gameData, tpl, await api.upgradePreview(tpl.id), lacks, () => openUpgradePanel(gameData, lot, character, onUpgrade), onUpgrade);
          } catch (err) {
            toast(err.message, 'error');
            el.disabled = false;
          }
        });
        return templateCard(gameData, tpl, lot.w, house, h('div', { class: 'house-buy' }, b, lacks ? h('span', { class: 'form-error' }, lacks) : null));
      }))
    : h('p', { class: 'empty' }, 'Nhà của bạn đã là loại lớn nhất rồi!');
  openPanel({
    title: '⬆️ Nâng cấp nhà',
    wide: true,
    content: h('div', {},
      h('p', { class: 'subtitle' }, `Được trừ ${Math.round(ratio * 100)}% giá nhà cũ. Đồ được dời sang phòng cùng loại, món nào hết chỗ thì vào kho. Bấm Xem trước để xem từng món.`),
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
    const items = fc.items.filter((f) => !f.found_only &&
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
        h('div', { class: 'shop-desc' }, `${f.size[0]}×${f.size[1]} ô · ${placementName(f.placement)}${f.storage ? ` · chứa ${f.storage.max_kg} kg` : ''}${storage[f.id] ? ` · đang có ${storage[f.id]}` : ''}`),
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

/**
 * Bạn bè: danh sách, lời mời, thêm bạn theo tên.
 * @param {(id: number, back: () => void) => void} [onProfile] mở trang cá nhân của một người
 * @param {(houseId: number) => void} [onVisit] sang thăm nhà
 */
export async function openFriendsPanel(onProfile, onVisit) {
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
    const row = (f, ...extra) => h('div', { class: 'friend-row' }, profileLink(f.character_id, f.name, onProfile, () => openFriendsPanel(onProfile, onVisit)), ...extra);
    panel.setContent(h('div', {},
      h('div', { class: 'filter-row' }, name, add),
      data.incoming.length ? h('div', { class: 'section-title' }, 'Lời mời đang chờ') : null,
      ...data.incoming.map((f) => row(f, btn('Đồng ý', 'btn-small', async () => {
        await api.acceptFriend(f.request_id);
        render();
      }))),
      h('div', { class: 'section-title' }, `Bạn bè (${data.friends.length})`),
      data.friends.length ? null : h('p', { class: 'empty' }, 'Chưa có bạn nào. Mời hàng xóm làm quen nhé!'),
      ...data.friends.map((f) => row(f,
        h('span', { class: 'friend-state' }, f.online ? '🟢 Online' : '⚪ Vắng'),
        f.house?.can_visit
          ? btn('🏠 Thăm nhà', 'btn-primary btn-small', () => onVisit(f.house.id))
          : h('span', { class: 'friend-state' }, '🔒 Đóng cửa'),
        btn('Xóa', 'btn-small', async () => {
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
