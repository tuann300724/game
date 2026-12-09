// Trang quản trị: đăng nhập admin, thống kê, danh sách người chơi, thao tác quản lý và nhật ký.
// Mọi quyền đều do server kiểm tra (/api/v1/admin/*); trang này chỉ hiển thị và gửi yêu cầu.
import { api, ApiError, clearToken, getToken, request, setToken } from '../api/client.js';
import { h } from '../ui/dom.js';
import { toast } from '../ui/toast.js';

const PAGE_SIZE = 20;
const app = document.getElementById('admin-app');

const adminApi = {
  stats: () => request('GET', '/admin/stats'),
  users: (q, status, page) =>
    request('GET', `/admin/users?${new URLSearchParams({ q, status, page: String(page), size: String(PAGE_SIZE) })}`),
  user: (id) => request('GET', `/admin/users/${id}`),
  ban: (id, banned, reason) => request('POST', `/admin/users/${id}/ban`, { banned, reason }),
  logout: (id) => request('POST', `/admin/users/${id}/logout`),
  setAdmin: (id, isAdmin) => request('POST', `/admin/users/${id}/admin`, { is_admin: isAdmin }),
  password: (id, newPassword) => request('POST', `/admin/users/${id}/password`, { new_password: newPassword }),
  coins: (id, delta, reason) => request('POST', `/admin/users/${id}/coins`, { delta, reason }),
  exp: (id, delta, reason) => request('POST', `/admin/users/${id}/exp`, { delta, reason }),
  level: (id, level, reason) => request('POST', `/admin/users/${id}/level`, { level, reason }),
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
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    error.textContent = '';
    await busy(submit, async () => {
      try {
        const res = await api.login(username.value.trim(), password.value);
        if (!res.user.is_admin) {
          error.textContent = 'Tài khoản này không có quyền quản trị.';
          return;
        }
        setToken(res.access_token); // dùng chung phiên với trò chơi (cùng tên miền)
        start();
      } catch (err) {
        error.textContent = err instanceof ApiError ? err.message : 'Không đăng nhập được.';
      }
    });
  });
  app.replaceChildren(h('div', { class: 'admin-center' }, form));
  username.focus();
}

// ---------------- Khung chính ----------------
const state = { me: null, q: '', status: 'all', page: 1, auditPage: 1, tab: 'users' };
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
  if (state.tab === 'users') renderUsers();
  else renderAudit();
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
  const info = h('dl', { class: 'admin-dl' },
    h('dt', {}, 'ID'), h('dd', {}, String(u.id)),
    h('dt', {}, 'Tạo lúc'), h('dd', {}, fmtTime(u.created_at)),
    h('dt', {}, 'Đăng nhập'), h('dd', {}, fmtTime(u.last_login_at)),
    h('dt', {}, 'Nhân vật'), h('dd', {}, ch ? `${ch.name} · cấp ${ch.level}` : 'Chưa tạo'),
    h('dt', {}, 'Kinh nghiệm'), h('dd', {}, ch ? (ch.exp_to_next ? `${fmtNum(ch.exp)} / ${fmtNum(ch.exp_to_next)} EXP` : 'Cấp tối đa') : '—'),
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
  const expDelta = h('input', { type: 'number', step: 1, placeholder: '+1000 hoặc -50', 'aria-label': 'Số kinh nghiệm thay đổi' });
  const expReason = h('input', { type: 'text', placeholder: 'Lý do (bắt buộc)', maxlength: 200, 'aria-label': 'Lý do chỉnh kinh nghiệm' });
  const expBtn = h('button', { type: 'button', class: 'btn btn-small', disabled: !ch }, '⭐ Chỉnh EXP');
  expBtn.addEventListener('click', () => busy(expBtn, async () => {
    const d = Number.parseInt(expDelta.value, 10);
    if (!Number.isFinite(d) || d === 0) { toast('Nhập số kinh nghiệm khác 0.', 'error'); return; }
    if (expReason.value.trim().length < 3) { toast('Ghi lý do ít nhất 3 ký tự.', 'error'); return; }
    await adminApi.exp(u.id, d, expReason.value.trim());
    await afterAction(u.id, d > 0 ? `Đã cộng ${fmtNum(d)} EXP (tự lên cấp nếu đủ).` : `Đã trừ ${fmtNum(-d)} EXP.`);
  }));
  const lvInput = h('input', { type: 'number', min: 1, step: 1, placeholder: 'Cấp mới', 'aria-label': 'Cấp mới', value: ch ? ch.level : '' });
  const lvBtn = h('button', { type: 'button', class: 'btn btn-small', disabled: !ch }, '🎚️ Đặt cấp');
  lvBtn.addEventListener('click', () => busy(lvBtn, async () => {
    const lv = Number.parseInt(lvInput.value, 10);
    if (!Number.isFinite(lv) || lv < 1) { toast('Nhập cấp từ 1 trở lên.', 'error'); return; }
    const reason = expReason.value.trim() || 'Admin đặt cấp';
    await adminApi.level(u.id, lv, reason.length >= 3 ? reason : 'Admin đặt cấp');
    await afterAction(u.id, `Đã đặt cấp ${lv}.`);
  }));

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
      section('Kinh nghiệm & cấp', h('div', { class: 'admin-row' }, expDelta, expReason, expBtn),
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
