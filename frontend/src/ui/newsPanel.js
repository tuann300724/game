// Bảng thông báo: quà đang chờ nhận ở trên, tin của quản trị viên ở dưới.
import { furnitureIcon } from '../systems/furnitureArt.js';
import { itemIcon } from '../systems/icons.js';
import { KIND_ICONS, news } from '../systems/news.js';
import { h } from './dom.js';
import { openPanel } from './panel.js';

const fmt = new Intl.NumberFormat('vi-VN');
const when = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

/** @param {{gameData: object, onClaim: (gift: object) => Promise<void>}} opts */
export function openNewsPanel({ gameData, onClaim }) {
  const body = h('div', { class: 'news' });

  const giftIcon = (i) => {
    if (i.kind === 'item') return h('img', { src: itemIcon(i.code, gameData), alt: '' });
    const def = i.kind === 'furniture' && gameData.furniture.items.find((f) => f.id === i.code);
    return def ? h('img', { src: furnitureIcon(def), alt: '' }) : h('span', { 'aria-hidden': 'true' }, '👕');
  };

  const giftCard = (g) => {
    const claim = h('button', { type: 'button', class: 'btn btn-primary btn-small' }, 'Nhận quà');
    claim.addEventListener('click', async () => {
      claim.disabled = true;
      await onClaim(g);
      claim.disabled = false;
    });
    return h('article', { class: 'news-gift' },
      h('div', { class: 'news-gift-info' },
        h('b', {}, `🎁 ${g.message}`),
        h('div', { class: 'news-gift-items' },
          g.coins ? h('span', { class: 'chip-item' }, h('span', { class: 'coin-icon', 'aria-hidden': 'true' }), `${fmt.format(g.coins)} xu`) : null,
          g.items.map((i) => h('span', { class: 'chip-item' }, giftIcon(i), i.kind === 'wear' ? i.name : `${i.qty} ${i.name}`)))),
      claim);
  };

  const post = (a) => h('article', { class: `news-post news-${a.kind}` },
    h('div', { class: 'news-meta' }, `${KIND_ICONS[a.kind] ?? '📢'} ${a.kind_name} · ${when.format(new Date(a.created_at))}`),
    h('h3', {}, a.title),
    a.body ? h('p', {}, a.body) : null);

  const render = () => {
    const posts = news.active('on_board');
    body.replaceChildren(
      ...news.gifts.map(giftCard),
      ...(posts.length ? posts.map(post) : [h('p', { class: 'empty' }, 'Chưa có thông báo nào.')]));
  };
  news.addEventListener('change', render);
  render();
  openPanel({ title: '📢 Thông báo', content: body, onClose: () => news.removeEventListener('change', render) });
  news.markSeen();
  news.load();
}
