// Trang cá nhân: thẻ cư dân trang trí được, thống kê, kỹ năng, thành tựu; xem trang người khác và chỉnh sửa trang mình.
import { api } from '../api/client.js';
import { audio } from '../systems/audio.js';
import { EMOTES, drawChibiPreview, lookOf } from '../systems/chibi.js';
import { fishIcon } from '../systems/icons.js';
import { Pix, upscale } from '../systems/pixelKit.js';
import { avatarFace, createAvatarEditor, pickImage } from './avatarEditor.js';
import { h } from './dom.js';
import { trackRows } from './expTracks.js';
import { openPanel } from './panel.js';
import { toast } from './toast.js';

const fmt = new Intl.NumberFormat('vi-VN');
const DAY_MS = 86400000;
const TURN = ['down', 'right', 'up', 'left'];
const DRAG_STEP = 28; // px kéo ngang cho mỗi lần xoay
const SECTIONS = { stats: 'Thống kê', skills: 'Kinh nghiệm', achievements: 'Thành tựu' };

/* ---------- Nền họa tiết pixel ---------- */
const PATTERN_ART = {
  heart: ['.ww.ww.', 'wwwwwww', 'wwwwwww', '.wwwww.', '..www..', '...w...'],
  star: ['...w...', '...w...', 'wwwwwww', '.wwwww.', '.ww.ww.', '.w...w.'],
  cloud: ['..www...', '.wwwwww.', 'wwwwwwww', '.wwwwww.'],
  candy: ['w..ww..w', 'wwwwwwww', '.wwwwww.', 'wwwwwwww', 'w..ww..w'],
  fish: ['..www..w', '.wwwwwww', 'ww.wwww.', '.wwwwwww', '..www..w'],
  flower: ['.ww.ww.', 'www.www', 'ww...ww', '.w...w.', 'ww...ww', 'www.www', '.ww.ww.'],
};
const patternCache = new Map();

/** Ô nền lặp 24×24 điểm ảnh, hai hình so le. */
function patternUrl(id) {
  const art = PATTERN_ART[id];
  if (!art) return 'none';
  if (!patternCache.has(id)) {
    const white = { w: '#ffffff' };
    patternCache.set(id, `url(${upscale(new Pix(24, 24).stamp(2, 2, art, white).stamp(14, 14, art, white).canvas(), 2).toDataURL()})`);
  }
  return patternCache.get(id);
}

function paintTheme(el, cfg, themeId, patternId) {
  const t = cfg.themes.find((x) => x.id === themeId) ?? cfg.themes[0];
  el.style.setProperty('--pf-from', t.from);
  el.style.setProperty('--pf-to', t.to);
  el.style.setProperty('--pf-accent', t.accent);
  el.style.setProperty('--pf-pattern', patternUrl(patternId));
}

/* ---------- Mảnh ghép ---------- */
const button = (label, cls, fn, attrs = {}) => h('button', {
  type: 'button', class: `btn btn-small ${cls}`, ...attrs, onclick: () => {
    audio.click();
    fn();
  },
}, label);

/** Tên người chơi bấm được để mở trang cá nhân (danh sách online, bạn bè, xếp hạng). */
export function profileLink(id, name, onProfile, back) {
  if (!onProfile) return h('span', {}, name);
  return h('button', {
    type: 'button', class: 'profile-link', title: `Xem trang cá nhân của ${name}`, onclick: () => {
      audio.click();
      onProfile(id, back);
    },
  }, name);
}

/** Nhân vật trên bệ: nút xoay, kéo ngang để xoay, chạm để vẫy tay. */
function chibiStage(look, name) {
  let turn = 0;
  let timer = null;
  const canvas = h('canvas', { width: 192, height: 224, role: 'img', 'aria-label': `Nhân vật của ${name}` });
  const draw = (pose) => drawChibiPreview(canvas, look, TURN[turn], undefined, pose);
  const rotate = (step) => {
    clearInterval(timer);
    turn = (turn + step + TURN.length) % TURN.length;
    draw();
  };
  const wave = () => {
    clearInterval(timer);
    turn = 0;
    audio.pop();
    let i = 0;
    const { frames, fps } = EMOTES.wave;
    timer = setInterval(() => {
      if (i >= frames.length * 4 || !canvas.isConnected) {
        clearInterval(timer);
        draw();
      } else draw(frames[i++ % frames.length]);
    }, 1000 / fps);
  };
  let dragX = null;
  let moved = false;
  canvas.addEventListener('pointerdown', (e) => {
    dragX = e.clientX;
    moved = false;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (dragX === null || Math.abs(e.clientX - dragX) < DRAG_STEP) return;
    rotate(e.clientX > dragX ? 1 : -1);
    dragX = e.clientX;
    moved = true;
  });
  canvas.addEventListener('pointerup', () => {
    if (dragX !== null && !moved) wave();
    dragX = null;
  });
  for (const type of ['pointercancel', 'pointerleave']) {
    canvas.addEventListener(type, () => {
      dragX = null;
    });
  }
  draw();
  const spin = (label, text, fn) => button(text, 'pf-spin', fn, { 'aria-label': label, title: label });
  return h('div', { class: 'pf-stage' }, canvas,
    h('div', { class: 'pf-spins' }, spin('Xoay trái', '‹', () => rotate(-1)), spin('Vẫy tay', '👋', wave), spin('Xoay phải', '›', () => rotate(1))));
}

const itemArt = (item) => (item.kind === 'fish'
  ? h('img', { src: fishIcon(item.fish_id, item.color), alt: '' })
  : h('span', { class: 'pf-emoji', 'aria-hidden': 'true' }, item.icon));

/**
 * Thẻ cư dân. update() đổi phần trang trí mà không dựng lại nhân vật (dùng khi đang chỉnh sửa).
 * @param {() => void} [onAvatar] có thì ảnh đại diện bấm được để đổi
 */
function residentCard(cfg, p, onAvatar) {
  const c = p.character;
  const status = h('p', { class: 'pf-status' });
  const bio = h('p', { class: 'pf-bio' });
  const shelf = h('div', { class: 'pf-shelf' });
  const joined = new Date(p.joined_at);
  const days = Math.max(1, Math.floor((Date.now() - joined) / DAY_MS) + 1);
  const el = h('section', { class: 'pf-card', 'aria-label': `Thẻ cư dân của ${c.name}` },
    chibiStage(lookOf(c), c.name),
    h('div', { class: 'pf-about' },
      h('div', { class: 'pf-who' },
        onAvatar
          ? h('button', { type: 'button', class: 'pf-photo', 'aria-label': 'Đổi ảnh đại diện', title: 'Đổi ảnh đại diện', onclick: () => {
            audio.click();
            onAvatar();
          } }, avatarFace(c), h('span', { class: 'pf-camera', 'aria-hidden': 'true' }, '📷'))
          : h('span', { class: 'pf-photo' }, avatarFace(c)),
        h('div', { class: 'pf-name' }, h('h3', {}, c.name), h('span', { class: 'hud-level' }, `Cấp ${c.level}`))),
      h('p', { class: 'pf-meta' }, p.online ? `🟢 Đang ở ${p.zone}` : '🌙 Đang vắng mặt'),
      h('p', { class: 'pf-meta' }, `🎂 Cư dân từ ${joined.toLocaleDateString('vi-VN')} · ngày thứ ${fmt.format(days)}`),
      status, bio),
    shelf);
  const update = (v) => {
    paintTheme(el, cfg, v.theme, v.pattern);
    status.textContent = v.status;
    status.hidden = !v.status.trim();
    bio.textContent = v.bio || (p.relation.state === 'self' ? 'Chưa có lời giới thiệu. Viết vài dòng để mọi người biết về bạn nhé!' : 'Cư dân này chưa viết lời giới thiệu.');
    bio.classList.toggle('pf-blank', !v.bio);
    shelf.hidden = !v.showcase.length;
    shelf.replaceChildren(...v.showcase.map((item) => h('div', { class: 'pf-item' },
      itemArt(item), h('b', {}, item.name), h('small', {}, item.note))));
  };
  update(p);
  return { el, update };
}

function statsSection(s) {
  const tile = (icon, value, label) => h('div', { class: 'pf-stat' },
    h('span', { 'aria-hidden': 'true' }, icon), h('b', {}, value), h('small', {}, label));
  return h('div', { class: 'pf-stats' },
    tile('🎣', fmt.format(s.fish_caught), 'cá đã câu'),
    tile('📖', `${s.fish_species}/${s.fish_total}`, 'loài trong sổ cá'),
    tile('🐉', fmt.format(s.fish_legendary), 'cá huyền thoại'),
    tile('🐟', `${s.pond_fish}/${s.pond_capacity}`, 'cá nuôi trong ao'),
    tile('🥕', fmt.format(s.crop_harvested), 'nông sản thu hoạch'),
    tile('📜', fmt.format(s.quests_claimed), 'nhiệm vụ đã trả'),
    tile('👥', fmt.format(s.friends), 'bạn bè'),
    s.house ? tile('🏠', fmt.format(s.house.beauty), `điểm đẹp · ${s.house.name}`) : null);
}

function achievementsSection(a) {
  if (!a.unlocked.length) return h('p', { class: 'empty' }, 'Chưa mở thành tựu nào.');
  return h('div', { class: 'pf-achs' }, a.unlocked.map((x) => h('div', { class: 'pf-ach' },
    h('span', { class: 'pf-emoji', 'aria-hidden': 'true' }, x.icon),
    h('div', {}, h('b', {}, x.name), h('small', {}, x.description), h('small', {}, `Mở ngày ${new Date(x.unlocked_at).toLocaleDateString('vi-VN')}`)))));
}

/* ---------- Cửa sổ ---------- */
let draft = null; // bản đang sửa dở; lỡ đóng cửa sổ thì lần chỉnh sửa sau mở tiếp

/**
 * Mở trang cá nhân.
 * @param {{gameData: object, myId: number, canViewIsland: (id: number) => boolean, viewIsland: (player: {id: number, name: string}) => void, visitHouse: (houseId: number) => void, onAvatar: (token: string|null) => void}} ctx
 * @param {number} [id] nhân vật cần xem, bỏ trống là trang của mình
 * @param {() => void} [back] mở lại danh sách vừa rời đi
 */
export function openProfilePanel(ctx, id = ctx.myId, back = null) {
  const cfg = ctx.gameData.profile;
  const panel = openPanel({ title: '🎀 Trang cá nhân', wide: true, content: h('p', { class: 'empty' }, 'Đang tải…') });
  if (!cfg) { // trang web đã mới nhưng máy chủ còn chạy bản cũ
    panel.setContent(h('p', { class: 'empty' }, 'Máy chủ cần khởi động lại để mở trang cá nhân.'));
    return;
  }
  /** Thay nội dung rồi đưa tiêu điểm vào trong, để phím Tab đi tiếp từ đây. */
  const show = (...nodes) => {
    const view = h('div', { class: 'pf', tabindex: -1 }, ...nodes);
    panel.setContent(view);
    panel.body.scrollTop = 0;
    view.focus({ preventScroll: true });
  };
  const backButton = () => (back ? button('‹ Quay lại', '', back) : null);

  const load = async (asGuest = false) => {
    try {
      const { profile } = await (id === ctx.myId && !asGuest ? api.myProfile() : api.profile(id));
      render(profile, asGuest);
    } catch (err) {
      show(h('p', { class: 'form-error' }, err.message),
        h('div', { class: 'pf-actions' }, backButton(), button('Thử lại', 'btn-primary', () => load(asGuest))));
    }
  };

  /** Nút gọi server rồi tải lại trang (kết bạn, đồng ý). */
  const serverButton = (label, call) => {
    const b = button(label, 'btn-primary', async () => {
      b.disabled = true;
      try {
        toast((await call()).message, 'success');
        await load();
      } catch (err) {
        b.disabled = false;
        toast(err.message, 'error');
      }
    });
    return b;
  };

  const actions = (p, asGuest) => {
    if (asGuest) return [h('span', { class: 'pf-tag' }, '👀 Người khác thấy trang bạn như thế này'), button('Về trang của tôi', 'btn-primary', () => load())];
    const { state, request_id: requestId } = p.relation;
    if (state === 'self') return [button('✏️ Chỉnh sửa', 'btn-primary', () => edit(p)), button('📷 Đổi ảnh đại diện', '', changeAvatar),
      p.character.avatar ? button('🗑️ Gỡ ảnh', '', dropAvatar) : null, button('👀 Xem như người khác', '', () => load(true))];
    const friend = {
      none: () => serverButton('💌 Kết bạn', () => api.requestFriend(p.character.name)),
      incoming: () => serverButton('💞 Đồng ý kết bạn', () => api.acceptFriend(requestId)),
      outgoing: () => h('span', { class: 'pf-tag' }, '💌 Đã gửi lời mời kết bạn'),
      friend: () => h('span', { class: 'pf-tag' }, '💞 Hai bạn là bạn bè'),
    }[state]();
    const island = ctx.canViewIsland(id)
      ? button('🏝️ Ngắm đảo', '', () => ctx.viewIsland({ id, name: p.character.name }))
      : h('span', { class: 'pf-tip' }, '🏝️ Đứng cạnh nhau ở Sảnh chính để ngắm đảo.');
    const home = p.house?.can_visit
      ? button('🏠 Thăm nhà', '', () => ctx.visitHouse(p.house.id))
      : h('span', { class: 'pf-tip' }, state === 'friend' ? '🔒 Nhà đang đóng cửa.' : '🔒 Nhà chưa mở cửa cho bạn.');
    return [friend, home, island];
  };

  const changeAvatar = async () => {
    const file = await pickImage();
    if (!file) return;
    try {
      show(await createAvatarEditor(file, {
        onDone: (token) => {
          ctx.onAvatar(token);
          load();
        },
        onCancel: () => load(),
      }));
    } catch (err) {
      audio.error();
      toast(err.message, 'error', 3500);
    }
  };
  const dropAvatar = async () => {
    try {
      const res = await api.removeAvatar();
      ctx.onAvatar(res.avatar);
      toast(res.message, 'success');
      await load();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const render = (p, asGuest = false) => {
    const section = (key, title, build) => [
      h('div', { class: 'section-title' }, title, p[key] && p.hidden.includes(key) ? h('span', { class: 'pf-private' }, '🔒 chỉ mình bạn thấy') : null),
      p[key] ? build(p[key]) : h('p', { class: 'pf-hidden' }, '🔒 Chủ trang để riêng phần này.')];
    const ach = p.achievements;
    show(residentCard(cfg, p, p.relation.state === 'self' && !asGuest ? changeAvatar : undefined).el,
      h('div', { class: 'pf-actions' }, backButton(), ...actions(p, asGuest)),
      ...section('stats', SECTIONS.stats, statsSection),
      ...section('skills', SECTIONS.skills, () => trackRows(p)),
      ...section('achievements', SECTIONS.achievements + (ach ? ` (${ach.unlocked.length}/${ach.total})` : ''), achievementsSection));
  };

  const edit = (p) => {
    const options = p.showcase_options;
    if (draft?.id !== id) {
      draft = { id, status: p.status, bio: p.bio, theme: p.theme, pattern: p.pattern, showcase: p.showcase.map((i) => i.code), hidden: p.hidden };
    }
    const card = residentCard(cfg, p);
    const refresh = () => card.update({ ...draft, showcase: draft.showcase.map((code) => options.find((o) => o.code === code)).filter(Boolean) });

    const field = (key, label, tag, max, attrs) => {
      const counter = h('span', { class: 'counter' });
      const input = h(tag, { maxlength: max, 'aria-label': label, ...attrs });
      input.value = draft[key];
      const count = () => {
        counter.textContent = `${input.value.length}/${max}`;
      };
      input.addEventListener('input', () => {
        draft[key] = input.value;
        count();
        refresh();
      });
      count();
      return h('label', { class: 'field' }, h('span', {}, label, counter), input);
    };
    /** Nhóm nút chọn một. */
    const pick = (key, label, list, face) => {
      const buttons = list.map((o) => h('button', {
        type: 'button', class: 'pf-pick', 'aria-pressed': String(draft[key] === o.id), onclick: () => {
          audio.pop();
          draft[key] = o.id;
          buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(list[i].id === o.id)));
          refresh();
        },
      }, face(o), o.name));
      return h('div', { class: 'field' }, h('span', {}, label), h('div', { class: 'pf-picks', role: 'group', 'aria-label': label }, buttons));
    };
    const shelfTitle = h('span', {});
    const shelfButtons = options.map((o) => h('button', {
      type: 'button', class: 'pf-pick', title: o.note, onclick: () => {
        const on = draft.showcase.includes(o.code);
        if (!on && draft.showcase.length >= cfg.showcase_slots) {
          toast(`Chỉ khoe được ${cfg.showcase_slots} món, bỏ bớt một món trước nhé.`, 'error');
          return;
        }
        audio.pop();
        draft.showcase = on ? draft.showcase.filter((c) => c !== o.code) : [...draft.showcase, o.code];
        syncShelf();
        refresh();
      },
    }, itemArt(o), o.name));
    const syncShelf = () => {
      shelfTitle.textContent = `Góc khoe (${draft.showcase.length}/${cfg.showcase_slots})`;
      shelfButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(draft.showcase.includes(options[i].code))));
    };
    syncShelf();

    const error = h('p', { class: 'form-error', role: 'alert' });
    const save = h('button', { type: 'submit', class: 'btn btn-small btn-primary' }, '💾 Lưu');
    const form = h('form', { class: 'pf-form' },
      field('status', 'Trạng thái', 'input', cfg.status_max_length, { type: 'text', placeholder: 'Ví dụ: Đang tìm bạn câu cá 🎣' }),
      field('bio', 'Lời giới thiệu', 'textarea', cfg.bio_max_length, { rows: 3, placeholder: 'Kể đôi điều về bạn…' }),
      pick('theme', 'Màu thẻ', cfg.themes, (t) => h('i', { class: 'pf-dot', style: { background: `linear-gradient(135deg, ${t.from}, ${t.to})` } })),
      pick('pattern', 'Nền thẻ', cfg.patterns, (o) => h('i', { class: 'pf-dot pf-dot-art', style: { backgroundImage: patternUrl(o.id) } })),
      h('div', { class: 'field' }, shelfTitle, options.length
        ? h('div', { class: 'pf-picks', role: 'group', 'aria-label': 'Góc khoe' }, shelfButtons)
        : h('p', { class: 'pf-tip' }, 'Câu được cá hoặc mở thành tựu là có món để khoe.')),
      h('div', { class: 'field' }, h('span', {}, 'Cho người khác xem'),
        ...Object.entries(SECTIONS).map(([key, label]) => {
          const box = h('input', { type: 'checkbox', checked: !draft.hidden.includes(key) });
          box.addEventListener('change', () => {
            draft.hidden = box.checked ? draft.hidden.filter((k) => k !== key) : [...draft.hidden, key];
          });
          return h('label', { class: 'check' }, box, label);
        }),
        h('p', { class: 'pf-tip' }, 'Món ở góc khoe luôn hiện. Xu, sức khỏe và tên đăng nhập không bao giờ hiện với người khác.')),
      h('div', { class: 'pf-actions pf-save' }, error, button('Hủy', '', () => {
        draft = null;
        render(p);
      }), save));
    form.addEventListener('input', () => {
      error.textContent = '';
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      save.disabled = true;
      error.textContent = '';
      const { id: _, ...body } = draft;
      try {
        const res = await api.saveProfile(body);
        draft = null;
        audio.success();
        toast(res.message, 'success');
        render(res.profile);
      } catch (err) {
        save.disabled = false;
        error.textContent = err.message;
      }
    });
    refresh();
    show(card.el, form);
  };

  load();
}
