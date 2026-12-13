// Ba loại kinh nghiệm (Tổng, Câu cá, Trồng cây & hoa): thẻ, hàng gọn, viên HUD và băng lên cấp.
// Tên, màu, biểu tượng và mức lợi ích đều do server gửi; ở đây chỉ vẽ.
import { h, uiRoot } from './dom.js';

const fmt = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const PILL_MS = 5000;

/** [['total', …], ['fishing', …], ['farming', …]] của một nhân vật hoặc trang cá nhân. */
export const tracksOf = (who) => [['total', who.total], ...Object.entries(who.skills)];

const perkText = (b) => b.text.replace('{value}', fmt.format(b.percent));
const perksText = (list) => list.filter((b) => b.percent > 0).map(perkText).join(' · ');
const upper = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function unlockText(names) {
  const rest = names.length - 2;
  return names.slice(0, 2).join(', ') + (rest > 0 ? ` và ${rest} món nữa` : '');
}

function bar(t) {
  const pct = t.exp_to_next ? Math.min(100, (t.exp / t.exp_to_next) * 100) : 100;
  return h('div', { class: 'skill-bar' }, h('div', { class: 'skill-fill', style: { width: `${pct}%`, background: t.color } }));
}

/** Thẻ đầy đủ: cấp, exp còn thiếu, lợi ích đang có, lợi ích cấp sau, món sắp mở. */
export function trackCards(who) {
  return h('div', { class: 'track-cards' }, tracksOf(who).map(([, t]) => {
    const now = perksText(t.benefits);
    const line = (label, text) => h('p', {}, h('b', {}, `${label}: `), text);
    return h('article', { class: 'track-card', style: { '--track': t.color } },
      h('header', {}, h('span', { class: 'track-icon', 'aria-hidden': 'true' }, t.icon), h('strong', {}, t.name), h('span', { class: 'track-level' }, `Cấp ${t.level}`)),
      bar(t),
      h('p', { class: 'track-exp' }, t.exp_to_next
        ? `${fmt.format(t.exp)}/${fmt.format(t.exp_to_next)} EXP, còn thiếu ${fmt.format(t.exp_to_next - t.exp)}` : 'Đã đạt cấp tối đa'),
      line('Đang có', now || 'chưa có, lên cấp 2 là thấy ngay'),
      t.next_benefits && perksText(t.next_benefits) !== now ? line(`Cấp ${t.level + 1}`, perksText(t.next_benefits)) : null,
      t.next_unlock ? line(`Cấp ${t.next_unlock.level}`, `mở ${unlockText(t.next_unlock.names)}`) : null);
  }));
}

/** Hàng gọn cho trang cá nhân. */
export function trackRows(who) {
  return h('div', { class: 'skill-list' }, tracksOf(who).map(([, t]) =>
    h('div', { class: 'skill-row' }, h('span', { 'aria-hidden': 'true' }, t.icon), h('span', {}, t.name), bar(t), h('span', {}, `Cấp ${t.level}`))));
}

/** Viên nhỏ trên HUD: chỉ hiện kỹ năng đang dùng, ngừng 5 giây thì ẩn. */
export function createSkillPill() {
  const icon = h('span', { 'aria-hidden': 'true' });
  const level = h('span', { class: 'skill-pill-level' });
  const fill = h('i', {});
  const el = h('div', { class: 'skill-pill', hidden: true }, icon, h('span', { class: 'skill-pill-track' }, fill), level);
  let code = null;
  let who = null;
  let timer = null;
  const draw = () => {
    if (!code) return;
    const t = who.skills[code];
    icon.textContent = t.icon;
    level.textContent = `Cấp ${t.level}`;
    fill.style.background = t.color;
    fill.style.width = `${t.exp_to_next ? Math.min(100, (t.exp / t.exp_to_next) * 100) : 100}%`;
    el.title = `${t.name}: ${t.exp_to_next ? `${fmt.format(t.exp)}/${fmt.format(t.exp_to_next)} EXP` : 'cấp tối đa'}`;
  };
  return {
    el,
    update(character) {
      who = character;
      draw();
    },
    /** Đang dùng kỹ năng này: hiện thanh và đếm lại 5 giây. */
    use(next) {
      if (next !== code) {
        code = next;
        draw();
      }
      el.hidden = false;
      clearTimeout(timer);
      timer = setTimeout(() => {
        el.hidden = true;
      }, PILL_MS);
    },
  };
}

/** Exp vừa nhận của từng loại so với lần trước: [{code, track, before, gained, leveledUp}]. */
export function expGains(gameData, prev, next) {
  if (!prev?.total) return [];
  const old = Object.fromEntries(tracksOf(prev));
  return tracksOf(next).map(([code, track]) => {
    const before = old[code];
    const { base, growth } = (code === 'total' ? gameData.leveling : gameData.skills).exp_curve;
    let gained = track.exp - before.exp;
    for (let lv = before.level; lv < track.level; lv++) gained += lv === before.level ? before.exp_to_next : Math.round(base * growth ** (lv - 1));
    return { code, track, before, gained, leveledUp: track.level > before.level };
  }).filter((g) => g.gained > 0 || g.leveledUp);
}

/** Băng lên cấp: Tổng thì to ở giữa, kỹ năng thì nhỏ và mang màu riêng. Ghi rõ vừa được thêm gì. */
export function showLevelUp({ code, track, before }) {
  const was = Object.fromEntries(before.benefits.map((b) => [b.id, b.percent]));
  const more = track.benefits.filter((b) => b.percent > was[b.id]).map((b) => `${perkText(b)} (+${fmt.format(b.percent - was[b.id])})`).join(' · ');
  const opened = before.next_unlock && before.next_unlock.level <= track.level ? before.next_unlock.names : null;
  let box = uiRoot().querySelector('.level-ups');
  if (!box) {
    box = h('div', { class: 'level-ups', role: 'status' });
    uiRoot().append(box);
  }
  const big = code === 'total';
  const el = h('div', { class: `level-up${big ? ' big' : ''}`, style: { '--track': track.color } },
    h('span', { class: 'level-up-icon', 'aria-hidden': 'true' }, track.icon),
    h('div', {},
      h('strong', {}, big ? `Lên cấp ${track.level}!` : `${track.name} lên cấp ${track.level}!`),
      more ? h('p', {}, upper(more)) : null,
      opened ? h('p', {}, `Vừa mở: ${unlockText(opened)}`) : null));
  if (big) box.prepend(el);
  else box.append(el);
  setTimeout(() => el.classList.add('out'), big ? 4200 : 3400);
  setTimeout(() => el.remove(), big ? 4600 : 3800);
}
