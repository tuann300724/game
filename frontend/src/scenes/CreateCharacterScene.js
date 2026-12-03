// Màn hình tạo nhân vật với xem trước chibi đang đi, xoay được 4 hướng.
import { api } from '../api/client.js';
import { audio } from '../systems/audio.js';
import { Backdrop } from '../systems/backdrop.js';
import { CHIBI_H, CHIBI_SCALE, ensureChibiTexture } from '../systems/chibi.js';
import { createCreatorPanel } from '../ui/creatorPanel.js';
import { mountForScene } from '../ui/dom.js';

const ROTATION = ['down', 'left', 'up', 'right'];

export class CreateCharacterScene extends Phaser.Scene {
  constructor() {
    super('CreateCharacter');
  }

  create() {
    this.backdrop = new Backdrop(this);
    this.dirIndex = 0;
    this.lastManualRotate = 0;
    this.textureKey = null;

    this.platform = this.add.graphics();
    this.preview = this.add.sprite(0, 0, '__DEFAULT').setOrigin(0.5, 47 / CHIBI_H);

    const palette = this.registry.get('gameData').character;
    const ui = createCreatorPanel({
      palette,
      onChange: (state) => this.applyAppearance(state.hair, state.shirt, state.gender, state.bodyType),
      onRotate: (delta) => {
        this.lastManualRotate = this.time.now;
        this.rotate(delta);
      },
      onSubmit: async (state) => {
        const res = await api.createCharacter(state.name, state.hair, state.shirt, state.gender, state.bodyType);
        audio.success();
        this.registry.set('character', res.character);
        this.scene.start('World', { welcome: `Chào mừng ${res.character.name} đến Đảo Kẹo Bông!` });
      },
    });
    mountForScene(this, ui);
    this.spacer = ui.querySelector('.preview-spacer');

    // Tự xoay xem trước nếu người chơi không bấm xoay
    this.time.addEvent({
      delay: 2200,
      loop: true,
      callback: () => {
        if (this.time.now - this.lastManualRotate > 5000) this.rotate(1);
      },
    });

    this.layout();
    this.scale.on('resize', this.layout, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.layout, this));
  }

  applyAppearance(hair, shirt, gender, bodyType) {
    this.textureKey = ensureChibiTexture(this, hair, shirt, gender, bodyType);
    this.playCurrent();
  }

  rotate(delta) {
    this.dirIndex = (this.dirIndex + delta + ROTATION.length) % ROTATION.length;
    this.playCurrent();
  }

  playCurrent() {
    if (!this.textureKey) return;
    this.preview.play(`${this.textureKey}_walk_${ROTATION[this.dirIndex]}`);
  }

  /** Đặt nhân vật xem trước vào giữa vùng trống bên cạnh khung chọn (do CSS sắp xếp). */
  layout() {
    if (!this.spacer) return;
    const rect = this.spacer.getBoundingClientRect();
    const canvasRect = this.game.canvas.getBoundingClientRect();
    const cx = rect.left - canvasRect.left + rect.width / 2;
    const scale = Phaser.Math.Clamp((rect.height * 0.55) / CHIBI_H, 1.6, 4);
    const feetY = rect.top - canvasRect.top + rect.height * 0.5 + (CHIBI_H * scale) / 2.4;
    this.preview.setScale(scale * CHIBI_SCALE).setPosition(cx, feetY);
    this.platform.clear();
    this.platform.fillStyle(0xffffff, 0.55);
    this.platform.fillEllipse(cx, feetY + 4, 44 * scale, 12 * scale);
    this.platform.lineStyle(3, 0xffb3c7, 0.8);
    this.platform.strokeEllipse(cx, feetY + 4, 44 * scale, 12 * scale);
  }
}
