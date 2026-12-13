// Quầy pha trà sữa: khách gọi món, chọn trà, topping, đá rồi đưa ly. Server giữ đơn và chấm điểm khi xong cả lượt.
import { audio } from '../systems/audio.js';
import { Pix, hash, ramp } from '../systems/pixelKit.js';
import { h } from './dom.js';
import { clockText, secondsLeft } from './jobPanel.js';
import { closePanel, openPanel } from './panel.js';

const CUP_W = 40;
const CUP_H = 52;
const PARTS = [['tea', 'teas', 'Trà'], ['topping', 'toppings', 'Topping'], ['ice', 'ices', 'Đá']];

/** Ly đã đưa của lượt đang làm: đóng quầy giữa chừng rồi mở lại vẫn pha tiếp. */
const served = { shift: 0, drinks: [] };

/** Vẽ ly trà theo lựa chọn hiện tại (chưa chọn trà thì ly trống). */
function drawCup(canvas, cfg, pick) {
  const p = new Pix(CUP_W, CUP_H);
  const glass = ramp('#e6f1f7');
  const half = (y) => 9 + Math.floor((48 - y) / 8); // ly loe dần lên miệng
  for (let y = 14; y <= 48; y++) {
    const w = half(y);
    p.area(20 - w - 1, y, w * 2 + 2, 1, glass.o).area(20 - w, y, w * 2, 1, '#f7fbfd');
  }
  p.area(20 - half(48), 49, half(48) * 2, 1, glass.o);
  const tea = cfg.teas.find((t) => t.id === pick.tea);
  if (tea) {
    const r = ramp(tea.color);
    for (let y = 20; y <= 47; y++) {
      const w = half(y) - 1;
      p.area(20 - w, y, w * 2, 1, y < 22 ? r.l : r.b).area(20 - w, y, 2, 1, r.l).area(20 + w - 2, y, 2, 1, r.d);
    }
  }
  const { cubes = 0 } = cfg.ices.find((i) => i.id === pick.ice) ?? {};
  for (let i = 0; i < cubes; i++) {
    const x = 11 + (i % 3) * 6 + (i > 2 ? 3 : 0);
    const y = 18 + (i > 2 ? 6 : i % 2);
    p.area(x, y, 5, 5, '#bfe2f2').area(x + 1, y + 1, 4, 4, '#eefaff');
  }
  const top = cfg.toppings.find((t) => t.id === pick.topping);
  if (top && top.id !== 'none') {
    const r = ramp(top.color);
    for (let i = 0; i < 14; i++) {
      const x = 13 + (i % 5) * 3 + (Math.floor(i / 5) % 2);
      const y = 45 - Math.floor(i / 5) * 3 - Math.floor(hash(i, 3) * 2);
      if (top.id === 'pudding') p.area(x, y, 3, 2, r.b).area(x, y, 3, 1, r.l);
      else if (top.id === 'jelly') p.area(x, y, 2, 2, r.b).area(x, y, 1, 1, r.h);
      else p.area(x, y, 2, 2, r.b).area(x, y, 1, 1, r.l);
    }
  }
  // Nắp và ống hút
  p.area(24, 1, 3, 14, '#f58ab0').area(24, 1, 1, 14, '#ffc1d6');
  p.area(5, 12, 30, 3, glass.o).area(6, 12, 28, 2, '#ffffff');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(p.canvas(), 0, 0);
}

/**
 * @param {object} gameData
 * @param {object} shift lượt server vừa giao
 * @param {{submit: (drinks: object[]) => Promise<void>, onLate: () => void}} ctx
 */
export function openTeaCounter(gameData, shift, ctx) {
  const cfg = gameData.jobs.milk_tea;
  const { orders } = shift.task;
  if (served.shift !== shift.id) Object.assign(served, { shift: shift.id, drinks: [] });
  const nameOf = (list, id) => cfg[list].find((x) => x.id === id).name.toLowerCase();
  let pick = {};

  const cup = h('canvas', { class: 'tea-cup', width: CUP_W, height: CUP_H, 'aria-hidden': 'true' });
  const who = h('b', {});
  const speech = h('p', { 'aria-live': 'polite' });
  const left = h('b', { class: 'job-chip-time' });
  const queue = h('div', { class: 'tea-queue' });
  const note = h('div', { class: 'shop-desc', role: 'status' }, 'Chọn đủ trà, topping và đá rồi đưa ly cho khách.');
  const serve = h('button', { type: 'button', class: 'btn btn-primary' }, 'Đưa cho khách');
  const rows = PARTS.map(([part, list, label]) => h('div', { class: 'tea-row', role: 'group', 'aria-label': label },
    h('span', { class: 'tea-row-name' }, label),
    cfg[list].map((o) => {
      const b = h('button', { type: 'button', class: 'tea-pick', 'data-part': part, 'data-id': o.id, 'aria-pressed': 'false' },
        o.color ? h('span', { class: 'tea-dot', style: { background: o.color } }) : null, o.name);
      b.addEventListener('click', () => {
        pick[part] = o.id;
        if (part === 'tea') audio.water();
        else audio.pop();
        show();
      });
      return b;
    })));

  const show = () => {
    drawCup(cup, cfg, pick);
    for (const b of root.querySelectorAll('.tea-pick')) b.setAttribute('aria-pressed', String(pick[b.dataset.part] === b.dataset.id));
    serve.disabled = PARTS.some(([part]) => !pick[part]);
  };
  const nextGuest = () => {
    const at = served.drinks.length;
    const o = orders[at];
    pick = {};
    who.textContent = o.guest;
    const topping = o.topping === 'none' ? 'không topping' : `thêm ${nameOf('toppings', o.topping)}`;
    speech.textContent = `Cho mình ${nameOf('teas', o.tea)}, ${topping}, ${nameOf('ices', o.ice)} nhé!`;
    queue.replaceChildren(...orders.map((x, i) => h('span', { class: i < at ? 'done' : i === at ? 'now' : '' }, i < at ? '✓' : String(i + 1))));
    queue.setAttribute('aria-label', `Khách ${at + 1} trên ${orders.length}`);
    show();
  };

  const submit = async () => {
    clearInterval(timer);
    root.inert = true;
    await ctx.submit(served.drinks);
    root.inert = false;
  };
  serve.addEventListener('click', () => {
    const o = orders[served.drinks.length];
    const right = PARTS.filter(([part]) => o[part] === pick[part]).length;
    note.textContent = right === 3 ? `😍 ${o.guest}: Đúng ý mình luôn!` : `😅 ${o.guest}: Hơi khác món mình gọi…`;
    if (right === 3) audio.success();
    else audio.error();
    served.drinks.push({ ...pick });
    if (served.drinks.length < orders.length) nextGuest();
    else submit();
  });

  const root = h('div', { class: 'tea-counter' },
    h('div', { class: 'tea-top' }, queue, h('span', {}, '⏱️ ', left)),
    h('div', { class: 'tea-scene' }, cup, h('div', { class: 'npc-speech' }, who, speech)),
    rows, note, serve);
  const tick = () => {
    const sec = secondsLeft(shift);
    left.textContent = clockText(sec);
    left.classList.toggle('late', sec <= 10);
    if (sec > 0) return;
    closePanel();
    ctx.onLate();
  };
  const timer = setInterval(tick, 250);
  openPanel({ title: '🥤 Quầy pha trà', content: root, onClose: () => clearInterval(timer) });
  tick();
  if (served.drinks.length >= orders.length) submit(); // lần trước gửi chưa tới nơi
  else nextGuest();
}
