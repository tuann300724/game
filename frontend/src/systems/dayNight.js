// Lớp phủ màu ngày/đêm trong thế giới + điều khiển hiệu ứng thời tiết và sinh vật làm cảnh theo giờ.
import { OVERLAY_DEPTH, WeatherFx, weatherTint } from './weatherFx.js';
import { Wildlife } from './wildlife.js';

function hexToInt(hex) {
  return parseInt(hex.slice(1), 16);
}

export class DayNight {
  /**
   * @param {Phaser.Scene} scene
   * @param {{width: number, height: number, breeze: import('./breeze.js').Breeze}} worldSize
   * @param {import('./environment.js').EnvironmentClock} env
   */
  constructor(scene, worldSize, env) {
    this.env = env;
    this.overlay = scene.add
      .rectangle(0, 0, worldSize.width, worldSize.height, 0x000000, 1)
      .setOrigin(0, 0)
      .setDepth(OVERLAY_DEPTH)
      .setAlpha(0);
    this.current = { color: Phaser.Display.Color.ValueToColor(0xffffff), alpha: 0 };
    this.fx = new WeatherFx(scene, worldSize, worldSize.breeze);
    this.wildlife = new Wildlife(scene, worldSize.breeze);
  }

  update(delta) {
    const phase = this.env.phase();
    const { variant } = this.env.weather();
    let color = hexToInt(phase.tint);
    let alpha = phase.alpha;
    // Trời xấu ban ngày: phủ thêm màu (ban đêm đã đủ tối)
    const tint = weatherTint(variant);
    if (tint && alpha < tint[1]) [color, alpha] = tint;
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

    const day = phase.id !== 'night';
    this.fx.setVariant(variant);
    this.fx.zoneFog = this.env.fog;
    this.fx.update(delta, day);
    this.wildlife.update(delta, day, variant);
  }
}
