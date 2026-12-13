// Hiển thị ruộng dạng lưới ô: đất, độ ẩm, cây theo giai đoạn. Trạng thái luôn lấy từ server.
import { api } from '../api/client.js';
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
    this.farmTiles = new Set();
    this.world.rows.forEach((row, ty) => {
      for (let tx = 0; tx < row.length; tx++) if (row[tx] === 'F') this.farmTiles.add(`${tx},${ty}`);
    });
    soilTexture(scene, false);
    soilTexture(scene, true);
    witheredTexture(scene);
    if (opts.auto !== false) {
      this.timer = scene.time.addEvent({ delay: REFRESH_MS, loop: true, callback: () => this.refresh() });
    }
  }

  /** Vẽ một danh sách ô có sẵn (vd. ảnh chụp đảo người khác). */
  setPlots(plots) {
    for (const p of plots) this.apply(p);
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
      return;
    }
    spr.soil.setTexture(view.wet ? 'soil_wet' : 'soil_tilled').setVisible(true);

    if (view.state === 'withered') {
      this.breeze?.still(spr.crop);
      spr.crop.setTexture('crop_withered').setVisible(true);
    } else if (view.state === 'planted' && this.crops[view.crop_id]) {
      const tex = cropTexture(this.scene, this.crops[view.crop_id], view.stage);
      if (this.breeze) this.breeze.sway(spr.crop, tex, { root: 12, unit: 2 });
      else spr.crop.setTexture(tex);
      spr.crop.setVisible(true);
      // Lớn thêm một giai đoạn: nảy nhẹ cho vui mắt
      if (prev && prev.stage !== view.stage) {
        this.scene.tweens.add({ targets: spr.crop, scaleY: { from: 0.3, to: 0.5 }, duration: 350, ease: 'Back.easeOut' });
      }
    } else {
      spr.crop.setVisible(false);
    }
    this.setGlow(spr, Boolean(view.ready));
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
