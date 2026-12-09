// Cửa hàng theo giỏ, dùng chung cho mọi tiệm có catalog trong data/shops.json: kệ hàng, phòng thử đồ, giỏ, thanh toán.
// Giá, tồn kho, hạn giỏ đều do server quyết; ở đây chỉ hiện lại.
import { api } from '../api/client.js';
import { audio } from '../systems/audio.js';
import { drawChibiPreview, lookOf } from '../systems/chibi.js';
import { itemIcon } from '../systems/icons.js';
import { serverNow } from '../systems/serverTime.js';
import { vitals } from '../systems/vitals.js';
import { h } from './dom.js';
import { kg } from './loadBar.js';
import { gearText } from './lookPicker.js';
import { openPanel } from './panel.js';
import { toast } from './toast.js';
import { lookWith, ownedOptions, wearCard, wearOptions, wearThumb } from './wardrobePanel.js';

const fmt = new Intl.NumberFormat('vi-VN');
const DIRS = ['down', 'left', 'up', 'right'];
const GENDERS = { female: 'Đồ nữ', male: 'Đồ nam', unisex: 'Nam nữ đều mặc' };
const RARITIES = { rare: 'Hiếm', epic: 'Rất hiếm', legendary: 'Huyền thoại' };
const GEAR = [['insulation', 'Giữ ấm', ''], ['waterproof', 'Chống nước', '%'], ['breathability', 'Thoáng mát', '']];

/**
 * @param {object} gameData
 * @param {object} shop cấu hình tiệm từ data/shops.json
 * @param {{character: () => object, pos: () => object, setBasket: (basket: object|null) => void,
 *   setCharacter: (ch: object) => void, onPaid: (res: object) => void, onError: (err: Error) => void}} ctx
 */
export function openStorePanel(gameData, shop, ctx) {
  const palette = gameData.character;
  let data = null;
  let tab = shop.categories[0].id;
  let tried = []; // mã các món đang mặc thử
  let fitting = null; // kết quả thử đồ từ server
  let bought = false; // vừa mua quần áo: nhắc về nhà mới thay
  let dir = 0;
  let timer = null;
  let closed = false;
  const root = h('div', { class: 'store' }, h('p', { class: 'empty' }, 'Đang bày hàng…'));
  openPanel({
    title: `${shop.salon ? '✂️' : '🧺'} ${shop.name}`,
    content: root,
    wide: true,
    onClose: () => {
      closed = true;
      clearInterval(timer);
    },
  });

  const option = (code) => {
    const [slot, id] = code.split(':');
    return id ? wearOptions(palette, slot).find((o) => o.id === id) : null;
  };
  const isOnePiece = (code) => code.startsWith('outfit:') && Boolean(option(code)?.one_piece);
  /** Thêm một món vào danh sách mặc: mỗi chỗ một món, đồ một mảnh và quần thay nhau. */
  const combine = (codes, code) => {
    const slot = code.split(':')[0];
    return [...codes.filter((c) => c.split(':')[0] !== slot
      && !(isOnePiece(code) && c.startsWith('bottom:')) && !(slot === 'bottom' && isOnePiece(c))), code];
  };

  const load = async () => {
    data = await api.shop(shop.id);
    if (!closed) ctx.setBasket(data.basket);
  };
  /** Chạy lần lượt từng thao tác; lỗi thì báo và tải lại kệ để số liệu luôn đúng với server. */
  const act = async (fn) => {
    if (root.inert) return;
    root.inert = true;
    try {
      await fn();
    } catch (err) {
      ctx.onError(err);
      try {
        await load();
      } catch {
        if (!data) root.replaceChildren(h('p', { class: 'empty' }, 'Chưa xem được kệ hàng, thử lại sau nhé.'));
      }
    } finally {
      root.inert = false;
      if (data && !closed) render();
    }
  };
  const btn = (cls, label, fn, attrs = {}) => h('button', { type: 'button', class: cls, ...attrs, onclick: () => {
    audio.click();
    fn();
  } }, label);

  const inBasket = (code) => data.basket?.items.find((i) => i.code === code)?.quantity ?? 0;
  const setQty = (code, qty) => act(async () => {
    data.basket = (await api.setBasket(ctx.pos(), shop.id, code, qty)).basket;
    ctx.setBasket(data.basket);
  });
  const tryOn = (codes) => act(async () => {
    const res = codes.length ? await api.tryOn(ctx.pos(), shop.id, codes) : null;
    tried = codes;
    fitting = res;
  });
  const pay = (deliver) => act(async () => {
    const res = await api.checkout(ctx.pos(), shop.id, deliver);
    ctx.onPaid(res);
    audio.success();
    toast(res.message, 'success', 2600);
    // Salon làm tóc ngay lúc thanh toán; quần áo thì mang về nhà mới thay
    if (shop.salon) ctx.setCharacter(res.character);
    else bought = res.wardrobe.length > 0;
    tried = [];
    fitting = null;
    await load();
  });
  /** Đổi balo lớn hơn (tiệm có sells_bags). */
  const bagBox = () => {
    if (!shop.sells_bags) return null;
    const { load } = vitals.current;
    const next = gameData.carry.backpacks[load.level];
    return h('div', { class: 'store-bag' },
      h('div', { class: 'section-title' }, `🎒 ${load.name}: ${load.max_slots} ô, ${kg(load.max_weight)}`),
      next ? btn('btn btn-small btn-block', `Đổi ${next.name} · ${fmt.format(next.price)} xu`, () => act(async () => {
        const res = await api.upgradeBag(ctx.pos());
        ctx.setCharacter(res.character);
        audio.levelUp();
        toast(res.message, 'success', 2600);
      }), { disabled: next.price > ctx.character().coins }) : null,
      h('p', { class: 'shop-desc' }, next ? `${next.name} chứa ${next.slots} ô, ${kg(next.max_kg)}.` : 'Đây là balo lớn nhất rồi.'));
  };

  /** Salon: kiểu và màu tóc đã có, chạm để đổi, không mất xu. */
  const myHair = () => {
    const ch = ctx.character();
    const change = (hair) => act(async () => {
      ctx.setCharacter((await api.changeHair(ctx.pos(), shop.id, hair)).character);
      audio.success();
    });
    return h('div', {},
      h('p', { class: 'shop-desc' }, 'Kiểu và màu bạn đã có, đổi lại không mất xu.'),
      h('div', { class: 'section-title' }, 'Màu tóc'),
      h('div', { class: 'swatches look-swatches' }, ownedOptions(palette, data.owned, 'hair_color').map((c) => btn('swatch', '', () => change({ hair_color: c.hex }),
        { style: { background: c.hex }, title: c.name, 'aria-label': `Màu tóc: ${c.name}`, 'aria-pressed': String(ch.hair_color === c.hex.toLowerCase()) }))),
      h('div', { class: 'section-title' }, 'Kiểu tóc'),
      h('div', { class: 'item-grid' }, ownedOptions(palette, data.owned, 'hair_style').map((o) => wearCard(palette, ch, `hair_style:${o.id}`, o,
        { on: ch.hair_style === o.id, 'aria-label': `Kiểu tóc: ${o.name}`, onclick: () => change({ hair_style: o.id }) }))));
  };

  const row = (item) => {
    const wearable = item.code.includes(':');
    const qty = inBasket(item.code);
    const out = item.stock !== null && qty >= item.stock;
    const full = (data.basket?.count ?? 0) >= data.max_items;
    const isTried = tried.includes(item.code);
    let controls;
    if (wearable && item.owned) controls = h('span', { class: 'store-owned' }, '✓ Đã có');
    else if (wearable) {
      controls = btn(`btn btn-small${qty ? '' : ' btn-primary'}`, qty ? 'Bỏ ra' : out ? 'Hết hàng' : 'Bỏ vào giỏ', () => setQty(item.code, qty ? 0 : 1),
        { disabled: !qty && (out || full), 'aria-label': `${qty ? 'Bỏ ra khỏi giỏ' : 'Bỏ vào giỏ'}: ${item.name}` });
    } else {
      controls = h('div', { class: 'store-qty' },
        btn('btn-qty', '−', () => setQty(item.code, qty - 1), { disabled: !qty, 'aria-label': `Bớt ${item.name}` }),
        h('span', { class: 'qty-num' }, String(qty)),
        btn('btn-qty', '+', () => setQty(item.code, qty + 1), { disabled: out || full || Boolean(item.locked), 'aria-label': `Thêm ${item.name}` }));
    }
    const opt = wearable ? option(item.code) : null;
    const desc = [
      wearable && gearText(option(item.code)),
      wearable && option(item.code)?.one_piece && 'Đồ một mảnh',
      RARITIES[opt?.rarity],
      GENDERS[opt?.gender],
      opt?.weight_kg && kg(opt.weight_kg),
      item.stock !== null && `Còn ${item.stock} hôm nay`,
      item.locked,
    ].filter(Boolean).join(' · ');
    return h('div', { class: `shop-row${item.locked ? ' locked' : ''}` },
      wearable ? wearThumb(palette, ctx.character(), item.code) : h('img', { src: itemIcon(item.code, gameData), alt: '' }),
      h('div', { class: 'shop-info' },
        h('div', { class: 'shop-name' }, item.name),
        h('div', { class: 'store-price' }, `${fmt.format(item.price)} xu`,
          item.discount ? [h('s', {}, fmt.format(item.base_price)), h('span', { class: 'store-sale', title: item.discount.name }, `${item.discount.name} −${item.discount.percent}%`)] : null),
        desc ? h('div', { class: 'shop-desc' }, desc) : null),
      wearable && data.shop.fitting_room
        ? btn('btn btn-small', isTried ? 'Cởi ra' : 'Thử', () => tryOn(isTried ? tried.filter((c) => c !== item.code) : combine(tried, item.code)),
          { 'aria-pressed': String(isTried), 'aria-label': `${isTried ? 'Cởi' : 'Thử'} ${item.name}` })
        : null,
      controls);
  };

  const fittingBox = () => {
    const canvas = h('canvas', { class: 'store-avatar', width: 192, height: 224, role: 'img', 'aria-label': fitting ? 'Nhân vật mặc thử' : 'Nhân vật của bạn' });
    const draw = () => {
      const look = lookOf(ctx.character());
      drawChibiPreview(canvas, fitting ? { ...lookWith(look, fitting.slots), hair: fitting.hair_color } : look, DIRS[dir]);
    };
    draw();
    return h('div', { class: 'store-fitting' }, canvas,
      btn('btn btn-small', '↻ Xoay', () => {
        dir = (dir + 1) % DIRS.length;
        draw();
      }),
      fitting ? [
        shop.salon ? null : h('div', { class: 'store-gear' }, GEAR.map(([key, label, unit]) => {
          const [a, b] = [fitting.current_gear[key], fitting.gear[key]];
          return h('div', { class: b > a ? 'gear-up' : b < a ? 'gear-down' : '' }, `${label}: ${fmt.format(a)}${unit} → ${fmt.format(b)}${unit}`);
        })),
        btn('btn btn-small', 'Thôi thử', () => tryOn([])),
      ] : data.shop.fitting_room ? h('p', { class: 'shop-desc' }, 'Bấm "Thử" để mặc thử, không mất xu.') : null);
  };

  const basketBox = () => {
    const b = data.basket;
    if (!b) {
      return h('div', { class: 'store-basket' }, h('div', { class: 'section-title' }, '🧺 Giỏ của bạn'),
        h('p', { class: 'shop-desc' }, bought ? '👕 Đồ mới đã vào túi. Về nhà, mở Túi đồ → Quần áo rồi chạm vào để mặc.' : 'Giỏ đang trống.'));
    }
    const short = b.total - ctx.character().coins;
    const { load } = vitals.current;
    const free = Math.max(0, load.max_weight - load.weight);
    const goods = b.delivery_fee !== null; // quần áo không tính khối lượng, không cần chở
    const sent = b.total + (b.delivery_fee ?? 0);
    const left = h('span', { class: 'shop-desc' });
    const tick = () => {
      const sec = Math.max(0, Math.ceil((Date.parse(b.expires_at) - serverNow()) / 1000));
      left.textContent = `Giữ giá thêm ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}. Rời tiệm là hủy giỏ.`;
      if (sec) return;
      clearInterval(timer);
      toast('Giỏ đã hết hạn, hàng được trả lại kệ.', 'info', 2600);
      act(load);
    };
    timer = setInterval(tick, 1000);
    tick();
    return h('div', { class: 'store-basket' },
      h('div', { class: 'section-title' }, `🧺 Giỏ của bạn (${b.count}/${data.max_items})`),
      h('ul', {}, b.items.map((i) => h('li', {},
        h('span', {}, i.name, i.quantity > 1 ? ` ×${i.quantity}` : ''),
        h('span', {}, fmt.format(i.price * i.quantity)),
        btn('store-remove', '✕', () => setQty(i.code, 0), { 'aria-label': `Bỏ ${i.name} khỏi giỏ` })))),
      goods ? h('span', { class: `shop-desc${b.weight > free ? ' gear-down' : ''}` }, `Hàng nặng ${kg(b.weight)}, balo còn chứa được ${kg(free)}.`) : null,
      left,
      btn('btn btn-primary btn-block', short > 0 ? `Thiếu ${fmt.format(short)} xu` : `${shop.salon ? 'Làm tóc' : 'Thanh toán'} · ${fmt.format(b.total)} xu`, () => pay(false), { disabled: short > 0 }),
      goods ? btn('btn btn-small btn-block', `🚚 Gửi về nhà · ${fmt.format(sent)} xu`, () => pay(true), { disabled: sent > ctx.character().coins }) : null,
      goods ? h('span', { class: 'shop-desc' }, `Gồm phí giao ${fmt.format(b.delivery_fee)} xu, hàng vào thẳng tủ kho.`) : null,
      btn('btn btn-small btn-block', 'Trả hết lại kệ', () => act(async () => {
        data.basket = (await api.cancelBasket()).basket;
        ctx.setBasket(null);
      })));
  };

  function render() {
    clearInterval(timer);
    const shown = data.items.filter((i) => i.category === tab);
    const focus = document.activeElement?.getAttribute('aria-label');
    const body = root.parentElement;
    const scroll = body?.scrollTop;
    root.replaceChildren(
      h('aside', { class: 'store-side' },
        h('div', { class: 'shop-coins' }, h('span', { class: 'coin-icon', 'aria-hidden': 'true' }), `${fmt.format(ctx.character().coins)} xu`),
        fittingBox(), basketBox(), bagBox()),
      h('section', { class: 'store-main' },
        h('div', { class: 'bag-tabs', role: 'tablist', 'aria-label': 'Quầy hàng' }, [...data.shop.categories, ...(shop.salon ? [{ id: 'mine', name: 'Tóc của tôi' }] : [])].map((c) => btn('bag-tab', c.name, () => {
          tab = c.id;
          render();
        }, { role: 'tab', 'aria-selected': String(tab === c.id) }))),
        data.advice ? h('p', { class: 'store-advice' }, `💬 ${data.advice.text}`) : null,
        tab === 'mine' ? myHair() : h('div', { class: 'shop-list' }, shown.length ? shown.map(row) : h('p', { class: 'empty' }, 'Hôm nay quầy này chưa bày hàng, mai ghé lại nhé.'))));
    if (body) body.scrollTop = scroll;
    if (focus) [...root.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === focus)?.focus({ preventScroll: true });
  }

  act(load);
}
