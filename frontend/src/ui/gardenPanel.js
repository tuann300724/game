// Quầy Vườn Nhỏ (hạt giống, dụng cụ, bán, mở đất, sổ đột biến) và bảng chăm một cây đang lớn.
// Hàng, giá, số còn lại và kết quả đột biến đều do server quyết; ở đây chỉ hiển thị.
import { audio } from '../systems/audio.js';
import { itemIcon } from '../systems/icons.js';
import { serverNow } from '../systems/serverTime.js';
import { h } from './dom.js';
import { closePanel, openPanel } from './panel.js';

const fmt = new Intl.NumberFormat('vi-VN');
const num = (v) => String(v).replace('.', ',');
const WEATHER = { rain: 'mưa', drizzle: 'mưa phùn', sunshower: 'mưa cầu vồng', petals: 'mưa hoa', leaves: 'lá vàng bay', heat: 'nắng gắt', snow: 'tuyết', blizzard: 'bão tuyết', cold_wind: 'gió lạnh', storm: 'giông bão', starfall: 'sao băng' };

/** Nhãn đột biến của một cây hoặc một món: [{name, icon, tint, mult}]. */
export function mutationsOf(gameData, ids) {
  const { colors, weather } = gameData.garden.mutations;
  return ids.filter(Boolean).map((id) => [...colors, ...weather].find((m) => m.id === id)).filter(Boolean);
}

export const mutationTags = (gameData, ids) => mutationsOf(gameData, ids).map((m) => h('span', { class: 'mut-tag', style: { background: m.tint } }, `${m.icon} ${m.name}`));

const minutesText = (min) => (min >= 60 ? `${Math.floor(min / 60)} giờ${min % 60 ? ` ${Math.round(min % 60)} phút` : ''}` : `${Math.round(min)} phút`);

function button(label, onClick, { primary = true, disabled = false, aria } = {}) {
  const b = h('button', { type: 'button', class: `btn btn-small${primary ? ' btn-primary' : ''}`, disabled, 'aria-label': aria }, label);
  if (onClick) b.addEventListener('click', () => onClick(b));
  return b;
}

/**
 * @param {object} gameData
 * @param {{character: () => object, items: () => object[], weather: () => string, garden: () => Promise<object>, buy: (code: string, qty: number) => Promise<object|undefined>,
 *   sell: (items: object) => Promise<any>, expand: () => Promise<object|undefined>}} ctx các hàm trả undefined nếu server từ chối (đã báo lỗi)
 */
export function openGardenPanel(gameData, ctx) {
  let tab = 'seeds';
  let data = null;
  let error = '';
  const root = h('div', { class: 'garden' });
  openPanel({ title: `🌱 ${gameData.garden.stall.name}`, content: root, wide: true });

  const load = async () => {
    try {
      data = await ctx.garden();
      error = '';
    } catch (err) {
      error = err.message;
    }
    if (root.isConnected) render();
  };
  const run = async (btn, fn) => {
    btn.disabled = true;
    const res = await fn();
    if (res?.garden) data = res.garden;
    else if (res?.beds !== undefined) data = { ...data, beds: res.beds };
    render();
  };

  const clock = h('b', {});
  const tick = () => {
    if (!data) return;
    const left = Math.max(0, Math.ceil((Date.parse(data.restock_at) - serverNow()) / 1000));
    clock.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    if (left === 0 && !tick.loading) {
      // Vừa tới giờ nhập hàng: lấy đợt mới rồi vẽ lại
      tick.loading = true;
      setTimeout(() => load().finally(() => {
        tick.loading = false;
        audio.pop();
      }), 700);
    }
  };
  const timer = setInterval(() => (root.isConnected ? tick() : clearInterval(timer)), 500);

  const stockTag = (i) => h('span', { class: `gear-stock${i.left ? '' : ' out'}` }, i.left ? `Còn ${i.left}` : i.stock ? 'Bạn mua hết rồi' : 'Chưa có đợt này');
  const buyButtons = (i, name) => {
    const ch = ctx.character();
    if (ch.skills.farming.level < i.min_level) return button(`🔒 Trồng cây cấp ${i.min_level}`, null, { disabled: true });
    if (!i.left) return null;
    const afford = Math.min(i.left, Math.floor(ch.coins / i.price));
    const buy = (qty, label) => button(label, (b) => run(b, () => ctx.buy(i.code, qty)), { primary: qty === 1, disabled: qty > afford, aria: `Mua ${qty} ${name}` });
    return [buy(1, `${fmt.format(i.price)} xu`), afford > 1 ? buy(afford, `Mua ${afford}`) : null];
  };

  const seeds = () => data.items.filter((i) => i.code.startsWith('seed_')).map((i) => {
    const crop = gameData.crops.crops.find((c) => `seed_${c.id}` === i.code);
    const rare = gameData.garden.seeds.find((s) => s.crop === crop.id).chance;
    return h('div', { class: `garden-card${i.left ? '' : ' sold'}${rare <= 0.1 ? ' legend' : ''}` },
      h('img', { src: itemIcon(`crop_${crop.id}`, gameData), alt: '' }),
      h('div', { class: 'gear-info' },
        h('div', { class: 'gear-name' }, crop.name, stockTag(i)),
        h('div', { class: 'shop-desc' }, `⏱ ${minutesText(crop.grow_minutes)} · ${crop.yield[0] === crop.yield[1] ? crop.yield[0] : crop.yield.join('–')} quả × ${fmt.format(crop.sell_price)} xu`,
          crop.harvests > 1 ? h('b', { class: 'garden-regrow' }, ` · hái ${crop.harvests} lứa`) : null)),
      h('div', { class: 'gear-foot' }, buyButtons(i, crop.name)));
  });

  const gear = () => data.items.filter((i) => i.code.startsWith('gear_')).map((i) => {
    const g = gameData.garden.gear.find((x) => `gear_${x.id}` === i.code);
    const have = ctx.items().find((x) => x.item_code === i.code)?.quantity ?? 0;
    return h('div', { class: `garden-card${i.left ? '' : ' sold'}` },
      h('img', { src: itemIcon(i.code, gameData), alt: '' }),
      h('div', { class: 'gear-info' }, h('div', { class: 'gear-name' }, g.name, stockTag(i)), h('div', { class: 'shop-desc' }, g.desc, have ? h('b', {}, ` Đang có ${have}.`) : null)),
      h('div', { class: 'gear-foot' }, buyButtons(i, g.name)));
  });

  const sell = () => {
    const crops = ctx.items().filter((i) => i.category === 'crop').sort((a, b) => b.sell_price - a.sell_price);
    if (!crops.length) return h('p', { class: 'empty' }, 'Chưa có nông sản nào. Ra hái cây chín rồi quay lại nhé!');
    const total = crops.reduce((sum, i) => sum + i.sell_price * i.quantity, 0);
    return [
      h('div', { class: 'garden-sellall' }, h('span', {}, `${crops.reduce((n, i) => n + i.quantity, 0)} nông sản trong túi`),
        button(`Bán hết · ${fmt.format(total)} xu`, (b) => run(b, () => ctx.sell(Object.fromEntries(crops.map((i) => [i.item_code, i.quantity])))))),
      crops.map((i) => h('div', { class: 'garden-card' },
        h('img', { src: itemIcon(i.item_code, gameData), alt: '' }),
        h('div', { class: 'gear-info' }, h('div', { class: 'gear-name' }, `${i.name} ×${i.quantity}`), h('div', { class: 'shop-desc' }, `${fmt.format(i.sell_price)} xu / 1`)),
        h('div', { class: 'gear-foot' }, button(`Bán · ${fmt.format(i.sell_price * i.quantity)} xu`, (b) => run(b, () => ctx.sell({ [i.item_code]: i.quantity })), { aria: `Bán ${i.name}` })))),
    ];
  };

  const land = () => gameData.garden.beds.map((bed, n) => {
    const ch = ctx.character();
    const tiles = bed.to - bed.from + 1;
    let foot;
    if (n < data.beds) foot = h('span', { class: 'gear-using' }, '✓ Đã mở');
    else if (n > data.beds) foot = h('span', { class: 'shop-desc' }, 'Mở luống trước đã');
    else if (ch.skills.farming.level < bed.min_farming_level) foot = button(`🔒 Trồng cây cấp ${bed.min_farming_level}`, null, { disabled: true });
    else foot = button(`Mở · ${fmt.format(bed.price)} xu`, (b) => run(b, () => ctx.expand()), { disabled: ch.coins < bed.price, aria: `Mở ${bed.name}` });
    return h('div', { class: 'garden-card' }, h('span', { class: 'garden-emoji', 'aria-hidden': 'true' }, n < data.beds ? '🌾' : '🔒'),
      h('div', { class: 'gear-info' }, h('div', { class: 'gear-name' }, bed.name), h('div', { class: 'shop-desc' }, `Thêm ${tiles} ô đất trồng.`)), h('div', { class: 'gear-foot' }, foot));
  });

  const book = () => {
    const { tiers } = gameData.garden.size;
    const { colors, weather, rainbow_weather: rw } = gameData.garden.mutations;
    const now = ctx.weather();
    const row = (m, how, live) => h('div', { class: `garden-card mut-card${live ? ' live' : ''}` },
      h('span', { class: 'garden-emoji', style: { background: m.tint }, 'aria-hidden': 'true' }, m.icon),
      h('div', { class: 'gear-info' }, h('div', { class: 'gear-name' }, m.name, h('span', { class: 'mut-mult' }, `giá ×${num(m.mult)}`)), h('div', { class: 'shop-desc' }, how, live ? h('b', {}, ' Đang diễn ra!') : null)));
    return [
      h('div', { class: 'garden-card mut-card' }, h('span', { class: 'garden-emoji', 'aria-hidden': 'true' }, '📏'),
        h('div', { class: 'gear-info' }, h('div', { class: 'gear-name' }, 'Trái to dần', tiers.map((t) => h('span', { class: 'mut-mult' }, `${t.name} ×${num(t.price)}`))),
          h('div', { class: 'shop-desc' }, 'Trái chín cứ để trên cây sẽ to dần, to nhất khoảng 3 lần rồi dừng. Càng bự bán càng đắt.'))),
      h('p', { class: 'shop-desc' }, 'Cây còn trên đất có thể đột biến theo thời tiết, kể cả khi bạn thoát game. Một cây mang được một màu và một đột biến thời tiết.'),
      colors.map((m) => row(m, m.id === rw.color ? 'Cực hiếm. Dễ gặp hơn lúc mưa cầu vồng.' : 'Hiếm, hoặc dùng Bình Xịt Vàng. Lộ ra khi cây lớn nửa chặng.', m.id === rw.color && rw.weather.includes(now))),
      weather.map((m) => row(m, `Khi có ${m.weather.map((w) => WEATHER[w] ?? w).join(', ')}.`, m.weather.includes(now))),
    ];
  };

  const TABS = [['seeds', '🌱 Hạt giống', seeds], ['gear', '🧰 Dụng cụ', gear], ['sell', '💰 Bán', sell], ['land', '🌾 Mở đất', land], ['book', '🌈 Đột biến', book]];

  function render() {
    if (!data) {
      root.replaceChildren(h('p', { class: error ? 'form-error' : 'empty' }, error || 'Đang xem hàng…'));
      return;
    }
    const scroll = root.closest('.modal-body')?.scrollTop ?? 0;
    root.replaceChildren(
      h('div', { class: 'shop-coins garden-head' }, h('span', {}, h('span', { class: 'coin-icon', 'aria-hidden': 'true' }), ` ${fmt.format(ctx.character().coins)} xu`),
        h('span', { class: 'garden-restock' }, '🚚 Nhập hàng sau ', clock)),
      h('div', { class: 'tabs tabs-wide', role: 'tablist' }, TABS.map(([id, label]) => h('button', { type: 'button', class: `tab${tab === id ? ' active' : ''}`, role: 'tab', onclick: () => {
        audio.click();
        tab = id;
        render();
        const body = root.closest('.modal-body');
        if (body) body.scrollTop = 0;
      } }, label))),
      h('div', { class: 'garden-list' }, [TABS.find(([id]) => id === tab)[2]()].flat(2)));
    const body = root.closest('.modal-body');
    if (body) body.scrollTop = scroll;
    tick();
  }
  render();
  load();
}

/**
 * Bảng chăm một ô: thông tin cây, nút tưới và dụng cụ đang có.
 * @param {object} plot ô đất từ server (có thể là ô trống đã cuốc)
 * @param {{items: () => object[], water: () => void, use: (gearId: string) => void}} ctx
 */
export function openPlantPanel(gameData, plot, ctx) {
  const crop = gameData.crops.crops.find((c) => c.id === plot.crop_id);
  const gears = gameData.garden.gear.filter((g) => ctx.items().some((i) => i.item_code === `gear_${g.id}` && i.quantity > 0));
  const act = (fn) => () => {
    closePanel();
    fn();
  };
  const code = `crop_${crop.id}${[plot.color, plot.weather_mut].filter(Boolean).map((m) => `__${m}`).join('')}`;
  const tags = mutationTags(gameData, [plot.color, plot.weather_mut]);
  openPanel({
    title: `🌿 ${crop.name}`,
    content: h('div', { class: 'plant-panel' },
      h('div', { class: 'plant-top' },
        h('img', { src: itemIcon(code, gameData), alt: '' }),
        h('div', { class: 'gear-info' },
          h('div', { class: 'plant-stage' }, plot.stage_name, plot.harvests_left > 1 ? ` · còn ${plot.harvests_left} lứa` : ''),
          h('div', { class: 'book-progress' }, h('div', { class: 'skill-fill', style: { width: `${Math.round(plot.progress * 100)}%` } })),
          h('div', { class: 'shop-desc' }, `Chín sau khoảng ${minutesText(Math.ceil(plot.minutes_left))}${plot.wet ? '' : ' nếu được tưới'}`),
          h('div', { class: 'mut-tags' }, tags, plot.boosted ? h('span', { class: 'mut-tag', style: { background: '#bfe6ff' } }, '💦 Vòi phun') : null, plot.lucky ? h('span', { class: 'mut-tag', style: { background: '#ffd6e4' } }, '🍀 Chong chóng') : null),
          tags.length ? h('div', { class: 'plant-value' }, `Giá bán: ${fmt.format(gameData.items[code].sell_price)} xu / 1`) : null)),
      h('div', { class: 'plant-actions' },
        button('💧 Tưới nước', act(ctx.water), { primary: !plot.wet }),
        gears.map((g) => h('button', { type: 'button', class: 'btn btn-small plant-gear', title: g.desc, onclick: act(() => ctx.use(g.id)) },
          h('img', { src: itemIcon(`gear_${g.id}`, gameData), alt: '' }), `${g.name} ×${ctx.items().find((i) => i.item_code === `gear_${g.id}`).quantity}`))),
      gears.length ? null : h('p', { class: 'shop-desc' }, `Mua phân bón, vòi phun… ở ${gameData.garden.stall.name} cạnh cổng vườn để cây lớn nhanh và dễ đột biến hơn.`)),
  });
}
