// Khung đăng nhập / đăng ký.
import { h } from './dom.js';
import { audio } from '../systems/audio.js';

const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;

/**
 * @param {{onSubmit: (mode: 'login'|'register', username: string, password: string) => Promise<void>}} opts
 */
export function createAuthPanel({ onSubmit }) {
  let mode = 'login';

  const tabLogin = h('button', { type: 'button', class: 'tab active', role: 'tab' }, 'Đăng nhập');
  const tabRegister = h('button', { type: 'button', class: 'tab', role: 'tab' }, 'Đăng ký');
  const username = h('input', {
    id: 'auth-username',
    type: 'text',
    autocomplete: 'username',
    maxlength: 20,
    placeholder: 'vd: be_meo',
    required: true,
  });
  const password = h('input', {
    id: 'auth-password',
    type: 'password',
    autocomplete: 'current-password',
    maxlength: 72,
    placeholder: 'mật khẩu của bạn',
    required: true,
  });
  const confirm = h('input', {
    id: 'auth-confirm',
    type: 'password',
    autocomplete: 'new-password',
    maxlength: 72,
    placeholder: 'nhập lại mật khẩu',
  });
  const confirmRow = h('label', { class: 'field', hidden: true, for: 'auth-confirm' }, h('span', {}, 'Nhập lại mật khẩu'), confirm);
  const showPw = h('input', { type: 'checkbox', id: 'auth-show' });
  const error = h('p', { class: 'form-error', role: 'alert' });
  const submit = h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, 'Vào đảo');

  const setMode = (m) => {
    mode = m;
    tabLogin.classList.toggle('active', m === 'login');
    tabRegister.classList.toggle('active', m === 'register');
    confirmRow.hidden = m === 'login';
    password.autocomplete = m === 'login' ? 'current-password' : 'new-password';
    submit.textContent = m === 'login' ? 'Vào đảo' : 'Tạo tài khoản';
    password.placeholder = m === 'login' ? 'mật khẩu của bạn' : 'ít nhất 8 ký tự';
    error.textContent = '';
  };
  tabLogin.addEventListener('click', () => {
    audio.click();
    setMode('login');
  });
  tabRegister.addEventListener('click', () => {
    audio.click();
    setMode('register');
  });
  showPw.addEventListener('change', () => {
    const t = showPw.checked ? 'text' : 'password';
    password.type = t;
    confirm.type = t;
  });

  const form = h(
    'form',
    { class: 'auth-form', novalidate: true },
    h('label', { class: 'field', for: 'auth-username' }, h('span', {}, 'Tên đăng nhập'), username),
    h('label', { class: 'field', for: 'auth-password' }, h('span', {}, 'Mật khẩu'), password),
    confirmRow,
    h('label', { class: 'check', for: 'auth-show' }, showPw, ' Hiện mật khẩu'),
    error,
    submit,
  );

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    audio.click();
    const u = username.value.trim();
    const p = password.value;
    if (!USERNAME_RE.test(u)) {
      error.textContent = 'Tên đăng nhập dài 3–20 ký tự, chỉ gồm chữ không dấu, số và dấu gạch dưới.';
      audio.error();
      return;
    }
    if (!p || (mode === 'register' && p.length < 8)) {
      error.textContent = mode === 'register' ? 'Mật khẩu mới cần ít nhất 8 ký tự.' : 'Hãy nhập mật khẩu.';
      audio.error();
      return;
    }
    if (mode === 'register' && p !== confirm.value) {
      error.textContent = 'Hai mật khẩu chưa khớp nhau.';
      audio.error();
      return;
    }
    error.textContent = '';
    submit.disabled = true;
    const oldText = submit.textContent;
    submit.textContent = 'Đang xử lý…';
    try {
      await onSubmit(mode, u, p);
    } catch (err) {
      error.textContent = err.message || 'Có lỗi xảy ra, thử lại nhé.';
      audio.error();
    } finally {
      submit.disabled = false;
      submit.textContent = oldText;
    }
  });

  const panel = h(
    'div',
    { class: 'panel auth-panel' },
    h('h1', { class: 'logo' }, 'Đảo Kẹo Bông'),
    h('p', { class: 'subtitle' }, 'Cuộc sống nhỏ xinh trên hòn đảo của riêng bạn'),
    h('div', { class: 'tabs', role: 'tablist' }, tabLogin, tabRegister),
    form,
  );
  setTimeout(() => username.focus(), 50);
  return h('div', { class: 'screen screen-center' }, panel);
}
