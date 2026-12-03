// Hiển thị căn nhà trên đảo riêng (ngoại thất, vườn, hàng rào, hộp thư, biển tên, đèn đêm).
// Đảo của mình: tải từ /houses/me. Xem đảo người khác: dùng ảnh chụp có sẵn (opts.staticHouse).
import { api } from '../api/client.js';
import { shade } from './chibi.js';
import { FURN_SCALE, furnitureTexture } from './furnitureArt.js';
import { HOUSE_SCALE, houseGlowTexture, houseTexture, saleSignTexture } from './houseArt.js';

const REFRESH_MS = 30000;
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
   * @param {{staticHouse?: object}} [opts] staticHouse: ngoại thất có sẵn (chế độ chỉ xem, không gọi API)
   */
  constructor(scene, gameData, grid, env, world, opts = {}) {
    this.scene = scene;
    this.data = gameData;
    this.grid = grid;
    this.env = env;
    this.world = world;
    this.staticHouse = opts.staticHouse ?? null;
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
      objs.push(scene.add.image(r.x + r.w / 2, r.y + r.h / 2 + 6, 'sale_sign').setScale(0.5).setOrigin(0.5, 1).setDepth(r.y + r.h / 2 + 6));
      return;
    }

    const tpl = this.templates[house.template_id];
    // Nền cỏ che viền lô trống + lối đi lát đá trước cửa
    const ground = scene.add.graphics().setDepth(-48);
    ground.fillStyle(0xbfe8b0, 1);
    ground.fillRect(r.x, r.y, r.w, r.h);
    ground.fillStyle(0xefd6b0, 1);
    const door = this.doorOf(lot);
    for (let y = door.y + 4; y < r.y + r.h; y += 9) ground.fillRoundedRect(door.x - 7, y, 14, 6, 3);
    objs.push(ground);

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

    const toColorInt = (c) => {
      if (c.startsWith('#')) return Phaser.Display.Color.HexStringToColor(c).color;
      const m = c.match(/\d+/g);
      return m ? Phaser.Display.Color.GetColor(+m[0], +m[1], +m[2]) : 0x9b8698;
    };

    // Hàng rào quanh vườn (chừa lối vào giữa)
    const fence = this.data.housing.fence_styles.find((f) => f.id === house.fence_style);
    if (fence && fence.id !== 'none') {
      const g = scene.add.graphics().setDepth(r.y + r.h);
      const col = toColorInt(fence.color);
      const dark = toColorInt(shade(fence.color, -0.25));
      const top = bodyBottom + 4;
      const bottom = r.y + r.h - 2;
      const post = (x, y) => {
        g.fillStyle(col, 1);
        g.lineStyle(1.2, dark, 1);
        g.fillRoundedRect(x - 2, y - 9, 4, 11, 2);
        g.strokeRoundedRect(x - 2, y - 9, 4, 11, 2);
      };
      g.fillStyle(col, 1);
      g.lineStyle(1, dark, 0.7);
      g.fillRect(r.x + 1, bottom - 6, door.x - 12 - r.x, 2.5);
      g.fillRect(door.x + 11, bottom - 6, r.x + r.w - door.x - 12, 2.5);
      g.fillRect(r.x + 1, top, 2.5, bottom - top);
      g.fillRect(r.x + r.w - 3.5, top, 2.5, bottom - top);
      for (let x = r.x + 2; x <= door.x - 10; x += 10) post(x, bottom);
      for (let x = r.x + r.w - 2; x >= door.x + 10; x -= 10) post(x, bottom);
      for (let y = top + 8; y < bottom - 4; y += 12) {
        post(r.x + 2, y);
        post(r.x + r.w - 2, y);
      }
      if (fence.id === 'rao_hoa') {
        g.fillStyle(0xff8fb8, 1);
        for (let x = r.x + 6; x < r.x + r.w - 4; x += 12) if (Math.abs(x - door.x) > 12) g.fillCircle(x, bottom - 7, 2.2);
      }
      objs.push(g);
    }

    // Hộp thư bên trái cửa
    const mb = this.data.housing.mailbox_styles.find((m) => m.id === house.mailbox_style);
    if (mb) {
      const mx = door.x - 22;
      const my = bodyBottom + 20;
      const g = scene.add.graphics().setDepth(my);
      const col = toColorInt(mb.color);
      g.fillStyle(0xa57650, 1);
      g.fillRect(mx - 1.5, my - 10, 3, 10);
      g.fillStyle(col, 1);
      g.lineStyle(1.2, toColorInt(shade(mb.color, -0.28)), 1);
      if (mb.id === 'bird') {
        g.fillTriangle(mx - 7, my - 14, mx + 7, my - 14, mx, my - 21);
        g.fillRect(mx - 6, my - 14, 12, 6);
      } else {
        g.fillRoundedRect(mx - 6, my - 17, 12, 8, 3);
        g.strokeRoundedRect(mx - 6, my - 17, 12, 8, 3);
      }
      g.fillStyle(0xff5c5c, 1);
      g.fillRect(mx + 5, my - 20, 1.5, 5);
      objs.push(g);
    }

    // Vườn
    const slots = tpl.garden_slots;
    const offs = gardenOffsets(slots, r.w);
    const gardenBottom = r.y + r.h - 4;
    for (const g of house.garden ?? []) {
      const def = this.catalog[g.furniture_id];
      if (!def || g.slot >= slots) continue;
      objs.push(
        scene.add.image(r.x + offs[g.slot], gardenBottom, furnitureTexture(scene, def)).setOrigin(0.5, 1).setScale(FURN_SCALE * 0.8).setDepth(gardenBottom),
      );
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
