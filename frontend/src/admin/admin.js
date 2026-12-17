// Trang quản trị: đăng nhập admin, thống kê, danh sách người chơi, thao tác quản lý và nhật ký.
// Mọi quyền đều do server kiểm tra (/api/v1/admin/*); trang này chỉ hiển thị và gửi yêu cầu.
import { api, ApiError, clearToken, getToken, request, setToken } from '../api/client.js';
import { h } from '../ui/dom.js';
import { toast } from '../ui/toast.js';
import { avatarUrl } from '../ui/avatarEditor.js';
import { createVerifyForm } from '../ui/verifyForm.js';

const PAGE_SIZE = 20;
const app = document.getElementById('admin-app');

const adminApi = {
  stats: () => request('GET', '/admin/stats'),
  users: (q, status, page) =>
    request('GET', `/admin/users?${new URLSearchParams({ q, status, page: String(page), size: String(PAGE_SIZE) })}`),
  user: (id) => request('GET', `/admin/users/${id}`),
  ban: (id, banned, reason) => request('POST', `/admin/users/${id}/ban`, { banned, reason }),
  removeAvatar: (id) => request('POST', `/admin/users/${id}/avatar/remove`),
  logout: (id) => request('POST', `/admin/users/${id}/logout`),
  setAdmin: (id, isAdmin) => request('POST', `/admin/users/${id}/admin`, { is_admin: isAdmin }),
  password: (id, newPassword) => request('POST', `/admin/users/${id}/password`, { new_password: newPassword }),
  coins: (id, delta, reason) => request('POST', `/admin/users/${id}/coins`, { delta, reason }),
  exp: (id, track, delta, reason) => request('POST', `/admin/users/${id}/exp`, { track, delta, reason }),
  level: (id, track, level, reason) => request('POST', `/admin/users/${id}/level`, { track, level, reason }),
  gift: (id, gift) => request('POST', `/admin/users/${id}/gift`, gift),
  giftMany: (target, gift) => request('POST', '/admin/gifts', { target, ...gift }),
  catalog: () => request('GET', '/admin/gifts/catalog'),
  announcements: () => request('GET', '/admin/announcements'),
  announce: (body) => request('POST', '/admin/announcements', body),
  removeAnnouncement: (id) => request('POST', `/admin/announcements/${id}/delete`),
  remove: (id, confirmUsername) => request('POST', `/admin/users/${id}/delete`, { confirm_username: confirmUsername }),
  audit: (page) => request('GET', `/admin/audit?page=${page}&size=30`),
};

const ACTION_LABELS = {
  ban: '🔒 Khóa tài khoản',
  unban: '🔓 Mở khóa',
  force_logout: '🚪 Đăng xuất mọi nơi',
  grant_admin: '🛡️ Cấp quyền admin',
  revoke_admin: '🧹 Gỡ quyền admin',
  reset_password: '🔑 Đặt lại mật khẩu',
  adjust_coins: '💰 Chỉnh xu',
  delete_user: '🗑️ Xóa tài khoản',
  adjust_exp: '⭐ Chỉnh kinh nghiệm',
  set_level: '🎚️ Đặt cấp',
  gift: '🎁 Tặng quà',
  gift_all: '🎁 Tặng quà mọi người',
  gift_online: '🎁 Tặng quà người đang online',
  announce: '📢 Đăng thông báo',
  remove_announcement: '🧹 Gỡ thông báo',
};

const fmtNum = (n) => Number(n).toLocaleString('vi-VN');
const fmtTime = (iso) => {
  if (!iso) return '—';
  // Server lưu giờ UTC không kèm múi giờ → thêm 'Z' để trình duyệt đổi sang giờ máy
  const d = new Date(/[zZ+]/.test(iso.slice(19)) ? iso : `${iso}Z`);
  return d.toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
};

function showError(err) {
  toast(err instanceof ApiError ? err.message : 'Có lỗi xảy ra, thử lại nhé.', 'error', 3500);
}

/** Chạy một thao tác với nút bấm: khóa nút trong lúc chờ, báo lỗi bằng toast. */
async function busy(button, fn) {
  if (button) button.disabled = true;
  try {
    return await fn();
  } catch (err) {
    showError(err);
    return null;
  } finally {
    if (button) button.disabled = false;
  }
}

// ---------------- Đăng nhập ----------------
function renderLogin(message = '') {
  const username = h('input', { type: 'text', autocomplete: 'username', maxlength: 20, required: true });
  const password = h('input', { type: 'password', autocomplete: 'current-password', maxlength: 72, required: true });
  const error = h('div', { class: 'form-error', role: 'alert' }, message);
  const submit = h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, 'Đăng nhập');
  const form = h('form', { class: 'admin-login panel' },
    h('div', { class: 'admin-logo', 'aria-hidden': 'true' }, '🛡️'),
    h('h1', {}, 'Quản trị Đảo Kẹo Bông'),
    h('p', { class: 'admin-muted' }, 'Chỉ tài khoản có quyền quản trị mới vào được.'),
    h('label', { class: 'field' }, h('span', {}, 'Tên tài khoản'), username),
    h('label', { class: 'field' }, h('span', {}, 'Mật khẩu'), password),
    error,
    submit,
    h('a', { class: 'admin-link', href: '/' }, '← Về trò chơi'));
  const box = h('div', { class: 'admin-center' }, form);
  const enter = async (res) => {
    if (!res.user.is_admin) {
      box.replaceChildren(form);
      error.textContent = 'Tài khoản này không có quyền quản trị.';
      return;
    }
    setToken(res.access_token); // dùng chung phiên với trò chơi (cùng tên miền)
    start();
  };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    error.textContent = '';
    await busy(submit, async () => {
      try {
        const res = await api.login(username.value.trim(), password.value);
        if (res.challenge) {
          const verify = createVerifyForm(res.challenge, { onDone: enter, onBack: () => box.replaceChildren(form) });
          verify.classList.add('admin-login', 'panel');
          box.replaceChildren(verify);
        } else await enter(res);
      } catch (err) {
        error.textContent = err instanceof ApiError ? err.message : 'Không đăng nhập được.';
      }
    });
  });
  app.replaceChildren(box);
  username.focus();
}

// ---------------- Khung chính ----------------
const state = { me: null, q: '', status: 'all', page: 1, auditPage: 1, tab: 'users', track: 'total' };
let statsEl;
let mainEl;
let drawerEl;

async function start() {
  if (!getToken()) {
    renderLogin();
    return;
  }
  try {
    state.me = await api.me();
  } catch (err) {
    clearToken();
    renderLogin(err instanceof ApiError && err.status === 401 ? 'Phiên đăng nhập đã hết, đăng nhập lại nhé.' : '');
    return;
  }
  if (!state.me.is_admin) {
    renderLogin(`Tài khoản “${state.me.username}” không có quyền quản trị.`);
    return;
  }
  renderShell();
}

function renderShell() {
  const tabs = h('nav', { class: 'admin-tabs', role: 'tablist' },
    tabButton('users', '👥 Người chơi'),
    tabButton('gifts', '🎁 Tặng quà'),
    tabButton('news', '📢 Thông báo'),
    tabButton('audit', '📜 Nhật ký'));
  statsEl = h('section', { class: 'admin-stats', 'aria-label': 'Thống kê' });
  mainEl = h('main', { class: 'admin-main' });
  drawerEl = h('aside', { class: 'admin-drawer', hidden: true, 'aria-label': 'Chi tiết người chơi' });
  const logout = h('button', { type: 'button', class: 'btn btn-small' }, 'Đăng xuất');
  logout.addEventListener('click', async () => {
    await api.logout().catch(() => null);
    clearToken();
    renderLogin();
  });
  app.replaceChildren(
    h('header', { class: 'admin-top' },
      h('div', { class: 'admin-brand' }, h('span', { 'aria-hidden': 'true' }, '🛡️'), ' Quản trị Đảo Kẹo Bông'),
      h('div', { class: 'admin-top-right' },
        h('span', { class: 'admin-muted' }, `Xin chào, ${state.me.username}`),
        h('a', { class: 'btn btn-small', href: '/' }, '🎮 Vào game'),
        logout)),
    statsEl,
    tabs,
    mainEl,
    drawerEl);
  loadStats();
  renderTab();
}

function tabButton(id, label) {
  const b = h('button', { type: 'button', class: 'tab', role: 'tab', 'aria-selected': String(state.tab === id) }, label);
  b.addEventListener('click', () => {
    state.tab = id;
    for (const t of b.parentElement.children) t.setAttribute('aria-selected', String(t === b));
    renderTab();
  });
  return b;
}

function renderTab() {
  ({ users: renderUsers, gifts: renderGifts, news: renderNews, audit: renderAudit })[state.tab]();
}

async function loadStats() {
  const res = await busy(null, adminApi.stats);
  if (!res) return;
  const s = res.stats;
  const card = (icon, label, value) =>
    h('div', { class: 'stat-card' }, h('div', { class: 'stat-icon', 'aria-hidden': 'true' }, icon),
      h('div', { class: 'stat-value' }, fmtNum(value)), h('div', { class: 'stat-label' }, label));
  statsEl.replaceChildren(
    card('👥', 'Tài khoản', s.users),
    card('🧸', 'Nhân vật', s.characters),
    card('🟢', 'Đang online', s.online),
    card('✨', 'Mới 24 giờ', s.new_24h),
    card('📅', 'Đăng nhập 24 giờ', s.active_24h),
    card('🔒', 'Bị khóa', s.banned),
    card('🛡️', 'Quản trị viên', s.admins),
    card('💰', 'Tổng xu', s.total_coins));
}

// ---------------- Danh sách người chơi ----------------
function renderUsers() {
  const search = h('input', { type: 'search', placeholder: 'Tìm tên tài khoản, tên nhân vật hoặc ID…', value: state.q, maxlength: 40, 'aria-label': 'Tìm kiếm' });
  const status = h('select', { 'aria-label': 'Lọc trạng thái' },
    ...[['all', 'Tất cả'], ['active', 'Đang hoạt động'], ['banned', 'Bị khóa'], ['admin', 'Quản trị viên']]
      .map(([v, label]) => h('option', { value: v, selected: state.status === v }, label)));
  const tbody = h('tbody');
  const pager = h('div', { class: 'admin-pager' });
  const table = h('div', { class: 'admin-table-wrap' },
    h('table', { class: 'admin-table' },
      h('thead', {}, h('tr', {}, ...['ID', 'Tài khoản', 'Nhân vật', 'Cấp', 'Xu', 'Trạng thái', 'Đăng nhập gần nhất', ''].map((t) => h('th', {}, t)))),
      tbody));

  let timer;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.q = search.value.trim();
      state.page = 1;
      load();
    }, 300);
  });
  status.addEventListener('change', () => {
    state.status = status.value;
    state.page = 1;
    load();
  });

  async function load() {
    tbody.replaceChildren(h('tr', {}, h('td', { colspan: 8, class: 'admin-muted' }, 'Đang tải…')));
    const res = await busy(null, () => adminApi.users(state.q, state.status, state.page));
    if (!res) return;
    if (res.users.length === 0) {
      tbody.replaceChildren(h('tr', {}, h('td', { colspan: 8, class: 'admin-muted' }, 'Không có người chơi nào phù hợp.')));
    } else {
      tbody.replaceChildren(...res.users.map(userRow));
    }
    const pages = Math.max(1, Math.ceil(res.total / res.size));
    const prev = h('button', { type: 'button', class: 'btn btn-small', disabled: state.page <= 1 }, '‹ Trước');
    const next = h('button', { type: 'button', class: 'btn btn-small', disabled: state.page >= pages }, 'Sau ›');
    prev.addEventListener('click', () => { state.page -= 1; load(); });
    next.addEventListener('click', () => { state.page += 1; load(); });
    pager.replaceChildren(prev, h('span', {}, `Trang ${state.page}/${pages} · ${fmtNum(res.total)} tài khoản`), next);
  }

  mainEl.replaceChildren(h('div', { class: 'admin-toolbar' }, search, status), table, pager);
  reloadUsers = load;
  load();
}

let reloadUsers = () => {};

function badges(u) {
  return h('span', { class: 'badges' },
    u.is_active ? h('span', { class: 'badge badge-ok' }, 'Hoạt động') : h('span', { class: 'badge badge-ban' }, 'Bị khóa'),
    u.is_admin ? h('span', { class: 'badge badge-admin' }, 'Admin') : null);
}

function userRow(u) {
  const open = h('button', { type: 'button', class: 'btn btn-small' }, 'Quản lý');
  open.addEventListener('click', () => openUser(u.id));
  const tr = h('tr', { class: u.is_active ? '' : 'row-banned' },
    h('td', {}, String(u.id)),
    h('td', {}, h('b', {}, u.username)),
    h('td', {}, u.character ? u.character.name : h('span', { class: 'admin-muted' }, 'Chưa tạo')),
    h('td', {}, u.character ? String(u.character.level) : '—'),
    h('td', {}, u.character ? fmtNum(u.character.coins) : '—'),
    h('td', {}, badges(u)),
    h('td', {}, fmtTime(u.last_login_at)),
    h('td', {}, open));
  tr.addEventListener('dblclick', () => openUser(u.id));
  return tr;
}

// ---------------- Chi tiết + thao tác ----------------
async function openUser(id) {
  drawerEl.hidden = false;
  drawerEl.replaceChildren(h('div', { class: 'admin-muted drawer-pad' }, 'Đang tải…'));
  const res = await busy(null, () => adminApi.user(id));
  if (!res) {
    drawerEl.hidden = true;
    return;
  }
  if (!res.user.gifts) { // trang đã mới mà server còn chạy mã cũ
    drawerEl.hidden = true;
    toast('Server đang chạy bản cũ. Tắt rồi mở lại server, sau đó tải lại trang này.', 'error', 8000);
    return;
  }
  renderDrawer(res.user);
}

/** Sau mỗi thao tác: làm mới chi tiết, bảng và thống kê. */
async function afterAction(id, message) {
  toast(message, 'success');
  loadStats();
  reloadUsers();
  if (id === null) {
    drawerEl.hidden = true;
    return;
  }
  const res = await busy(null, () => adminApi.user(id));
  if (res) renderDrawer(res.user);
}

function section(title, ...children) {
  return h('section', { class: 'drawer-section' }, h('h3', {}, title), ...children);
}

function renderDrawer(u) {
  const isSelf = u.id === state.me.id;
  const close = h('button', { type: 'button', class: 'btn btn-round btn-mini-round', 'aria-label': 'Đóng' }, '✕');
  close.addEventListener('click', () => { drawerEl.hidden = true; });

  const ch = u.character;
  const dropAvatar = () => {
    const b = h('button', { type: 'button', class: 'btn btn-small btn-danger' }, '🗑️ Gỡ ảnh');
    b.addEventListener('click', () => busy(b, async () => {
      if (!confirm(`Gỡ ảnh đại diện của “${u.username}”?`)) return;
      await adminApi.removeAvatar(u.id);
      await afterAction(u.id, 'Đã gỡ ảnh đại diện.');
    }));
    return b;
  };
  const info = h('dl', { class: 'admin-dl' },
    h('dt', {}, 'ID'), h('dd', {}, String(u.id)),
    h('dt', {}, 'Tạo lúc'), h('dd', {}, fmtTime(u.created_at)),
    h('dt', {}, 'Đăng nhập'), h('dd', {}, fmtTime(u.last_login_at)),
    h('dt', {}, 'Nhân vật'), h('dd', {}, ch ? ch.name : 'Chưa tạo'),
    ...(ch?.avatar ? [h('dt', {}, 'Ảnh đại diện'), h('dd', {}, h('img', { class: 'admin-avatar', src: avatarUrl(ch.avatar), alt: `Ảnh đại diện của ${ch.name}` }), dropAvatar())] : []),
    ...(ch?.tracks ?? []).flatMap((t) => [h('dt', {}, `${t.icon} ${t.name}`),
      h('dd', {}, `Cấp ${t.level} · ${t.exp_to_next ? `${fmtNum(t.exp)} / ${fmtNum(t.exp_to_next)} EXP` : 'tối đa'}`)]),
    h('dt', {}, 'Xu'), h('dd', {}, ch ? fmtNum(ch.coins) : '—'),
    h('dt', {}, 'Vị trí'), h('dd', {}, ch ? `${{ hub: 'Sảnh chính', city: 'Thành phố' }[ch.map_id] ?? 'Đảo nhà'} · ${ch.x}, ${ch.y}` : '—'));

  // --- Khóa / mở khóa ---
  const banReason = h('input', { type: 'text', placeholder: 'Lý do (không bắt buộc)', maxlength: 200, 'aria-label': 'Lý do khóa' });
  const banBtn = h('button', { type: 'button', class: `btn btn-small ${u.is_active ? 'btn-danger' : ''}`, disabled: isSelf },
    u.is_active ? '🔒 Khóa tài khoản' : '🔓 Mở khóa');
  banBtn.addEventListener('click', () => busy(banBtn, async () => {
    if (u.is_active && !confirm(`Khóa tài khoản “${u.username}”? Người này sẽ bị đăng xuất ngay.`)) return;
    await adminApi.ban(u.id, u.is_active, banReason.value.trim());
    await afterAction(u.id, u.is_active ? 'Đã khóa tài khoản.' : 'Đã mở khóa tài khoản.');
  }));

  const logoutBtn = h('button', { type: 'button', class: 'btn btn-small' }, '🚪 Đăng xuất mọi nơi');
  logoutBtn.addEventListener('click', () => busy(logoutBtn, async () => {
    await adminApi.logout(u.id);
    await afterAction(u.id, 'Đã đăng xuất mọi phiên của người chơi.');
  }));

  const adminBtn = h('button', { type: 'button', class: 'btn btn-small', disabled: isSelf && u.is_admin },
    u.is_admin ? '🧹 Gỡ quyền admin' : '🛡️ Cấp quyền admin');
  adminBtn.addEventListener('click', () => busy(adminBtn, async () => {
    if (!u.is_admin && !confirm(`Cấp quyền quản trị cho “${u.username}”?`)) return;
    await adminApi.setAdmin(u.id, !u.is_admin);
    await afterAction(u.id, u.is_admin ? 'Đã gỡ quyền admin.' : 'Đã cấp quyền admin.');
  }));

  // --- Xu ---
  const delta = h('input', { type: 'number', step: 1, placeholder: '+500 hoặc -200', 'aria-label': 'Số xu thay đổi' });
  const coinReason = h('input', { type: 'text', placeholder: 'Lý do (bắt buộc)', maxlength: 200, 'aria-label': 'Lý do chỉnh xu' });
  const coinBtn = h('button', { type: 'button', class: 'btn btn-small', disabled: !ch }, '💰 Chỉnh xu');
  coinBtn.addEventListener('click', () => busy(coinBtn, async () => {
    const d = Number.parseInt(delta.value, 10);
    if (!Number.isFinite(d) || d === 0) { toast('Nhập số xu khác 0.', 'error'); return; }
    if (coinReason.value.trim().length < 3) { toast('Ghi lý do ít nhất 3 ký tự.', 'error'); return; }
    await adminApi.coins(u.id, d, coinReason.value.trim());
    await afterAction(u.id, `Đã ${d > 0 ? 'cộng' : 'trừ'} ${fmtNum(Math.abs(d))} xu.`);
  }));

  // --- Kinh nghiệm / cấp ---
  const trackOf = () => ch.tracks.find((t) => t.code === track.value);
  const track = h('select', { 'aria-label': 'Loại kinh nghiệm', disabled: !ch },
    (ch?.tracks ?? []).map((t) => h('option', { value: t.code, selected: t.code === state.track }, `${t.icon} ${t.name}`)));
  const expDelta = h('input', { type: 'number', step: 1, placeholder: '+1000 hoặc -50', 'aria-label': 'Số kinh nghiệm thay đổi' });
  const expReason = h('input', { type: 'text', placeholder: 'Lý do (bắt buộc)', maxlength: 200, 'aria-label': 'Lý do chỉnh kinh nghiệm' });
  const expBtn = h('button', { type: 'button', class: 'btn btn-small', disabled: !ch }, '⭐ Chỉnh EXP');
  expBtn.addEventListener('click', () => busy(expBtn, async () => {
    const d = Number.parseInt(expDelta.value, 10);
    if (!Number.isFinite(d) || d === 0) { toast('Nhập số kinh nghiệm khác 0.', 'error'); return; }
    if (expReason.value.trim().length < 3) { toast('Ghi lý do ít nhất 3 ký tự.', 'error'); return; }
    await adminApi.exp(u.id, track.value, d, expReason.value.trim());
    await afterAction(u.id, d > 0 ? `${trackOf().name}: đã cộng ${fmtNum(d)} EXP (tự lên cấp nếu đủ).` : `${trackOf().name}: đã trừ ${fmtNum(-d)} EXP.`);
  }));
  const lvInput = h('input', { type: 'number', min: 1, step: 1, placeholder: 'Cấp mới', 'aria-label': 'Cấp mới' });
  const syncTrack = () => {
    if (!ch) return;
    state.track = track.value;
    lvInput.value = trackOf().level;
    lvInput.max = trackOf().max_level;
  };
  track.addEventListener('change', syncTrack);
  syncTrack();
  const lvBtn = h('button', { type: 'button', class: 'btn btn-small', disabled: !ch }, '🎚️ Đặt cấp');
  lvBtn.addEventListener('click', () => busy(lvBtn, async () => {
    const lv = Number.parseInt(lvInput.value, 10);
    if (!Number.isFinite(lv) || lv < 1) { toast('Nhập cấp từ 1 trở lên.', 'error'); return; }
    const reason = expReason.value.trim() || 'Admin đặt cấp';
    await adminApi.level(u.id, track.value, lv, reason.length >= 3 ? reason : 'Admin đặt cấp');
    await afterAction(u.id, `${trackOf().name}: đã đặt cấp ${lv}.`);
  }));

  // --- Quà ---
  const gift = giftForm(async (g) => {
    await adminApi.gift(u.id, g);
    await afterAction(u.id, `Đã gửi quà vào hộp quà của ${ch.name}.`);
    return true;
  });
  const waitingGifts = u.gifts.length
    ? h('ul', { class: 'admin-list' }, u.gifts.map((g) => h('li', {}, `${g.message}: ${giftText(g)}`, h('small', {}, `Chưa nhận · ${g.author} · ${fmtTime(g.created_at)}`))))
    : null;

  // --- Mật khẩu ---
  const pw = h('input', { type: 'password', placeholder: 'Mật khẩu mới (≥ 8 ký tự)', minlength: 8, maxlength: 72, autocomplete: 'new-password', 'aria-label': 'Mật khẩu mới' });
  const pwBtn = h('button', { type: 'button', class: 'btn btn-small' }, '🔑 Đặt lại');
  pwBtn.addEventListener('click', () => busy(pwBtn, async () => {
    if (pw.value.length < 8) { toast('Mật khẩu cần ít nhất 8 ký tự.', 'error'); return; }
    await adminApi.password(u.id, pw.value);
    pw.value = '';
    await afterAction(u.id, 'Đã đặt mật khẩu mới, mọi phiên cũ bị đăng xuất.');
  }));

  // --- Xóa ---
  const confirmName = h('input', { type: 'text', placeholder: `Gõ “${u.username}” để xác nhận`, maxlength: 32, 'aria-label': 'Xác nhận tên tài khoản' });
  const delBtn = h('button', { type: 'button', class: 'btn btn-small btn-danger', disabled: isSelf }, '🗑️ Xóa vĩnh viễn');
  delBtn.addEventListener('click', () => busy(delBtn, async () => {
    if (confirmName.value.trim().toLowerCase() !== u.username) { toast('Tên xác nhận chưa khớp.', 'error'); return; }
    await adminApi.remove(u.id, confirmName.value.trim());
    await afterAction(null, `Đã xóa tài khoản “${u.username}”.`);
  }));

  const txList = u.transactions.length
    ? h('ul', { class: 'admin-list' }, ...u.transactions.map((t) =>
      h('li', {}, h('b', { class: t.delta >= 0 ? 'plus' : 'minus' }, `${t.delta >= 0 ? '+' : ''}${fmtNum(t.delta)}`),
        ` ${t.reason} → ${fmtNum(t.balance_after)}`, h('small', {}, fmtTime(t.created_at)))))
    : h('p', { class: 'admin-muted' }, 'Chưa có giao dịch.');
  const auditList = u.audit.length
    ? h('ul', { class: 'admin-list' }, ...u.audit.map(auditItem))
    : h('p', { class: 'admin-muted' }, 'Chưa có thao tác quản trị nào.');

  drawerEl.replaceChildren(
    h('div', { class: 'drawer-head' }, h('div', {}, h('h2', {}, u.username), badges(u)), close),
    h('div', { class: 'drawer-body' },
      info,
      section('Tài khoản', isSelf ? h('p', { class: 'admin-muted' }, 'Đây là tài khoản của bạn — không tự khóa/xóa/gỡ quyền được.') : null,
        h('div', { class: 'admin-row' }, banReason, banBtn),
        h('div', { class: 'admin-row' }, logoutBtn, adminBtn)),
      section('Xu', h('div', { class: 'admin-row' }, delta, coinReason, coinBtn)),
      section('Tặng quà', ch ? gift : h('p', { class: 'admin-muted' }, 'Tài khoản này chưa tạo nhân vật.'), waitingGifts),
      section('Kinh nghiệm & cấp', h('div', { class: 'admin-row' }, track), h('div', { class: 'admin-row' }, expDelta, expReason, expBtn),
        h('div', { class: 'admin-row' }, lvInput, lvBtn)),
      section('Mật khẩu', h('div', { class: 'admin-row' }, pw, pwBtn)),
      section('Giao dịch xu gần đây', txList),
      section('Lịch sử quản trị', auditList),
      section('Vùng nguy hiểm', h('p', { class: 'admin-muted' }, 'Xóa tài khoản sẽ xóa luôn nhân vật, túi đồ, nông trại và nhà. Không hoàn tác được.'),
        h('div', { class: 'admin-row' }, confirmName, delBtn))));
}

function auditItem(e) {
  const d = e.details || {};
  const extra = [
    d.track ?? null,
    d.players !== undefined ? `${fmtNum(d.players)} người` : null,
    d.coins ? `${fmtNum(d.coins)} xu` : null,
    d.items?.length ? d.items.join(', ') : null,
    d.delta !== undefined ? `${d.delta > 0 ? '+' : ''}${fmtNum(d.delta)} ${e.action === 'adjust_exp' ? 'EXP' : 'xu'}` : null,
    d.level_after !== undefined ? `cấp ${d.level_before} → ${d.level_after}` : null,
    d.reason ? `“${d.reason}”` : null,
  ].filter(Boolean).join(' · ');
  return h('li', {},
    h('b', {}, ACTION_LABELS[e.action] ?? e.action),
    e.target ? ` → ${e.target}` : '',
    extra ? ` (${extra})` : '',
    h('small', {}, `${e.admin} · ${fmtTime(e.created_at)}`));
}

// ---------------- Tặng quà ----------------
const GIFT_GROUPS = { seed: 'Hạt giống', crop: 'Nông sản', fish: 'Cá', bait: 'Mồi câu', medicine: 'Thuốc', furniture: 'Nội thất', wear: 'Quần áo' };
let catalog = null; // tải một lần, dùng chung cho mọi ô chọn quà

const giftText = (g) => [g.coins ? `${fmtNum(g.coins)} xu` : null, ...g.items.map((i) => (i.kind === 'wear' ? i.name : `${i.qty} ${i.name}`))].filter(Boolean).join(', ');

/**
 * Ô soạn một gói quà: xu, các món và lời nhắn.
 * @param {(gift: {message: string, coins: number, items: object[]}, text: string) => Promise<boolean>} send trả về true khi đã gửi
 */
function giftForm(send) {
  const coins = h('input', { type: 'number', min: 0, max: 1000000, step: 1, placeholder: 'Số xu (có thể bỏ trống)', 'aria-label': 'Số xu tặng' });
  const find = h('input', { type: 'search', placeholder: 'Lọc món theo tên…', 'aria-label': 'Lọc món quà' });
  const pick = h('select', { 'aria-label': 'Chọn món quà' }, h('option', { value: '' }, 'Đang tải…'));
  const qty = h('input', { type: 'number', class: 'gift-qty', min: 1, max: 99, step: 1, value: 1, 'aria-label': 'Số lượng' });
  const add = h('button', { type: 'button', class: 'btn btn-small' }, '+ Thêm món');
  const chips = h('div', { class: 'admin-row gift-chips' });
  const message = h('input', { type: 'text', maxlength: 200, placeholder: 'Lời nhắn cho người chơi (bắt buộc)', 'aria-label': 'Lời nhắn' });
  const submit = h('button', { type: 'button', class: 'btn btn-small btn-primary' }, '🎁 Gửi quà');
  let items = [];

  const fill = () => {
    const term = find.value.trim().toLowerCase();
    const shown = (catalog ?? []).filter((i) => i.name.toLowerCase().includes(term));
    pick.replaceChildren(...(shown.length
      ? Object.entries(GIFT_GROUPS).map(([id, label]) => [label, shown.filter((i) => i.group === id)]).filter(([, list]) => list.length)
        .map(([label, list]) => h('optgroup', { label }, list.map((i) => h('option', { value: `${i.kind}:${i.code}` }, i.name))))
      : [h('option', { value: '' }, 'Không có món nào khớp')]));
  };
  const renderChips = () => chips.replaceChildren(...items.map((i) => {
    const drop = h('button', { type: 'button', 'aria-label': `Bỏ ${i.name}` }, '✕');
    drop.addEventListener('click', () => {
      items = items.filter((x) => x !== i);
      renderChips();
    });
    return h('span', { class: 'gift-chip' }, i.kind === 'wear' ? i.name : `${i.qty} ${i.name}`, drop);
  }));

  find.addEventListener('input', fill);
  add.addEventListener('click', () => {
    const item = (catalog ?? []).find((i) => `${i.kind}:${i.code}` === pick.value);
    const n = Number.parseInt(qty.value, 10);
    if (!item) { toast('Chọn một món trước đã.', 'error'); return; }
    if (!(n >= 1 && n <= 99)) { toast('Số lượng từ 1 đến 99.', 'error'); return; }
    const had = items.find((i) => i.kind === item.kind && i.code === item.code);
    if (had) had.qty = Math.min(99, had.qty + n);
    else if (items.length >= 10) { toast('Mỗi gói quà tối đa 10 món.', 'error'); return; }
    else items.push({ ...item, qty: n });
    renderChips();
  });
  submit.addEventListener('click', () => busy(submit, async () => {
    const gift = { message: message.value.trim(), coins: Number.parseInt(coins.value, 10) || 0, items: items.map(({ kind, code, qty: n }) => ({ kind, code, qty: n })) };
    if (!gift.coins && !gift.items.length) { toast('Nhập số xu hoặc thêm ít nhất một món.', 'error'); return; }
    if (gift.message.length < 3) { toast('Viết lời nhắn ít nhất 3 ký tự.', 'error'); return; }
    if (!await send(gift, giftText({ coins: gift.coins, items }))) return;
    items = [];
    coins.value = '';
    message.value = '';
    renderChips();
  }));

  if (catalog) fill();
  else busy(null, adminApi.catalog).then((res) => {
    catalog = res?.items ?? null;
    fill();
  });
  return h('div', { class: 'gift-form' },
    h('div', { class: 'admin-row' }, coins),
    h('div', { class: 'admin-row' }, find, pick, qty, add),
    chips,
    h('div', { class: 'admin-row' }, message, submit));
}

function renderGifts() {
  const target = h('select', { 'aria-label': 'Người nhận' },
    h('option', { value: 'all' }, 'Mọi người chơi (trừ tài khoản bị khóa)'),
    h('option', { value: 'online' }, 'Chỉ người đang online'));
  const form = giftForm(async (gift, text) => {
    if (!confirm(`Gửi cho ${target.value === 'all' ? 'MỌI người chơi' : 'người đang online'}, mỗi người: ${text}?`)) return false;
    const res = await adminApi.giftMany(target.value, gift);
    toast(`Đã gửi quà cho ${fmtNum(res.sent)} người.`, 'success', 3500);
    return true;
  });
  mainEl.replaceChildren(h('div', { class: 'admin-form' },
    h('h3', {}, 'Tặng quà cho nhiều người'),
    h('div', { class: 'admin-row' }, target),
    form,
    h('p', { class: 'admin-muted' }, 'Quà nằm trong hộp quà của từng người tới khi họ bấm nhận. Muốn tặng riêng một người, mở “Quản lý” ở thẻ Người chơi.')));
}

// ---------------- Thông báo ----------------
const NEWS_KINDS = { info: '📢 Thông báo', event: '🎉 Sự kiện', update: '🔧 Cập nhật' };

function renderNews() {
  const kind = h('select', { 'aria-label': 'Loại thông báo' }, Object.entries(NEWS_KINDS).map(([v, label]) => h('option', { value: v }, label)));
  const days = h('select', { 'aria-label': 'Thời gian hiện' },
    [[1, 'Hiện 1 ngày'], [3, 'Hiện 3 ngày'], [7, 'Hiện 7 ngày'], [30, 'Hiện 30 ngày'], ['', 'Hiện tới khi gỡ']].map(([v, label]) => h('option', { value: v, selected: v === 7 }, label)));
  const title = h('input', { type: 'text', maxlength: 80, placeholder: 'Tiêu đề (bắt buộc)', 'aria-label': 'Tiêu đề' });
  const body = h('textarea', { maxlength: 1000, placeholder: 'Nội dung: thời gian, cách tham gia, phần thưởng…', 'aria-label': 'Nội dung' });
  const onBoard = h('input', { type: 'checkbox', checked: true });
  const inChat = h('input', { type: 'checkbox', checked: true });
  const submit = h('button', { type: 'button', class: 'btn btn-small btn-primary' }, '📢 Đăng thông báo');
  const list = h('ul', { class: 'admin-list' });

  const load = async () => {
    const res = await busy(null, adminApi.announcements);
    if (!res) return;
    list.replaceChildren(...(res.announcements.length ? res.announcements.map((a) => {
      const remove = h('button', { type: 'button', class: 'btn btn-small btn-danger' }, 'Gỡ');
      remove.addEventListener('click', () => busy(remove, async () => {
        if (!confirm(`Gỡ thông báo “${a.title}”?`)) return;
        await adminApi.removeAnnouncement(a.id);
        toast('Đã gỡ thông báo.', 'success');
        await load();
      }));
      const where = [a.on_board && 'bảng ở Sảnh', a.in_chat && 'khung chat'].filter(Boolean).join(' + ');
      return h('li', { class: 'admin-post' },
        h('div', {}, h('b', {}, `${NEWS_KINDS[a.kind] ?? ''}: ${a.title}`), a.body ? h('p', {}, a.body) : null,
          h('small', {}, `${where} · ${a.author} · ${fmtTime(a.created_at)} · ${a.expires_at ? `hết hạn ${fmtTime(a.expires_at)}` : 'không hết hạn'}`)),
        remove);
    }) : [h('li', { class: 'admin-muted' }, 'Chưa có thông báo nào đang hiện.')]));
  };
  submit.addEventListener('click', () => busy(submit, async () => {
    if (title.value.trim().length < 3) { toast('Tiêu đề cần ít nhất 3 ký tự.', 'error'); return; }
    if (!onBoard.checked && !inChat.checked) { toast('Chọn ít nhất một nơi để đăng.', 'error'); return; }
    await adminApi.announce({ kind: kind.value, title: title.value.trim(), body: body.value.trim(), on_board: onBoard.checked, in_chat: inChat.checked, days: Number(days.value) || null });
    title.value = '';
    body.value = '';
    toast('Đã đăng, người đang online thấy ngay.', 'success');
    await load();
  }));
  mainEl.replaceChildren(
    h('div', { class: 'admin-form' },
      h('h3', {}, 'Đăng thông báo mới'),
      h('div', { class: 'admin-row' }, kind, days),
      h('div', { class: 'admin-row' }, title),
      h('div', { class: 'admin-row' }, body),
      h('div', { class: 'admin-row' },
        h('label', { class: 'admin-check' }, onBoard, 'Bảng thông báo ở Sảnh'),
        h('label', { class: 'admin-check' }, inChat, 'Khung chat'),
        submit)),
    h('div', { class: 'admin-form' }, h('h3', {}, 'Đang hiện'), list));
  load();
}

// ---------------- Nhật ký ----------------
async function renderAudit() {
  const list = h('ul', { class: 'admin-list admin-audit' }, h('li', { class: 'admin-muted' }, 'Đang tải…'));
  const pager = h('div', { class: 'admin-pager' });
  mainEl.replaceChildren(list, pager);
  const res = await busy(null, () => adminApi.audit(state.auditPage));
  if (!res) return;
  list.replaceChildren(...(res.entries.length ? res.entries.map(auditItem) : [h('li', { class: 'admin-muted' }, 'Chưa có thao tác nào.')]));
  const pages = Math.max(1, Math.ceil(res.total / res.size));
  const prev = h('button', { type: 'button', class: 'btn btn-small', disabled: state.auditPage <= 1 }, '‹ Trước');
  const next = h('button', { type: 'button', class: 'btn btn-small', disabled: state.auditPage >= pages }, 'Sau ›');
  prev.addEventListener('click', () => { state.auditPage -= 1; renderAudit(); });
  next.addEventListener('click', () => { state.auditPage += 1; renderAudit(); });
  pager.replaceChildren(prev, h('span', {}, `Trang ${state.auditPage}/${pages}`), next);
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && drawerEl) drawerEl.hidden = true;
});

start();
