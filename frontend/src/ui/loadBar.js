// Thanh khối lượng dùng chung cho túi đồ, bảng kho và giỏ hàng.
import { h } from './dom.js';

const num = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });

export const kg = (n) => `${num.format(n)} kg`;

/**
 * @param {{weight: number, max_weight: number, slots: number, max_slots: number}} load số liệu từ server
 * @param {number} [heavyFrom] từ tỉ lệ này thì tô màu cảnh báo
 */
export function loadBar(load, label, heavyFrom = 1) {
  const ratio = load.weight / load.max_weight;
  const full = ratio >= 0.999 || load.slots >= load.max_slots;
  return h('div', { class: 'load-box' },
    h('div', { class: 'load-text' },
      h('span', {}, `${num.format(load.weight)}/${kg(load.max_weight)}`),
      h('span', {}, `${load.slots}/${load.max_slots} ô`)),
    h('div', { class: 'load-track', role: 'meter', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': load.max_weight, 'aria-valuenow': load.weight },
      h('div', { class: 'load-fill', style: { width: `${Math.min(100, ratio * 100)}%` }, dataset: { level: full ? 'full' : ratio >= heavyFrom ? 'heavy' : 'ok' } })));
}
