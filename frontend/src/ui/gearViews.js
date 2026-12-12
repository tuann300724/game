// Ba thẻ của Tiệm Cá: cần câu, mồi câu, sửa cần. Giá và số liệu lấy từ data/fish.json qua gameData.
import { itemIcon, rodIcon } from '../systems/icons.js';
import { h } from './dom.js';

const fmt = new Intl.NumberFormat('vi-VN');
const num = (v) => String(v).replace('.', ',');
const MAX_BUY = 99; // server nhận tối đa mỗi lần mua

/** Phần trăm độ bền còn lại và mức màu: 'good' | 'mid' | 'low' | 'broken'. */
export function durabilityOf(gameData, owned) {
  const max = gameData.fish.rods[owned.level - 1].durability;
  const part = owned.durability / max;
  const tone = owned.durability <= 0 ? 'broken' : part < gameData.fish.casting.low_durability ? 'low' : part < 0.5 ? 'mid' : 'good';
  return { max, part, tone };
}

export function durabilityBar(gameData, owned) {
  const { max, part, tone } = durabilityOf(gameData, owned);
  return h('span', { class: `dur-bar ${tone}`, role: 'img', 'aria-label': `Độ bền ${owned.durability}/${max}` },
    h('span', { style: { width: `${part * 100}%` } }));
}

/** Một chỉ số, kèm mũi tên so với món đang dùng (mine). lower: càng thấp càng tốt. */
function stat(label, text, value, mine, lower = false) {
  const diff = (value - mine) * (lower ? -1 : 1);
  const better = Math.abs(diff) < 1e-9 ? '' : diff > 0 ? 'up' : 'down';
  const words = { up: 'tốt hơn món đang dùng', down: 'kém hơn món đang dùng', '': '' }[better];
  return h('span', { class: `gear-stat ${better}` },
    h('span', {}, label), h('b', {}, text), better && h('i', { title: words, 'aria-label': words }, better === 'up' ? '▲' : '▼'));
}

function button(label, onClick, { primary = true, disabled = false, aria } = {}) {
  const b = h('button', { type: 'button', class: `btn btn-small${primary ? ' btn-primary' : ''}`, disabled, 'aria-label': aria }, label);
  if (onClick) b.addEventListener('click', () => onClick(b));
  return b;
}

/**
 * @param {object} gameData
 * @param {{character: () => object, buy: Function, buyRod: Function, repairRod: Function, freeBait: Function, equip: Function}} ctx
 * @param {(btn: HTMLElement, fn: () => Promise<any>) => void} run khóa nút trong lúc chờ rồi vẽ lại
 */
export function gearViews(gameData, ctx, run) {
  const { rods, baits, casting, free_help: help } = gameData.fish;
  const state = () => {
    const ch = ctx.character();
    return { ch, gear: ch.gear, level: ch.skills.fishing.level };
  };

  const rod = () => {
    const { ch, gear, level } = state();
    const mine = rods[gear.rod_level - 1];
    const wait = (r) => (r.bite_seconds[0] + r.bite_seconds[1]) / 2;
    return h('div', { class: 'gear-list' }, rods.map((r) => {
      const owned = gear.rods.find((o) => o.level === r.level);
      const using = r.level === mine.level;
      let foot;
      if (using) foot = h('span', { class: 'gear-using' }, '✓ Đang dùng');
      else if (owned) foot = button('Dùng cần này', (b) => run(b, () => ctx.equip({ rod_level: r.level })), { aria: `Dùng ${r.name}` });
      else if (level < r.required_fishing_level) foot = button(`🔒 Câu cá cấp ${r.required_fishing_level} · ${fmt.format(r.price)} xu`, null, { disabled: true });
      else if (ch.coins < r.price) foot = button(`Thiếu ${fmt.format(r.price - ch.coins)} xu`, null, { disabled: true });
      else foot = button(`Mua · ${fmt.format(r.price)} xu`, (b) => run(b, () => ctx.buyRod(r.level)), { aria: `Mua ${r.name}` });
      return h('div', { class: `gear-card${using ? ' using' : ''}` },
        h('img', { src: rodIcon(r.level), alt: '' }),
        h('div', { class: 'gear-info' },
          h('div', { class: 'gear-name' }, r.name, owned && h('span', { class: 'gear-dur' }, `${owned.durability}/${r.durability}`)),
          h('div', { class: 'gear-stats' },
            stat('Tầm', `${num(r.range_tiles)} ô`, r.range_tiles, mine.range_tiles),
            stat('Độ bền', r.durability, r.durability, mine.durability),
            stat('Chờ', `${num(r.bite_seconds[0])}–${num(r.bite_seconds[1])}s`, wait(r), wait(mine), true),
            stat('Vùng xanh', `${Math.round(r.zone_size * 100)}%`, r.zone_size, mine.zone_size),
            stat('Hiếm', `×${num(r.rarity_bonus.rare)}`, r.rarity_bonus.rare, mine.rarity_bonus.rare),
            stat('Huyền thoại', `×${num(r.rarity_bonus.legendary)}`, r.rarity_bonus.legendary, mine.rarity_bonus.legendary))),
        h('div', { class: 'gear-foot' }, foot));
    }));
  };

  const bait = () => {
    const { ch, gear, level } = state();
    const mine = baits.find((b) => b.id === gear.bait) ?? baits[0];
    const gift = gear.free_bait && h('div', { class: 'gear-gift' },
      h('span', {}, `Hết mồi mà chưa đủ xu? Hôm nay chủ tiệm tặng bạn ${help.bait_quantity} mồi.`),
      button('Nhận mồi', (b) => run(b, () => ctx.freeBait())));
    return h('div', { class: 'gear-list' }, gift, baits.map((b) => {
      const have = gear.baits[b.id] ?? 0;
      const using = have > 0 && b.id === mine.id;
      const locked = level < b.required_fishing_level;
      const afford = Math.floor(ch.coins / b.price);
      const fill = Math.min(casting.bait_fill_to - have, afford, MAX_BUY);
      const buy = (qty, label) => button(label, (el) => run(el, () => ctx.buy(`bait_${b.id}`, qty)),
        { primary: false, disabled: qty < 1 || afford < qty, aria: `Mua ${qty} ${b.name}` });
      const foot = locked ? button(`🔒 Câu cá cấp ${b.required_fishing_level}`, null, { disabled: true }) : [
        using ? h('span', { class: 'gear-using' }, '✓ Đang dùng')
          : have > 0 && button('Dùng', (el) => run(el, () => ctx.equip({ bait: b.id })), { primary: false, aria: `Dùng ${b.name}` }),
        buy(1, `1 · ${fmt.format(b.price)} xu`),
        buy(10, `10 · ${fmt.format(b.price * 10)} xu`),
        fill > 0 && buy(fill, `Mua đầy (+${fill}) · ${fmt.format(b.price * fill)} xu`),
      ];
      return h('div', { class: `gear-card${using ? ' using' : ''}` },
        h('img', { src: itemIcon(`bait_${b.id}`, gameData), alt: '' }),
        h('div', { class: 'gear-info' },
          h('div', { class: 'gear-name' }, b.name, h('span', { class: 'gear-dur' }, `Đang có ${have}`)),
          h('div', { class: 'gear-stats' },
            stat('Cắn nhanh', b.bite_faster ? `+${Math.round(b.bite_faster * 100)}%` : 'thường', b.bite_faster, mine.bite_faster),
            stat('Hiếm', `×${num(b.rarity_bonus.rare)}`, b.rarity_bonus.rare, mine.rarity_bonus.rare),
            stat('Huyền thoại', `×${num(b.rarity_bonus.legendary)}`, b.rarity_bonus.legendary, mine.rarity_bonus.legendary))),
        h('div', { class: 'gear-foot' }, foot));
    }));
  };

  const repair = () => {
    const { ch, gear } = state();
    return h('div', { class: 'gear-list' }, gear.rods.map((o) => {
      const r = rods[o.level - 1];
      const { tone } = durabilityOf(gameData, o);
      const fix = (b) => run(b, () => ctx.repairRod(o.level));
      let foot;
      if (o.durability >= r.durability) foot = h('span', { class: 'gear-using' }, '✓ Còn nguyên');
      else if (o.free_repair) foot = button('Sửa miễn phí', fix, { aria: `Sửa ${r.name} miễn phí` });
      else if (ch.coins < o.repair_price) foot = button(`Thiếu ${fmt.format(o.repair_price - ch.coins)} xu`, null, { disabled: true });
      else foot = button(`Sửa · ${fmt.format(o.repair_price)} xu`, fix, { aria: `Sửa ${r.name}` });
      const using = o.level === gear.rod_level;
      return h('div', { class: `gear-card${using ? ' using' : ''}` },
        h('img', { src: rodIcon(o.level), alt: '' }),
        h('div', { class: 'gear-info' },
          h('div', { class: 'gear-name' }, r.name, using && h('span', { class: 'gear-dur' }, 'Đang dùng')),
          durabilityBar(gameData, o),
          h('div', { class: `shop-desc${tone === 'broken' ? ' warn' : ''}` },
            tone === 'broken' ? 'Gãy rồi, sửa xong mới câu được' : `Độ bền ${o.durability}/${r.durability}`)),
        h('div', { class: 'gear-foot' }, foot));
    }));
  };

  return { rod, bait, repair };
}

