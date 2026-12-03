// Thông báo nhỏ nổi lên ở giữa trên màn hình.
import { h } from './dom.js';

/**
 * @param {string} message
 * @param {'info'|'success'|'error'} [type]
 * @param {number} [duration] ms
 */
export function toast(message, type = 'info', duration = 2600) {
  const box = document.getElementById('toasts');
  if (!box) return;
  const el = h('div', { class: `toast toast-${type}`, role: 'status' }, message);
  box.append(el);
  // Giới hạn số toast đang hiện
  while (box.children.length > 4) box.firstElementChild.remove();
  setTimeout(() => {
    el.classList.add('toast-out');
    el.addEventListener('animationend', () => el.remove(), { once: true });
  }, duration);
}
