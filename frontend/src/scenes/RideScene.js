// Màn chuyển cảnh ngắn khi đi xe buýt / tàu. Server đã chuyển chỗ xong trước khi cảnh này chạy; bấm để bỏ qua.
import { audio } from '../systems/audio.js';
import { busPix, trainPix } from '../systems/cityArt.js';
import { hash, pixTexture } from '../systems/pixelKit.js';
import { zonePropTexture } from '../systems/zoneArt.js';
import { attachTeleport } from '../systems/teleport.js';
import { h, mountForScene } from '../ui/dom.js';

const FONT = 'Quicksand, "Segoe UI", sans-serif';

export class RideScene extends Phaser.Scene {
  constructor() {
    super('Ride');
  }

  /** @param {{line: string, seconds: number, to: string, welcome: string}} data */
  init(data) {
    this.ride = data;
    this.done = false;
  }

  create() {
    const { width: W, height: H } = this.scale;
    const ground = Math.round(H * 0.72);
    const train = this.ride.line.endsWith('train');
    const ferry = this.ride.line === 'marsh_ferry';
    const ms = this.ride.seconds * 1000;
    this.cameras.main.setBackgroundColor('#aee0f4').fadeIn(250, 255, 233, 242);
    // Ba lớp cảnh trôi chậm dần về phía xa
    const layer = (color, count, size, y, speed, seed) => {
      const g = this.add.graphics().fillStyle(color, 1);
      const span = W + speed * this.ride.seconds + 400;
      for (let i = 0; i < count; i++) {
        const w = size * (0.7 + hash(i, seed) * 0.7);
        g.fillEllipse((i / count) * span, y, w * 2, w);
      }
      this.tweens.add({ targets: g, x: -speed * this.ride.seconds, duration: ms });
    };
    layer(0xffffff, 12, 70, H * 0.2, 30, 1);
    layer(0x9ccfd8, 14, 260, ground + 20, 60, 2);
    layer(0x8fd08a, 20, 190, ground + 50, 160, 3);
    this.add.rectangle(0, ground, W, H - ground, ferry ? 0x86bfae : 0x8f8ba0).setOrigin(0);
    const dashes = this.add.graphics().fillStyle(ferry ? 0xcdeadb : train ? 0x5c4b78 : 0xffe9a8, 1);
    const step = train ? 28 : 90;
    for (let x = 0; x < W + 520 * this.ride.seconds; x += step) dashes.fillRect(x, ground + 46, train ? 8 : 46, 8);
    this.tweens.add({ targets: dashes, x: -500 * this.ride.seconds, duration: ms });
    const key = ferry ? zonePropTexture(this, 'sampan') : train ? pixTexture(this, 'ride_train', trainPix) : pixTexture(this, 'ride_bus', busPix);
    const car = this.add.image(-W * 0.1, ground + 50, key).setOrigin(0.5, 1).setScale(Math.max(1, Math.min(3, Math.floor(W / 260))));
    this.tweens.add({ targets: car, x: W * 0.62, duration: ms, ease: 'Sine.easeOut' });
    this.tweens.add({ targets: car, y: '-=3', duration: 160, yoyo: true, repeat: -1, ease: 'Stepped', easeParams: [1] });
    const text = (y, size, content) => this.add
      .text(W / 2, y, content, { fontFamily: FONT, fontSize: size, fontStyle: 'bold', color: '#ffffff', stroke: '#5b4a68', strokeThickness: 5, align: 'center', wordWrap: { width: W - 32 } })
      .setOrigin(0.5).setResolution(2);
    text(H * 0.36, '24px', `Đang tới ${this.ride.to}…`);
    text(H - 28, '13px', 'Bấm để bỏ qua');
    attachTeleport(this, { mount: (el) => mountForScene(this, h('div', { class: 'world-ui' }, h('div', { class: 'shop-bar' }, h('span', {}), el))), blocked: () => 'Đang ngồi xe, tới nơi đã nhé.' });
    audio.pop();
    this.input.once('pointerdown', () => this.arrive());
    this.input.keyboard.on('keydown', (e) => e.code !== 'KeyT' && this.arrive());
    this.time.delayedCall(ms, () => this.arrive());
  }

  arrive() {
    if (this.done) return;
    this.done = true;
    this.scene.start('World', { welcome: this.ride.welcome });
  }
}
