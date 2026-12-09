// Sơ đồ phòng: minimap trên thanh nhà, bảng chọn phòng và thẻ mẫu nhà.
import { floorPlan, roomName } from '../systems/houseRules.js';
import { h } from './dom.js';
import { closePanel, openPanel } from './panel.js';

const COLORS = {
  studio: '#ffd9a8', living: '#ffd9a8', kitchen: '#ffc2a1', bathroom: '#b5e0f2', bedroom: '#f7c6dd',
  hall: '#eadcc8', study: '#d8c9f5', balcony: '#bfe6b4',
};

/** Vẽ minimap một tầng lên canvas (me: ô đang đứng {x, y}, active: phòng đang xem). */
export function drawMinimap(canvas, plan, { me, active } = {}) {
  const [W, H] = plan.grid;
  const s = Math.max(1, Math.floor(canvas.width / Math.max(W, H)));
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(Math.floor((canvas.width - W * s) / 2), Math.floor((canvas.height - H * s) / 2));
  for (const r of plan.rooms) {
    const [x, y, w, rh] = r.rect;
    const top = Math.max(0, y - plan.wallRows); // gộp mặt tường cho các phòng nằm sát nhau
    ctx.fillStyle = '#8a5a6e';
    ctx.fillRect(x * s, top * s, w * s, (y + rh - top) * s);
    ctx.fillStyle = r === active ? '#ff8fb8' : COLORS[r.type];
    ctx.fillRect(x * s + 1, top * s + 1, w * s - 2, (y + rh - top) * s - 2);
  }
  if (me) {
    ctx.fillStyle = '#d6336c';
    ctx.fillRect(me.x * s - 1, me.y * s - 1, Math.max(3, s), Math.max(3, s));
  }
  ctx.restore();
}

/** Sơ đồ một tầng bằng DOM; onPick có thì mỗi phòng là một nút. */
export function planView(housing, template, floor, { width, onPick, here } = {}) {
  const plan = floorPlan(housing, template, floor);
  const [W, H] = plan.grid;
  const cell = width / W;
  const box = h('div', { class: 'plan-view' });
  box.style.width = `${width}px`;
  box.style.height = `${H * cell}px`;
  for (const r of plan.rooms) {
    const [x, y, w, rh] = r.rect;
    const top = Math.max(0, y - plan.wallRows);
    const name = roomName(housing, r);
    const el = h(onPick ? 'button' : 'div', { class: `plan-room${r === here ? ' here' : ''}`, title: name, ...(onPick ? { type: 'button' } : {}) },
      h('span', {}, housing.room_types[r.type].icon), onPick ? h('small', {}, name) : null);
    Object.assign(el.style, {
      left: `${x * cell}px`, top: `${top * cell}px`, width: `${w * cell}px`, height: `${(y + rh - top) * cell}px`, background: COLORS[r.type],
    });
    if (onPick) el.addEventListener('click', () => onPick(r));
    box.append(el);
  }
  for (const f of plan.fixtures.filter((x) => x.type === 'stairs')) {
    const el = h('i', { class: 'plan-stairs' });
    Object.assign(el.style, { left: `${f.x * cell}px`, top: `${f.y * cell}px`, width: `${cell}px`, height: `${2 * cell}px` });
    box.append(el);
  }
  return box;
}

/** Bảng chọn phòng: chọn tầng ở trên, bấm phòng để phóng tới. */
export function openRoomPicker(housing, template, floor, here, onPick) {
  const body = h('div', { class: 'room-picker' });
  const show = (f) => {
    const tabs = template.floors.length > 1 && h('div', { class: 'sheet-tabs', role: 'tablist' }, template.floors.map((x, i) => {
      const b = h('button', { type: 'button', class: `chip${i === f ? ' active' : ''}`, role: 'tab', 'aria-selected': String(i === f) }, x.name);
      b.addEventListener('click', () => show(i));
      return b;
    }));
    const [W, H] = template.floors[f].grid;
    const width = Math.min(300, window.innerWidth - 80, Math.max(160, (window.innerHeight - 220) * (W / H)));
    body.replaceChildren(...[tabs, planView(housing, template, f, {
      width,
      here: f === floor ? here : null,
      onPick: (r) => {
        closePanel();
        onPick(f, r);
      },
    })].filter(Boolean));
  };
  show(floor);
  openPanel({ title: 'Chọn phòng', content: body });
}
