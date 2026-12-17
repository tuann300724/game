// Bước nhập mã 6 số gửi qua email, dùng chung cho màn đăng nhập và trang quản trị.
// Tài khoản cũ chưa có email thì hỏi email trước rồi mới tới mã.
import { api } from '../api/client.js';
import { h } from './dom.js';

const TITLES = { register: 'Xác minh email', login: 'Thiết bị mới', link: 'Liên kết email' };

/** Kiểm tra sơ để báo sớm; server kiểm tra lại. */
export const looksLikeEmail = (v) => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v);

/**
 * @param {object} first thông tin chờ mã (challenge) từ /auth/register hoặc /auth/login
 * @param {{onDone: (res: object) => Promise<void>, onBack: () => void}} opts onDone nhận kết quả đăng nhập
 */
export function createVerifyForm(first, { onDone, onBack }) {
  let ch = first;
  let resendAt = 0;
  let timer = 0;
  const form = h('form', { class: 'auth-form verify-form', novalidate: true });

  const setChallenge = (next) => {
    ch = next;
    resendAt = Date.now() + ch.resend_in * 1000;
  };

  const button = (label, cls, onClick) => {
    const b = h('button', { type: onClick ? 'button' : 'submit', class: `btn ${cls}` }, label);
    if (onClick) b.addEventListener('click', onClick);
    return b;
  };
  const back = () => {
    clearInterval(timer);
    onBack();
  };

  /** Khóa nút trong lúc gửi, lỗi thì hiện ngay dưới ô nhập. */
  const guard = async (btn, error, fn) => {
    if (btn.disabled) return;
    btn.disabled = true;
    error.textContent = '';
    try {
      await fn();
    } catch (err) {
      error.textContent = err.message || 'Có lỗi xảy ra, thử lại nhé.';
    } finally {
      btn.disabled = false;
    }
  };

  function askEmail() {
    const email = h('input', { id: 'verify-email', type: 'email', autocomplete: 'email', inputmode: 'email', maxlength: 254, placeholder: 'vd: be.meo@gmail.com' });
    const error = h('p', { class: 'form-error', role: 'alert' });
    const submit = button('Gửi mã', 'btn-primary btn-block');
    form.onsubmit = (e) => {
      e.preventDefault();
      guard(submit, error, async () => {
        if (!looksLikeEmail(email.value.trim())) throw new Error('Email chưa đúng, kiểm tra lại nhé.');
        setChallenge((await api.verifyEmail(ch.id, email.value.trim())).challenge);
        askCode();
      });
    };
    form.replaceChildren(
      h('h2', { class: 'verify-title' }, TITLES.link),
      h('p', { class: 'verify-note' }, 'Tài khoản của bạn chưa có email. Thêm email một lần để bảo vệ tài khoản nhé.'),
      h('label', { class: 'field', for: 'verify-email' }, h('span', {}, 'Email'), email),
      error, submit, button('← Quay lại', 'btn-block verify-back', back));
    setTimeout(() => email.focus(), 50);
  }

  function askCode() {
    const code = h('input', { id: 'verify-code', type: 'text', class: 'verify-code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, placeholder: '••••••' });
    const error = h('p', { class: 'form-error', role: 'alert' });
    const submit = button('Xác nhận', 'btn-primary btn-block');
    const again = button('', 'btn-block', () => guard(again, error, async () => {
      setChallenge((await api.resendCode(ch.id)).challenge);
      code.value = '';
      code.focus();
    }).then(tick));
    const tick = () => {
      const left = Math.ceil((resendAt - Date.now()) / 1000);
      again.hidden = !ch.can_resend;
      again.disabled = left > 0;
      again.textContent = left > 0 ? `Gửi lại mã (${left}s)` : 'Gửi lại mã';
    };
    code.addEventListener('input', () => {
      code.value = code.value.replace(/\D/g, '');
      if (code.value.length === 6) form.requestSubmit();
    });
    form.onsubmit = (e) => {
      e.preventDefault();
      guard(submit, error, async () => {
        if (code.value.length !== 6) throw new Error('Nhập đủ 6 số trong email nhé.');
        let res;
        try {
          res = await api.verifyCode(ch.id, code.value);
        } catch (err) {
          code.select();
          throw err;
        }
        clearInterval(timer);
        await onDone(res);
      });
    };
    form.replaceChildren(
      h('h2', { class: 'verify-title' }, TITLES[ch.purpose]),
      h('p', { class: 'verify-note' }, 'Đã gửi mã 6 số tới ', h('b', {}, ch.email_hint), `. Mã dùng được trong ${Math.round(ch.expires_in / 60)} phút. Chưa thấy thì xem thử mục thư rác nhé.`),
      h('label', { class: 'field', for: 'verify-code' }, h('span', {}, 'Mã xác minh'), code),
      error, submit, again, button('← Quay lại', 'btn-block verify-back', back));
    tick();
    timer = setInterval(() => (form.isConnected ? tick() : clearInterval(timer)), 500);
    setTimeout(() => code.focus(), 50);
  }

  setChallenge(first);
  if (ch.needs_email) askEmail();
  else askCode();
  return form;
}
