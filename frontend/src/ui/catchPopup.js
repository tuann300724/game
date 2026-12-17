// Thẻ chúc mừng khi câu được cá hoặc vớt được báu vật.
import { fishIcon, itemIcon } from '../systems/icons.js';
import { h, uiRoot } from './dom.js';

const num = (v) => String(v).replace('.', ',');
const LETTER_MS = 20000; // thư trong chai: để thời gian đọc

/**
 * @param {{fish?: object, treasure?: object, first_time?: boolean, new_record?: boolean, released: boolean}} result kết quả /fishing/reel
 * @param {object} gameData
 * @param {(itemCode: string) => Promise<any>} [onPond] thả con cá vào ao; trả về giá trị rỗng nếu không thả được
 */
export function showCatchPopup(result, gameData, onPond) {
  const { fish: f, treasure: t } = result;
  const keep = Boolean(onPond) && !result.released && !result.hold;
  const badge = (on, kind, text) => (on ? h('span', { class: `badge badge-${kind}` }, text) : null);
  const ok = h('button', { type: 'button', class: 'btn btn-primary' }, keep ? '🎒 Cất vào túi' : result.hold ? '🧊 Cho vào thùng đá' : 'Tuyệt vời!');
  const pond = keep && h('button', { type: 'button', class: 'btn' }, '🐟 Thả vào ao');
  const body = t
    ? [
      h('div', { class: 'catch-badges' }, badge(true, 'treasure', '💎 Báu vật!')),
      h('img', { class: 'catch-fish', src: itemIcon(`treasure_${t.id}`, gameData), alt: '' }),
      h('div', { class: 'catch-name' }, t.name),
      h('p', { class: 'catch-desc' }, t.desc),
      t.letter ? h('blockquote', { class: 'catch-letter' }, t.letter) : null,
      t.extra ? h('div', { class: 'catch-meta' }, t.extra) : t.price ? h('div', { class: 'catch-meta' }, `Bán được ${t.price} xu`) : null,
    ]
    : [
      h('div', { class: 'catch-badges' },
        badge(result.first_time, 'new', 'Loài mới!'),
        badge(result.new_record, 'record', 'Kỷ lục của bạn!'),
        badge(result.island_record, 'island', '👑 Kỷ lục đảo!'),
        badge(result.contest_best, 'contest', '🏆 Tính vào giải tuần')),
      h('img', { class: 'catch-fish', src: fishIcon(f.id, f.color), alt: '' }),
      h('div', { class: 'catch-name' }, f.name),
      h('span', { class: 'rarity-tag', style: { background: f.rarity_color } }, f.rarity_name),
      h('div', { class: 'catch-meta' }, `${num(f.kg)} kg · ${num(f.size)} cm · bán khoảng ${f.price} xu lúc tươi`),
      result.first_time && f.desc ? h('p', { class: 'catch-desc' }, f.desc) : null,
      result.released ? h('div', { class: 'catch-meta' }, 'Túi không đủ chỗ nên bạn đã thả cá về nước. Sổ cá vẫn ghi lại.') : null,
    ];
  const el = h('div', { class: 'catch-popup', role: 'status' },
    h('div', { class: `panel catch-card${f?.rarity === 'legendary' ? ' legendary' : ''}` }, body, h('div', { class: 'catch-actions' }, pond, ok)));
  const close = () => {
    clearTimeout(timer);
    el.classList.add('modal-out');
    setTimeout(() => el.remove(), 200);
  };
  const timer = setTimeout(close, t?.letter ? LETTER_MS : keep || t ? 12000 : 5000);
  ok.addEventListener('click', close);
  if (pond) {
    pond.addEventListener('click', async () => {
      clearTimeout(timer);
      pond.disabled = true;
      // Ao đầy: cá vẫn ở trong túi, người chơi đọc lời báo rồi cất
      if (await onPond(`fish_${f.id}`)) close();
    });
  }
  uiRoot().append(el);
  setTimeout(() => ok.focus(), 50);
}
