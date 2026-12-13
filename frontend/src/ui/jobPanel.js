// Bảng việc ở bưu cục và tiệm trà: bậc nghề, lượt còn lại trong ngày, nhận việc. Thẻ việc đang làm nằm trên màn hình.
import { api } from '../api/client.js';
import { audio } from '../systems/audio.js';
import { serverNow } from '../systems/serverTime.js';
import { h } from './dom.js';
import { openPanel } from './panel.js';

const RULES = {
  delivery: 'Nhận bưu kiện rồi mang tới đúng tòa nhà trước khi hết giờ. Giao càng nhanh càng được thưởng thêm.',
  milk_tea: 'Mỗi lượt có vài khách. Pha đúng loại trà, topping và đá khách gọi; càng đúng và càng nhanh thì tiền tip càng cao.',
};

export const secondsLeft = (shift) => Math.max(0, Math.ceil((Date.parse(shift.expires_at) - serverNow()) / 1000));
export const clockText = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

/**
 * @param {object} gameData
 * @param {string} job khóa trong data/jobs.json
 * @param {{onStart: (shift: object, message: string) => void, pos: () => object, onError: (err: Error) => void}} ctx
 */
export function openJobPanel(gameData, job, ctx) {
  const cfg = gameData.jobs;
  const spec = cfg[job];
  const root = h('div', { class: 'job-panel' }, h('p', { class: 'empty' }, 'Đang xem sổ việc…'));
  openPanel({ title: `${spec.icon} ${spec.name}`, content: root });

  const render = (board) => {
    const me = board.jobs[job];
    const active = board.active;
    const busyElsewhere = active && active.job !== job;
    const from = cfg.ranks.find((r) => r.id === me.rank.id).turns;
    const to = me.next_rank ? me.completed + me.next_rank.turns_needed : me.completed;
    const part = me.next_rank ? (me.completed - from) / (to - from) : 1;
    const uniform = me.next_rank && spec.uniforms[me.next_rank.id];
    const label = active && !busyElsewhere ? 'Làm tiếp' : busyElsewhere ? `Đang dở việc ${cfg[active.job].name}` : me.turns_left ? 'Nhận việc' : 'Hết lượt hôm nay';
    const start = h('button', { type: 'button', class: 'btn btn-primary', disabled: busyElsewhere || (!active && !me.turns_left) }, label);
    start.addEventListener('click', async () => {
      audio.click();
      start.disabled = true;
      try {
        const res = await api.startJob(job, ctx.pos());
        ctx.onStart(res.shift, res.message);
      } catch (err) {
        ctx.onError(err);
        load();
      }
    });
    const quit = h('button', { type: 'button', class: 'btn' }, 'Hủy việc');
    quit.addEventListener('click', async () => {
      audio.click();
      quit.disabled = true;
      try {
        await api.cancelJob(active.id);
        ctx.onCancel?.();
      } catch (err) {
        ctx.onError(err);
      }
      load();
    });
    const reset = new Date(board.resets_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    root.replaceChildren(
      h('p', { class: 'shop-desc' }, RULES[job]),
      h('div', { class: 'job-rank' },
        h('div', { class: 'job-rank-row' }, h('b', {}, me.rank.name), h('span', {}, `Lương ×${me.rank.pay_mult}`)),
        h('div', { class: 'pond-grow job-bar', role: 'meter', 'aria-label': 'Tiến độ lên bậc', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(part * 100) },
          h('div', { style: { width: `${part * 100}%` } })),
        h('div', { class: 'shop-desc' }, me.next_rank
          ? `Còn ${me.next_rank.turns_needed} lượt nữa lên ${me.next_rank.name}${uniform ? `, tặng ${nameOf(gameData, uniform)}` : ''}.`
          : `Bậc cao nhất rồi! Đã xong ${me.completed} lượt.`)),
      h('div', { class: 'job-turns', 'aria-label': `Còn ${me.turns_left} trên ${cfg.daily_turns} lượt hôm nay` },
        Array.from({ length: cfg.daily_turns }, (_, i) => h('span', { class: i < me.turns_left ? 'on' : '', 'aria-hidden': 'true' }, spec.icon)),
        h('span', { class: 'shop-desc' }, `${me.turns_left}/${cfg.daily_turns} lượt, có lại lúc ${reset}`)),
      h('div', { class: 'job-buttons' }, start, active && !busyElsewhere && quit));
    start.focus({ preventScroll: true });
  };
  const load = () => api.jobs().then(render).catch((err) => {
    ctx.onError(err);
    root.replaceChildren(h('p', { class: 'empty' }, 'Chưa xem được sổ việc, thử lại sau nhé.'));
  });
  load();
}

/** Tên món đồ theo mã "<chỗ>:<id>". */
export function nameOf(gameData, code) {
  const [slot, id] = code.split(':');
  const list = slot === 'outfit' ? gameData.character.outfits : gameData.character.look_options[slot].options;
  return list.find((o) => o.id === id)?.name ?? '';
}

/** Thẻ bưu kiện đang giao: nơi đến và đồng hồ đếm ngược. Bấm để chỉ đường lại. */
export function createJobChip(onClick) {
  const name = h('span', { class: 'job-chip-name' });
  const time = h('b', { class: 'job-chip-time' });
  const el = h('button', { type: 'button', class: 'job-chip', hidden: true }, h('span', { 'aria-hidden': 'true' }, '📦'), name, time);
  el.addEventListener('click', () => {
    audio.click();
    el.blur();
    onClick();
  });
  let shown = -1;
  return {
    el,
    /** @param {object | null} shift */
    set(shift) {
      el.hidden = !shift;
      shown = -1;
      if (!shift) return;
      name.textContent = shift.task.to;
      el.setAttribute('aria-label', `Giao ${shift.task.parcel} tới ${shift.task.to}. Bấm để chỉ đường`);
    },
    tick(shift) {
      const sec = secondsLeft(shift);
      if (sec === shown) return;
      shown = sec;
      time.textContent = clockText(sec);
      el.classList.toggle('hurry', sec <= 10);
    },
  };
}
