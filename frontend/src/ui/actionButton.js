// Nút hành động theo ngữ cảnh (góc dưới phải): Cuốc đất / Gieo hạt / Tưới / Thu hoạch / Câu cá / Vào tiệm.
import { h } from './dom.js';

const SLACK = 14; // px — ngón tay trượt ra ngoài nút quá chừng này thì coi như bỏ

/**
 * @param {{onPress: () => void, onHold: () => boolean, onRelease: () => void, onCancel: () => void, keyHint: boolean}} opts
 *   onHold: vừa nhấn xuống; trả về true nếu đây là hành động giữ–thả (khi đó không gọi onPress nữa)
 */
export function createActionButton({ onPress, onHold, onRelease, onCancel, keyHint }) {
  const icon = h('span', { class: 'action-icon', 'aria-hidden': 'true' });
  const label = h('span', { class: 'action-label', hidden: true });
  const hint = keyHint ? h('span', { class: 'action-key', 'aria-hidden': 'true' }, 'E') : null;
  const btn = h('button', { type: 'button', class: 'action-btn', hidden: true }, icon, hint);
  const wrap = h('div', { class: 'action-wrap' }, btn, label);

  let holding = null; // pointerId đang giữ nút
  let swallow = false; // bỏ qua cú click trình duyệt bắn ra sau khi thả
  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || holding !== null) return;
    swallow = onHold();
    if (!swallow) return;
    holding = e.pointerId;
    btn.setPointerCapture(e.pointerId);
  });
  const end = (e, finish) => {
    if (e.pointerId !== holding) return;
    holding = null;
    finish();
  };
  btn.addEventListener('pointerup', (e) => end(e, onRelease));
  btn.addEventListener('pointercancel', (e) => end(e, onCancel));
  btn.addEventListener('lostpointercapture', (e) => end(e, onCancel));
  btn.addEventListener('pointermove', (e) => {
    const r = btn.getBoundingClientRect();
    const out = Math.max(r.left - e.clientX, e.clientX - r.right, r.top - e.clientY, e.clientY - r.bottom);
    if (out > SLACK) end(e, onCancel);
  });
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  // Space đã là phím tắt của game: nút đang được chọn thì không bấm thêm lần nữa
  btn.addEventListener('keyup', (e) => e.code === 'Space' && e.preventDefault());
  btn.addEventListener('click', () => {
    if (swallow) swallow = false;
    else onPress();
  });

  let lastKey = '';
  return {
    el: wrap,
    /** @param {{icon: string, label: string, disabled?: boolean} | null} action */
    set(action) {
      const key = action ? `${action.icon}|${action.label}|${action.disabled}` : '';
      if (key === lastKey) return;
      lastKey = key;
      btn.hidden = !action;
      label.hidden = !action;
      if (!action) return;
      icon.textContent = action.icon;
      label.textContent = action.label;
      btn.disabled = Boolean(action.disabled);
      btn.setAttribute('aria-label', action.label);
      btn.classList.remove('pulse');
      void btn.offsetWidth;
      btn.classList.add('pulse');
    },
  };
}
