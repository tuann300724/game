// Thẻ chúc mừng khi câu được cá.
import { fishIcon } from '../systems/icons.js';
import { h, uiRoot } from './dom.js';

/**
 * @param {{fish: object, first_time: boolean, new_record: boolean, released: boolean}} result
 * @param {(itemCode: string) => Promise<any>} [onPond] thả con cá vào ao; trả về giá trị rỗng nếu không thả được
 */
export function showCatchPopup(result, onPond) {
  const f = result.fish;
  const close = () => {
    el.classList.add('modal-out');
    setTimeout(() => el.remove(), 200);
  };
  const keep = Boolean(onPond) && !result.released && !result.hold;
  const ok = h('button', { type: 'button', class: 'btn btn-primary' }, keep ? '🎒 Cất vào túi' : result.hold ? '🧊 Cho vào thùng đá' : 'Tuyệt vời!');
  ok.addEventListener('click', close);
  const pond = keep && h('button', { type: 'button', class: 'btn' }, '🐟 Thả vào ao');
  if (pond) {
    pond.addEventListener('click', async () => {
      clearTimeout(timer);
      pond.disabled = true;
      // Ao đầy: cá vẫn ở trong túi, người chơi đọc lời báo rồi cất
      if (await onPond(`fish_${f.id}`)) close();
    });
  }
  const el = h(
    'div',
    { class: 'catch-popup', role: 'status' },
    h(
      'div',
      { class: 'panel catch-card' },
      h('div', { class: 'catch-badges' },
        result.first_time ? h('span', { class: 'badge badge-new' }, 'Loài mới!') : null,
        result.new_record ? h('span', { class: 'badge badge-record' }, 'Kỷ lục mới!') : null,
      ),
      h('img', { class: 'catch-fish', src: fishIcon(f.id, f.color), alt: '' }),
      h('div', { class: 'catch-name' }, f.name),
      h('span', { class: 'rarity-tag', style: { background: f.rarity_color } }, f.rarity_name),
      h('div', { class: 'catch-meta' }, `${f.size} cm · giá ${f.price} xu`),
      result.released ? h('div', { class: 'catch-meta' }, 'Túi không đủ chỗ nên bạn đã thả cá về nước. Sổ cá vẫn ghi lại.') : null,
      h('div', { class: 'catch-actions' }, pond, ok),
    ),
  );
  uiRoot().append(el);
  setTimeout(() => ok.focus(), 50);
  const timer = setTimeout(close, keep ? 12000 : 5000);
}
