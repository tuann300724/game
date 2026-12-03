// Khung tạo nhân vật: tên, bảng màu tóc, màu áo, nút xoay xem trước.
import { h } from './dom.js';
import { audio } from '../systems/audio.js';

/**
 * @param {object} opts
 * @param {{
 *   genders: {id: string, name: string, icon?: string}[],
 *   body_types: {id: string, name: string}[],
 *   hair_colors: {hex: string, name: string}[],
 *   shirt_colors: {hex: string, name: string}[],
 *   name_rules: {min_length: number, max_length: number}
 * }} opts.palette
 * @param {(state: {name: string, gender: string, bodyType: string, hair: string, shirt: string}) => void} opts.onChange
 * @param {(delta: number) => void} opts.onRotate
 * @param {(state: {name: string, gender: string, bodyType: string, hair: string, shirt: string}) => Promise<void>} opts.onSubmit
 */
export function createCreatorPanel({ palette, onChange, onRotate, onSubmit }) {
  const rules = palette.name_rules;
  const genders = palette.genders || [
    { id: 'female', name: 'Nữ', icon: '♀' },
    { id: 'male', name: 'Nam', icon: '♂' },
    { id: 'neutral', name: 'Trung tính', icon: '✦' },
  ];
  const bodyTypes = palette.body_types || [
    { id: 'slim', name: 'Nhỏ nhắn' },
    { id: 'normal', name: 'Cân đối' },
    { id: 'athletic', name: 'Khỏe khoắn' },
    { id: 'chubby', name: 'Mũm mĩm' },
  ];
  const defaultBody = bodyTypes.find((b) => b.id === 'normal') || bodyTypes[0];

  const state = {
    name: '',
    gender: genders[0].id,
    bodyType: defaultBody.id,
    hair: palette.hair_colors[0].hex,
    shirt: palette.shirt_colors[0].hex,
  };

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

  const choiceGroup = (label, options, field, colsClass) => {
    const selectedOpt = options.find((o) => o.id === state[field]) || options[0];
    const caption = h('span', { class: 'swatch-name' }, selectedOpt.name);
    const buttons = options.map((opt) => {
      const text = opt.icon ? `${opt.icon} ${opt.name}` : opt.name;
      const b = h(
        'button',
        {
          type: 'button',
          class: 'choice-pill',
          'aria-pressed': String(state[field] === opt.id),
        },
        text,
      );
      b.addEventListener('click', () => {
        audio.pop();
        state[field] = opt.id;
        buttons.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        caption.textContent = opt.name;
        onChange({ ...state });
      });
      return b;
    });
    return h(
      'div',
      { class: 'field' },
      h('span', {}, label, ' · ', caption),
      h('div', { class: `choice-pills ${colsClass}`, role: 'group', 'aria-label': label }, buttons),
    );
  };

  const swatchGroup = (label, colors, field) => {
    const buttons = colors.map((c) => {
      const b = h('button', {
        type: 'button',
        class: 'swatch',
        style: { background: c.hex },
        title: c.name,
        'aria-label': `${label}: ${c.name}`,
        'aria-pressed': String(state[field] === c.hex),
      });
      b.addEventListener('click', () => {
        audio.pop();
        state[field] = c.hex;
        buttons.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        caption.textContent = c.name;
        onChange({ ...state });
      });
      return b;
    });
    const caption = h('span', { class: 'swatch-name' }, colors[0].name);
    return h(
      'div',
      { class: 'field' },
      h('span', {}, label, ' · ', caption),
      h('div', { class: 'swatches', role: 'group', 'aria-label': label }, buttons),
    );
  };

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
    choiceGroup('Giới tính', genders, 'gender', 'cols-3'),
    choiceGroup('Thể trạng', bodyTypes, 'bodyType', 'cols-2'),
    swatchGroup('Màu tóc', palette.hair_colors, 'hair'),
    swatchGroup('Màu áo', palette.shirt_colors, 'shirt'),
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
      await onSubmit({ ...state, name });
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
  onChange({ ...state });
  return h('div', { class: 'screen screen-creator' }, h('div', { class: 'preview-spacer' }, rotateBar), panel);
}
