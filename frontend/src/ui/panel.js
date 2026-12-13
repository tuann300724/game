// Khung cửa sổ (modal) dùng chung cho túi đồ, sổ cá, cửa hàng, chọn hạt giống.
import { audio } from '../systems/audio.js';
import { h, uiRoot } from './dom.js';

let current = null;

export function isPanelOpen() {
  return current !== null;
}

export function closePanel() {
  if (!current) return;
  const { el, onClose, onKey } = current;
  current = null;
  window.removeEventListener('keydown', onKey);
  el.classList.add('modal-out');
  setTimeout(() => el.remove(), 180);
  onClose?.();
}

/** Phím Tab chạy vòng trong cửa sổ, không lọt ra các nút phía sau. */
function keepFocusInside(e, card) {
  const list = [...card.querySelectorAll('button, input, select, textarea, a[href]')].filter((x) => !x.disabled && x.getClientRects().length);
  if (!list.length) return;
  const [first, last] = [list[0], list.at(-1)];
  const at = document.activeElement;
  const outside = !card.contains(at);
  if (e.shiftKey ? outside || at === first : outside || at === last) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  }
}

/**
 * Mở một cửa sổ. Chỉ một cửa sổ được mở tại một thời điểm.
 * @param {{title: string, content: HTMLElement, onClose?: () => void, wide?: boolean}} opts
 * @returns {{body: HTMLElement, setContent: (el: HTMLElement) => void}}
 */
export function openPanel({ title, content, onClose, wide = false }) {
  closePanel();
  const body = h('div', { class: 'modal-body' }, content);
  const closeBtn = h('button', { type: 'button', class: 'btn btn-round modal-close', 'aria-label': 'Đóng' }, '✕');
  const card = h(
    'div',
    { class: `panel modal-card${wide ? ' modal-wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'modal-head' }, h('h2', {}, title), closeBtn),
    body,
  );
  const el = h('div', { class: 'modal-backdrop' }, card);
  el.addEventListener('pointerdown', (e) => {
    if (e.target === el) closePanel();
  });
  closeBtn.addEventListener('click', () => {
    audio.click();
    closePanel();
  });
  const onKey = (e) => {
    if (e.key === 'Escape') closePanel();
    if (e.key === 'Tab') keepFocusInside(e, card);
  };
  window.addEventListener('keydown', onKey);
  uiRoot().append(el);
  current = { el, onClose, onKey };
  audio.pop();
  return {
    body,
    setContent: (node) => body.replaceChildren(node),
  };
}

/**
 * Hỏi xác nhận bằng cửa sổ trong game.
 * @returns {Promise<boolean>} đóng cửa sổ kiểu gì khác nút đồng ý đều là false
 */
export function confirmPanel({ title, text, ok, cancel }) {
  return new Promise((resolve) => {
    let answer = false;
    const button = (label, cls, value) => {
      const b = h('button', { type: 'button', class: `btn ${cls}` }, label);
      b.addEventListener('click', () => {
        answer = value;
        closePanel();
      });
      return b;
    };
    openPanel({
      title,
      content: h('div', { class: 'confirm-box' }, h('p', {}, text),
        h('div', { class: 'menu-row' }, button(cancel, 'btn-primary', false), button(ok, 'confirm-ok', true))),
      onClose: () => resolve(answer),
    });
  });
}
