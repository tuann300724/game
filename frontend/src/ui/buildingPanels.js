// Giao diện tương tác riêng cho toàn bộ 14 quán & công trình còn lại ở Sảnh Chính.
import { h } from './dom.js';
import { audio } from '../systems/audio.js';
import { closePanel, openPanel } from './panel.js';

const fmt = new Intl.NumberFormat('vi-VN');

export const BUILDING_ICONS = {
  'Nhà Trưởng Làng': '🏛️',
  'Lò Rèn': '⚒️',
  'Tiệm Sách': '📚',
  'Tiệm Thú Cưng': '🐾',
  'Tiệm Bánh Ngọt': '🧁',
  'Quán Trà Sữa': '🧋',
  'Bưu Điện': '📮',
  'Thư Viện': '📖',
  'Tiệm Đồ Chơi': '🧸',
  'Quán Mì': '🍜',
  'Tiệm Hoa': '💐',
  'Quán Kem': '🍨',
  'Khách Sạn Mây': '🏨',
  'Nhà Hàng Biển': '🦞',
  'Nhà Thuốc': '💊',
  'Trạm Xe Làng': '🚏',
  'Ga Mây Xanh': '🚉',
  'Lumi Basic': '👕',
  'Nova Street': '🛹',
  'Hana Mode': '👗',
  'Atlas Outdoor': '🏔️',
  'Kéo Vàng Salon': '✂️',
  'Nhà Thuốc Mây Xanh': '💊',
  'Bưu Cục Mây': '📦',
  'Tiệm Trà Mây': '🥤',
  'Tháp Mây': '🗼',
  'Bến Đò Sương Lam': '🛶',
  'Chợ Nổi Sen Hồng': '🪷',
  'Trạm Cảng Hải Đăng': '🚏',
  'Tiệm Cần Câu Hải Đăng': '🎣',
  'Bến Thuê Thuyền': '⛵',
  'Quán Gió Biển': '🍲',
  'Nhà Thuốc Cảng': '💊',
};

const SERVICE_MENUS = {
  'Tiệm Bánh Ngọt': {
    subtitle: 'Bánh mới ra lò thơm lừng, giúp hồi thể lực nhanh chóng!',
    items: [
      { id: 'cupcake', icon: '🧁', name: 'Cupcake Dâu', desc: 'Hồi +25⚡ · +2 EXP', cost: 25 },
      { id: 'croissant', icon: '🥐', name: 'Bánh Sừng Bò Bơ', desc: 'Hồi +45⚡ · +3 EXP', cost: 40 },
      { id: 'cake', icon: '🍰', name: 'Bánh Kem Kẹo Bông', desc: 'Hồi +75⚡ · +5 EXP', cost: 65 },
    ],
  },
  'Quán Trà Sữa': {
    subtitle: 'Trà sữa trân châu nhà làm mát lạnh!',
    items: [
      { id: 'milk_tea', icon: '🧋', name: 'Trà Sữa Đường Đen', desc: 'Hồi +30⚡ · +2 EXP', cost: 30 },
      { id: 'matcha', icon: '🍵', name: 'Matcha Kem Cheese', desc: 'Hồi +48⚡ · +3 EXP', cost: 45 },
    ],
  },
  'Quán Mì': {
    subtitle: 'Mì nóng hổi vừa thổi vừa ăn!',
    items: [
      { id: 'ramen', icon: '🍜', name: 'Mì Trứng Lòng Đào', desc: 'Hồi +55⚡ · +4 EXP', cost: 50 },
      { id: 'seafood_noodle', icon: '🍤', name: 'Mì Hải Sản Đặc Biệt', desc: 'Hồi +90⚡ · +6 EXP', cost: 80 },
    ],
  },
  'Quán Kem': {
    subtitle: 'Kem tươi mát lạnh giải nhiệt ngày nắng!',
    items: [
      { id: 'vanilla_cone', icon: '🍦', name: 'Ốc Quế Vani', desc: 'Hồi +20⚡ · +2 EXP', cost: 20 },
      { id: 'berry_sundae', icon: '🍨', name: 'Kem Dâu Nhiệt Đới', desc: 'Hồi +45⚡ · +4 EXP', cost: 45 },
    ],
  },
  'Nhà Hàng Biển': {
    subtitle: 'Ẩm thực hải sản thượng hạng của Đảo Kẹo Bông!',
    items: [
      { id: 'grilled_fish', icon: '🐟', name: 'Cá Nướng Bơ Tỏi', desc: 'Hồi +95⚡ · +8 EXP', cost: 90 },
      { id: 'seafood_feast', icon: '🦞', name: 'Đại Tiệc Hải Sản', desc: 'Hồi đầy 100%⚡ · +12 EXP', cost: 140 },
    ],
  },
  'Quán Gió Biển': {
    subtitle: 'Món nóng cho người vừa đi biển về.',
    items: [
      { id: 'fish_soup', icon: '🍲', name: 'Súp Cá Nóng', desc: 'Ấm người, bớt ướt · +50⚡ · +4 EXP', cost: 45 },
      { id: 'sea_coffee', icon: '☕', name: 'Cà Phê Muối', desc: 'Hồi +22⚡ · +2 EXP', cost: 20 },
    ],
  },
  'Khách Sạn Mây': {
    subtitle: 'Nghỉ ngơi trên chiếc giường mây êm ái nhất đảo.',
    items: [
      { id: 'cloud_nap', icon: '🛏️', name: 'Thuê phòng nghỉ trưa', desc: 'Hồi đầy 100/100⚡ · đỡ bệnh nhiều · +4 EXP', cost: 40 },
      { id: 'hot_bath', icon: '🛁', name: 'Ngâm bồn nước nóng', desc: 'Ấm người, khô ráo, đỡ bệnh · +20⚡ · +2 EXP', cost: 25 },
    ],
  },
  'Tiệm Hoa': {
    subtitle: 'Hoa tươi đồng nội thơm ngát giúp bạn thư giãn tinh thần.',
    items: [
      { id: 'bouquet', icon: '💐', name: 'Ngắm & mua bó hoa tươi', desc: 'Hồi +25⚡ · +4 EXP', cost: 35 },
    ],
  },
  'Tiệm Thú Cưng': {
    subtitle: 'Các bé thú cưng bông gòn lúc nào cũng sẵn sàng làm bạn vui!',
    items: [
      { id: 'pet_cat', icon: '🐱', name: 'Vuốt ve Mèo Mây', desc: 'Miễn phí · Hồi +10⚡ · +1 EXP', cost: 0 },
      { id: 'treat_pet', icon: '🦴', name: 'Cho thú cưng ăn bánh', desc: 'Hồi +25⚡ · +3 EXP', cost: 20 },
    ],
  },
  'Lò Rèn': {
    subtitle: 'Bảo dưỡng dụng cụ câu cá & trồng cây sáng bóng.',
    items: [
      { id: 'polish_rod', icon: '⚒️', name: 'Đánh bóng cần câu', desc: 'Hồi +15⚡ · +5 EXP', cost: 30 },
    ],
  },
  'Tiệm Sách': {
    subtitle: 'Đọc bí kíp sinh tồn và câu cá hiếm trên đảo.',
    items: [
      { id: 'read_guide', icon: '📖', name: 'Đọc sách bí kíp hôm nay', desc: 'Miễn phí · Hồi +5⚡ · +2 EXP', cost: 0 },
    ],
  },
  'Tiệm Đồ Chơi': {
    subtitle: 'Thử vận may với Hộp Quà Kẹo Bông (trúng 15 – 80 xu + 15⚡)!',
    items: [
      { id: 'lucky_spin', icon: '🎁', name: 'Quay Hộp Quà May Mắn', desc: 'Thưởng ngẫu nhiên 15–80 xu + 15⚡', cost: 30 },
    ],
  },
};

/**
 * Mở giao diện tương tác tương ứng với từng công trình trên Sảnh Chính.
 */
export function openBuildingPanel(building, ctx) {
  const name = building.name;
  const icon = BUILDING_ICONS[name] || '🏠';
  const panel = openPanel({ title: `${icon} ${name}`, content: h('div') });

  const render = () => {
    const ch = ctx.character();
    const coinsBar = h(
      'div',
      { class: 'shop-coins' },
      h('span', { class: 'coin-icon', 'aria-hidden': 'true' }),
      `${fmt.format(ch.coins)} xu · ⚡ ${ch.energy ?? 100}/${ch.max_energy ?? 100}`,
    );

    if (name === 'Nhà Trưởng Làng') {
      panel.setContent(
        h(
          'div',
          { class: 'bld-body' },
          coinsBar,
          h('p', { class: 'shop-desc' }, 'Chào mừng tới Nhà Trưởng Làng! Nơi quản lý thông tin, nhiệm vụ và bảng vàng cư dân Đảo Kẹo Bông.'),
          h(
            'div',
            { class: 'bld-actions' },
            shortcutBtn('📜 Xem Nhiệm vụ & Thành tựu', () => { closePanel(); ctx.openQuests(); }),
            shortcutBtn('🏆 Bảng xếp hạng đảo', () => { closePanel(); ctx.openLeaderboard(); }),
            shortcutBtn('❓ Xem hướng dẫn tân thủ', () => { closePanel(); ctx.openTutorial(); }),
          ),
        ),
      );
      return;
    }

    if (name === 'Thư Viện') {
      const crops = ctx.gameData.crops.crops;
      panel.setContent(
        h(
          'div',
          { class: 'bld-body' },
          h('p', { class: 'shop-desc' }, 'Bách khoa toàn thư Đảo Kẹo Bông — tra cứu cây trồng & sổ cá.'),
          h(
            'div',
            { class: 'bld-actions' },
            shortcutBtn('📖 Mở Sổ sưu tầm cá', () => { closePanel(); ctx.openBook(); }),
            shortcutBtn('📜 Xem Thành tựu', () => { closePanel(); ctx.openQuests(); }),
          ),
          h('div', { class: 'section-title' }, 'Từ điển cây trồng'),
          h(
            'div',
            { class: 'shop-list' },
            crops.map((c) =>
              h(
                'div',
                { class: 'shop-row' },
                h('div', { class: 'shop-info' },
                  h('div', { class: 'shop-name' }, `🌱 ${c.name} (Cấp ${c.min_farming_level})`),
                  h('div', { class: 'shop-desc' }, `Lớn trong ${c.grow_minutes} phút · Giá bán ${c.sell_price} xu · +${c.exp} EXP`)),
              ),
            ),
          ),
        ),
      );
      return;
    }

    if (name === 'Bưu Điện') {
      panel.setContent(
        h(
          'div',
          { class: 'bld-body' },
          h('p', { class: 'shop-desc' }, 'Bưu Điện Đảo Kẹo Bông — kết nối bạn bè, xem ai đang online hoặc ghé thăm đảo nhà cư dân khác!'),
          h(
            'div',
            { class: 'bld-actions' },
            shortcutBtn('👥 Danh sách Bạn bè', () => { closePanel(); ctx.openFriends(); }),
            shortcutBtn('🟢 Người chơi đang Online', () => { closePanel(); ctx.openOnline(); }),
          ),
        ),
      );
      return;
    }

    const menu = SERVICE_MENUS[name];
    if (!menu) return;

    const list = h(
      'div',
      { class: 'shop-list' },
      menu.items.map((item) => {
        const btn = h(
          'button',
          { type: 'button', class: 'btn btn-primary btn-small', disabled: item.cost > ch.coins },
          item.cost > 0 ? `${fmt.format(item.cost)} xu` : 'Miễn phí',
        );
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          audio.click();
          try {
            await ctx.useService(name, item.id);
            render();
          } catch {
            btn.disabled = false;
          }
        });
        return h(
          'div',
          { class: 'shop-row' },
          h('span', { class: 'bld-item-icon' }, item.icon),
          h('div', { class: 'shop-info' }, h('div', { class: 'shop-name' }, item.name), h('div', { class: 'shop-desc' }, item.desc)),
          btn,
        );
      }),
    );

    const extra =
      name === 'Tiệm Sách'
        ? h(
            'div',
            { class: 'bld-tips' },
            h('div', { class: 'section-title' }, 'Bí kíp hay'),
            h('p', { class: 'shop-desc' }, '• Trời mưa: cây trồng tự được tưới ẩm và cá hiếm như Cá Chép Kẹo, Cá Cầu Vồng dễ cắn câu hơn.'),
            h('p', { class: 'shop-desc' }, '• Hết thể lực: ăn nông sản trong Túi đồ hoặc ghé Quán ăn / Khách Sạn Mây / về nhà ngủ để hồi đầy 100⚡.'),
          )
        : null;

    panel.setContent(h('div', { class: 'bld-body' }, coinsBar, h('p', { class: 'shop-desc' }, menu.subtitle), list, extra));
  };

  render();
}

function shortcutBtn(label, onClick) {
  const b = h('button', { type: 'button', class: 'btn btn-small btn-primary' }, label);
  b.addEventListener('click', () => {
    audio.click();
    onClick();
  });
  return b;
}
