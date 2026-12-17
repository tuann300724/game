// Bến Thuê Thuyền: dự báo biển, hải đồ chọn vùng (có khóa), chọn thuyền, thùng đá, nhổ neo; nhận cá chuyến vừa về.
// Giá, điều kiện, thời tiết do server quyết; ở đây tính trước để báo cho người chơi khỏi bấm nhầm.
import { api } from '../api/client.js';
import { audio } from '../systems/audio.js';
import { itemIcon } from '../systems/icons.js';
import { boatIcon } from '../systems/zoneArt.js';
import { h } from './dom.js';
import { closePanel, openPanel } from './panel.js';
import { toast } from './toast.js';

const fmt = new Intl.NumberFormat('vi-VN');
const kg = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const PICK_KEY = 'dkb_sea_pick';
const icons = new Map();
const boatImg = (id) => {
  if (!icons.has(id)) icons.set(id, boatIcon(id));
  return h('img', { src: icons.get(id), alt: '', class: 'boat-img' });
};

const button = (cls, label, onClick, attrs = {}) => h('button', { type: 'button', class: cls, ...attrs, onclick: () => {
  audio.click();
  onClick();
} }, label);

/** Dải dự báo: bây giờ và các khung giờ tới. */
function forecastStrip(forecast) {
  return h('div', { class: 'sea-forecast', role: 'list', 'aria-label': 'Dự báo biển' }, forecast.map((f, i) => h('div', { class: `sea-slot wave-${f.wave}`, role: 'listitem' },
    h('small', {}, i ? new Date(f.from).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : 'Bây giờ'),
    h('span', { 'aria-hidden': 'true' }, f.icon),
    h('b', {}, f.name))));
}

/** Bảng dự báo đứng ở bến: chỉ xem. */
export async function openSeaForecast(gameData) {
  const panel = openPanel({ title: '🌦️ Dự báo biển', content: h('p', { class: 'empty' }, 'Đang nghe đài…') });
  try {
    const { forecast, zones } = await api.seaBoard();
    const foggy = zones.filter((z) => z.fog).map((z) => gameData.zones.zones.find((d) => d.id === z.id).name);
    panel.setContent(h('div', { class: 'sea-panel' }, forecastStrip(forecast),
      h('p', { class: 'shop-desc' }, 'Có bão thì cảng đóng cửa. Sóng lớn cần thuyền máy trở lên, dễ ướt và dễ say sóng: nhớ áo mưa, áo ấm và viên chống say.'),
      foggy.length ? h('p', { class: 'shop-desc' }, `🌫️ Đang có sương ở ${foggy.join(', ')}: khó thấy phao hơn một chút.`) : null));
  } catch (err) {
    panel.setContent(h('p', { class: 'form-error' }, err.message));
  }
}

/**
 * @param {object} gameData
 * @param {{character: () => object, pos: () => object, setCharacter: (ch: object) => void, onResult: (res: object) => void,
 *   onError: (err: Error) => void, onDepart: (res: object) => void}} ctx
 */
export function openSeaPanel(gameData, ctx) {
  const { boats, ice_boxes: boxes, min_stamina_left: spare } = gameData.sea;
  const zones = gameData.zones.zones.filter((z) => z.kind === 'sea');
  const pick = { zone: zones[0].id, boat: boats[0].id, ice: boxes[1].id };
  try {
    const old = JSON.parse(localStorage.getItem(PICK_KEY)) ?? {};
    if (zones.some((z) => z.id === old.zone)) pick.zone = old.zone;
    if (boats.some((b) => b.id === old.boat)) pick.boat = old.boat;
    if (boxes.some((b) => b.id === old.ice)) pick.ice = old.ice;
  } catch {
    // bản ghi cũ hỏng thì dùng lựa chọn mặc định
  }
  const root = h('div', { class: 'sea-panel' }, h('p', { class: 'empty' }, 'Đang xem sổ bến…'));
  openPanel({ title: '⛵ Bến Thuê Thuyền', content: root, wide: true });
  let data = null;

  const load = async () => {
    data = await api.seaBoard();
  };
  const act = async (fn) => {
    if (root.inert) return;
    root.inert = true;
    try {
      await fn();
    } catch (err) {
      ctx.onError(err);
      await load().catch(() => {});
    } finally {
      root.inert = false;
      if (root.isConnected) {
        if (data) render();
        else root.replaceChildren(h('p', { class: 'empty' }, 'Chưa xem được sổ bến, thử lại sau nhé.'));
      }
    }
  };

  const holdBox = () => {
    const { items } = data.hold;
    const total = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
    const claim = (how) => act(async () => {
      const res = await api.claimHold(ctx.pos(), how);
      ctx.onResult(res);
      (how === 'sell' ? audio.coin : audio.success).call(audio);
      toast(res.message, 'success', 3200);
      await load();
    });
    return h('section', { class: 'sea-hold' },
      h('div', { class: 'section-title' }, `🧊 Cá chuyến vừa rồi (${kg.format(data.hold.weight)} kg)`),
      h('div', { class: 'sea-hold-items' }, items.map((i) => h('span', { title: gameData.items[i.item_code].name },
        h('img', { src: itemIcon(i.item_code, gameData), alt: gameData.items[i.item_code].name }), `×${i.quantity}`))),
      h('div', { class: 'sea-hold-buttons' },
        button('btn btn-primary', `Bán hết · ${fmt.format(total)} xu`, () => claim('sell')),
        button('btn', '🎒 Cất vào túi', () => claim('bag')),
        button('btn', '🚚 Gửi về nhà', () => claim('home'))));
  };

  const chart = () => h('div', { class: 'sea-chart', role: 'group', 'aria-label': 'Hải đồ: chọn vùng biển' },
    h('span', { class: 'sea-home', 'aria-hidden': 'true' }, '🗼'),
    zones.map((z) => {
      const st = data.zones.find((d) => d.id === z.id);
      const b = button(`sea-zone${pick.zone === z.id ? ' on' : ''}${st.unlocked ? '' : ' locked'}`,
        [h('span', { 'aria-hidden': 'true' }, st.unlocked ? (st.fog ? '🌫️' : '🎣') : '🔒'), h('b', {}, z.name)], () => {
          pick.zone = z.id;
          render();
        }, { 'aria-pressed': String(pick.zone === z.id), 'aria-label': `${z.name}${st.unlocked ? '' : ', chưa mở'}` });
      b.style.left = `${z.chart[0]}%`;
      b.style.top = `${z.chart[1]}%`;
      return b;
    }));

  const zoneCard = (z, st) => h('div', { class: 'sea-card' },
    h('p', {}, z.desc),
    h('div', { class: 'sea-facts' },
      h('span', {}, `⏱️ ${z.minutes} phút`), h('span', {}, `⚡ −${z.stamina}`), h('span', {}, `🎣 Câu cá cấp ${z.fishing_level}`),
      z.min_rod_level > 1 ? h('span', {}, `🪝 ${gameData.fish.rods[z.min_rod_level - 1].name}`) : null,
      z.min_boat_tier > 1 ? h('span', {}, '🚤 Thuyền máy trở lên') : null,
      st.fog ? h('span', {}, '🌫️ Đang có sương') : null),
    st.unlocked ? null : button('btn btn-primary', st.level_ok ? `🔓 Mua giấy phép · ${fmt.format(z.unlock_price)} xu` : `🔒 Cần Câu cá cấp ${z.fishing_level}`, () => act(async () => {
      const res = await api.unlockSea(ctx.pos(), z.id);
      ctx.setCharacter(res.character);
      audio.success();
      toast(res.message, 'success', 2600);
      await load();
    }), { disabled: !st.level_ok || ctx.character().coins < z.unlock_price }));

  const boatCard = (b) => {
    const st = data.boats.find((d) => d.id === b.id);
    const on = pick.boat === b.id;
    const choose = button(`boat-pick${on ? ' on' : ''}`, [boatImg(b.id), h('b', {}, b.name),
      h('span', { class: 'shop-desc' }, st.owned ? (b.fuel ? `Thuyền của bạn · dầu ${b.fuel} xu` : 'Thuyền của bạn · miễn phí') : `Thuê ${fmt.format(b.rent)} xu`)], () => {
      pick.boat = b.id;
      render();
    }, { 'aria-pressed': String(on) });
    const buy = on && !st.owned && button('btn btn-small boat-buy', st.level_ok ? `Mua đứt · ${fmt.format(b.price)} xu` : `🔒 Cần Câu cá cấp ${b.fishing_level}`, () => act(async () => {
      const res = await api.buyBoat(ctx.pos(), b.id);
      ctx.setCharacter(res.character);
      audio.coin();
      toast(res.message, 'success', 2600);
      await load();
    }), { disabled: !st.level_ok || ctx.character().coins < b.price });
    return h('div', { class: 'boat-card' }, choose, on ? h('p', { class: 'shop-desc' }, `${b.desc} Chở được ${b.cargo_kg} kg.`) : null, buy);
  };

  /** Lý do chưa đi được (server kiểm tra lại lần nữa). */
  const blocked = (z, st, b, bs, box, cost) => {
    if (data.hold) return 'Nhận cá chuyến trước rồi hãy đi tiếp.';
    if (!st.unlocked) return `Chưa có giấy phép ra ${z.name}.`;
    if (st.blocked) return st.blocked;
    if (b.tier < z.min_boat_tier) return `${b.name} không đi nổi tới ${z.name}.`;
    if (!bs.level_ok) return `${b.name} cần Câu cá cấp ${b.fishing_level}.`;
    if (bs.blocked) return bs.blocked;
    if (data.bag_weight + box.weight_kg > b.cargo_kg) return `Đồ nặng ${kg.format(data.bag_weight + box.weight_kg)} kg, thuyền chỉ chở ${b.cargo_kg} kg.`;
    if (data.stamina - z.stamina < spare) return `Cần ít nhất ${z.stamina + spare} thể lực, bạn còn ${Math.floor(data.stamina)}.`;
    if (ctx.character().coins < cost) return `Còn thiếu ${fmt.format(cost - ctx.character().coins)} xu.`;
    return null;
  };

  function render() {
    const z = zones.find((d) => d.id === pick.zone);
    const st = data.zones.find((d) => d.id === z.id);
    const b = boats.find((d) => d.id === pick.boat);
    const bs = data.boats.find((d) => d.id === b.id);
    const box = boxes.find((d) => d.id === pick.ice);
    const cost = (bs.owned ? b.fuel : b.rent) + box.price;
    const why = blocked(z, st, b, bs, box, cost);
    const baits = Object.values(ctx.character().gear.baits).reduce((a, n) => a + n, 0);
    const storm = data.forecast.find((f, i) => i && !f.can_sail);
    const stormIn = storm ? (Date.parse(storm.from) - Date.parse(data.forecast[0].from)) / 60000 : Infinity;
    const focus = document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent;
    const body = root.parentElement;
    const scroll = body?.scrollTop;
    root.replaceChildren(...[
      h('div', { class: 'shop-coins' }, h('span', { class: 'coin-icon', 'aria-hidden': 'true' }), `${fmt.format(ctx.character().coins)} xu · ⚡ ${Math.floor(data.stamina)}`),
      data.hold && holdBox(),
      forecastStrip(data.forecast),
      h('div', { class: 'section-title' }, '1. Chọn vùng biển'),
      chart(),
      h('h3', { class: 'sea-title' }, z.name),
      zoneCard(z, st),
      h('div', { class: 'section-title' }, '2. Chọn thuyền'),
      h('div', { class: 'boat-grid' }, boats.map(boatCard)),
      h('div', { class: 'section-title' }, '3. Thùng đá'),
      h('div', { class: 'ice-row', role: 'group', 'aria-label': 'Thùng đá' }, boxes.map((i) => button(`ice-pick${pick.ice === i.id ? ' on' : ''}`,
        [h('b', {}, i.name), h('span', { class: 'shop-desc' }, i.hold_kg ? `${i.hold_kg} kg cá · ${i.price} xu` : 'Cá vào thẳng túi')], () => {
          pick.ice = i.id;
          render();
        }, { 'aria-pressed': String(pick.ice === i.id) }))),
      h('div', { class: 'sea-go' },
        h('p', { class: 'shop-desc' }, `🪱 ${baits} mồi trong túi${baits ? '' : '. Ghé Tiệm Cần Câu mua mồi trước nhé'} · 🎒 ${kg.format(data.bag_weight)} kg`),
        !why && stormIn < z.minutes ? h('p', { class: 'sea-caution' }, `⚠️ Bão sẽ tới sau ${Math.ceil(stormIn)} phút, trước khi hết chuyến. Nhớ về sớm.`) : null,
        why ? h('p', { class: 'form-error', role: 'status' }, why) : null,
        button('btn btn-primary btn-block sea-start', `⛵ Nhổ neo · ${cost ? `${fmt.format(cost)} xu` : 'miễn phí'}`, () => act(async () => {
          const res = await api.startTrip(ctx.pos(), z.id, b.id, box.id);
          localStorage.setItem(PICK_KEY, JSON.stringify(pick));
          closePanel();
          ctx.onDepart(res);
        }), { disabled: Boolean(why) })),
    ].filter(Boolean));
    if (body) body.scrollTop = scroll;
    if (focus) [...root.querySelectorAll('button')].find((x) => (x.getAttribute('aria-label') ?? x.textContent) === focus)?.focus({ preventScroll: true });
  }

  act(load);
}
