// Thanh sức khỏe trên HUD: thể lực, sức khỏe, nhiệt kế, độ ướt, bệnh. Biểu tượng vẽ bằng SVG, không dùng emoji.
import { audio } from '../systems/audio.js';
import { vitals } from '../systems/vitals.js';
import { h } from './dom.js';

const FACE = '<circle cx="12" cy="12" r="9.5" fill="#ffe2cf" stroke="#b96a5c" stroke-width="1.6"/>';
const line = (d, color = '#5b3a4a', w = 1.8) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;

const ICONS = {
  stamina: '<path d="M13.5 2 5 13.5h5.5L9 22l9.5-12.5H13z" fill="#ffd45e" stroke="#b9781c" stroke-width="1.6" stroke-linejoin="round"/>',
  health: '<path d="M12 20.5S3.5 15 3.5 9A4.6 4.6 0 0 1 12 6.6 4.6 4.6 0 0 1 20.5 9c0 6-8.5 11.5-8.5 11.5z" fill="#f4708c" stroke="#a83a58" stroke-width="1.6" stroke-linejoin="round"/>',
  temp: `<path d="M9.5 4.5a2.5 2.5 0 0 1 5 0v9a4.5 4.5 0 1 1-5 0z" fill="#fff" stroke="#6b5878" stroke-width="1.6"/><circle cx="12" cy="17" r="2.6" fill="#ee5c6c"/>${line('M12 16V8', '#ee5c6c', 2)}`,
  wet: '<path d="M12 2.5S5 10.5 5 15a7 7 0 0 0 14 0c0-4.5-7-12.5-7-12.500z" fill="#6fb8ee" stroke="#2f6fa8" stroke-width="1.6"/>',
  // Cảm lạnh: ho, che miệng
  cough: `${FACE}${line('M6.5 9.500l3 1.5-3 1.500M17.5 9.500l-3 1.5 3 1.5')}<ellipse cx="12" cy="17" rx="4" ry="3" fill="#ffd0b5" stroke="#b96a5c" stroke-width="1.4"/>`,
  // Sốt: mặt đỏ, ngậm nhiệt kế
  fever: `<circle cx="12" cy="12" r="9.5" fill="#ffa9a0" stroke="#b5433f" stroke-width="1.6"/>${line('M7 10.500h3M14 10.500h3')}${line('M11 16.500l8-3', '#fff', 3)}${line('M11 16.500l4-1.5', '#d8343f', 1.6)}`,
  // Lạnh: mặt xanh, răng đánh lập cập
  shiver: `<circle cx="12" cy="12" r="9.5" fill="#cfe6fb" stroke="#4d82b8" stroke-width="1.6"/>${line('M8.5 9v2M15.5 9v2')}${line('M7.5 16l1.5-1.5 1.5 1.5 1.5-1.5 1.5 1.5 1.5-1.5 1.5 1.5')}`,
  // Mệt: mắt nhắm, miệng thở, giọt mồ hôi
  tired: `${FACE}${line('M6.5 10c1 1 2.5 1 3.5 0M14 10c1 1 2.5 1 3.5 0')}<ellipse cx="12" cy="16" rx="2" ry="2.4" fill="#8d3b44"/><path d="M19 3s-2 2.5-2 4a2 2 0 0 0 4 0c0-1.5-2-4-2-4z" fill="#7cc8f5"/>`,
  // Viêm phổi: hai lá phổi
  lungs: `${line('M12 3v8', '#a83a58', 2)}<path d="M10 9c-4 1-6.5 6-6.5 11 3 .5 6.5-.5 6.5-3zM14 9c4 1 6.5 6 6.5 11-3 .5-6.5-.5-6.5-3z" fill="#f79aa8" stroke="#a83a58" stroke-width="1.6" stroke-linejoin="round"/>`,
  // Balo: khối lượng mang theo
  // Say sóng: mặt xanh, mắt xoáy
  seasick: `<circle cx="12" cy="12" r="9.5" fill="#c9ecc0" stroke="#5d9a5c" stroke-width="1.6"/>${line('M7 8.5l3 3M10 8.5l-3 3M14 8.5l3 3M17 8.5l-3 3')}${line('M7.5 16.5c1.500-2 3-2 4.500 0s3 2 4.500 0')}`,
  load: '<path d="M8.5 7V5a3.5 3.5 0 0 1 7 0v2" fill="none" stroke="#7a4f2c" stroke-width="1.8"/><rect x="4.5" y="6.5" width="15" height="15" rx="4" fill="#d99a62" stroke="#7a4f2c" stroke-width="1.6"/><rect x="8" y="13" width="8" height="5" rx="1.5" fill="#f3cfa4" stroke="#7a4f2c" stroke-width="1.3"/>',
  sit: line('M6 4v9h10M6 13v7M16 13v7M6 9h1', '#6b4a6e', 2.4),
  buff: `<path d="M12 2.5 4.5 5.500v6c0 5 3.5 8 7.5 10 4-2 7.5-5 7.5-10v-6z" fill="#a6e3bf" stroke="#3d8a62" stroke-width="1.6" stroke-linejoin="round"/>${line('M12 8v7M8.5 11.500h7', '#fff', 2.4)}`,
};
const kgText = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const ILLNESS_ICON = { cold: 'cough', fever: 'fever', pneumonia: 'lungs' };

/** Biểu tượng SVG dạng <span>. */
export function vitalIcon(name, cls = '') {
  const el = h('span', { class: `v-icon ${cls}`, 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[name]}</svg>`;
  return el;
}

function bar(icon, label) {
  const fill = h('div', { class: `v-fill v-fill-${icon}` });
  const text = h('span', { class: 'v-text' });
  const track = h('div', { class: 'v-track', role: 'meter', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100 }, fill, text);
  return {
    el: h('div', { class: 'v-row', title: label }, vitalIcon(icon), track),
    set(value, low, label) {
      fill.style.width = `${value}%`;
      fill.dataset.low = low ? '1' : '0';
      text.textContent = label ?? `${Math.floor(value)}/100`;
      track.setAttribute('aria-valuenow', Math.floor(value));
    },
  };
}

/**
 * @param {object} gameData
 * @param {{onSit?: () => void}} [opts] có onSit thì hiện nút "Ngồi nghỉ"
 */
export function createVitalsHud(gameData, { onSit } = {}) {
  const { min, max, cold_below: cold, hot_above: hot } = gameData.body;
  const pct = (t) => ((Math.max(min, Math.min(max, t)) - min) / (max - min)) * 100;
  const stamina = bar('stamina', 'Thể lực');
  const health = bar('health', 'Sức khỏe');
  const load = bar('load', 'Khối lượng mang theo');

  // Thang nhiệt: vùng lạnh / dễ chịu / nóng, kim chỉ thân nhiệt
  const needle = h('div', { class: 'v-needle' });
  const temp = h('span', { class: 'v-temp' });
  const scale = h('div', {
    class: 'v-scale',
    role: 'meter',
    'aria-label': 'Thân nhiệt',
    'aria-valuemin': min,
    'aria-valuemax': max,
    style: { background: `linear-gradient(90deg, #7db8f0 0 ${pct(cold)}%, #9adfae ${pct(cold)}% ${pct(hot)}%, #ff9a80 ${pct(hot)}% 100%)` },
  }, needle);
  const tempRow = h('div', { class: 'v-row' }, vitalIcon('temp'), scale, temp);
  const chips = h('div', { class: 'v-chips', 'aria-live': 'polite' });
  const sitLabel = h('span', {}, 'Ngồi nghỉ');
  const sit = h('button', { type: 'button', class: 'v-sit', title: 'Ngồi nghỉ (R)' }, vitalIcon('sit'), sitLabel);
  sit.addEventListener('click', () => {
    audio.click();
    onSit?.();
    sit.blur();
  });
  const el = h('div', { class: 'vitals' }, stamina.el, health.el, load.el, tempRow, h('div', { class: 'v-foot' }, chips, onSit ? sit : null));

  const chip = (icon, text, title, cls = '') => h('span', { class: `v-chip ${cls}`, title }, vitalIcon(icon), text);
  const medName = (id) => gameData.medicines.medicines.find((m) => m.id === id)?.name ?? id;

  const update = () => {
    const v = vitals.current;
    if (!v) return;
    stamina.set(v.stamina, v.emotion === 'tired' || v.exhausted);
    health.set(v.health, v.health < 35);
    const bag = v.load;
    load.set(Math.min(100, (bag.weight / bag.max_weight) * 100), bag.heavy, `${kgText.format(bag.weight)}/${bag.max_weight} kg`);
    load.el.title = `${bag.name}: ${bag.slots}/${bag.max_slots} ô${bag.heavy ? '. Túi nặng: đi chậm, tốn thể lực hơn' : ''}`;
    needle.style.left = `${pct(v.body_temp)}%`;
    const zone = { cold: 'lạnh', ok: 'dễ chịu', hot: 'nóng' }[v.temp_zone];
    temp.textContent = `${v.body_temp.toFixed(1)}°`;
    temp.dataset.zone = v.temp_zone;
    scale.setAttribute('aria-valuenow', v.body_temp);
    scale.setAttribute('aria-valuetext', `${v.body_temp.toFixed(1)} độ, ${zone}`);
    tempRow.title = `Thân nhiệt ${v.body_temp.toFixed(1)}°C (${zone}) · xung quanh ${v.ambient}°C`;
    sitLabel.textContent = v.resting === 'sit' ? 'Đứng dậy' : 'Ngồi nghỉ';
    chips.replaceChildren(...[
      ...v.illnesses.map((i) => chip(ILLNESS_ICON[i.id] ?? i.emotion, `${i.name} ${i.stage}`, i.symptoms, 'v-ill')),
      v.wetness > 0 && chip('wet', `${v.wetness}%`, 'Độ ướt', v.wetness >= 50 ? 'v-warn' : ''),
      v.seasick >= 25 && chip('seasick', v.seasick_now ? 'Say sóng' : `${v.seasick}%`, v.seasick_now ? 'Say sóng: mất thể lực dần. Uống viên chống say sóng hoặc về bến' : 'Hơi chóng mặt vì sóng', v.seasick_now ? 'v-warn' : ''),
      v.buffs.length > 0 && chip('buff', String(v.buffs.length), `Đang có tác dụng: ${v.buffs.map((b) => medName(b.id)).join(', ')}`),
    ].filter(Boolean));
  };
  const onChange = () => {
    // Giao diện đã bị gỡ cùng cảnh: ngừng nghe
    if (el.dataset.mounted && !el.isConnected) vitals.removeEventListener('change', onChange);
    else {
      if (el.isConnected) el.dataset.mounted = '1';
      update();
    }
  };
  vitals.addEventListener('change', onChange);
  requestAnimationFrame(onChange);
  update();
  return el;
}

/** Chip nhỏ (thể lực + sức khỏe); chạm vào mới mở bảng chỉ số đầy đủ. */
export function createVitalsChip(gameData) {
  const stamina = h('span', {});
  const health = h('span', {});
  const panel = h('div', { class: 'house-vitals', hidden: true }, createVitalsHud(gameData));
  const chip = h('button', { type: 'button', class: 'vitals-chip', 'aria-expanded': 'false' }, vitalIcon('stamina'), stamina, vitalIcon('health'), health);
  chip.addEventListener('click', () => {
    audio.click();
    panel.hidden = !panel.hidden;
    chip.setAttribute('aria-expanded', String(!panel.hidden));
    chip.blur();
  });
  const el = h('div', { class: 'vitals-wrap' }, chip, panel);
  const update = () => {
    if (el.dataset.mounted && !el.isConnected) {
      vitals.removeEventListener('change', update);
      return;
    }
    if (el.isConnected) el.dataset.mounted = '1';
    const v = vitals.current;
    if (!v) return;
    stamina.textContent = Math.floor(v.stamina);
    health.textContent = Math.floor(v.health);
    chip.dataset.low = v.exhausted || v.health < 35 || v.illnesses.length ? '1' : '0';
    chip.setAttribute('aria-label', `Thể lực ${Math.floor(v.stamina)}, sức khỏe ${Math.floor(v.health)}. Chạm để xem chi tiết`);
  };
  vitals.addEventListener('change', update);
  requestAnimationFrame(update);
  update();
  return el;
}

/** Hai vạch thể lực/sức khỏe và dấu cảnh báo cho viên nhân vật trên điện thoại; onAlert báo khi cần chú ý. */
export function createVitalsMini(onAlert) {
  const stamina = h('i', { class: 'v-fill v-fill-stamina' });
  const health = h('i', { class: 'v-fill v-fill-health' });
  const signs = h('span', { class: 'mini-signs' });
  const el = h('span', { class: 'mini-vitals' }, h('span', { class: 'mini-track' }, stamina), h('span', { class: 'mini-track' }, health));
  const update = () => {
    if (el.dataset.mounted && !el.isConnected) {
      vitals.removeEventListener('change', update);
      return;
    }
    if (el.isConnected) el.dataset.mounted = '1';
    const v = vitals.current;
    if (!v) return;
    const tired = v.emotion === 'tired' || v.exhausted;
    stamina.style.width = `${v.stamina}%`;
    stamina.dataset.low = tired ? '1' : '0';
    health.style.width = `${v.health}%`;
    health.dataset.low = v.health < 35 ? '1' : '0';
    signs.replaceChildren(...[
      ...v.illnesses.map((i) => ILLNESS_ICON[i.id] ?? i.emotion),
      v.wetness > 0 && 'wet',
      v.seasick_now && 'seasick',
      v.temp_zone !== 'ok' && 'temp',
      v.load.heavy && 'load',
    ].filter(Boolean).map((icon) => vitalIcon(icon)));
    onAlert(tired || v.health < 35 || v.illnesses.length > 0, `Thể lực ${Math.floor(v.stamina)}, sức khỏe ${Math.floor(v.health)}`);
  };
  vitals.addEventListener('change', update);
  requestAnimationFrame(update);
  update();
  return { el, signs };
}
