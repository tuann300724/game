// Nút hành động theo ngữ cảnh (góc dưới phải): Cuốc đất / Gieo hạt / Tưới / Thu hoạch / Câu cá / Vào tiệm.
import { h } from './dom.js';

/**
 * @param {{onPress: () => void, keyHint: boolean}} opts
 */
export function createActionButton({ onPress, keyHint }) {
  const icon = h('span', { class: 'action-icon', 'aria-hidden': 'true' });
  const label = h('span', { class: 'action-label', hidden: true });
  const hint = keyHint ? h('span', { class: 'action-key', 'aria-hidden': 'true' }, 'E') : null;
  const btn = h('button', { type: 'button', class: 'action-btn', hidden: true }, icon, hint);
  const wrap = h('div', { class: 'action-wrap' }, btn, label);
  btn.addEventListener('click', () => onPress());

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
