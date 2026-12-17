// Cửa sổ xã hội: người chơi online, nhiệm vụ & thành tựu, bảng xếp hạng, hội thoại NPC.
import { api } from '../api/client.js';
import { audio } from '../systems/audio.js';
import { h } from './dom.js';
import { closePanel, openPanel } from './panel.js';
import { profileLink } from './profilePanel.js';

const fmt = new Intl.NumberFormat('vi-VN');

function rewardText(r) {
  const parts = [];
  if (r.coins) parts.push(`${fmt.format(r.coins)} xu`);
  if (r.exp) parts.push(`${r.exp} EXP`);
  for (const [code, qty] of Object.entries(r.items ?? {})) parts.push(`${qty} ${code.replace('seed_', 'hạt ')}`);
  return parts.join(' · ');
}

const STATUS = { offered: 'Chưa nhận', accepted: 'Đang làm', completed: 'Xong — về gặp NPC', claimed: 'Đã nhận thưởng' };

const QUEST_HINTS = {
  cau_3_ca: 'Đứng sát mép Hồ Ánh Trăng hoặc Bờ Biển, giữ E / Space (hoặc nút câu) rồi thả ra để quăng cần.',
  cau_ca_ho: 'Đến Hồ Ánh Trăng (phía Bắc Sảnh Chính) để câu cá hồ. Ao ở Đảo Nhà chỉ để nuôi cá.',
  cau_ca_bien: 'Ra Bờ Biển (phía Đông / Nam đảo) và quăng cần để câu cá biển.',
  cau_ca_hiem: 'Dùng cần và mồi xịn, quăng xa, câu vào khung giờ đặc biệt hoặc trời mưa để dễ gặp cá hiếm.',
  gieo_4_hat: 'Về Đảo Nhà, ra khu Vườn rau, cuốc đất (E) rồi chọn hạt giống để gieo.',
  thu_hoach_5: 'Về Đảo Nhà, tưới nước cho ruộng và thu hoạch nông sản khi cây chín.',
  thu_hoach_ca_rot: 'Về Đảo Nhà, gieo hạt Cà rốt ở Vườn rau, tưới nước và thu hoạch 3 củ.',
  ban_nong_san: 'Mang nông sản tới Tạp Hóa Làng ở Làng Bông Gòn để bán.',
  kiem_300_xu: 'Bán cá tại Tiệm Cá hoặc bán nông sản tại Tạp Hóa Làng để kiếm xu.',
  mua_noi_that: 'Ghé Xưởng Mộc ở Làng Bông Gòn để mua 1 món nội thất cho nhà.',
  tham_nha: 'Mở danh sách bạn bè rồi bấm "Thăm nhà", hoặc đứng gần cư dân khác ở Sảnh Chính và bấm "Ngắm đảo".',
  dam_3_ca: 'Câu ở ao sen, bờ lau, giữa đầm hay bến đò đều tính. Đi đò từ Trạm Xe Làng.',
  dam_ao_sen: 'Ao sen ở phía tây nam đầm. Ra cầu gỗ giữa ao hoặc lội xuống chỗ nước nông rồi quăng cần.',
  dam_hiem: 'Tìm chỗ có đàn cá (vòng sóng trên mặt nước), câu buổi tối hoặc lúc có sương.',
  dam_ra_khoi: 'Tới Cảng Hải Đăng, vào Bến Thuê Thuyền, chọn vùng biển rồi nhổ neo. Về bến là xong.',
  cau_gan_bo: 'Thuê thuyền ở Cảng Hải Đăng, ra vùng Gần Bờ hoặc Vịnh Ánh Trăng, thả neo rồi quăng cần.',
  cau_bien_xa: 'Cần cần câu chịu sâu và lực kéo khỏe, mua ở Tiệm Cần Câu Hải Đăng. Cá vùng thì nhớ nhả dây.',
  dam_ech: 'Ếch mê Dế Đầm, bán ở Chợ Nổi Sen Hồng. Câu ở ao sen hoặc bờ lau.',
  dam_bau_vat: 'Câu ở đâu cũng có lúc vớt được rương cũ, chai thư, ngọc trai hay đồ cổ. Cứ kiên nhẫn nhé.',
  tro_chuyen: 'Mở khung chat góc dưới trái và gửi 3 lời chào tới mọi người trong khu.',
};

function resolveQuestTarget(q, ctx) {
  if (!ctx) return null;
  const world = ctx.world;
  const s = world.tile_size;
  const isHub = world.map_id === 'hub';

  const dockTarget = () => {
    const d = world.docks?.[0];
    if (!d) return null;
    return {
      x: (d.x + d.w / 2) * s,
      y: (d.y + 0.5) * s,
      name: d.label || 'Bến thuyền',
    };
  };

  const findBuilding = (keyword) => {
    const b = (world.buildings ?? []).find((x) => x.name.includes(keyword));
    if (!b) return null;
    return { x: (b.x + b.w / 2) * s, y: (b.y + b.h + 0.6) * s, name: b.name };
  };

  const findZone = (idPart) => {
    const z = (world.zones ?? []).find((x) => x.id.includes(idPart));
    if (!z) return null;
    return { x: (z.x + z.w / 2) * s, y: (z.y + z.h / 2) * s, name: z.name };
  };

  // Ngoài khơi thì về bến đã
  if (world.map_id.startsWith('sea_')) return null;
  const station = () => ({ ...findBuilding({ hub: 'Trạm Xe', city: 'Ga', marsh: 'Bến Đò', harbor: 'Trạm Cảng' }[world.map_id] ?? '') });
  // NPC và việc ở đầm, cảng: chỉ đường trong khu, chưa tới khu đó thì dẫn ra trạm xe
  const npcMap = q.npc_map ?? 'hub';
  const place = q.status === 'accepted' && q.quest_id === 'dam_ra_khoi' ? 'harbor' : npcMap;
  if (place !== 'hub' && q.status !== 'claimed') {
    if (world.map_id !== place) return isHub || world.map_id === 'city' ? { ...station(), label: place === 'harbor' ? 'Ra trạm đi Cảng Hải Đăng' : 'Ra trạm đi Đầm Sương Lam' } : null;
    if (place === 'harbor') return { ...findBuilding('Thuê Thuyền'), label: 'Tới Bến Thuê Thuyền' };
    if (q.status !== 'accepted') {
      const at = ctx.getNpcPos?.(q.npc_id);
      return at ? { ...at, name: q.npc_name, label: `Chỉ đường tới ${q.npc_name}` } : null;
    }
    return q.quest_id === 'dam_ao_sen' ? { x: 15 * s + 16, y: 30 * s + 16, name: 'Ao sen', label: 'Chỉ đường tới ao sen' } : { x: 20 * s + 16, y: 23 * s + 16, name: 'Sàn câu giữa đầm', label: 'Chỉ đường tới sàn câu' };
  }
  if (world.map_id === 'marsh' || world.map_id === 'harbor') return q.status === 'claimed' ? null : { ...station(), label: 'Ra trạm về làng' };
  // Đang ở thành phố: nhiệm vụ nào cũng phải bắt xe về làng trước
  if (world.map_id === 'city') return q.status === 'claimed' ? null : { ...findBuilding('Ga'), label: 'Ra ga bắt xe về làng' };

  // Chưa nhận hoặc đã xong -> dẫn tới NPC giao nhiệm vụ
  if (q.status === 'offered' || q.status === 'completed') {
    if (!isHub) {
      const dock = dockTarget();
      return dock ? { ...dock, label: `Ra Sảnh gặp ${q.npc_name}` } : null;
    }
    const npcPos = ctx.getNpcPos?.(q.npc_id);
    if (npcPos) return { x: npcPos.x, y: npcPos.y, name: q.npc_name, label: `Chỉ đường tới ${q.npc_name}` };
    return findZone('village');
  }

  if (q.status === 'claimed') return null;

  // Đang làm -> dẫn tới khu vực thực hiện nhiệm vụ
  switch (q.quest_id) {
    case 'cau_ca_ho':
      if (!isHub) {
        const dock = dockTarget();
        return dock ? { ...dock, label: 'Ra Sảnh câu cá hồ' } : null;
      }
      return { x: 47 * s + 16, y: 15 * s + 16, name: 'Hồ Ánh Trăng', label: 'Chỉ đường tới Hồ Ánh Trăng' };
    case 'cau_ca_bien':
    case 'cau_3_ca':
    case 'cau_ca_hiem':
      return isHub
        ? { x: 62 * s + 16, y: 24 * s + 16, name: 'Bờ Biển', label: 'Chỉ đường tới Bờ Biển' }
        : { x: 2 * s + 16, y: 13 * s + 16, name: 'Bờ Biển', label: 'Chỉ đường tới Bờ Biển' };
    case 'gieo_4_hat':
    case 'thu_hoach_5':
    case 'thu_hoach_ca_rot':
      if (!isHub) return findZone('farm') || { x: 25 * s + 16, y: 17 * s + 16, name: 'Vườn rau', label: 'Chỉ đường tới Vườn rau' };
      {
        const dock = dockTarget();
        return dock ? { ...dock, label: 'Về Đảo Nhà trồng cây' } : null;
      }
    case 'ban_nong_san':
    case 'kiem_300_xu':
      if (!isHub) {
        const dock = dockTarget();
        return dock ? { ...dock, label: 'Ra Sảnh bán hàng' } : null;
      }
      return findBuilding('Tạp Hóa') || findBuilding('Cá');
    case 'mua_noi_that':
      if (!isHub) {
        const dock = dockTarget();
        return dock ? { ...dock, label: 'Ra Sảnh tới Xưởng Mộc' } : null;
      }
      return findBuilding('Mộc');
    case 'tham_nha':
    case 'tro_chuyen':
      if (!isHub) {
        const dock = dockTarget();
        return dock ? { ...dock, label: 'Ra Sảnh gặp cư dân' } : null;
      }
      return findZone('village');
    default:
      return null;
  }
}

function questRow(q, actions, ctx) {
  const pct = Math.min(100, (q.progress / q.target) * 100);
  const hint =
    q.status === 'offered'
      ? `Gặp ${q.npc_name} ở ${q.npc_map === 'marsh' ? 'Đầm Sương Lam' : 'Làng Bông Gòn (Sảnh Chính)'} để nhận nhiệm vụ này.`
      : q.status === 'completed'
        ? `Hoàn thành rồi! Hãy quay lại gặp ${q.npc_name} để nhận thưởng.`
        : q.status === 'claimed'
          ? 'Bạn đã hoàn thành và nhận thưởng nhiệm vụ này hôm nay.'
          : QUEST_HINTS[q.quest_id] || 'Thực hiện hoạt động tương ứng trên đảo để tăng tiến độ.';

  const target = ctx ? resolveQuestTarget(q, ctx) : null;
  const navBtn = target
    ? h('button', { type: 'button', class: 'btn btn-small btn-primary quest-nav-btn' }, `🧭 ${target.label || `Chỉ đường tới ${target.name}`}`)
    : null;
  if (navBtn) {
    navBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      audio.click();
      ctx.onNavigate(target);
      closePanel();
    });
  }

  const detailBox = h(
    'div',
    { class: 'quest-detail', hidden: true },
    h('p', { class: 'quest-hint-text' }, `💡 Gợi ý: ${hint}`),
    navBtn,
  );

  const toggleBtn = ctx
    ? h('button', { type: 'button', class: 'quest-toggle-btn', 'aria-expanded': 'false' }, 'Chi tiết ▾')
    : null;

  const row = h(
    'div',
    { class: `quest-row quest-${q.status}${ctx ? ' is-expandable' : ''}` },
    h(
      'div',
      { class: 'quest-main' },
      h('div', { class: 'quest-head-line' }, h('b', {}, q.title), toggleBtn),
      h('span', { class: 'shop-desc' }, `${q.npc_name} · Thưởng: ${rewardText(q.reward)}`),
      h('div', { class: 'skill-bar' }, h('div', { class: 'skill-fill', style: { width: `${pct}%` } })),
      h('span', { class: 'quest-status' }, `${STATUS[q.status]} · ${q.progress}/${q.target}`),
      detailBox,
    ),
    actions ?? null,
  );

  if (ctx && toggleBtn) {
    const toggle = () => {
      audio.pop();
      const open = detailBox.hidden;
      detailBox.hidden = !open;
      toggleBtn.setAttribute('aria-expanded', String(open));
      toggleBtn.textContent = open ? 'Thu gọn ▴' : 'Chi tiết ▾';
    };
    row.addEventListener('click', (e) => {
      if (e.target.closest('button') && e.target !== toggleBtn) return;
      toggle();
    });
  }

  return row;
}

/** @param {(id: number, back: () => void) => void} [onProfile] mở trang cá nhân của một người */
export async function openOnlinePanel(onProfile) {
  const panel = openPanel({ title: '🟢 Người chơi đang online', content: h('p', { class: 'empty' }, 'Đang tải…') });
  try {
    const res = await api.online();
    panel.setContent(h('div', {},
      h('p', { class: 'book-count' }, `${res.count} cư dân đang ở trên đảo`),
      res.players.length
        ? h('div', {}, res.players.map((p) => h('div', { class: 'friend-row' }, profileLink(p.id, p.name, onProfile, () => openOnlinePanel(onProfile)), h('span', { class: 'shop-desc' }, `Cấp ${p.level} · 📍 ${p.zone}`))))
        : h('p', { class: 'empty' }, 'Chưa có ai online.')));
  } catch (err) {
    panel.setContent(h('p', { class: 'form-error' }, err.message));
  }
}

/** Nhiệm vụ hôm nay + thành tựu. */
export async function openQuestPanel(ctx = null) {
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
        const activeCount = res.quests.filter((q) => q.status === 'accepted').length;
        const readyCount = res.quests.filter((q) => q.status === 'completed').length;
        const claimedCount = res.quests.filter((q) => q.status === 'claimed').length;
        const summary = h(
          'div',
          { class: 'quest-summary-bar' },
          h('span', {}, `Đang làm: `, h('strong', {}, activeCount)),
          h('span', {}, `Chờ trả: `, h('strong', {}, readyCount)),
          h('span', {}, `Đã xong: `, h('strong', {}, `${claimedCount}/${res.quests.length}`)),
        );
        body = h('div', {},
          summary,
          h('p', { class: 'shop-desc' }, `Bấm vào từng nhiệm vụ để xem gợi ý & chỉ đường. Làm mới lúc ${resets.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} mỗi ngày.`),
          ...res.quests.map((q) => questRow(q, null, ctx)));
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
export function openLeaderboard(gameData, onProfile, kind = 'coins') {
  const kinds = gameData.realtime.leaderboard;
  // Bảng theo cấp dùng đúng tên, màu, biểu tượng của loại kinh nghiệm đó
  const tracks = { level: gameData.leveling, ...gameData.skills.skills };
  const panel = openPanel({ title: '🏆 Bảng xếp hạng', wide: true, content: h('p', { class: 'empty' }, 'Đang tải…') });
  const render = async () => {
    const tabs = h('div', { class: 'chip-row' }, Object.entries(kinds).map(([id, k]) => {
      const t = tracks[id];
      const b = h('button', { type: 'button', class: `chip${id === kind ? ' active' : ''}${t ? ' chip-track' : ''}`, style: t ? { '--track': t.color } : {} }, t ? `${t.icon} ${t.name}` : k.name);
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
            h('span', { class: 'lb-name' }, profileLink(r.character_id, r.name, onProfile, () => openLeaderboard(gameData, onProfile, res.kind))),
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
export async function openNpcDialog(npc, actions, ctx = null) {
  const greeting = npc.greetings[Math.floor(Math.random() * npc.greetings.length)];
  const tip = npc.tips?.[Math.floor(Math.random() * npc.tips.length)];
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
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          btn.disabled = true;
          await (q.status === 'offered' ? actions.accept(q.id) : actions.claim(q.id));
          render();
        });
      }
      return questRow(q, btn, ctx);
    });
    const bye = h('button', { type: 'button', class: 'btn btn-small' }, 'Tạm biệt!');
    bye.addEventListener('click', closePanel);
    panel.setContent(h('div', { class: 'npc-dialog' },
      h('div', { class: 'npc-speech' }, h('span', { class: 'shop-desc' }, npc.title), h('p', {}, `“${greeting}”`)),
      tip ? h('p', { class: 'npc-tip' }, `🎣 Mẹo câu: ${tip}`) : null,
      h('div', { class: 'section-title' }, 'Việc hôm nay'),
      ...(rows.length ? rows : [h('p', { class: 'empty' }, 'Hôm nay ta chưa có việc gì nhờ cháu.')]),
      bye));
  };
  render();
}
