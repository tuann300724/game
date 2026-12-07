// HUD trong thế giới: tên, cấp độ, exp, tiền, giờ/thời tiết, số người online, các nút cửa sổ, tên khu vực.
import { h } from './dom.js';
import { audio } from '../systems/audio.js';
import { EMOTES, drawChibiPreview, lookOf } from '../systems/chibi.js';

const fmt = new Intl.NumberFormat('vi-VN');

function conditionFor(energy, maxEnergy) {
  const ratio = maxEnergy > 0 ? energy / maxEnergy : 1;
  if (ratio >= 0.8) return { cls: 'cond-great', label: '✨ Sung sức' };
  if (ratio >= 0.4) return { cls: 'cond-good', label: '😊 Khỏe khoắn' };
  if (ratio >= 0.15) return { cls: 'cond-tired', label: '😪 Hơi mệt' };
  return { cls: 'cond-low', label: '🥱 Kiệt sức' };
}

/**
 * @param {{character: object, onBag?: Function, onBook?: Function, onFriends?: Function, onQuests?: Function,
 *   onLeaderboard?: Function, onSettings?: Function, onOnline?: Function}} opts
 */
export function createHud({ character, onBag, onBook, onFriends, onQuests, onLeaderboard, onSettings, onOnline, onEmote }) {
  const avatar = h('canvas', { class: 'hud-avatar-px', width: 108, height: 108, 'aria-hidden': 'true' });
  let avatarLook = '';
  const name = h('div', { class: 'hud-name' });
  const level = h('span', { class: 'hud-level' });
  const expFill = h('div', { class: 'hud-exp-fill' });
  const expText = h('span', { class: 'hud-exp-text' });
  const energyFill = h('div', { class: 'hud-energy-fill' });
  const energyText = h('span', { class: 'hud-energy-text' });
  const energyBar = h('div', { class: 'hud-energy', title: 'Thể lực — nghỉ ngơi ở nhà hoặc ăn nông sản để hồi' }, energyFill, energyText);
  const conditionBadge = h('span', { class: 'hud-cond' });
  const coins = h('span', { class: 'hud-coins-value' });

  // Nút góc phải: mỗi nút một cửa sổ (Đăng xuất + âm thanh nằm trong Cài đặt)
  const btn = (icon, label, fn) => {
    const b = h('button', { type: 'button', class: 'btn btn-round', 'aria-label': label, title: label }, icon);
    b.addEventListener('click', () => {
      audio.click();
      fn?.();
    });
    return b;
  };
  const actions = h('div', { class: 'hud-actions' },
    btn('🎒', 'Túi đồ (I)', onBag),
    btn('📖', 'Sổ cá (B)', onBook),
    btn('📜', 'Nhiệm vụ (Q)', onQuests),
    btn('🏆', 'Bảng xếp hạng', onLeaderboard),
    btn('👥', 'Bạn bè', onFriends),
    btn('😊', 'Biểu cảm (G)', () => toggleEmotes()),
    btn('⚙️', 'Cài đặt', onSettings));
  // Thanh biểu cảm: vẫy tay, nhảy mừng, thả tim…
  const emoteBar = h('div', { class: 'emote-bar', role: 'group', 'aria-label': 'Biểu cảm', hidden: true },
    Object.entries(EMOTES).map(([id, e]) => {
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
  actions.append(adminBtn);

  const zonePill = h('div', { class: 'zone-pill', 'aria-live': 'polite' });
  const envPill = h('div', { class: 'env-pill' }, '…');
  const onlinePill = h('button', { type: 'button', class: 'online-pill', title: 'Người chơi đang online' }, '⚪ Đang kết nối…');
  onlinePill.addEventListener('click', () => {
    audio.click();
    onOnline?.();
  });

  const el = h(
    'div',
    { class: 'hud' },
    h(
      'div',
      { class: 'hud-top-left' },
      h(
        'div',
        { class: 'hud-card' },
        avatar,
        h(
          'div',
          { class: 'hud-info' },
          h('div', { class: 'hud-row' }, name, level),
          h('div', { class: 'hud-exp', title: 'Kinh nghiệm' }, expFill, expText),
          energyBar,
          h('div', { class: 'hud-coins-row' },
            h('div', { class: 'hud-coins' }, h('span', { class: 'coin-icon', 'aria-hidden': 'true' }), coins, ' xu'),
            conditionBadge),
        ),
      ),
      h('div', { class: 'hud-pills' }, envPill, onlinePill),
    ),
    actions,
    emoteBar,
    zonePill,
  );

  const update = (c) => {
    const look = lookOf(c);
    if (JSON.stringify(look) !== avatarLook) {
      avatarLook = JSON.stringify(look);
      drawChibiPreview(avatar, look, 'down', { x: 6, y: 4, w: 36, h: 36 });
    }
    name.textContent = c.name;
    level.textContent = `Cấp ${c.level}`;
    const pct = c.exp_to_next > 0 ? Math.min(100, (c.exp / c.exp_to_next) * 100) : 100;
    expFill.style.width = `${pct}%`;
    expText.textContent = c.exp_to_next > 0 ? `${fmt.format(c.exp)}/${fmt.format(c.exp_to_next)} EXP` : 'Cấp tối đa';
    const maxE = c.max_energy ?? 100;
    const curE = Math.max(0, Math.min(maxE, c.energy ?? maxE));
    const ePct = (curE / maxE) * 100;
    energyFill.style.width = `${ePct}%`;
    energyFill.dataset.low = ePct < 20 ? '1' : '0';
    energyText.textContent = `⚡ ${curE}/${maxE}`;
    const cond = conditionFor(curE, maxE);
    conditionBadge.className = `hud-cond ${cond.cls}`;
    conditionBadge.textContent = cond.label;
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
  };

  const setAdmin = (isAdmin) => {
    adminBtn.hidden = !isAdmin;
  };

  return { el, update, showZone, setEnv, setOnline, setAdmin, toggleEmotes };
}
