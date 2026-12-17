// HUD trong thế giới: tên, cấp độ, exp, tiền, giờ/thời tiết, số người online, các nút cửa sổ, tên khu vực.
import { avatarUrl } from './avatarEditor.js';
import { h } from './dom.js';
import { createSkillPill } from './expTracks.js';
import { audio } from '../systems/audio.js';
import { EMOTES, drawChibiPreview, lookOf } from '../systems/chibi.js';
import { vitals } from '../systems/vitals.js';
import { createVitalsHud, createVitalsMini } from './vitalsHud.js';

const fmt = new Intl.NumberFormat('vi-VN');

/**
 * @param {{character: object, gameData: object, onSit?: Function, onBag?: Function, onBook?: Function, onFriends?: Function, onQuests?: Function,
 *   onLeaderboard?: Function, onNews?: Function, onSettings?: Function, onOnline?: Function, onProfile?: Function, onLevels?: Function}} opts
 */
export function createHud({ character, gameData, onSit, onBag, onBook, onFriends, onQuests, onLeaderboard, onNews, onSettings, onOnline, onEmote, onProfile, onLevels }) {
  const avatar = h('canvas', { class: 'hud-avatar-px', width: 108, height: 108, 'aria-hidden': 'true' });
  const avatarBtn = h('button', { type: 'button', class: 'hud-avatar-btn', 'aria-label': 'Trang cá nhân (P)', title: 'Trang cá nhân (P)' }, avatar);
  const photo = h('img', { class: 'hud-avatar-px photo', alt: '', hidden: true });
  avatarBtn.append(photo);
  avatarBtn.addEventListener('click', () => {
    audio.click();
    closeSmall();
    onProfile?.();
  });
  let avatarLook = '';
  const name = h('div', { class: 'hud-name' });
  const level = h('span', { class: 'hud-level' });
  const expFill = h('div', { class: 'hud-exp-fill' });
  const expText = h('span', { class: 'hud-exp-text' });
  const exp = h('button', { type: 'button', class: 'hud-exp', title: 'Xem ba loại kinh nghiệm' }, expFill, expText);
  exp.addEventListener('click', () => {
    audio.click();
    closeSmall();
    onLevels?.();
  });
  const skillPill = createSkillPill();
  const coins = h('span', { class: 'hud-coins-value' });

  // Nút góc phải: mỗi nút một cửa sổ (Đăng xuất + âm thanh nằm trong Cài đặt)
  const btn = (icon, label, fn) => {
    const b = h('button', { type: 'button', class: 'btn btn-round', 'aria-label': label, title: label }, icon, h('span', { class: 'hud-btn-label' }, label.replace(/ \(.\)$/, '')));
    b.addEventListener('click', () => {
      audio.click();
      closeSmall();
      fn?.();
    });
    return b;
  };
  // Điện thoại: chỉ còn Túi đồ và Menu, các nút khác nằm trong menu xổ xuống
  const newsBtn = btn('📢', 'Thông báo (N)', onNews);
  const badges = [0, 1].map(() => h('span', { class: 'chat-badge hud-badge', hidden: true })); // trên nút Thông báo và nút Menu
  newsBtn.append(badges[0]);
  const more = h('div', { class: 'hud-more' },
    newsBtn,
    btn('📖', 'Sổ cá (B)', onBook),
    btn('📜', 'Nhiệm vụ (Q)', onQuests),
    btn('🏆', 'Bảng xếp hạng', onLeaderboard),
    btn('👥', 'Bạn bè', onFriends),
    btn('😊', 'Biểu cảm (G)', () => toggleEmotes()),
    btn('⚙️', 'Cài đặt', onSettings));
  const menuBtn = h('button', { type: 'button', class: 'btn btn-round hud-menu', 'aria-label': 'Menu', 'aria-expanded': 'false' }, '☰', badges[1]);
  const actions = h('div', { class: 'hud-actions' }, btn('🎒', 'Túi đồ (I)', onBag), more, menuBtn);
  // Thanh biểu cảm: vẫy tay, nhảy mừng, thả tim…
  const emoteBar = h('div', { class: 'emote-bar', role: 'group', 'aria-label': 'Biểu cảm', hidden: true },
    Object.entries(EMOTES).filter(([, e]) => e.icon).map(([id, e]) => { // ho, sốt, run, mệt tự chạy theo sức khỏe, không cho chọn
      const b = h('button', { type: 'button', class: 'emote-btn', title: e.name, 'aria-label': e.name }, e.icon);
      b.addEventListener('click', () => {
        onEmote?.(id);
        b.blur();
      });
      return b;
    }));
  const toggleEmotes = () => {
    emoteBar.hidden = !emoteBar.hidden;
  };
  // Nút trang quản trị — chỉ hiện với tài khoản admin (server vẫn kiểm tra quyền ở mọi API)
  const adminBtn = btn('🛡️', 'Trang quản trị', () => window.open('/admin', '_blank', 'noopener'));
  adminBtn.hidden = true;
  adminBtn.classList.add('hud-admin');
  // Viên "đang online" ẩn trên điện thoại nên danh sách nằm trong menu
  const onlineBtn = btn('🟢', 'Đang online', onOnline);
  onlineBtn.classList.add('hud-online');
  // Máy tính mở trang cá nhân từ ảnh đại diện; điện thoại có thêm nút trong menu
  const profileBtn = btn('🎀', 'Trang của tôi', onProfile);
  profileBtn.classList.add('hud-online');
  more.append(onlineBtn, profileBtn, adminBtn);

  const zonePill = h('div', { class: 'zone-pill', 'aria-live': 'polite' });
  const envPill = h('div', { class: 'env-pill' }, '…');
  const onlinePill = h('button', { type: 'button', class: 'online-pill', title: 'Người chơi đang online' }, '⚪ Đang kết nối…');
  onlinePill.addEventListener('click', () => {
    audio.click();
    onOnline?.();
  });

  // Viên nhân vật cho điện thoại: chạm để mở thẻ đầy đủ
  const miniAvatar = h('canvas', { class: 'mini-avatar', width: 72, height: 72, 'aria-hidden': 'true' });
  const miniPhoto = h('img', { class: 'mini-avatar photo', alt: '', hidden: true });
  let photoToken = null;
  /** Có ảnh tải lên thì hiện ảnh, không có hoặc ảnh lỗi thì hiện gương mặt nhân vật. */
  const showPhoto = (on) => {
    for (const el of [photo, miniPhoto]) el.hidden = !on;
    for (const el of [avatar, miniAvatar]) el.hidden = on;
  };
  photo.addEventListener('error', () => showPhoto(false));
  const miniLevel = h('span', { class: 'mini-level' });
  const miniCoins = h('span', {});
  const miniExp = h('i', { class: 'mini-exp-fill' });
  const mini = h('button', { type: 'button', class: 'hud-mini', 'aria-expanded': 'false' });
  const miniVitals = createVitalsMini((low, text) => {
    mini.dataset.low = low ? '1' : '0';
    mini.setAttribute('aria-label', `${text}. Chạm để xem chi tiết`);
  });
  mini.append(miniAvatar, miniPhoto, miniLevel, h('span', { class: 'mini-info' }, miniVitals.el,
    h('span', { class: 'mini-track mini-exp' }, miniExp),
    h('span', { class: 'mini-coins' }, h('span', { class: 'coin-icon', 'aria-hidden': 'true' }), miniCoins)));
  /** Chỉ một trong hai (thẻ nhân vật, menu) mở cùng lúc. */
  const setSmall = (which) => {
    el.dataset.open = which;
    mini.setAttribute('aria-expanded', String(which === 'card'));
    menuBtn.setAttribute('aria-expanded', String(which === 'menu'));
  };
  const closeSmall = () => setSmall('');
  for (const [b, which] of [[mini, 'card'], [menuBtn, 'menu']]) {
    b.addEventListener('click', () => {
      audio.click();
      setSmall(el.dataset.open === which ? '' : which);
      b.blur();
    });
  }

  const el = h(
    'div',
    { class: 'hud' },
    h(
      'div',
      { class: 'hud-top-left' },
      mini,
      h(
        'div',
        { class: 'hud-card' },
        avatarBtn,
        h(
          'div',
          { class: 'hud-info' },
          h('div', { class: 'hud-row' }, name, level),
          exp,
          h('div', { class: 'hud-coins' }, h('span', { class: 'coin-icon', 'aria-hidden': 'true' }), coins, ' xu'),
          createVitalsHud(gameData, { onSit }),
        ),
      ),
      h('div', { class: 'hud-pills' }, envPill, miniVitals.signs, onlinePill),
      skillPill.el,
    ),
    actions,
    emoteBar,
    zonePill,
  );

  // Chạm ra ngoài thì đóng thẻ/menu
  const onOutside = (e) => {
    if (el.dataset.mounted && !el.isConnected) {
      document.removeEventListener('pointerdown', onOutside, true);
      return;
    }
    el.dataset.mounted = '1';
    if (el.dataset.open && !e.target.closest?.('.hud-mini, .hud-card, .hud-actions')) closeSmall();
  };
  document.addEventListener('pointerdown', onOutside, true);

  const update = (c) => {
    const look = lookOf(c, vitals.mood);
    if (JSON.stringify(look) !== avatarLook) {
      avatarLook = JSON.stringify(look);
      drawChibiPreview(avatar, look, 'down', { x: 6, y: 4, w: 36, h: 36 });
      drawChibiPreview(miniAvatar, look, 'down', { x: 6, y: 4, w: 36, h: 36 });
    }
    if ((c.avatar ?? null) !== photoToken) {
      photoToken = c.avatar ?? null;
      if (photoToken) photo.src = miniPhoto.src = avatarUrl(photoToken);
      showPhoto(Boolean(photoToken));
    }
    name.textContent = c.name;
    level.textContent = `Cấp ${c.level}`;
    miniLevel.textContent = c.level;
    miniCoins.textContent = fmt.format(c.coins);
    const pct = c.exp_to_next > 0 ? Math.min(100, (c.exp / c.exp_to_next) * 100) : 100;
    for (const fill of [expFill, miniExp]) Object.assign(fill.style, { width: `${pct}%`, background: c.total.color });
    expText.textContent = `${c.total.icon} ${c.exp_to_next > 0 ? `${fmt.format(c.exp)}/${fmt.format(c.exp_to_next)} EXP` : 'Cấp tối đa'}`;
    skillPill.update(c);
    coins.textContent = fmt.format(c.coins);
  };
  update(character);

  let zoneTimer = null;
  const showZone = (zoneName) => {
    zonePill.textContent = `📍 ${zoneName}`;
    zonePill.classList.remove('show');
    void zonePill.offsetWidth; // khởi động lại animation
    zonePill.classList.add('show');
    clearTimeout(zoneTimer);
    zoneTimer = setTimeout(() => zonePill.classList.remove('show'), 2600);
  };

  const setEnv = (text) => {
    if (envPill.textContent !== text) envPill.textContent = text;
  };

  /** @param {'online'|'connecting'|'offline'} status */
  const setOnline = (status, count) => {
    onlinePill.textContent = status === 'online' ? `🟢 ${count ?? 1} đang online`
      : status === 'connecting' ? '🟡 Đang kết nối…' : '🔴 Mất kết nối realtime';
    onlinePill.classList.toggle('off', status !== 'online');
    onlineBtn.lastChild.textContent = status === 'online' ? `${count ?? 1} online` : 'Online';
  };

  const setAdmin = (isAdmin) => {
    adminBtn.hidden = !isAdmin;
  };

  /** Số thông báo chưa đọc và quà chưa nhận. */
  const setNews = (count) => {
    for (const b of badges) {
      b.hidden = !count;
      b.textContent = count > 9 ? '9+' : String(count);
    }
    newsBtn.setAttribute('aria-label', count ? `Thông báo (N), ${count} mục mới` : 'Thông báo (N)');
  };

  return { el, update, setNews, useSkill: skillPill.use, showZone, setEnv, setOnline, setAdmin, toggleEmotes };
}
