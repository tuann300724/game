// Trạm xe: xem chuyến, mua vé, lên xe. Giá và hạn vé do server quyết.
import { api } from '../api/client.js';
import { audio } from '../systems/audio.js';
import { serverNow } from '../systems/serverTime.js';
import { h } from './dom.js';
import { openPanel } from './panel.js';
import { toast } from './toast.js';

const fmt = new Intl.NumberFormat('vi-VN');

/**
 * @param {string} name tên trạm
 * @param {{character: () => object, pos: () => object, setCharacter: (ch: object) => void, onError: (err: Error) => void,
 *   onRide: (res: object, to: string) => void}} ctx
 */
export function openStationPanel(name, ctx) {
  const root = h('div', { class: 'station' }, h('p', { class: 'empty' }, 'Đang xem giờ xe…'));
  let data = null;
  let timer = null;
  let closed = false;
  openPanel({
    title: `🚏 ${name}`,
    content: root,
    onClose: () => {
      closed = true;
      clearInterval(timer);
    },
  });

  const load = async () => {
    data = await api.transport();
  };
  const act = async (fn) => {
    if (root.inert) return;
    root.inert = true;
    try {
      await fn();
    } catch (err) {
      ctx.onError(err);
      await load().catch(() => {
        if (!data) root.replaceChildren(h('p', { class: 'empty' }, 'Chưa xem được chuyến xe, thử lại sau nhé.'));
      });
    } finally {
      root.inert = false;
      if (data && !closed) render();
    }
  };
  const btn = (cls, label, fn, attrs = {}) => h('button', { type: 'button', class: cls, ...attrs, onclick: () => {
    audio.click();
    act(fn);
  } }, label);

  const row = (line) => {
    const ticket = data.tickets.find((t) => t.line === line.id);
    const short = line.price - ctx.character().coins;
    const left = h('div', { class: 'shop-desc' });
    if (ticket) left.dataset.until = ticket.expires_at;
    else left.textContent = line.price < line.base_price ? 'Hết tiền rồi à? Bác tài chở giúp chuyến này.' : `Đi mất ${line.ride_seconds} giây. Vé dùng trong ${data.ticket_minutes} phút.`;
    return h('div', { class: 'shop-row' },
      h('span', { class: 'station-icon', 'aria-hidden': 'true' }, line.icon),
      h('div', { class: 'shop-info' },
        h('div', { class: 'shop-name' }, line.name),
        h('div', { class: 'store-price' }, line.price ? `${fmt.format(line.price)} xu` : 'Miễn phí'),
        left),
      ticket
        ? btn('btn btn-primary btn-small', 'Lên xe', async () => {
          ctx.onRide(await api.ride(ctx.pos(), ticket.id), line.to.name);
        }, { 'aria-label': `Lên ${line.name}` })
        : btn('btn btn-small', short > 0 ? `Thiếu ${fmt.format(short)} xu` : 'Mua vé', async () => {
          const res = await api.buyTicket(ctx.pos(), line.id);
          ctx.setCharacter(res.character);
          audio.coin();
          toast(res.message, 'success', 2200);
          await load();
        }, { disabled: short > 0, 'aria-label': `Mua vé ${line.name}` }));
  };

  const tick = () => {
    for (const el of root.querySelectorAll('[data-until]')) {
      const sec = Math.ceil((Date.parse(el.dataset.until) - serverNow()) / 1000);
      el.textContent = `Đã có vé, còn hạn ${Math.max(0, Math.floor(sec / 60))}:${String(Math.max(0, sec % 60)).padStart(2, '0')}`;
      if (sec <= 0) act(load);
    }
  };

  function render() {
    clearInterval(timer);
    root.replaceChildren(
      h('div', { class: 'shop-coins' }, h('span', { class: 'coin-icon', 'aria-hidden': 'true' }), `${fmt.format(ctx.character().coins)} xu`),
      ...[...new Set(data.lines.map((l) => l.to.name))].flatMap((to) => [
        h('div', { class: 'section-title' }, `Chuyến đi ${to}`),
        h('div', { class: 'shop-list' }, data.lines.filter((l) => l.to.name === to).map(row))]));
    timer = setInterval(tick, 1000);
    tick();
  }

  act(load);
}
