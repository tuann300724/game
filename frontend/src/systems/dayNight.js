// Lớp phủ màu ngày/đêm + mưa rơi trong thế giới.
import { audio } from './audio.js';

const OVERLAY_DEPTH = 9.5e5;
const RAIN_TINT = 0x5a6a9a;

function hexToInt(hex) {
  return parseInt(hex.slice(1), 16);
}

export class DayNight {
  /**
   * @param {Phaser.Scene} scene
   * @param {{width: number, height: number}} worldSize
   * @param {import('./environment.js').EnvironmentClock} env
   */
  constructor(scene, worldSize, env) {
    this.scene = scene;
    this.env = env;
    this.overlay = scene.add
      .rectangle(0, 0, worldSize.width, worldSize.height, 0x000000, 1)
      .setOrigin(0, 0)
      .setDepth(OVERLAY_DEPTH)
      .setAlpha(0);
    this.current = { color: Phaser.Display.Color.ValueToColor(0xffffff), alpha: 0 };

    this.rainZone = new Phaser.Geom.Rectangle(0, 0, 10, 10);
    this.rain = scene.add.particles(0, 0, 'raindrop', {
      emitZone: { type: 'random', source: this.rainZone },
      speedY: { min: 520, max: 640 },
      speedX: { min: -90, max: -60 },
      lifespan: 650,
      quantity: 5,
      frequency: 25,
      scale: 0.5,
      alpha: { start: 0.85, end: 0.2 },
      rotate: 8,
      emitting: false,
    });
    this.rain.setDepth(OVERLAY_DEPTH + 1);
    this.raining = false;

    scene.events.once('shutdown', () => audio.rain(false));
  }

  update(delta) {
    const phase = this.env.phase();
    let color = hexToInt(phase.tint);
    let alpha = phase.alpha;
    const raining = this.env.raining;
    if (raining && alpha < 0.22) {
      color = RAIN_TINT;
      alpha = 0.22;
    }
    // Chuyển màu mượt
    const k = Math.min(1, delta / 1200);
    const target = Phaser.Display.Color.ValueToColor(color);
    const c = this.current.color;
    c.setTo(
      Math.round(c.red + (target.red - c.red) * k),
      Math.round(c.green + (target.green - c.green) * k),
      Math.round(c.blue + (target.blue - c.blue) * k),
    );
    this.current.alpha += (alpha - this.current.alpha) * k;
    this.overlay.setFillStyle(c.color, 1);
    this.overlay.setAlpha(this.current.alpha);

    // Mưa rơi quanh vùng camera đang nhìn
    const view = this.scene.cameras.main.worldView;
    this.rainZone.setTo(view.x - 60, view.y - 80, view.width + 160, view.height * 0.6);
    if (raining !== this.raining) {
      this.raining = raining;
      if (raining) this.rain.start();
      else this.rain.stop();
      audio.rain(raining);
    }
  }
}
