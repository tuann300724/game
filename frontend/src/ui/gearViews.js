// Các thẻ của tiệm đồ câu: cần câu, mồi, dây & phao, đồ khác, sửa cần. Hàng bày và giá hôm nay do server gửi (shelf);
// chỉ số lấy từ data/rods.json và data/fish.json qua gameData.
import { itemIcon, rodIcon, tackleIcon } from '../systems/icons.js';
import { h } from './dom.js';
import { wearOptions, wearThumb } from './wardrobePanel.js';

const fmt = new Intl.NumberFormat('vi-VN');
const num = (v) => String(Math.round(v * 100) / 100).replace('.', ',');
const MAX_BUY = 99; // server nhận tối đa mỗi lần mua
const WATER = { fresh: 'nước ngọt', salt: 'nước mặn' };
export const waterText = (list) => (list.length > 1 ? 'Ngọt & mặn' : list[0] === 'fresh' ? 'Nước ngọt' : 'Nước mặn');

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

/** Phụ kiện đang dùng: món tốt nhất mỗi loại đã mua. */
export function bestTackle(gameData, ownedIds) {
  const best = {};
  for (const t of gameData.fish.tackle) if (ownedIds.includes(t.id) && (best[t.kind]?.level ?? 0) < t.level) best[t.kind] = t;
  return best;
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
 * @param {{character: () => object, shelf: () => object, buy: Function, buyRod: Function, craftRod: Function, buyTackle: Function,
 *   repairRod: Function, freeBait: Function, equip: Function}} ctx
 * @param {(btn: HTMLElement, fn: () => Promise<any>) => void} run khóa nút trong lúc chờ rồi vẽ lại
 */
export function gearViews(gameData, ctx, run) {
  const { rods, baits, tackle, casting, free_help: help, fish } = gameData.fish;
  const state = () => {
    const ch = ctx.character();
    return { ch, gear: ch.gear, level: ch.skills.fishing.level };
  };
  const on = (category) => ctx.shelf().items.filter((i) => i.category === category);
  const stockNote = (item) => (item.stock === null ? null : h('span', { class: `gear-stock${item.stock ? '' : ' out'}` }, item.stock ? `Còn ${item.stock} hôm nay` : 'Hết hàng hôm nay'));
  const rotateTag = (item) => item.rotating && h('span', { class: 'gear-today' }, 'Chỉ hôm nay');
  /** Nút mua một món: khóa khi chưa đủ cấp, hết hàng, thiếu xu. */
  const buyButton = (item, name, need, buy) => {
    const { ch, level } = state();
    if (level < need) return button(`🔒 Câu cá cấp ${need} · ${fmt.format(item.price)} xu`, null, { disabled: true });
    if (item.stock === 0) return button('Hết hàng', null, { disabled: true });
    if (ch.coins < item.price) return button(`Thiếu ${fmt.format(item.price - ch.coins)} xu`, null, { disabled: true });
    return button(`Mua · ${fmt.format(item.price)} xu`, (b) => run(b, buy), { aria: `Mua ${name}` });
  };

  const rodStats = (r, mine) => {
    const wait = (x) => (x.bite_seconds[0] + x.bite_seconds[1]) / 2;
    return h('div', { class: 'gear-stats' },
      stat('Lực kéo', `${num(r.pull_kg)} kg`, r.pull_kg, mine.pull_kg),
      stat('Sâu', `${num(r.max_depth)} m`, r.max_depth, mine.max_depth),
      stat('Nhạy', `${Math.round(r.sensitivity * 100)}%`, r.sensitivity, mine.sensitivity),
      stat('Kéo', `×${num(r.reel_speed)}`, r.reel_speed, mine.reel_speed),
      stat('Tầm', `${num(r.range_tiles)} ô`, r.range_tiles, mine.range_tiles),
      stat('Độ bền', r.durability, r.durability, mine.durability),
      stat('Chờ', `${num(r.bite_seconds[0])}–${num(r.bite_seconds[1])}s`, wait(r), wait(mine), true),
      stat('Vùng xanh', `${Math.round(r.zone_size * 100)}%`, r.zone_size, mine.zone_size),
      stat('Hiếm', `×${num(r.rarity_bonus.rare)}`, r.rarity_bonus.rare, mine.rarity_bonus.rare),
      stat('Huyền thoại', `×${num(r.rarity_bonus.legendary)}`, r.rarity_bonus.legendary, mine.rarity_bonus.legendary));
  };

  const craftBox = (r) => {
    const { ch, gear, level } = state();
    const have = (code) => ctx.items().find((i) => i.item_code === code)?.quantity ?? 0;
    const needs = Object.entries(r.craft.items);
    const base = gear.rods.some((o) => o.level === r.craft.needs_rod);
    const ready = base && level >= r.required_fishing_level && ch.coins >= r.craft.coins && needs.every(([c, n]) => have(c) >= n);
    return h('div', { class: 'craft-box' },
      h('div', { class: 'craft-needs' },
        h('span', { class: base ? 'ok' : '' }, h('img', { src: rodIcon(r.craft.needs_rod), alt: '' }), rods[r.craft.needs_rod - 1].name),
        needs.map(([c, n]) => h('span', { class: have(c) >= n ? 'ok' : '' }, h('img', { src: itemIcon(c, gameData), alt: '' }), `${gameData.items[c].name} ${have(c)}/${n}`)),
        h('span', { class: level >= r.required_fishing_level ? 'ok' : '' }, `🎣 Câu cá cấp ${r.required_fishing_level}`)),
      button(`Chế tạo · ${fmt.format(r.craft.coins)} xu`, (b) => run(b, () => ctx.craftRod(r.level)), { disabled: !ready, aria: `Chế tạo ${r.name}` }));
  };

  const rod = () => {
    const { gear } = state();
    const mine = rods[gear.rod_level - 1];
    const shop = ctx.shelf();
    const onSale = new Map(on('rod').map((i) => [i.code, i]));
    // Cần đã có, cần đang bán ở đây, và cần chế tạo được ở tiệm này
    const list = rods.filter((r) => gear.rods.some((o) => o.level === r.level) || onSale.has(`rod:${r.level}`) || r.craft?.shop === shop.shop.id);
    return h('div', { class: 'gear-list' }, list.map((r) => {
      const owned = gear.rods.find((o) => o.level === r.level);
      const item = onSale.get(`rod:${r.level}`);
      const using = r.level === mine.level;
      let foot = null;
      if (using) foot = h('span', { class: 'gear-using' }, '✓ Đang dùng');
      else if (owned) foot = button('Dùng cần này', (b) => run(b, () => ctx.equip({ rod_level: r.level })), { aria: `Dùng ${r.name}` });
      else if (item) foot = [buyButton(item, r.name, r.required_fishing_level, () => ctx.buyRod(r.level)), stockNote(item)];
      return h('div', { class: `gear-card${using ? ' using' : ''}${r.craft ? ' legend' : ''}` },
        h('img', { src: rodIcon(r.level), alt: '' }),
        h('div', { class: 'gear-info' },
          h('div', { class: 'gear-name' }, r.name, h('span', { class: 'gear-dur' }, owned ? `${owned.durability}/${r.durability}` : waterText(r.water))),
          h('p', { class: 'shop-desc' }, r.desc),
          rodStats(r, mine),
          r.craft && !owned ? craftBox(r) : null),
        foot && h('div', { class: 'gear-foot' }, foot));
    }));
  };

  const bait = () => {
    const { ch, gear, level } = state();
    const mine = baits.find((b) => b.id === gear.bait) ?? baits[0];
    const gift = gear.free_bait && h('div', { class: 'gear-gift' },
      h('span', {}, `Hết mồi mà chưa đủ xu? Hôm nay chủ tiệm tặng bạn ${help.bait_quantity} mồi.`),
      button('Nhận mồi', (b) => run(b, () => ctx.freeBait())));
    return h('div', { class: 'gear-list' }, gift, on('bait').map((item) => {
      const b = baits.find((x) => `bait_${x.id}` === item.code);
      const have = gear.baits[b.id] ?? 0;
      const using = have > 0 && b.id === mine.id;
      const afford = Math.min(Math.floor(ch.coins / item.price), item.stock ?? Infinity);
      const fill = Math.min(casting.bait_fill_to - have, afford, MAX_BUY);
      const buy = (qty, label) => button(label, (el) => run(el, () => ctx.buy(item.code, qty)),
        { primary: false, disabled: qty < 1 || afford < qty, aria: `Mua ${qty} ${b.name}` });
      const foot = level < b.required_fishing_level ? button(`🔒 Câu cá cấp ${b.required_fishing_level}`, null, { disabled: true }) : [
        using ? h('span', { class: 'gear-using' }, '✓ Đang dùng')
          : have > 0 && button('Dùng', (el) => run(el, () => ctx.equip({ bait: b.id })), { primary: false, aria: `Dùng ${b.name}` }),
        buy(1, `1 · ${fmt.format(item.price)} xu`),
        buy(10, `10 · ${fmt.format(item.price * 10)} xu`),
        fill > 0 && buy(fill, `Mua đầy (+${fill}) · ${fmt.format(item.price * fill)} xu`),
        stockNote(item),
      ];
      const fans = fish.filter((f) => f.baits.includes(b.id)).length;
      return h('div', { class: `gear-card${using ? ' using' : ''}` },
        h('img', { src: itemIcon(item.code, gameData), alt: '' }),
        h('div', { class: 'gear-info' },
          h('div', { class: 'gear-name' }, b.name, rotateTag(item), h('span', { class: 'gear-dur' }, `Đang có ${have}`)),
          h('p', { class: 'shop-desc' }, `${b.desc} ${fans} loài ưa thích.`),
          h('div', { class: 'gear-stats' },
            stat('Cắn nhanh', b.bite_faster ? `+${Math.round(b.bite_faster * 100)}%` : 'thường', b.bite_faster, mine.bite_faster),
            stat('Hiếm', `×${num(b.rarity_bonus.rare)}`, b.rarity_bonus.rare, mine.rarity_bonus.rare),
            stat('Huyền thoại', `×${num(b.rarity_bonus.legendary)}`, b.rarity_bonus.legendary, mine.rarity_bonus.legendary))),
        h('div', { class: 'gear-foot' }, foot));
    }));
  };

  const tackleView = () => {
    const { gear } = state();
    const best = bestTackle(gameData, gear.tackle);
    return h('div', { class: 'gear-list' }, on('tackle').map((item) => {
      const t = tackle.find((x) => `tackle:${x.id}` === item.code);
      const current = best[t.kind];
      const using = current?.id === t.id;
      const worse = current && current.level > t.level;
      const foot = using ? h('span', { class: 'gear-using' }, '✓ Đang dùng') : worse ? h('span', { class: 'shop-desc' }, 'Bạn có món tốt hơn')
        : [buyButton(item, t.name, t.required_fishing_level, () => ctx.buyTackle(t.id)), stockNote(item)];
      return h('div', { class: `gear-card${using ? ' using' : ''}` },
        h('img', { src: tackleIcon(t), alt: '' }),
        h('div', { class: 'gear-info' },
          h('div', { class: 'gear-name' }, t.name, h('span', { class: 'gear-dur' }, gameData.fish.tackle_kinds[t.kind])),
          h('p', { class: 'shop-desc' }, t.desc)),
        h('div', { class: 'gear-foot' }, foot));
    }));
  };

  const other = () => h('div', { class: 'gear-list' }, on('other').map((item) => {
    const med = gameData.medicines.medicines.find((m) => `med_${m.id}` === item.code);
    const [slot, id] = item.code.split(':');
    const wear = id && wearOptions(gameData.character, slot).find((o) => o.id === id);
    const name = med?.name ?? wear?.name ?? item.code;
    const desc = med?.desc ?? `Giữ ấm +${wear?.insulation}°, chống nước ${wear?.waterproof}%. Vào thẳng tủ đồ.`;
    return h('div', { class: 'gear-card' },
      med ? h('img', { src: itemIcon(item.code, gameData), alt: '' }) : wearThumb(gameData.character, ctx.character(), item.code),
      h('div', { class: 'gear-info' }, h('div', { class: 'gear-name' }, name), h('p', { class: 'shop-desc' }, desc)),
      h('div', { class: 'gear-foot' }, buyButton(item, name, 1, () => ctx.buy(item.code, 1)), stockNote(item)));
  }));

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

  return { rod, bait, tackle: tackleView, other, repair };
}

/** Lời nhắc khi cần đang cầm không hợp vùng nước. */
export function waterWarning(rod, water) {
  return rod.water.includes(water) ? null : `${rod.name} không hợp ${WATER[water]}, vùng xanh sẽ hẹp hơn.`;
}
