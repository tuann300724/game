// Pháo hoa: quả bay lên rồi nở. Màn bắn theo giờ server nên ai cũng thấy cùng lúc, cùng kiểu.
// Giảm chuyển động: bông pháo hiện tại chỗ rồi mờ dần, không có hạt bay.
import { audio } from './audio.js';
import { hash, pixTexture, Pix } from './pixelKit.js';
import { serverNow } from './serverTime.js';
import { glowTexture, reducedMotion } from './waterFx.js';

const COLORS = [0xff7fb0, 0xffd35c, 0x7fd4ff, 0xb892ff, 0x8ff0c0, 0xff9a5c];
const SPARKS = 30;
const MAX_SHELLS = 8;
const LIFE = 1.7;
const GRAVITY = 26;

/** Màn bắn đang diễn ra: số giây đã qua kể từ đầu màn, hoặc -1. cfg: data/city_life.json → tower.fireworks */
export function showTime(cfg, hour) {
  if (hour < cfg.from_hour || hour >= cfg.to_hour) return -1;
  const into = (serverNow() / 1000) % (cfg.every_minutes * 60);
  return into < cfg.seconds ? into : -1;
}

export class Fireworks {
  /** @param {{depth: number, size?: number, night?: boolean}} opts size: bán kính nở (px), night: trời tối thì cộng sáng */
  constructor(scene, { depth, size = 62, night = true }) {
    this.scene = scene;
    this.opts = { depth, size };
    this.blend = night ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL;
    this.shells = [];
    this.calm = reducedMotion();
    this.lastShot = -1;
    this.dot = pixTexture(scene, 'fx_spark', () => new Pix(2, 2).area(0, 0, 2, 2, '#ffffff'));
  }

  /** Bắn theo lịch: mỗi gap_seconds một quả, chỗ nổ và màu tính từ số thứ tự. */
  runShow(cfg, hour, area) {
    const t = showTime(cfg, hour);
    if (t < 0) return;
    const shot = Math.floor(serverNow() / 1000 / cfg.gap_seconds);
    if (shot === this.lastShot) return;
    this.lastShot = shot;
    this.launch(area.x + hash(shot, 1) * area.w, area.y + hash(shot, 2) * area.h, area.from, Math.floor(hash(shot, 3) * COLORS.length));
  }

  /** Một quả bắn từ độ cao `from` lên nở ở (x, y). */
  launch(x, y, from, color = Math.floor(Math.random() * COLORS.length)) {
    let shell = this.shells.find((s) => !s.live);
    if (!shell) {
      if (this.shells.length >= MAX_SHELLS) return;
      const image = (key) => this.scene.add.image(0, 0, key).setDepth(this.opts.depth).setBlendMode(this.blend).setVisible(false);
      shell = { glow: image(glowTexture(this.scene)), sparks: Array.from({ length: SPARKS }, () => image(this.dot)) };
      this.shells.push(shell);
    }
    const tint = COLORS[color % COLORS.length];
    const second = COLORS[(color + 2) % COLORS.length];
    const { size } = this.opts;
    Object.assign(shell, { live: true, x, y, from, age: this.calm ? 0 : -0.7, popped: false });
    shell.glow.setTint(tint);
    shell.sparks.forEach((s, i) => {
      const ring = i % 3 ? 1 : 0.55;
      const a = (i / SPARKS) * Math.PI * 2 + hash(i, color, 4) * 0.2;
      s.vx = Math.cos(a) * size * ring;
      s.vy = Math.sin(a) * size * ring;
      s.setTint(ring === 1 ? tint : second).setScale(i % 2 ? 1 : 1.5);
    });
  }

  destroy() {
    for (const s of this.shells) for (const o of [s.glow, ...s.sparks]) o.destroy();
    this.shells = [];
  }

  update(dt) {
    for (const s of this.shells) {
      if (!s.live) continue;
      s.age += dt;
      if (s.age < 0) {
        // Đang bay lên: một đốm sáng
        const k = 1 + s.age / 0.7;
        s.sparks.forEach((p, i) => p.setVisible(i === 0));
        s.sparks[0].setPosition(s.x, s.from + (s.y - s.from) * (1 - (1 - k) ** 2)).setAlpha(1);
        continue;
      }
      if (!s.popped) {
        s.popped = true;
        audio.firework();
        s.glow.setVisible(true).setPosition(s.x, s.y);
        for (const p of s.sparks) p.setVisible(true);
      }
      const t = s.age / LIFE;
      if (t >= 1) {
        s.live = false;
        s.glow.setVisible(false);
        for (const p of s.sparks) p.setVisible(false);
        continue;
      }
      const out = this.calm ? 0.9 : 1 - Math.exp(-s.age * 3.2);
      const fall = this.calm ? 0 : GRAVITY * s.age * s.age;
      for (const p of s.sparks) p.setPosition(s.x + p.vx * out, s.y + p.vy * out + fall).setAlpha(Math.min(1, (1 - t) * 1.6));
      s.glow.setScale((this.opts.size / 22) * (0.6 + out * 0.6)).setAlpha(0.5 * (1 - t) ** 2);
    }
  }
}
