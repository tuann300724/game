// Sổ sưu tầm cá theo khu (loài chưa câu được chỉ hiện bóng và gợi ý) và bảng giải đấu tuần.
import { api } from '../api/client.js';
import { audio } from '../systems/audio.js';
import { fishIcon, itemIcon } from '../systems/icons.js';
import { serverNow } from '../systems/serverTime.js';
import { h } from './dom.js';
import { openPanel } from './panel.js';
import { toast } from './toast.js';

const fmt = new Intl.NumberFormat('vi-VN');
const kg = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const SEASONS = { spring: 'xuân', summer: 'hạ', autumn: 'thu', winter: 'đông' };
const view = { tab: null }; // nhớ khu đang xem giữa các lần mở

const hoursText = (hours) => (hours.some(([a, b]) => a === 0 && b === 24) ? 'cả ngày' : hours.map(([a, b]) => `${a}h–${b}h`).join(', '));

function fishCard(gameData, f) {
  const { rarities, locations, baits } = gameData.fish;
  const r = rarities[f.rarity];
  const weather = f.weather.map((w) => ({ rain: '🌧️ mưa', snow: '🌨️ tuyết', cold_wind: '🌬️ gió lạnh' }[w] ?? '☀️ nắng')).join(', ');
  const rod = gameData.fish.rods.find((x) => x.max_depth >= f.depth[0]);
  const hints = [
    `📍 ${f.locations.map((l) => locations[l].name).join(', ')}`,
    `🕒 ${hoursText(f.hours)}`,
    weather && `thích ${weather}`,
    f.seasons.length && `🍃 mùa ${f.seasons.map((s) => SEASONS[s]).join(', ')}`,
    f.needs_fog && '🌫️ chỉ khi có sương',
    f.depth[0] > 5 && `🌊 sâu ${f.depth[0]} m (${rod.name} trở lên)`,
  ].filter(Boolean);
  return h('article', { class: `fish-card${f.caught ? '' : ' fish-unknown'}` },
    h('img', { src: fishIcon(f.id, f.color, !f.caught), alt: '' }),
    h('div', { class: 'fish-name' }, f.name),
    h('span', { class: 'rarity-tag', style: { background: r.color } }, r.name),
    f.caught
      ? h('div', { class: 'fish-meta' }, `Đã câu ${f.count} · nặng nhất ${f.best_kg ? `${kg.format(f.best_kg)} kg` : `${f.best_size} cm`}`)
      : h('div', { class: 'fish-meta' }, 'Chưa câu được'),
    f.island_record && h('div', { class: `fish-record${f.island_record.is_me ? ' me' : ''}` },
      f.island_record.is_me ? '👑 Bạn giữ kỷ lục đảo' : `👑 ${f.island_record.name}: ${kg.format(f.island_record.kg)} kg`),
    f.desc && h('p', { class: 'fish-desc' }, f.desc),
    f.baits.length ? h('div', { class: 'fish-baits' }, 'Thích:', f.baits.map((b) => h('img', { src: itemIcon(`bait_${b}`, gameData), alt: baits.find((x) => x.id === b).name, title: baits.find((x) => x.id === b).name }))) : null,
    h('div', { class: 'fish-hint' }, hints.join(' · ')));
}

/** Đồng hồ "còn 3 ngày 4 giờ". */
function leftText(iso) {
  const min = Math.max(0, Math.floor((Date.parse(iso) - serverNow()) / 60000));
  const d = Math.floor(min / 1440);
  const hr = Math.floor((min % 1440) / 60);
  return d ? `${d} ngày ${hr} giờ` : hr ? `${hr} giờ ${min % 60} phút` : `${min} phút`;
}

function contestView(gameData, c, ctx, refresh) {
  const medal = (r) => ({ 1: '🥇', 2: '🥈', 3: '🥉' }[r] ?? `#${r}`);
  const ch = ctx.character();
  const low = ch.skills.fishing.level < c.min_fishing_level;
  const short = ch.coins < c.entry_fee;
  const join = h('button', { type: 'button', class: 'btn btn-primary', disabled: low || short },
    low ? `🔒 Cần Câu cá cấp ${c.min_fishing_level}` : short ? `Thiếu ${c.entry_fee - ch.coins} xu` : `Ghi danh · ${c.entry_fee} xu`);
  join.addEventListener('click', async () => {
    join.disabled = true;
    try {
      const res = await api.joinContest();
      ctx.setCharacter(res.character);
      audio.success();
      toast(res.message, 'success', 3200);
      refresh(res.contest);
    } catch (err) {
      audio.fail();
      toast(err.message, 'error', 2800);
      join.disabled = false;
    }
  });
  const prize = (p, i) => h('div', { class: 'contest-prize' },
    h('b', {}, i < 3 ? medal(p.rank) : p.rank > 1000 ? 'Còn lại' : `Tới #${p.rank}`),
    h('span', {}, `${fmt.format(p.coins)} xu`),
    Object.entries(p.items).map(([code, n]) => h('span', { title: gameData.items[code].name }, h('img', { src: itemIcon(code, gameData), alt: gameData.items[code].name }), `×${n}`)));
  const row = (r) => h('div', { class: `lb-row${r.is_me ? ' me' : ''}` },
    h('span', { class: 'lb-rank' }, medal(r.rank)),
    h('span', { class: 'lb-name' }, r.name, h('small', {}, ` · ${r.fish_name}`)),
    h('b', {}, `${kg.format(r.kg)} kg`));
  return h('div', { class: 'contest' },
    h('div', { class: 'contest-head' },
      h('span', { class: 'contest-icon', 'aria-hidden': 'true' }, c.theme.icon),
      h('div', {}, h('h3', {}, c.theme.name), h('p', { class: 'shop-desc' }, c.theme.desc), h('p', { class: 'shop-desc' }, `⏳ Còn ${leftText(c.ends_at)} · tuần sau: ${c.next_theme}`))),
    c.joined
      ? h('p', { class: 'contest-me' }, c.my_rank ? `Bạn đang hạng ${medal(c.my_rank)} với con cá ${kg.format(c.my_kg)} kg.` : 'Đã ghi danh! Ra câu một con cá thật nặng nào.')
      : h('div', { class: 'contest-join' }, h('p', { class: 'shop-desc' }, 'Ghi danh xong, con cá nặng nhất bạn câu được từ lúc đó sẽ được tính.'), join),
    h('div', { class: 'section-title' }, 'Cá nặng nhất tuần này'),
    h('div', { class: 'lb-list' }, c.rows.length ? c.rows.map(row) : h('p', { class: 'empty' }, 'Chưa ai có cá. Ghi tên đầu bảng đi nào!')),
    h('div', { class: 'section-title' }, 'Giải thưởng (nhận trong hộp quà 📢)'),
    h('div', { class: 'contest-prizes' }, c.prizes.map(prize)),
    c.last_week?.rows.length ? [h('div', { class: 'section-title' }, `Tuần trước: ${c.last_week.name}`), h('div', { class: 'lb-list' }, c.last_week.rows.map(row))] : null);
}

/**
 * @param {object} gameData
 * @param {object} book kết quả /fishing/collection
 * @param {{character: () => object, setCharacter: (ch: object) => void}} ctx
 * @param {string} [tab] id khu, hoặc 'contest'
 */
export function openFishBook(gameData, book, ctx, tab = view.tab) {
  view.tab = tab ?? book.areas[0].id;
  let contest = null;
  const byId = new Map(book.fish.map((f) => [f.id, f]));
  const order = Object.keys(gameData.fish.rarities);
  const root = h('div', { class: 'fish-book' });
  openPanel({ title: '📖 Sổ sưu tầm cá', content: root, wide: true });

  const load = async () => {
    try {
      contest = (await api.contest()).contest;
    } catch (err) {
      contest = { error: err.message };
    }
    if (root.isConnected && view.tab === 'contest') render();
  };
  const tabButton = (id, label, count) => h('button', { type: 'button', class: 'bag-tab', role: 'tab', 'aria-selected': String(view.tab === id), onclick: () => {
    audio.click();
    view.tab = id;
    render();
  } }, label, count ? h('span', { class: 'bag-tab-count' }, count) : null);

  function render() {
    const area = book.areas.find((a) => a.id === view.tab);
    const tabs = h('div', { class: 'bag-tabs', role: 'tablist', 'aria-label': 'Khu câu cá' },
      book.areas.map((a) => tabButton(a.id, `${a.icon} ${a.name}`, `${a.caught}/${a.total}`)), tabButton('contest', '🏆 Giải tuần'));
    let body;
    if (area) {
      const pct = Math.round((area.caught / area.total) * 100);
      const list = area.fish.map((id) => byId.get(id)).sort((a, b) => order.indexOf(a.rarity) - order.indexOf(b.rarity) || b.caught - a.caught || a.id.localeCompare(b.id));
      body = [
        h('div', { class: 'book-progress' }, h('div', { class: 'skill-fill', style: { width: `${pct}%` } })),
        h('p', { class: 'book-count' }, area.caught === area.total ? `🎉 Đủ bộ ${area.name}!` : `${area.name}: ${area.caught}/${area.total} loài · cả sổ ${book.caught}/${book.total}`),
        h('div', { class: 'fish-grid' }, list.map((f) => fishCard(gameData, f))),
      ];
    } else if (!contest) {
      body = h('p', { class: 'empty' }, 'Đang xem bảng giải đấu…');
      load();
    } else if (contest.error) body = h('p', { class: 'form-error' }, contest.error);
    else {
      body = contestView(gameData, contest, ctx, (next) => {
        contest = next;
        render();
      });
    }
    root.replaceChildren(tabs, ...[body].flat());
  }
  render();
}
