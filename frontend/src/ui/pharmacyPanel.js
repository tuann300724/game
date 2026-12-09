// Nhà Thuốc: dược sĩ khám bệnh (chẩn đoán + gợi ý thuốc) và bán thuốc.
import { audio } from '../systems/audio.js';
import { itemIcon } from '../systems/icons.js';
import { vitals } from '../systems/vitals.js';
import { h } from './dom.js';
import { openPanel } from './panel.js';

const fmt = new Intl.NumberFormat('vi-VN');

/**
 * @param {object} gameData
 * @param {{character: () => object, items: () => object[], buy: (code: string, qty: number, deliver: boolean) => Promise<void>,
 *   examine: () => Promise<object|undefined>}} ctx
 */
export function openPharmacyPanel(gameData, ctx) {
  let diagnosis = null;
  let deliver = false;
  const { base_fee: baseFee, fee_per_kg: perKg } = gameData.carry.delivery;
  const panel = openPanel({ title: '💊 Nhà Thuốc', content: h('div'), wide: true });

  const run = async (btn, fn) => {
    btn.disabled = true;
    try {
      await fn();
    } finally {
      render();
    }
  };

  const examBox = () => {
    const fee = gameData.medicines.exam_fee;
    const btn = h('button', { type: 'button', class: 'btn btn-primary btn-small' }, `Khám bệnh · ${fee ? `${fee} xu` : 'miễn phí'}`);
    btn.addEventListener('click', () => {
      audio.click();
      run(btn, async () => {
        diagnosis = (await ctx.examine()) ?? diagnosis;
      });
    });
    let result = h('p', { class: 'shop-desc' }, 'Bạn thấy trong người thế nào? Để mình khám cho nhé!');
    if (diagnosis && !diagnosis.length) {
      const v = vitals.current;
      result = h('p', { class: 'shop-desc' }, `Không có bệnh gì. Thân nhiệt ${v.body_temp.toFixed(1)}°C, sức khỏe ${Math.floor(v.health)}/100. Nhớ giữ ấm nhé!`);
    } else if (diagnosis) {
      result = h('div', { class: 'exam-result' }, diagnosis.map((d) => h('p', { class: 'shop-desc' },
        h('b', {}, `${d.name} (${d.stage})`),
        d.incubating ? '. Vào chỗ ấm nghỉ ngay thì có thể khỏi trước khi phát bệnh.' : `. Triệu chứng: ${d.symptoms.toLowerCase()}.`,
        ` Nên dùng: ${d.recommended.map((code) => gameData.items[code].name).join(' hoặc ')}.`)));
    }
    return h('div', { class: 'exam-box' }, result, btn);
  };

  const row = (med) => {
    const code = `med_${med.id}`;
    const owned = ctx.items().find((i) => i.item_code === code)?.quantity ?? 0;
    const suggested = diagnosis?.some((d) => d.recommended.includes(code));
    const price = med.price + (deliver ? baseFee + Math.ceil(gameData.items[code].weight * perKg) : 0);
    const buyBtn = h('button', { type: 'button', class: 'btn btn-primary btn-small' }, `${deliver ? 'Gửi' : 'Mua'} · ${fmt.format(price)} xu`);
    buyBtn.disabled = price > ctx.character().coins;
    buyBtn.addEventListener('click', () => run(buyBtn, () => ctx.buy(code, 1, deliver)));
    return h('div', { class: `shop-row${suggested ? ' med-suggested' : ''}` },
      h('img', { src: itemIcon(code, gameData), alt: '' }),
      h('div', { class: 'shop-info' },
        h('div', { class: 'shop-name' }, med.name, owned ? ` (đang có ${owned})` : '', suggested ? h('span', { class: 'med-tag' }, 'Nên dùng') : null),
        h('div', { class: 'shop-desc' }, `${med.desc} Cách ${med.interval_minutes} phút, tối đa ${med.max_per_day} lần/ngày.`)),
      buyBtn);
  };

  function render() {
    const toggle = h('input', { type: 'checkbox', class: 'sell-checkbox', checked: deliver, onchange: () => {
      deliver = toggle.checked;
      render();
    } });
    panel.setContent(h('div', { class: 'bld-body' },
      h('div', { class: 'shop-coins' }, h('span', { class: 'coin-icon', 'aria-hidden': 'true' }), `${fmt.format(ctx.character().coins)} xu`),
      examBox(),
      h('div', { class: 'section-title' }, 'Thuốc và đồ giữ ấm (dùng trong Túi đồ → Thuốc)'),
      h('label', { class: 'sell-select-all' }, toggle, h('span', {}, '🚚 Gửi về tủ kho ở nhà (giá đã gồm phí giao)')),
      h('div', { class: 'shop-list' }, gameData.medicines.medicines.map(row))));
  }
  render();
}
