// Khung tạo nhân vật: tên, bảng chọn ngoại hình pixel, nút xoay xem trước.
import { h } from './dom.js';
import { audio } from '../systems/audio.js';
import { createLookPicker } from './lookPicker.js';

/**
 * @param {{palette: object, onChange: (look: object) => void, onRotate: (delta: number) => void,
 *   onSubmit: (name: string, look: object) => Promise<void>}} opts palette = gameData.character
 */
export function createCreatorPanel({ palette, onChange, onRotate, onSubmit }) {
  const rules = palette.name_rules;
  // Bộ mở đầu giống nhân vật mẫu: tóc đuôi ngựa, hoodie mèo hồng, tai mèo
  const look = {
    gender: 'female',
    bodyType: 'normal',
    hair: '#6b3f2e',
    shirt: '#f57fb0',
    hairStyle: 'classic',
    outfit: 'hoodie_cat',
    headwear: 'cat_black',
  };
  const state = { name: '' };

  const nameInput = h('input', {
    id: 'char-name',
    type: 'text',
    maxlength: rules.max_length,
    placeholder: 'Đặt tên thật dễ thương…',
    autocomplete: 'off',
  });
  const counter = h('span', { class: 'counter' }, `0/${rules.max_length}`);
  const error = h('p', { class: 'form-error', role: 'alert' });
  const submit = h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, 'Vào đảo thôi!');

  const picker = createLookPicker(palette, look, { withBody: true, onChange: () => onChange({ ...look }) });

  nameInput.addEventListener('input', () => {
    state.name = nameInput.value;
    counter.textContent = `${nameInput.value.length}/${rules.max_length}`;
    error.textContent = '';
  });

  const rotateLeft = h('button', { type: 'button', class: 'btn btn-round', 'aria-label': 'Xoay trái' }, '↺');
  const rotateRight = h('button', { type: 'button', class: 'btn btn-round', 'aria-label': 'Xoay phải' }, '↻');
  rotateLeft.addEventListener('click', () => {
    audio.click();
    onRotate(-1);
  });
  rotateRight.addEventListener('click', () => {
    audio.click();
    onRotate(1);
  });

  const form = h(
    'form',
    { class: 'creator-form', novalidate: true },
    h('label', { class: 'field', for: 'char-name' }, h('span', {}, 'Tên nhân vật ', counter), nameInput),
    picker.el,
    error,
    submit,
  );

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    audio.click();
    const name = state.name.trim().replace(/\s+/g, ' ');
    if (name.length < rules.min_length || name.length > rules.max_length) {
      error.textContent = `Tên cần dài từ ${rules.min_length} đến ${rules.max_length} ký tự.`;
      audio.error();
      return;
    }
    submit.disabled = true;
    submit.textContent = 'Đang tạo…';
    try {
      await onSubmit(name, { ...look });
    } catch (err) {
      error.textContent = err.message || 'Có lỗi xảy ra, thử lại nhé.';
      audio.error();
      submit.disabled = false;
      submit.textContent = 'Vào đảo thôi!';
    }
  });

  const panel = h(
    'div',
    { class: 'panel creator-panel' },
    h('h2', {}, 'Tạo nhân vật'),
    h('p', { class: 'subtitle' }, 'Chọn diện mạo cho cư dân mới của đảo'),
    form,
  );
  const rotateBar = h('div', { class: 'rotate-bar' }, rotateLeft, rotateRight);
  setTimeout(() => nameInput.focus(), 50);
  onChange({ ...look });
  return h('div', { class: 'screen screen-creator' }, h('div', { class: 'preview-spacer' }, rotateBar), panel);
}
