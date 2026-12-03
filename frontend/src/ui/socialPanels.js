// Cửa sổ xã hội: người chơi online, nhiệm vụ & thành tựu, bảng xếp hạng, hội thoại NPC.
import { api } from '../api/client.js';
import { audio } from '../systems/audio.js';
import { h } from './dom.js';
import { closePanel, openPanel } from './panel.js';

const fmt = new Intl.NumberFormat('vi-VN');

function rewardText(r) {
  const parts = [];
  if (r.coins) parts.push(`${fmt.format(r.coins)} xu`);
  if (r.exp) parts.push(`${r.exp} EXP`);
  for (const [code, qty] of Object.entries(r.items ?? {})) parts.push(`${qty} ${code.replace('seed_', 'hạt ')}`);
  return parts.join(' · ');
}

const STATUS = { offered: 'Chưa nhận', accepted: 'Đang làm', completed: 'Xong — về gặp NPC', claimed: 'Đã nhận thưởng' };

function questRow(q, actions) {
  const pct = Math.min(100, (q.progress / q.target) * 100);
  return h('div', { class: `quest-row quest-${q.status}` },
    h('div', { class: 'quest-main' },
      h('b', {}, q.title),
      h('span', { class: 'shop-desc' }, `${q.npc_name} · Thưởng: ${rewardText(q.reward)}`),
      h('div', { class: 'skill-bar' }, h('div', { class: 'skill-fill', style: { width: `${pct}%` } })),
      h('span', { class: 'quest-status' }, `${STATUS[q.status]} · ${q.progress}/${q.target}`)),
    actions ?? null);
}

export async function openOnlinePanel() {
  const panel = openPanel({ title: '🟢 Người chơi đang online', content: h('p', { class: 'empty' }, 'Đang tải…') });
  try {
    const res = await api.online();
    panel.setContent(h('div', {},
      h('p', { class: 'book-count' }, `${res.count} cư dân đang ở trên đảo`),
      res.players.length
        ? h('div', {}, res.players.map((p) => h('div', { class: 'friend-row' }, h('span', {}, p.name), h('span', { class: 'shop-desc' }, `Cấp ${p.level} · 📍 ${p.zone}`))))
        : h('p', { class: 'empty' }, 'Chưa có ai online.')));
  } catch (err) {
    panel.setContent(h('p', { class: 'form-error' }, err.message));
  }
}

/** Nhiệm vụ hôm nay + thành tựu. */
export async function openQuestPanel() {
  const panel = openPanel({ title: '📜 Nhiệm vụ & thành tựu', wide: true, content: h('p', { class: 'empty' }, 'Đang tải…') });
  let tab = 'quests';
  const render = async () => {
    try {
      const tabs = h('div', { class: 'tabs tabs-wide' },
        [['quests', 'Nhiệm vụ hôm nay'], ['ach', 'Thành tựu']].map(([id, label]) => {
          const b = h('button', { type: 'button', class: `tab${tab === id ? ' active' : ''}` }, label);
          b.addEventListener('click', () => {
            audio.click();
            tab = id;
            render();
          });
          return b;
        }));
      let body;
      if (tab === 'quests') {
        const res = await api.quests();
        const resets = new Date(res.resets_at);
        body = h('div', {},
          h('p', { class: 'shop-desc' }, `Gặp NPC để nhận và trả nhiệm vụ. Làm mới lúc ${resets.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} mỗi ngày.`),
          ...res.quests.map((q) => questRow(q)));
      } else {
        const res = await api.achievements();
        const done = res.achievements.filter((a) => a.unlocked).length;
        body = h('div', {},
          h('p', { class: 'book-count' }, `Đã mở khóa ${done}/${res.achievements.length}`),
          h('div', { class: 'ach-grid' }, res.achievements.map((a) =>
            h('div', { class: `ach-card${a.unlocked ? ' unlocked' : ''}` },
              h('span', { class: 'ach-icon' }, a.unlocked ? a.icon : '🔒'),
              h('b', {}, a.name),
              h('span', { class: 'shop-desc' }, a.description),
              h('div', { class: 'skill-bar' }, h('div', { class: 'skill-fill', style: { width: `${(a.progress / a.threshold) * 100}%` } })),
              h('span', { class: 'quest-status' }, a.unlocked ? `Mở khóa ${new Date(a.unlocked_at).toLocaleDateString('vi-VN')}` : `${fmt.format(a.progress)}/${fmt.format(a.threshold)} · +${fmt.format(a.reward.coins)} xu`)))));
      }
      panel.setContent(h('div', {}, tabs, body));
    } catch (err) {
      panel.setContent(h('p', { class: 'form-error' }, err.message));
    }
  };
  render();
}

/** Bảng xếp hạng (dữ liệu server cache vài chục giây). */
export function openLeaderboard(gameData) {
  const kinds = gameData.realtime.leaderboard;
  let kind = 'coins';
  const panel = openPanel({ title: '🏆 Bảng xếp hạng', wide: true, content: h('p', { class: 'empty' }, 'Đang tải…') });
  const render = async () => {
    const tabs = h('div', { class: 'chip-row' }, Object.entries(kinds).map(([id, k]) => {
      const b = h('button', { type: 'button', class: `chip${id === kind ? ' active' : ''}` }, k.name);
      b.addEventListener('click', () => {
        audio.click();
        kind = id;
        render();
      });
      return b;
    }));
    try {
      const res = await api.leaderboard(kind);
      const medal = (r) => ({ 1: '🥇', 2: '🥈', 3: '🥉' }[r] ?? `#${r}`);
      panel.setContent(h('div', {},
        tabs,
        h('div', { class: 'lb-list' }, res.rows.length ? res.rows.map((r) =>
          h('div', { class: `lb-row${r.is_me ? ' me' : ''}` },
            h('span', { class: 'lb-rank' }, medal(r.rank)),
            h('span', { class: 'lb-name' }, r.name),
            h('b', {}, `${fmt.format(r.value)} ${res.unit}`))) : [h('p', { class: 'empty' }, 'Chưa có ai trên bảng.')]),
        h('p', { class: 'lb-me' }, res.me.rank ? `Hạng của bạn: #${res.me.rank} (${fmt.format(res.me.value)} ${res.unit})` : 'Bạn chưa có hạng ở bảng này.'),
        h('p', { class: 'shop-desc' }, `Bảng được làm mới mỗi ${res.cache_seconds} giây.`)));
    } catch (err) {
      panel.setContent(h('div', {}, tabs, h('p', { class: 'form-error' }, err.message)));
    }
  };
  render();
}

/**
 * Hội thoại NPC: lời chào + nhiệm vụ của NPC hôm nay (nhận / trả).
 * @param {{accept: (id: number) => Promise<void>, claim: (id: number) => Promise<void>}} actions
 */
export async function openNpcDialog(npc, actions) {
  const greeting = npc.greetings[Math.floor(Math.random() * npc.greetings.length)];
  const panel = openPanel({ title: `💬 ${npc.name}`, content: h('p', { class: 'empty' }, '…') });
  const render = async () => {
    let quests = [];
    try {
      quests = (await api.quests()).quests.filter((q) => q.npc_id === npc.id);
    } catch (err) {
      panel.setContent(h('p', { class: 'form-error' }, err.message));
      return;
    }
    const rows = quests.map((q) => {
      let btn = null;
      if (q.status === 'offered' || q.status === 'completed') {
        btn = h('button', { type: 'button', class: 'btn btn-primary btn-small' }, q.status === 'offered' ? 'Nhận việc' : 'Nhận thưởng');
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          await (q.status === 'offered' ? actions.accept(q.id) : actions.claim(q.id));
          render();
        });
      }
      return questRow(q, btn);
    });
    const bye = h('button', { type: 'button', class: 'btn btn-small' }, 'Tạm biệt!');
    bye.addEventListener('click', closePanel);
    panel.setContent(h('div', { class: 'npc-dialog' },
      h('div', { class: 'npc-speech' }, h('span', { class: 'shop-desc' }, npc.title), h('p', {}, `“${greeting}”`)),
      h('div', { class: 'section-title' }, 'Việc hôm nay'),
      ...(rows.length ? rows : [h('p', { class: 'empty' }, 'Hôm nay ta chưa có việc gì nhờ cháu.')]),
      bye));
  };
  render();
}
