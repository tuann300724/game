// Ngắm đảo người khác (chỉ xem): vẽ đảo riêng theo ảnh chụp server gửi (ruộng, ngoại thất nhà).
// Chạy chồng lên Sảnh chính (Sảnh tạm dừng, kết nối realtime vẫn giữ). Kéo để nhìn quanh, cuộn/chụm để phóng to.
import { audio } from '../systems/audio.js';
import { CHIBI_H, CHIBI_SCALE, ensureChibiTexture, idleFrame } from '../systems/chibi.js';
import { WalkGrid } from '../systems/collision.js';
import { FarmView } from '../systems/farmView.js';
import { HousesView } from '../systems/housesView.js';
import { buildWorld } from '../systems/worldRenderer.js';
import { h, mountForScene } from '../ui/dom.js';

const fmt = new Intl.NumberFormat('vi-VN');

/** Môi trường giả cho HousesView: ban ngày, không bật quầng đèn. */
const DAY_ENV = { ready: true, phase: () => ({ id: 'day' }) };

export class IslandViewScene extends Phaser.Scene {
  constructor() {
    super('IslandView');
  }

  init(data) {
    this.view = data.view;
    this.onClose = data.onClose;
    this.closing = false; // instance scene được dùng lại giữa các lần mở
  }

  create() {
    const gameData = this.registry.get('gameData');
    const world = gameData.home;
    const { owner, plots, house } = this.view;
    const size = buildWorld(this, world, 'ground_view');

    // Ruộng + nhà theo ảnh chụp (không gọi API, không thao tác được)
    const farm = new FarmView(this, gameData, world, { auto: false });
    farm.setPlots(plots);
    if (house) {
      const houses = new HousesView(this, gameData, new WalkGrid(world), DAY_ENV, world, {
        staticHouse: { ...house, id: 0, owner_name: owner.name, is_mine: false },
      });
      houses.refresh();
    }

    // Chủ đảo đứng trước cửa nhà
    const lot = world.home_lot;
    const s = world.tile_size;
    const doorX = (lot.x + lot.w / 2) * s;
    const doorY = (lot.y + 2) * s + 22;
    const key = ensureChibiTexture(this, owner.hair_color, owner.shirt_color, owner.gender, owner.body_type, owner.hair_style, owner.outfit);
    this.add.sprite(doorX, doorY, key, idleFrame('down')).setOrigin(0.5, 47 / CHIBI_H).setScale(CHIBI_SCALE).setDepth(doorY);
    this.add
      .text(doorX, doorY - 44, owner.name, {
        fontFamily: 'Quicksand, "Segoe UI", sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#c06c8c',
        strokeThickness: 4,
      })
      .setOrigin(0.5, 1)
      .setDepth(1e6)
      .setResolution(2);

    // Camera: vừa khung, kéo để xem quanh, cuộn để phóng to
    const cam = this.cameras.main;
    cam.setBackgroundColor('#9ad7f0');
    this.fitZoom = () => {
      const z = Math.min(this.scale.width / size.width, this.scale.height / size.height) * 1.15;
      this.minZoom = Phaser.Math.Clamp(z, 0.35, 1.5);
      cam.setZoom(Phaser.Math.Clamp(cam.zoom, this.minZoom, 2));
    };
    cam.setZoom(1);
    this.fitZoom();
    cam.setZoom(this.minZoom);
    cam.centerOn(size.width / 2, size.height / 2);
    this.scale.on('resize', this.fitZoom, this);

    // Kéo để nhìn quanh: giữ tâm camera trong phạm vi đảo (không có bounds để lúc thu nhỏ đảo vẫn nằm giữa)
    this.input.on('pointermove', (p) => {
      if (!p.isDown) return;
      const mid = cam.midPoint;
      const x = Phaser.Math.Clamp(mid.x - (p.x - p.prevPosition.x) / cam.zoom, 0, size.width);
      const y = Phaser.Math.Clamp(mid.y - (p.y - p.prevPosition.y) / cam.zoom, 0, size.height);
      cam.centerOn(x, y);
    });
    this.input.on('wheel', (_p, _o, _dx, dy) => {
      cam.setZoom(Phaser.Math.Clamp(cam.zoom * (dy > 0 ? 0.9 : 1.1), this.minZoom, 2));
    });

    // Lớp giao diện: tiêu đề + đóng (Esc)
    const close = h('button', { type: 'button', class: 'btn btn-primary btn-small' }, '⛵ Quay lại Sảnh');
    close.addEventListener('click', () => this.close());
    const crops = plots.filter((p) => p.state === 'planted').length;
    const tpl = house ? gameData.housing.templates.find((t) => t.id === house.template_id) : null;
    mountForScene(this, h('div', { class: 'island-view-ui' },
      h('div', { class: 'island-view-card' },
        h('div', { class: 'island-view-title' }, `🏝️ Đảo của ${owner.name}`),
        h('div', { class: 'island-view-meta' },
          h('span', {}, `Cấp ${owner.level}`),
          tpl ? h('span', {}, `🏠 ${house.sign_text || tpl.name}`) : null,
          house ? h('span', {}, `✨ Độ đẹp ${fmt.format(house.beauty_score)}`) : null,
          h('span', {}, `🌱 ${crops} luống đang trồng`)),
        h('div', { class: 'island-view-hint' }, 'Chỉ xem thôi nhé · kéo để nhìn quanh, cuộn để phóng to'),
        close)));
    this.onKey = (e) => {
      if (e.key === 'Escape') this.close();
    };
    window.addEventListener('keydown', this.onKey);
    this.events.once('shutdown', () => {
      window.removeEventListener('keydown', this.onKey);
      this.scale.off('resize', this.fitZoom, this);
    });
    audio.pop();
  }

  close() {
    if (this.closing) return;
    this.closing = true;
    audio.click();
    const done = this.onClose;
    this.scene.stop();
    done?.();
  }
}
