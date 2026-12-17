// Nút cổng xoáy có vòng hồi chiêu, bảng chọn nơi đến và lớp mây trắng che lúc đổi cảnh.
import { api } from '../api/client.js';
import { audio } from '../systems/audio.js';
import { portalIcon } from '../systems/uiIcons.js';
import { h, uiRoot } from './dom.js';
import { mapThumb } from './mapUI.js';
import { closePanel, confirmPanel, openPanel } from './panel.js';
import { toast } from './toast.js';

const worldOf = (data, id) => ({ home: data.home, hub: data.world, city: data.city })[id] ?? data.maps[id];
const fmt = new Intl.NumberFormat('vi-VN');

/**
 * @param {{seconds: number, cooldown: () => number, reason: () => string | null, onClick: () => void}} opts
 */
export function createTeleportButton({ seconds, cooldown, reason, onClick }) {
  const left = h('span', { class: 'warp-left', 'aria-hidden': 'true' });
  const el = h('button', { type: 'button', class: 'btn btn-round warp-btn' }, portalIcon(30), left);
  el.addEventListener('click', () => {
    audio.click();
    el.blur();
    onClick();
  });
  const tick = () => {
    const wait = cooldown();
    const why = reason();
    el.classList.toggle('cooling', wait > 0);
    el.classList.toggle('off', Boolean(why));
    el.style.setProperty('--left', `${Math.min(1, wait / seconds) * 360}deg`);
    left.textContent = wait > 0 ? Math.ceil(wait) : '';
    const label = why || (wait > 0 ? `Dịch chuyển, còn ${Math.ceil(wait)} giây` : 'Dịch chuyển (T)');
    if (el.title !== label) {
      el.title = label;
      el.setAttribute('aria-label', why ? `Dịch chuyển. ${why}` : label);
    }
  };
  tick();
  const timer = setInterval(tick, 200);
  return { el, destroy: () => clearInterval(timer) };
}

/**
 * @param {{gameData: object, character: () => object, cooldown: () => number, go: (to: string) => void,
 *   reopen: () => void, onClose: () => void, onJobCancelled: () => void}} ctx
 */
export function openTeleportPanel(ctx) {
  const root = h('div', { class: 'warp-panel' }, h('p', { class: 'empty' }, 'Đang mở cổng…'));
  let timer = null;
  const panel = openPanel({
    title: 'Dịch chuyển',
    content: root,
    wide: true,
    onClose: () => {
      clearInterval(timer);
      ctx.onClose();
    },
  });

  const render = (board) => {
    const buttons = [];
    const button = (cls, place, ...children) => {
      const short = place.price - ctx.character().coins;
      const b = h('button', { type: 'button', class: cls }, ...children);
      b.addEventListener('click', () => ctx.go(place.to));
      buttons.push({ b, locked: short > 0 || Boolean(board.delivery) });
      return b;
    };
    const home = board.places.find((p) => p.to === 'home');
    const cards = board.places.map((p) => {
      const short = p.price - ctx.character().coins;
      const cost = p.here ? 'Về giữa khu, miễn phí' : short > 0 ? `Còn thiếu ${fmt.format(short)} xu` : p.price ? `${fmt.format(p.price)} xu` : 'Miễn phí';
      return button(`warp-card${p.here ? ' here' : ''}${short > 0 ? ' short' : ''}`, p,
        mapThumb(worldOf(ctx.gameData, p.to), 240, 132),
        p.here && h('span', { class: 'warp-here' }, 'Bạn đang ở đây'),
        h('strong', {}, p.name),
        h('span', { class: 'warp-info' }, `${p.weather.icon} ${p.weather.name}, ${Math.round(p.weather.temperature)}°`),
        h('span', { class: 'warp-info' }, p.online === null ? 'Đảo riêng của bạn' : p.online ? `${p.online} người đang ở đây` : 'Chưa có ai'),
        h('span', { class: 'warp-cost' }, cost));
    });
    const note = h('p', { class: 'warp-note', 'aria-live': 'polite', hidden: true });
    const job = board.delivery && h('div', { class: 'warp-job' },
      h('p', {}, `Bạn đang giao ${board.delivery.parcel} tới ${board.delivery.to}. Giao xong hoặc hủy việc thì mới dịch chuyển được.`),
      h('button', { type: 'button', class: 'btn btn-small', onclick: () => cancelJob(board.delivery, ctx) }, 'Hủy việc'));
    const goHome = button('btn btn-primary warp-home', home, h('span', { 'aria-hidden': 'true' }, '🏠'), home.here ? 'Về sân nhà' : 'Về nhà');
    root.replaceChildren(...[job, note, goHome, h('div', { class: 'warp-cards' }, cards)].filter(Boolean));

    const tick = () => {
      const wait = Math.ceil(ctx.cooldown());
      note.hidden = !wait;
      const text = `Cổng đang hồi, còn ${wait} giây.`;
      if (wait && note.textContent !== text) note.textContent = text;
      for (const { b, locked } of buttons) b.disabled = locked || wait > 0;
    };
    tick();
    timer = setInterval(tick, 200);
    if (!goHome.disabled) goHome.focus({ preventScroll: true });
  };
  api.teleportBoard().then((board) => root.isConnected && render(board)).catch((err) => {
    root.replaceChildren(h('p', { class: 'empty' }, err.message || 'Chưa xem được các nơi đến, thử lại sau nhé.'));
  });
  return panel;
}

async function cancelJob(delivery, ctx) {
  const ok = await confirmPanel({
    title: 'Hủy việc giao hàng?',
    text: 'Lượt này sẽ không có lương và vẫn tính vào số lượt hôm nay.',
    ok: 'Hủy việc',
    cancel: 'Giao tiếp',
  });
  if (!ok) return;
  try {
    const res = await api.cancelJob(delivery.id);
    toast(res.message, 'info', 2600);
    ctx.onJobCancelled();
  } catch (err) {
    if (err.code === 'SHIFT_CLOSED') ctx.onJobCancelled();
    toast(err.message, 'error', 2600);
  }
  closePanel();
  ctx.reopen();
}

/** Mây trắng phủ màn hình, hiện tên nơi đến. Tự gỡ sau một lúc dù có chuyện gì. */
export function createVeil(name) {
  const el = h('div', { class: 'warp-veil', role: 'status' },
    ...Array.from({ length: 9 }, (_, i) => h('i', { style: { left: `${(i * 37) % 100}%`, top: `${(i * 53 + 12) % 100}%` } })),
    h('span', {}, name));
  uiRoot().append(el);
  const remove = () => {
    clearTimeout(guard);
    el.remove();
  };
  const guard = setTimeout(remove, 20000);
  return {
    show: () => el.classList.add('on'),
    hide() {
      el.classList.remove('on');
      el.classList.add('out');
      setTimeout(remove, 450);
    },
    remove,
  };
}
