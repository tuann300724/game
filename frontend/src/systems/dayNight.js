// Lớp phủ màu ngày/đêm + mưa, tuyết, gió lạnh trong thế giới.
import { audio } from './audio.js';

const OVERLAY_DEPTH = 9.5e5;
// Trời xấu ban ngày: phủ thêm màu (ban đêm đã đủ tối)
const WEATHER_TINT = { rain: [0x5a6a9a, 0.22], snow: [0xb9c9ea, 0.2], cold_wind: [0x9db4d8, 0.16] };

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
    const emitter = (texture, config) => scene.add.particles(0, 0, texture, {
      emitZone: { type: 'random', source: this.rainZone },
      emitting: false,
      ...config,
    }).setDepth(OVERLAY_DEPTH + 1);
    const rain = emitter('raindrop', {
      speedY: { min: 520, max: 640 },
      speedX: { min: -90, max: -60 },
      lifespan: 650,
      quantity: 5,
      frequency: 25,
      scale: 0.5,
      alpha: { start: 0.85, end: 0.2 },
      rotate: 8,
    });
    const snow = emitter('snowflake', {
      speedY: { min: 45, max: 80 },
      speedX: { min: -25, max: 15 },
      lifespan: 5000,
      frequency: 40,
      scale: { min: 0.5, max: 1 },
      alpha: { start: 0.95, end: 0 },
    });
    const wind = emitter('windstreak', {
      speedX: { min: -420, max: -300 },
      speedY: { min: -8, max: 14 },
      lifespan: 900,
      frequency: 110,
      alpha: { start: 0.8, end: 0 },
    });
    this.particles = { rain, snow, cold_wind: wind };
    this.weather = null;

    scene.events.once('shutdown', () => audio.rain(false));
  }

  update(delta) {
    const phase = this.env.phase();
    let color = hexToInt(phase.tint);
    let alpha = phase.alpha;
    const weather = this.env.weather().id;
    const [tint, strength] = WEATHER_TINT[weather] ?? [color, 0];
    if (alpha < strength) {
      color = tint;
      alpha = strength;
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

    // Mưa, tuyết rơi quanh vùng camera đang nhìn
    const view = this.scene.cameras.main.worldView;
    this.rainZone.setTo(view.x - 60, view.y - 80, view.width + 160, view.height * (weather === 'rain' ? 0.6 : 1));
    if (weather !== this.weather) {
      this.particles[this.weather]?.stop();
      this.particles[weather]?.start();
      this.weather = weather;
      audio.rain(weather === 'rain');
    }
  }
}
