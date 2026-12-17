// Cài đặt (âm lượng, nhạc nền, bong bóng chat, tên người chơi, joystick) + hướng dẫn cho người mới.
import { audio } from '../systems/audio.js';
import { getSettings, updateSettings } from '../systems/settings.js';
import { api } from '../api/client.js';
import { vitals } from '../systems/vitals.js';
import { h, uiRoot } from './dom.js';
import { closePanel, openPanel } from './panel.js';
import { toast } from './toast.js';

function slider(label, value, onInput) {
  const out = h('span', { class: 'slider-val' }, `${Math.round(value * 100)}%`);
  const input = h('input', { type: 'range', min: 0, max: 100, value: Math.round(value * 100), 'aria-label': label });
  input.addEventListener('input', () => {
    out.textContent = `${input.value}%`;
    onInput(Number(input.value) / 100);
  });
  input.addEventListener('change', () => audio.pop());
  return h('label', { class: 'setting-row' }, h('span', {}, label), input, out);
}

function toggle(label, value, onChange) {
  const input = h('input', { type: 'checkbox', checked: value });
  input.addEventListener('change', () => onChange(input.checked));
  return h('label', { class: 'setting-row check' }, input, h('span', {}, label));
}

/** Nhóm nút chọn một (dạng viên thuốc). */
function choice(label, options, value, onChange) {
  const buttons = options.map(([v, text]) => {
    const b = h('button', { type: 'button', class: 'choice-btn', 'aria-pressed': String(v === value) }, text);
    b.addEventListener('click', () => {
      audio.click();
      for (const other of buttons) other.setAttribute('aria-pressed', String(other === b));
      onChange(v);
    });
    return b;
  });
  return h('div', { class: 'setting-row setting-choice', role: 'group', 'aria-label': label },
    h('span', {}, label), h('div', { class: 'choice-group' }, ...buttons));
}

/** Chế độ thư giãn lưu trên server; lỗi thì trả ô chọn về như cũ. */
function relaxedToggle() {
  const row = toggle('Chế độ thư giãn (ít ốm, không ngất, không bị chậm)', Boolean(vitals.current?.relaxed), async (on) => {
    try {
      vitals.set((await api.setRelaxed(on)).vitals);
      toast(on ? 'Đã bật chế độ thư giãn.' : 'Đã tắt chế độ thư giãn.', 'success');
    } catch (err) {
      row.querySelector('input').checked = !on;
      toast(err.message, 'error');
    }
  });
  return row;
}

/** @param {{onLogout: () => void, onTutorial: () => void}} actions */
export function openSettings(actions) {
  const s = getSettings();
  const muteBtn = h('button', { type: 'button', class: 'btn btn-small' }, audio.muted ? '🔇 Đang tắt tiếng' : '🔊 Đang bật tiếng');
  muteBtn.addEventListener('click', () => {
    audio.setMuted(!audio.muted);
    muteBtn.textContent = audio.muted ? '🔇 Đang tắt tiếng' : '🔊 Đang bật tiếng';
    audio.click();
  });
  const tutorial = h('button', { type: 'button', class: 'btn btn-small' }, '📘 Xem lại hướng dẫn');
  tutorial.addEventListener('click', () => {
    closePanel();
    actions.onTutorial();
  });
  const logout = h('button', { type: 'button', class: 'btn btn-small' }, '🚪 Đăng xuất');
  logout.addEventListener('click', () => {
    closePanel();
    actions.onLogout();
  });
  const musicRow = slider('Âm lượng nhạc', s.musicVolume, (v) => updateSettings({ musicVolume: v }));
  musicRow.hidden = !s.music;
  openPanel({
    title: '⚙️ Cài đặt',
    content: h('div', { class: 'settings' },
      h('div', { class: 'section-title' }, 'Âm thanh'),
      slider('Âm lượng tổng', s.volume, (v) => updateSettings({ volume: v })),
      toggle('Nhạc nền', s.music, (v) => {
        musicRow.hidden = !v;
        updateSettings({ music: v });
      }),
      musicRow,
      slider('Tiếng mưa gió', s.rainVolume, (v) => updateSettings({ rainVolume: v })),
      muteBtn,
      h('div', { class: 'section-title' }, 'Hiển thị'),
      toggle('Cây cối, sinh vật chuyển động theo gió', s.nature, (v) => updateSettings({ nature: v })),
      toggle('Hiện bong bóng chat trên đầu', s.showBubbles, (v) => updateSettings({ showBubbles: v })),
      toggle('Hiện tên người chơi khác', s.showNames, (v) => updateSettings({ showNames: v })),
      h('div', { class: 'section-title' }, 'Sức khỏe nhân vật'),
      relaxedToggle(),
      h('div', { class: 'section-title' }, 'Điều khiển'),
      choice('Joystick ảo', [['auto', 'Tự động'], ['on', 'Luôn hiện'], ['off', 'Ẩn']], s.joystick,
        (v) => updateSettings({ joystick: v })),
      h('div', { class: 'menu-row' }, tutorial, logout)),
  });
}

const STEPS = [
  ['👋', 'Chào mừng tới Đảo Kẹo Bông!', 'Đi lại bằng WASD / phím mũi tên. Trên điện thoại, chạm và kéo ở nửa dưới bên trái màn hình (bật/tắt joystick trong ⚙️ Cài đặt).'],
  ['🏝️', 'Đảo của riêng bạn', 'Bạn có một hòn đảo riêng với căn nhà to, vườn rau và ao cá. Lại gần ruộng, mép nước, cửa nhà — nút tròn góc phải sẽ đổi theo. Bấm nút hoặc phím E / Space.'],
  ['🎣', 'Câu cá & trồng cây', 'Đứng sát hồ ở Sảnh chính hoặc bờ biển, giữ nút để lấy lực rồi thả ra để quăng cần; cá cắn thì giữ cá trong vùng xanh. Mỗi lần quăng tốn một mồi và một độ bền, mua mồi và sửa cần ở Tiệm Cá, Chợ Nổi hoặc Cảng. Cá lớn hay vùng mạnh: lúc đó nhả tay cho dây bớt căng kẻo đứt. Cá càng tươi bán càng được giá, và có thể thả vào ao nhà để nuôi. Sổ cá có giải câu cá mỗi tuần. Ở Vườn rau: cuốc đất → gieo hạt → tưới → chờ cây lớn (kể cả khi bạn offline). Quầy cạnh cổng vườn nhập hạt giống và dụng cụ mới 10 phút một lần, bán nông sản và mở thêm luống cũng ở đó. Thời tiết có thể làm cây đột biến, bán được giá cao hơn nhiều. Làm nhiều thì lên cấp: đỡ tốn thể lực và nhanh hơn, xem ở Túi đồ → Cấp độ.'],
  ['🎣', 'Đầm Sương Lam và biển khơi', 'Mua vé ở Trạm Xe Làng để tới Đầm Sương Lam (cá đầm, chợ nổi, Lão Ngư Sương) hoặc Cảng Hải Đăng. Ở cảng, vào Bến Thuê Thuyền: xem dự báo, chọn vùng biển và thuyền, mang mồi với thùng đá rồi nhổ neo. Trên biển thì thả neo (phím F) mới câu được. Có bão phải quay về ngay; đồ đạc không bao giờ bị mất.'],
  ['⛵', 'Sảnh chính', 'Ra bến thuyền để đi tới Sảnh chính: gặp mọi người, chat, bán nông sản/cá và mua hạt giống, nội thất. NPC ở đó giao nhiệm vụ hằng ngày (! là việc mới, ? là đã xong). Đứng gần ai đó để “Ngắm đảo” của họ.'],
  ['🧥', 'Giữ sức khỏe', 'Làm việc tốn thể lực: ngồi nghỉ (R), ăn uống hoặc ngủ trên giường để hồi. Trời mưa, tuyết thì về nhà mặc đồ ấm (Túi đồ → Quần áo, hoặc tủ quần áo trong nhà). Lỡ ốm thì ghé Nhà Thuốc ở Sảnh chính. Muốn chơi nhẹ nhàng hơn, bật Chế độ thư giãn trong Cài đặt.'],
  ['🏠', 'Nhà của bạn', 'Nhà đã có sẵn nội thất cơ bản — sắm thêm ở Xưởng Mộc (Sảnh chính) rồi về trang trí thật xinh. Nhấn Enter để chat khi ở Sảnh. Chúc vui!'],
];

/** Hướng dẫn từng bước cho người mới (tự hiện lần đầu của mỗi nhân vật). */
export function showTutorial(characterId, force = false) {
  const key = `dkb_tutorial_${characterId}`;
  if (!force && localStorage.getItem(key)) return;
  let i = 0;
  const icon = h('div', { class: 'tut-icon' });
  const title = h('h2', {});
  const text = h('p', {});
  const dots = h('div', { class: 'tut-dots' });
  const next = h('button', { type: 'button', class: 'btn btn-primary' });
  const skip = h('button', { type: 'button', class: 'btn btn-small' }, 'Bỏ qua');
  const card = h('div', { class: 'panel tut-card', role: 'dialog', 'aria-label': 'Hướng dẫn' }, icon, title, text, dots, h('div', { class: 'menu-row' }, skip, next));
  const el = h('div', { class: 'modal-backdrop tut' }, card);
  const done = () => {
    localStorage.setItem(key, '1');
    el.remove();
  };
  const render = () => {
    const [ic, t, body] = STEPS[i];
    icon.textContent = ic;
    title.textContent = t;
    text.textContent = body;
    dots.replaceChildren(...STEPS.map((_, k) => h('span', { class: k === i ? 'on' : '' })));
    next.textContent = i === STEPS.length - 1 ? 'Bắt đầu chơi!' : 'Tiếp theo';
  };
  next.addEventListener('click', () => {
    audio.click();
    if (i === STEPS.length - 1) done();
    else {
      i += 1;
      render();
    }
  });
  skip.addEventListener('click', done);
  render();
  uiRoot().append(el);
}
