// Thẻ chúc mừng khi câu được cá.
import { fishIcon } from '../systems/icons.js';
import { h, uiRoot } from './dom.js';

/** @param {{fish: object, first_time: boolean, new_record: boolean}} result */
export function showCatchPopup(result) {
  const f = result.fish;
  const close = () => {
    el.classList.add('modal-out');
    setTimeout(() => el.remove(), 200);
  };
  const ok = h('button', { type: 'button', class: 'btn btn-primary' }, 'Tuyệt vời!');
  ok.addEventListener('click', close);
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
      ok,
    ),
  );
  uiRoot().append(el);
  setTimeout(() => ok.focus(), 50);
  setTimeout(close, 5000);
}
