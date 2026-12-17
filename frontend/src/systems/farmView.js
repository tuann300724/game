// Hiển thị ruộng dạng lưới ô: đất, độ ẩm, cây theo giai đoạn. Trạng thái luôn lấy từ server.
import { api } from '../api/client.js';
import { bedSignTexture, deviceTexture, lockedBedTexture } from './gardenArt.js';
import { cropTexture, soilTexture, witheredTexture } from './cropTextures.js';

const REFRESH_MS = 15000;

export class FarmView {
  /**
   * @param {Phaser.Scene} scene
   * @param {object} gameData
   * @param {object} world bản đồ đang hiển thị (ruộng chỉ có trên đảo riêng)
   * @param {{auto?: boolean, breeze?: import('./breeze.js').Breeze}} [opts] auto=false: không tự tải ruộng của mình (Sảnh / xem đảo người khác)
   */
  constructor(scene, gameData, world, opts = {}) {
    this.scene = scene;
    this.world = world;
    this.breeze = opts.breeze;
    this.crops = Object.fromEntries(gameData.crops.crops.map((c) => [c.id, c]));
    this.tileSize = this.world.tile_size;
    this.plots = new Map();
    this.sprites = new Map();
    this.garden = gameData.garden;
    this.beds = 0; // số luống mua thêm đã mở
    this.locked = [];
    this.devices = new Map();
    this.farmTiles = new Set();
    this.world.rows.forEach((row, ty) => {
      for (let tx = 0; tx < row.length; tx++) if (row[tx] === 'F') this.farmTiles.add(`${tx},${ty}`);
    });
    soilTexture(scene, false);
    soilTexture(scene, true);
    witheredTexture(scene);
    if (this.farmTiles.size) this.setBeds(0);
    if (opts.auto !== false) {
      this.timer = scene.time.addEvent({ delay: REFRESH_MS, loop: true, callback: () => this.refresh() });
    }
  }

  /** Vẽ một danh sách ô có sẵn (vd. ảnh chụp đảo người khác). */
  setPlots(plots) {
    for (const p of plots) this.apply(p);
  }

  /** Nhân vật đi sau trái to thì cho trái mờ đi để còn thấy mình. Gọi mỗi khung hình. */
  fadeFor(pos) {
    for (const spr of this.sprites.values()) {
      const { crop, k } = spr;
      if (!crop.visible) continue;
      const hides = k > 1.3 && pos.y < crop.y && pos.y > crop.y - 34 * k && Math.abs(pos.x - crop.x) < 14 * k + 8;
      const want = hides ? 0.45 : 1;
      if (crop.alpha !== want) crop.setAlpha(crop.alpha + Math.sign(want - crop.alpha) * Math.min(0.08, Math.abs(want - crop.alpha)));
    }
  }

  /** Luống chưa mua thì phủ cỏ dại và cắm biển. */
  setBeds(beds) {
    if (beds === this.beds && this.locked.length) return;
    const grew = beds > this.beds && this.ready;
    this.beds = beds;
    for (const o of this.locked) o.destroy();
    this.locked = this.garden.beds.slice(beds).flatMap((bed) => {
      const s = this.tileSize;
      const tiles = bed.to - bed.from + 1;
      const x = (bed.from + tiles / 2) * s;
      const y = (bed.row + 1) * s;
      return [
        this.scene.add.image(x, y, lockedBedTexture(this.scene, tiles)).setOrigin(0.5, 1).setDepth(-58),
        this.scene.add.image(x, y - 4, bedSignTexture(this.scene)).setOrigin(0.5, 1).setDepth(y - 4),
      ];
    });
    if (grew) this.scene.cameras.main.flash(260, 255, 250, 220);
  }

  /** Luống mua thêm chứa ô này mà chưa mở, hoặc null. */
  lockedBed(tx, ty) {
    const i = this.garden.beds.findIndex((b) => ty === b.row && tx >= b.from && tx <= b.to);
    return i >= this.beds ? { ...this.garden.beds[i], next: i === this.beds } : null;
  }

  /** Vòi phun, chong chóng đang chạy. */
  setDevices(list) {
    const seen = new Set();
    for (const d of list) {
      const key = `${d.tile_x},${d.tile_y}`;
      const gear = this.garden.gear.find((g) => g.id === d.gear);
      if (!gear) continue;
      seen.add(key);
      if (this.devices.get(key)?.gear === d.gear) continue;
      this.dropDevice(key);
      const s = this.tileSize;
      const x = (d.tile_x + 0.5) * s + (gear.kind === 'luck' ? 9 : -9);
      const y = (d.tile_y + 1) * s - 2;
      const img = this.scene.add.image(x, y, deviceTexture(this.scene, gear)).setOrigin(0.5, 1).setDepth(y + 1);
      const tween = gear.kind === 'luck'
        ? this.scene.tweens.add({ targets: img, scaleX: { from: 1, to: 0.82 }, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' })
        : null;
      const drops = gear.kind === 'water' ? this.scene.time.addEvent({ delay: gear.radius > 1 ? 110 : 190, loop: true, callback: () => this.sprayDrop(x, y - 24, gear.radius) }) : null;
      this.devices.set(key, { gear: d.gear, img, tween, drops });
    }
    for (const key of [...this.devices.keys()]) if (!seen.has(key)) this.dropDevice(key);
  }

  dropDevice(key) {
    const d = this.devices.get(key);
    if (!d) return;
    d.drops?.remove();
    d.tween?.remove();
    d.img.destroy();
    this.devices.delete(key);
  }

  /** Một giọt nước bắn vòng cung quanh vòi. */
  sprayDrop(x, y, radius) {
    const a = Math.random() * Math.PI * 2;
    const far = (0.4 + Math.random() * 0.9) * radius * this.tileSize;
    const drop = this.scene.add.image(x, y, 'spark').setScale(0.45).setTint(0x8fd8ff).setDepth(y + 60);
    const to = { x: x + Math.cos(a) * far, y: y + 20 + Math.sin(a) * far * 0.6 };
    this.scene.tweens.addCounter({
      from: 0, to: 1, duration: 520,
      onUpdate: (t) => {
        const k = t.getValue();
        drop.setPosition(x + (to.x - x) * k, y + (to.y - y) * k - Math.sin(k * Math.PI) * 16).setAlpha(1 - k * 0.5);
      },
      onComplete: () => drop.destroy(),
    });
  }

  isFarmTile(tx, ty) {
    return this.farmTiles.has(`${tx},${ty}`);
  }

  get(tx, ty) {
    return this.plots.get(`${tx},${ty}`) ?? null;
  }

  async refresh() {
    // Bản đồ không có ô ruộng (Sảnh chính): không tải ruộng của mình về vẽ đè lên tọa độ ở đây
    if (!this.farmTiles.size) return;
    try {
      const res = await api.farm();
      this.setBeds(res.beds);
      this.setDevices(res.devices);
      this.ready = true;
      const seen = new Set();
      for (const p of res.plots) {
        seen.add(`${p.tile_x},${p.tile_y}`);
        this.apply(p);
      }
      for (const key of [...this.plots.keys()]) {
        if (!seen.has(key)) {
          this.plots.delete(key);
          this.render(key);
        }
      }
    } catch {
      // Lỗi mạng: banner đã báo, lần sau thử lại
    }
  }

  /** Cập nhật một ô từ phản hồi server. */
  apply(view) {
    const key = `${view.tile_x},${view.tile_y}`;
    const prev = this.plots.get(key);
    this.plots.set(key, view);
    this.render(key, prev);
  }

  render(key, prev) {
    const [tx, ty] = key.split(',').map(Number);
    const s = this.tileSize;
    const cx = tx * s + s / 2;
    const bottom = ty * s + s;
    let spr = this.sprites.get(key);
    if (!spr) {
      spr = {
        soil: this.scene.add.image(cx, ty * s + s / 2, 'soil_tilled').setScale(0.5).setDepth(-60).setVisible(false),
        crop: this.scene.add.image(cx, bottom + 1, 'soil_tilled').setOrigin(0.5, 1).setScale(0.5).setVisible(false),
        glow: null,
      };
      spr.crop.setDepth(bottom - 2);
      this.sprites.set(key, spr);
    }
    const view = this.plots.get(key);
    if (!view) {
      spr.soil.setVisible(false);
      spr.crop.setVisible(false);
      this.setGlow(spr, false);
      this.setShine(spr, null, null);
      return;
    }
    spr.soil.setTexture(view.wet ? 'soil_wet' : 'soil_tilled').setVisible(true);

    if (view.state === 'withered') {
      this.breeze?.still(spr.crop);
      spr.crop.setTexture('crop_withered').setVisible(true);
    } else if (view.state === 'planted' && this.crops[view.crop_id]) {
      const weather = this.garden.mutations.weather.find((m) => m.id === view.weather_mut);
      // Trái chín để lâu thì to dần; to hẳn thì dùng hình nét gấp đôi và nặng quá nên không đung đưa nữa
      const k = view.scale ?? 1;
      const fine = k >= 1.5;
      const tex = cropTexture(this.scene, this.crops[view.crop_id], view.stage, view.color, weather, fine);
      const scale = (fine ? 0.25 : 0.5) * k;
      this.setShine(spr, view.color, weather);
      spr.k = k;
      if (fine) {
        this.breeze?.still(spr.crop);
        spr.crop.setTexture(tex);
      } else if (this.breeze) this.breeze.sway(spr.crop, tex, { root: 12, unit: 2 });
      else spr.crop.setTexture(tex);
      spr.crop.setVisible(true);
      if (prev?.scale && k > prev.scale && k - prev.scale > 0.02) this.scene.tweens.add({ targets: spr.crop, scaleX: scale, scaleY: scale, duration: 600, ease: 'Back.easeOut' });
      else spr.crop.setScale(scale);
      // Lớn thêm một giai đoạn: nảy nhẹ cho vui mắt
      if (prev && prev.stage !== view.stage) {
        this.scene.tweens.add({ targets: spr.crop, scaleY: { from: scale * 0.6, to: scale }, duration: 350, ease: 'Back.easeOut' });
      }
    } else {
      spr.crop.setVisible(false);
    }
    if (view.state !== 'planted') {
      this.setShine(spr, null, null);
      spr.crop.setScale(0.5);
      spr.k = 1;
    }
    this.setGlow(spr, Boolean(view.ready));
    spr.glow?.setPosition(spr.crop.x + 9 * spr.k, spr.crop.y - 18 * spr.k);
  }

  /** Cây đột biến: vài đốm sáng bay lên theo màu của đột biến. */
  setShine(spr, color, weather) {
    const key = `${color ?? ''}|${weather?.id ?? ''}`;
    if (spr.shineKey === key) return;
    spr.shineKey = key;
    spr.shine?.remove();
    spr.shine = null;
    if (key === '|') return;
    const tints = [...(color === 'rainbow' ? ['#ff7f9a', '#ffe36b', '#8fdc8c', '#7fc4f5', '#b79cf2'] : color ? ['#ffe98a', '#fff6c8'] : []), ...(weather ? [weather.tint] : [])]
      .map((hex) => parseInt(hex.slice(1), 16));
    spr.shine = this.scene.time.addEvent({
      delay: color ? 420 : 900, loop: true,
      callback: () => {
        const x = spr.crop.x + (Math.random() - 0.5) * 24 * spr.k;
        const y = spr.crop.y - (8 + Math.random() * 18) * spr.k;
        const dot = this.scene.add.image(x, y, 'spark').setScale(0.6).setTint(tints[Math.floor(Math.random() * tints.length)]).setDepth(spr.crop.depth + 2);
        this.scene.tweens.add({ targets: dot, y: y - 14, alpha: 0, scale: 0.2, duration: 900, onComplete: () => dot.destroy() });
      },
    });
  }

  /** Cây chín: lấp lánh nhẹ để người chơi dễ thấy. */
  setGlow(spr, on) {
    if (on && !spr.glow) {
      spr.glow = this.scene.add.image(spr.crop.x + 9, spr.crop.y - 18, 'spark').setScale(0.6).setDepth(spr.crop.depth + 1);
      this.scene.tweens.add({ targets: spr.glow, alpha: { from: 1, to: 0.15 }, scale: { from: 0.7, to: 0.3 }, duration: 700, yoyo: true, repeat: -1 });
    } else if (!on && spr.glow) {
      spr.glow.destroy();
      spr.glow = null;
    }
  }
}
