// Hiển thị căn nhà trên đảo riêng (ngoại thất, vườn, hàng rào, hộp thư, biển tên, đèn đêm).
// Đảo của mình: tải từ /houses/me. Xem đảo người khác: dùng ảnh chụp có sẵn (opts.staticHouse).
import { api } from '../api/client.js';
import { FURN_SCALE, furnitureTexture } from './furnitureArt.js';
import { HOUSE_SCALE, houseArtSize, houseGlowTexture, houseTexture, saleSignTexture } from './houseArt.js';
import { mailboxPix, pathPix, yardFencePix } from './yardArt.js';
import { pixTexture } from './pixelKit.js';

const REFRESH_MS = 30000;
const GARDEN_PLANTS = new Set(['vuon_cay_nho', 'vuon_luong_hoa']); // đồ sân vườn đung đưa theo gió
const GLOW_DEPTH = 9.6e5; // trên lớp phủ ngày/đêm

/** Vị trí (px, tính từ mép trái lô) của các ô vườn, chừa lối đi giữa cho cửa. */
function gardenOffsets(n, lotWpx) {
  const table = {
    1: [0.12],
    2: [0.12, 0.88],
    3: [0.12, 0.27, 0.88],
    4: [0.1, 0.26, 0.74, 0.9],
  };
  return (table[n] ?? Array.from({ length: n }, (_, i) => (i + 0.5) / n)).map((f) => f * lotWpx);
}

/** Chuyển dữ liệu /houses/me (house_view) sang dạng ngoại thất mà HousesView vẽ. */
export function exteriorFromHouseView(h) {
  return {
    id: h.id,
    owner_name: h.owner_name,
    is_mine: h.is_owner,
    template_id: h.template_id,
    ...h.exterior,
    lights_on: h.interior.lights_on,
    beauty_score: h.beauty_score,
    likes: h.likes,
    access: h.access,
    garden: h.placed.filter((p) => p.layer === 'garden').map((p) => ({ slot: p.x, furniture_id: p.furniture_id })),
  };
}

export class HousesView {
  /**
   * @param {object} world bản đồ đang hiển thị; chỉ đảo riêng mới có home_lot
   * @param {{staticHouse?: object, breeze?: import('./breeze.js').Breeze}} [opts] staticHouse: ngoại thất có sẵn (chế độ chỉ xem, không gọi API)
   */
  constructor(scene, gameData, grid, env, world, opts = {}) {
    this.scene = scene;
    this.data = gameData;
    this.grid = grid;
    this.env = env;
    this.world = world;
    this.staticHouse = opts.staticHouse ?? null;
    this.breeze = opts.breeze;
    this.s = world.tile_size;
    this.templates = Object.fromEntries(gameData.housing.templates.map((t) => [t.id, t]));
    this.catalog = Object.fromEntries(gameData.furniture.items.map((f) => [f.id, f]));
    this.lots = [];
    this.objects = new Map();
    this.overrides = new Map();
    saleSignTexture(scene);
    if (world.home_lot && !this.staticHouse) {
      this.timer = scene.time.addEvent({ delay: REFRESH_MS, loop: true, callback: () => this.refresh() });
    }
  }

  lotWith(house) {
    const l = this.world.home_lot;
    return { index: 0, x: l.x, y: l.y, w: l.w, h: l.h, house };
  }

  async refresh() {
    if (!this.world.home_lot) return; // Sảnh chính không có nhà người chơi
    if (this.staticHouse) {
      this.lots = [this.lotWith(this.staticHouse)];
      this.lots.forEach((lot) => this.render(lot));
      return;
    }
    try {
      const res = await api.myHouse();
      this.lots = res.house ? [this.lotWith(exteriorFromHouseView(res.house))] : [];
      this.lots.forEach((lot) => this.render(lot));
    } catch {
      // mất mạng: banner đã báo
    }
  }

  myLot() {
    return this.lots.find((l) => l.house?.is_mine) ?? null;
  }

  lotRect(lot) {
    return { x: lot.x * this.s, y: lot.y * this.s, w: lot.w * this.s, h: lot.h * this.s };
  }

  /** Cửa nhà: giữa cạnh dưới thân nhà (2 hàng ô trên cùng của lô). */
  doorOf(lot) {
    return { x: (lot.x + lot.w / 2) * this.s, y: (lot.y + 2) * this.s };
  }

  /** Xem trước ngoại thất khi đang chỉnh (chưa lưu); gọi với null để bỏ. */
  preview(lotIndex, house) {
    if (house) this.overrides.set(lotIndex, house);
    else this.overrides.delete(lotIndex);
    const lot = this.lots.find((l) => l.index === lotIndex);
    if (lot) this.render(lot);
  }

  clear(index) {
    for (const o of this.objects.get(index) ?? []) o.destroy();
    this.objects.set(index, []);
  }

  render(lot) {
    this.clear(lot.index);
    const objs = this.objects.get(lot.index);
    const scene = this.scene;
    const r = this.lotRect(lot);
    const house = this.overrides.get(lot.index) ?? lot.house;

    // Thân nhà (2 hàng ô trên cùng) là vật cản; lô trống thì đi lại tự do
    for (let ty = lot.y; ty < lot.y + 2; ty++) {
      for (let tx = lot.x; tx < lot.x + lot.w; tx++) this.grid.setBlocked(tx, ty, Boolean(house));
    }

    if (!house) {
      objs.push(scene.add.image(r.x + r.w / 2, r.y + r.h / 2 + 6, 'sale_sign').setOrigin(0.5, 1).setDepth(r.y + r.h / 2 + 6));
      return;
    }

    const tpl = this.templates[house.template_id];
    const door = this.doorOf(lot);
    const yard = r.h - 2 * this.s;
    const addPix = (key, x, y, depth, build) => objs.push(scene.add.image(x, y, pixTexture(scene, key, build)).setOrigin(0, 0).setDepth(depth));
    // Lối đá lát trước cửa
    addPix(`hpath_${yard}`, door.x - 10, door.y + 2, -48, () => pathPix(yard));

    // Căn nhà
    const bodyBottom = r.y + 2 * this.s;
    const key = houseTexture(scene, tpl.style, lot.w, house);
    objs.push(scene.add.image(r.x - 4, bodyBottom, key).setOrigin(0, 1).setScale(HOUSE_SCALE).setDepth(bodyBottom));
    const glow = scene.add
      .image(r.x - 4, bodyBottom, houseGlowTexture(scene, tpl.style, lot.w))
      .setOrigin(0, 1)
      .setScale(HOUSE_SCALE)
      .setDepth(GLOW_DEPTH)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0);
    glow.setData('lights_on', house.lights_on);
    objs.push(glow);
    if (this.breeze) {
      const art = houseArtSize(tpl.style, lot.w);
      objs.push(this.breeze.smoke(r.x - 4 + art.w - 40, bodyBottom - art.h + 3, bodyBottom + 2)); // miệng ống khói
    }

    // Biển tên trên cửa
    if (house.sign_text) {
      objs.push(
        scene.add
          .text(door.x, r.y + 4, `✿ ${house.sign_text} ✿`, {
            fontFamily: 'Quicksand, "Segoe UI", sans-serif',
            fontSize: '9px',
            fontStyle: 'bold',
            color: '#6b4a2b',
            backgroundColor: '#fff6e6',
            stroke: '#e3c7a1',
            strokeThickness: 2,
            padding: { x: 6, y: 2 },
          })
          .setOrigin(0.5, 1)
          .setDepth(bodyBottom + 1)
          .setResolution(3),
      );
    }

    // Hàng rào quanh vườn (chừa lối vào giữa)
    const fence = this.data.housing.fence_styles.find((f) => f.id === house.fence_style);
    if (fence && fence.id !== 'none') {
      addPix(`hfence_${fence.id}_${r.w}_${yard}`, r.x, bodyBottom - 8, r.y + r.h, () => yardFencePix(r.w, yard + 8, fence));
    }

    // Hộp thư bên trái cửa
    const mb = this.data.housing.mailbox_styles.find((m) => m.id === house.mailbox_style);
    if (mb) addPix(`hmail_${mb.id}`, door.x - 40, bodyBottom - 2, bodyBottom + 22, () => mailboxPix(mb));

    // Vườn
    const slots = tpl.garden_slots;
    const offs = gardenOffsets(slots, r.w);
    const gardenBottom = r.y + r.h - 4;
    for (const g of house.garden ?? []) {
      const def = this.catalog[g.furniture_id];
      if (!def || g.slot >= slots) continue;
      const key = furnitureTexture(scene, def);
      const img = scene.add.image(r.x + offs[g.slot], gardenBottom, key).setOrigin(0.5, 1).setScale(FURN_SCALE).setDepth(gardenBottom);
      if (GARDEN_PLANTS.has(def.id)) this.breeze?.sway(img, key, { root: 8 });
      objs.push(img);
    }
  }

  /** Bật quầng sáng cửa sổ vào chiều tối/ban đêm nếu nhà đang bật đèn. */
  update() {
    const phase = this.env.ready ? this.env.phase().id : 'day';
    const level = { night: 1, dusk: 0.6, dawn: 0.3 }[phase] ?? 0;
    for (const objs of this.objects.values()) {
      for (const o of objs) {
        if (o.blendMode === Phaser.BlendModes.ADD) o.setAlpha(o.getData('lights_on') ? level : 0);
      }
    }
  }
}
