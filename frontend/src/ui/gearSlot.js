// Ô đồ câu cạnh nút hành động: cần, độ bền, mồi đang dùng. Chạm vào để đổi nhanh.
import { itemIcon, rodIcon, tackleIcon } from '../systems/icons.js';
import { h } from './dom.js';
import { bestTackle, durabilityBar, durabilityOf, waterText } from './gearViews.js';
import { openPanel } from './panel.js';

/** @param {{gameData: object, onOpen: () => void}} opts */
export function createGearSlot({ gameData, onOpen }) {
  const el = h('button', { type: 'button', class: 'gear-slot', hidden: true });
  el.addEventListener('click', onOpen);
  let last = '';
  return {
    el,
    /** @param {{rod: object, durability: number, bait?: object} | null} kit null: ẩn ô */
    set(kit, baitCount = 0) {
      const key = kit ? `${kit.rod.level}|${kit.durability}|${kit.bait?.id}|${baitCount}` : '';
      if (key === last) return;
      last = key;
      el.hidden = !kit;
      if (!kit) return;
      const owned = { level: kit.rod.level, durability: kit.durability };
      const { tone } = durabilityOf(gameData, owned);
      el.classList.toggle('warn', tone === 'low' || tone === 'broken' || !kit.bait);
      el.setAttribute('aria-label', `Đồ câu: ${kit.rod.name}, độ bền ${kit.durability}/${kit.rod.durability}, ${kit.bait ? `${baitCount} ${kit.bait.name}` : 'hết mồi'}. Chạm để đổi`);
      el.replaceChildren(
        h('span', { class: `gear-slot-rod ${tone}` }, h('img', { src: rodIcon(kit.rod.level), alt: '' }), durabilityBar(gameData, owned)),
        kit.bait
          ? h('span', { class: 'gear-slot-bait' }, h('img', { src: itemIcon(`bait_${kit.bait.id}`, gameData), alt: '' }), h('b', {}, `×${baitCount}`))
          : h('span', { class: 'gear-slot-bait none' }, 'Hết mồi'),
      );
    },
  };
}

/**
 * Bảng đổi nhanh cần và mồi, kèm phụ kiện đang dùng.
 * @param {{character: () => object, equip: (gear: object) => Promise<any>, openContest: () => void}} ctx
 */
export function openGearPanel(gameData, ctx) {
  const { rods, baits } = gameData.fish;
  const panel = openPanel({ title: '🎣 Đồ câu', content: h('div') });

  const pick = ({ icon, name, detail, using, disabled, gear }) => {
    const b = h('button', { type: 'button', class: `gear-pick${using ? ' using' : ''}`, disabled: disabled || using, 'aria-pressed': String(Boolean(using)) },
      h('img', { src: icon, alt: '' }), h('span', { class: 'gear-info' }, h('span', { class: 'gear-name' }, name, using && h('span', { class: 'gear-using' }, '✓ Đang dùng')), detail));
    b.addEventListener('click', async () => {
      b.disabled = true;
      await ctx.equip(gear);
      render();
    });
    return b;
  };

  function render() {
    const { gear, skills } = ctx.character();
    const owned = baits.filter((b) => gear.baits[b.id] > 0);
    const tackle = Object.values(bestTackle(gameData, gear.tackle));
    const contest = h('button', { type: 'button', class: 'btn', onclick: () => ctx.openContest() }, '🏆 Giải câu cá tuần');
    panel.setContent(h('div', { class: 'gear-panel' },
      h('div', { class: 'section-title' }, 'Cần câu'),
      h('div', { class: 'gear-list' }, gear.rods.map((o) => pick({
        icon: rodIcon(o.level),
        name: rods[o.level - 1].name,
        detail: [durabilityBar(gameData, o), h('span', { class: 'shop-desc' }, o.durability > 0 ? `${waterText(rods[o.level - 1].water)} · sâu ${rods[o.level - 1].max_depth} m · kéo ${rods[o.level - 1].pull_kg} kg · bền ${o.durability}/${rods[o.level - 1].durability}` : 'Gãy rồi, cần sửa ở tiệm đồ câu')],
        using: o.level === gear.rod_level,
        gear: { rod_level: o.level },
      }))),
      h('div', { class: 'section-title' }, 'Mồi câu'),
      owned.length
        ? h('div', { class: 'gear-list' }, owned.map((b) => {
          const locked = skills.fishing.level < b.required_fishing_level;
          return pick({
            icon: itemIcon(`bait_${b.id}`, gameData),
            name: `${b.name} ×${gear.baits[b.id]}`,
            detail: locked && h('span', { class: 'shop-desc' }, `🔒 Cần Câu cá cấp ${b.required_fishing_level}`),
            using: b.id === gear.bait,
            disabled: locked,
            gear: { bait: b.id },
          });
        }))
        : h('p', { class: 'empty' }, 'Hết mồi rồi! Ghé Tiệm Cá, Chợ Nổi hoặc Cảng mua thêm nhé.'),
      h('div', { class: 'section-title' }, 'Phụ kiện (tự dùng món tốt nhất)'),
      tackle.length
        ? h('div', { class: 'gear-tackle' }, tackle.map((t) => h('span', { title: t.desc }, h('img', { src: tackleIcon(t), alt: '' }), t.name)))
        : h('p', { class: 'shop-desc' }, 'Chưa có. Dây, phao, lưới và thùng đá bán ở Chợ Nổi và Cảng Hải Đăng.'),
      contest));
  }
  render();
}
