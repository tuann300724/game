// Bảng ao cá (thả, vớt, cho ăn, nâng ao) và thẻ của từng con cá. Server quyết định mọi thao tác.
import { audio } from '../systems/audio.js';
import { fishIcon, itemIcon } from '../systems/icons.js';
import { h } from './dom.js';
import { closePanel, openPanel } from './panel.js';

const fmt = new Intl.NumberFormat('vi-VN');

/**
 * @param {object} gameData
 * @param {{pond: () => object, bag: () => object[], character: () => object,
 *   release: (code: string) => Promise<any>, take: (id: number) => Promise<any>, feed: () => Promise<any>,
 *   upgrade: (level: number) => Promise<any>, rename: (id: number, name: string) => Promise<any>}} actions
 */
export function openPondPanel(gameData, actions) {
  const body = h('div', { class: 'pond-panel' });
  openPanel({ title: '🐟 Ao cá', content: body, wide: true });

  /** Chạy một thao tác: khóa bảng trong lúc chờ để bấm liên tiếp không gửi trùng. */
  const run = async (fn) => {
    if (body.inert) return;
    body.inert = true;
    const focus = document.activeElement?.getAttribute('aria-label');
    await fn();
    body.inert = false;
    render();
    // Giữ chỗ cho người dùng bàn phím
    if (focus) [...body.querySelectorAll('[aria-label]')].find((x) => x.getAttribute('aria-label') === focus)?.focus({ preventScroll: true });
  };
  const button = (cls, label, fn, attrs = {}) => h('button', { type: 'button', class: `btn ${cls}`, onclick: () => {
    audio.click();
    fn();
  }, ...attrs }, label);

  const fishCard = (f) => {
    const def = gameData.fish.fish.find((x) => x.id === f.fish_id);
    return h('div', { class: 'item-card pond-fish' },
      h('img', { src: fishIcon(f.fish_id, def.color), alt: '', style: { transform: `scale(${gameData.pond.sizes[f.size].scale})` } }),
      h('span', { class: 'item-name' }, f.nickname ?? f.name),
      h('span', { class: 'item-sub' }, `${f.size_name}${f.hungry ? ' · đói' : ' · no'}`),
      h('div', { class: 'pond-grow', role: 'meter', 'aria-label': 'Độ lớn', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(f.growth * 100) },
        h('div', { style: { width: `${f.growth * 100}%` } })),
      h('div', { class: 'pond-card-tools' },
        button('btn-small', 'Xem', () => openFishCard(gameData, f, { ...actions, back: () => openPondPanel(gameData, actions) }), { 'aria-label': `Xem ${f.nickname ?? f.name}` }),
        button('btn-small', 'Vớt', () => run(() => actions.take(f.id)), { 'aria-label': `Vớt ${f.nickname ?? f.name}` })));
  };

  const bagCard = ({ item_code: code, quantity }) => {
    const item = gameData.items[code];
    return h('button', {
      type: 'button',
      class: 'item-card item-pick',
      'aria-label': `Thả ${item.name}`,
      onclick: () => run(() => actions.release(code)),
    },
    h('img', { src: itemIcon(code, gameData), alt: '' }),
    h('span', { class: 'item-qty' }, `×${quantity}`),
    h('span', { class: 'item-name' }, item.name),
    h('span', { class: 'item-sub' }, 'Thả vào ao'));
  };

  function render() {
    const pond = actions.pond();
    const bag = actions.bag().filter((i) => i.quantity > 0 && gameData.items[i.item_code]?.category === 'fish');
    const { next } = pond;
    const canPay = next && actions.character().coins >= next.price;
    body.replaceChildren(
      h('div', { class: 'pond-tools' },
        button('btn-primary btn-small', pond.can_feed ? '🍚 Cho ăn' : pond.fish.length ? '🍚 Đã no' : '🍚 Cho ăn', () => run(actions.feed), { disabled: !pond.can_feed }),
        next
          ? button('btn-small', `⬆️ Nâng ao: ${next.capacity} con (${fmt.format(next.price)} xu)`, () => run(() => actions.upgrade(next.level)), { disabled: !canPay })
          : h('span', { class: 'item-sub' }, 'Ao đã rộng nhất.')),
      h('div', { class: 'stash-panes' },
        h('section', { class: 'stash-pane', 'aria-label': 'Cá trong ao' },
          h('div', { class: 'stash-head' }, h('h3', {}, `Trong ao ${pond.fish.length}/${pond.capacity}`)),
          pond.fish.length ? h('div', { class: 'item-grid' }, pond.fish.map(fishCard)) : h('p', { class: 'empty' }, 'Ao đang trống. Thả một con cá từ túi vào nhé!')),
        h('section', { class: 'stash-pane', 'aria-label': 'Cá trong túi' },
          h('div', { class: 'stash-head' }, h('h3', {}, 'Cá trong túi')),
          bag.length ? h('div', { class: 'item-grid' }, bag.map(bagCard)) : h('p', { class: 'empty' }, 'Túi chưa có con cá nào. Đi câu thôi!'))),
      h('p', { class: 'shop-desc' }, `Cho ăn mỗi ngày một lần để cá lớn. Cá cỡ lớn bán được giá gấp ${fmt.format(gameData.pond.large_price_mult)} lần; vớt sớm thì chỉ là cá thường.`),
    );
  }
  render();
}

/**
 * Thẻ của một con cá: tên, độ hiếm, cỡ, đặt tên riêng.
 * @param {{rename?: Function, take?: Function, back?: () => void}} actions thiếu rename/take = chỉ xem
 */
export function openFishCard(gameData, f, actions = {}) {
  const def = gameData.fish.fish.find((x) => x.id === f.fish_id);
  const rarity = gameData.fish.rarities[f.rarity];
  const input = h('input', { type: 'text', value: f.nickname ?? '', maxlength: gameData.pond.nickname_max_length, placeholder: 'Đặt tên riêng…', 'aria-label': 'Tên riêng của cá' });
  const content = h('div', { class: 'fish-card' },
    h('img', { class: 'catch-fish', src: fishIcon(f.fish_id, def.color), alt: '' }),
    h('div', { class: 'catch-name' }, f.nickname ?? f.name),
    f.nickname ? h('div', { class: 'catch-meta' }, f.name) : null,
    h('span', { class: 'rarity-tag', style: { background: rarity.color } }, rarity.name),
    h('div', { class: 'catch-meta' }, `Cỡ ${f.size_name.toLowerCase()} · ${f.growth >= 1 ? 'đã lớn hết cỡ' : `lớn được ${Math.round(f.growth * 100)}%`} · ${f.hungry ? 'đang đói' : 'đang no'}`));

  // Chờ server xong mới đóng thẻ; lỗi thì để nguyên cho bấm lại
  const act = async (fn) => {
    if (content.inert) return;
    audio.click();
    content.inert = true;
    const done = await fn();
    content.inert = false;
    if (!done) return;
    closePanel();
    actions.back?.();
  };
  if (actions.rename) {
    content.append(h('form', { class: 'fish-name-form', onsubmit: (e) => {
      e.preventDefault();
      act(() => actions.rename(f.id, input.value));
    } }, input, h('button', { type: 'submit', class: 'btn btn-small btn-primary' }, 'Lưu tên')));
  }
  const tools = h('div', { class: 'menu-row' });
  if (actions.back) tools.append(h('button', { type: 'button', class: 'btn btn-small', onclick: () => actions.back() }, '← Ao cá'));
  if (actions.take) tools.append(h('button', { type: 'button', class: 'btn btn-small', onclick: () => act(() => actions.take(f.id)) }, 'Vớt về túi'));
  if (tools.childElementCount) content.append(tools);
  openPanel({ title: f.nickname ?? f.name, content });
}
