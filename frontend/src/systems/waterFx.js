// Hiệu ứng nước: giọt bắn, vương miện nước, cột nước, vòng sóng, cá bay vòng cung.
// Mỗi cảnh một bộ (waterFx(scene)); giọt nước lấy từ kho dùng lại, không tạo mới liên tục.
// Có đồng hồ riêng (timeScale) để khựng hình và quay chậm mà không đụng tới phần còn lại của game.
import { Pix, pixTexture } from './pixelKit.js';

const FX_DEPTH = 9e5;
const RING_DEPTH = -91; // trên mặt nước, dưới bờ và nhân vật
const MAX_DROPS = 140;
const MAX_RINGS = 40;
const GRAVITY = 430;
const WATER_TINTS = [0xffffff, 0xd6f3ff, 0xa9e2f5, 0x86d0ec];
const PARTY_TINTS = [0xff8fb0, 0xffd35c, 0x8fd19e, 0x7ec8e3, 0xe59cff, 0xffffff];

const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
/** Người chơi chọn giảm chuyển động: bỏ rung, khựng hình, quay chậm. */
export const reducedMotion = () => motionQuery.matches;

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** Quầng sáng tròn mềm (cộng sáng). */
export function glowTexture(scene) {
  if (scene.textures.exists('fx_glow')) return 'fx_glow';
  const tex = scene.textures.createCanvas('fx_glow', 64, 64);
  const ctx = tex.getContext();
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  tex.refresh();
  return 'fx_glow';
}

const instances = new WeakMap();
/** Bộ hiệu ứng nước của cảnh (tạo ở lần gọi đầu, tự dọn khi cảnh tắt). */
export function waterFx(scene) {
  if (!instances.has(scene)) instances.set(scene, new WaterFx(scene));
  return instances.get(scene);
}

class WaterFx {
  constructor(scene) {
    this.scene = scene;
    this.timeScale = 1;
    this.drops = [];
    this.rings = [];
    this.anims = [];
    this.crowns = [];
    this.dropKey = pixTexture(scene, 'fx_drop', () => new Pix(3, 4).area(1, 0, 1, 1, '#ffffff').area(0, 1, 3, 2, '#ffffff').area(1, 3, 1, 1, '#ffffff'));
    this.confettiKey = pixTexture(scene, 'fx_confetti', () => new Pix(3, 2).area(0, 0, 3, 2, '#ffffff'));
    this.ringG = scene.add.graphics().setDepth(RING_DEPTH);
    this.crownG = scene.add.graphics().setDepth(FX_DEPTH - 1);
    const tick = (_t, delta) => this.update(Math.min(delta, 50) / 1000);
    scene.events.on('update', tick);
    scene.events.once('shutdown', () => {
      scene.events.off('update', tick);
      instances.delete(scene);
    });
  }

  /** Chạy fn(t 0..1) trong `seconds` theo đồng hồ hiệu ứng. */
  anim(seconds, fn) {
    return new Promise((resolve) => this.anims.push({ t: 0, seconds, fn, resolve }));
  }

  wait(seconds) {
    return this.anim(seconds, () => {});
  }

  /** Khựng hình (giây thật). */
  async freeze(seconds) {
    if (reducedMotion()) return;
    this.timeScale = 0;
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    this.timeScale = 1;
  }

  /** Quay chậm trong `seconds` giây thật. */
  slowMotion(seconds, scale = 0.35) {
    if (reducedMotion()) return;
    this.timeScale = scale;
    setTimeout(() => {
      this.timeScale = 1;
    }, seconds * 1000);
  }

  /* ---------- Giọt nước ---------- */
  drop(x, y, vx, vy, floor, { tint = pick(WATER_TINTS), scale = 1, gravity = GRAVITY, key = this.dropKey, life = 3, ripple = false, spin = 0 } = {}) {
    let d = this.drops.find((o) => !o.on);
    if (!d) {
      if (this.drops.length >= MAX_DROPS) return;
      d = { img: this.scene.add.image(0, 0, key).setDepth(FX_DEPTH) };
      this.drops.push(d);
    }
    Object.assign(d, { on: true, vx, vy, floor, gravity, life, ripple, spin, age: 0 });
    d.img.setTexture(key).setPosition(x, y).setTint(tint).setScale(scale).setAngle(0).setVisible(true);
  }

  /** Vài giọt văng ra từ một điểm. */
  spray(x, y, { count = 6, speed = 70 } = {}) {
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2);
      this.drop(x, y, Math.cos(a) * speed * rand(0.3, 1), -speed * rand(0.5, 1.4), y + Math.sin(a) * 5, { scale: rand(0.5, 1) });
    }
  }

  confetti(x, y, count = 36) {
    for (let i = 0; i < count; i++) {
      this.drop(x + rand(-10, 10), y, rand(-110, 110), rand(-230, -110), y + rand(40, 80), { tint: pick(PARTY_TINTS), key: this.confettiKey, gravity: 190, scale: rand(0.8, 1.4), spin: rand(-400, 400) });
    }
  }

  /* ---------- Mặt nước ---------- */
  ring(x, y, radius = 16, seconds = 0.8, alpha = 0.8) {
    if (this.rings.length >= MAX_RINGS) return;
    this.rings.push({ x, y, radius, seconds, alpha, t: 0 });
  }

  /** Ba vòng sóng lan ra nối nhau. */
  ripples(x, y, radius = 30) {
    for (let i = 0; i < 3; i++) this.wait(0.01 + i * 0.14).then(() => this.ring(x, y, radius * (1 - i * 0.12), 0.9 + i * 0.1));
  }

  /** Nước bắn lên thành vương miện; power 1 = cá thường. */
  crown(x, y, power = 1) {
    this.crowns.push({ x, y, power, t: 0, seconds: 0.42 + power * 0.08 });
    const count = Math.round(Math.min(40, 14 + power * 13));
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rand(-0.15, 0.15);
      const out = rand(25, 75) * (0.7 + power * 0.3);
      const up = rand(90, 215) * (0.7 + power * 0.3);
      this.drop(x + Math.cos(a) * 7, y + Math.sin(a) * 3, Math.cos(a) * out, -up + Math.sin(a) * 18, y + Math.sin(a) * rand(4, 16), { scale: rand(0.6, 1.5), ripple: i % 5 === 0 });
    }
    this.ripples(x, y, 22 + power * 10);
  }

  /** Cột nước cao cho cá huyền thoại. */
  column(x, y) {
    const g = this.crownG;
    let sprayAt = 0;
    return this.anim(1.1, (t) => {
      const grow = t < 0.25 ? 1 - (1 - t / 0.25) ** 3 : 1 - ((t - 0.25) / 0.75) ** 2;
      const height = 96 * grow;
      for (let i = 0; i < 12; i++) {
        const k = i / 12;
        const w = (15 - k * 9) * (0.75 + 0.25 * Math.sin(t * 40 + i * 1.7)) * Math.min(1, grow + 0.2);
        g.fillStyle([0xffffff, 0xc9effc, 0x9adcf2][i % 3], 0.85 - k * 0.35);
        g.fillRect(Math.round(x - w / 2), Math.round(y - height * (k + 1 / 12)), Math.round(w), Math.ceil(height / 12) + 1);
      }
      if (t > sprayAt && t < 0.7) {
        sprayAt = t + 0.03;
        this.drop(x, y - height, rand(-60, 60), rand(-60, -10), y + rand(-4, 12), { scale: rand(0.7, 1.4) });
      }
    });
  }

  /** Quầng sáng nở ra rồi tắt. */
  halo(x, y, tint, { size = 2.4, seconds = 0.7, alpha = 0.9 } = {}) {
    const img = this.scene.add.image(x, y, glowTexture(this.scene)).setTint(tint).setBlendMode(Phaser.BlendModes.ADD).setDepth(FX_DEPTH + 4).setScale(0.2);
    return this.anim(seconds, (t) => img.setScale(0.2 + (size - 0.2) * (1 - (1 - t) ** 3)).setAlpha(alpha * (1 - t))).then(() => img.destroy());
  }

  /**
   * Ảnh cá bay vòng cung từ `from` tới `to`, vừa bay vừa quẫy và vung giọt nước.
   * `to` có thể là hàm trả về điểm (bám theo nhân vật). dive: lao xuống nước, ít quẫy hơn. onMove(x, y): gọi mỗi khung hình.
   */
  async leap(textureKey, from, to, { height = 60, seconds = 0.7, scale = 0.5, endScale = scale, dive = false, onMove } = {}) {
    const start = { x: from.x, y: from.y };
    const target = () => (typeof to === 'function' ? to() : to);
    const dir = target().x >= start.x ? 1 : -1;
    const img = this.scene.add.image(start.x, start.y, textureKey).setDepth(FX_DEPTH + 5).setScale(scale).setFlipX(dir < 0);
    let dripAt = 0;
    await this.anim(seconds, (t) => {
      const p = target();
      const x = start.x + (p.x - start.x) * t;
      const y = start.y + (p.y - start.y) * t - Math.sin(t * Math.PI) * height;
      const slope = Math.atan2(p.y - start.y - Math.cos(t * Math.PI) * Math.PI * height, Math.abs(p.x - start.x) + 30);
      const beat = Math.sin(t * seconds * 34);
      const s = scale + (endScale - scale) * t;
      img.setPosition(x, y).setRotation((slope * 0.8 + beat * (dive ? 0.12 : 0.38)) * dir).setScale(s * (1 + beat * 0.06), s);
      onMove?.(x, y);
      if (t > dripAt && t < 0.85) {
        dripAt = t + 0.05;
        this.drop(x + rand(-5, 5), y + rand(-3, 3), rand(-45, 45), rand(-40, 10), Math.max(start.y, p.y) + rand(0, 10), { scale: rand(0.5, 1) });
      }
    });
    img.destroy();
  }

  /* ---------- Vòng lặp ---------- */
  update(realDt) {
    const dt = realDt * this.timeScale;
    for (const d of this.drops) {
      if (!d.on) continue;
      d.age += dt;
      d.vy += d.gravity * dt;
      d.img.x += d.vx * dt;
      d.img.y += d.vy * dt;
      d.img.angle += d.spin * dt;
      if ((d.vy > 0 && d.img.y >= d.floor) || d.age > d.life) {
        d.on = false;
        d.img.setVisible(false);
        if (d.ripple) this.ring(d.img.x, d.floor, 6, 0.45, 0.6);
      }
    }
    // Vòng sóng: nét elip dẹt, mờ dần
    const g = this.ringG;
    g.clear();
    this.rings = this.rings.filter((r) => (r.t += dt / r.seconds) < 1);
    for (const r of this.rings) {
      const w = 4 + r.radius * 2 * (1 - (1 - r.t) ** 2);
      g.lineStyle(1, 0xffffff, r.alpha * (1 - r.t));
      g.strokeEllipse(r.x, r.y, w, w * 0.55, 20);
      if (r.radius > 14) {
        g.lineStyle(1, 0xd8f4fb, r.alpha * 0.5 * (1 - r.t));
        g.strokeEllipse(r.x, r.y, w * 0.6, w * 0.33, 16);
      }
    }
    this.crownG.clear();
    this.crowns = this.crowns.filter((c) => (c.t += dt / c.seconds) < 1);
    for (const c of this.crowns) this.drawCrown(c);
    // Hoạt cảnh chạy sau khi đã xóa crownG để cột nước vẽ trong khung này không bị mất
    for (const a of [...this.anims]) {
      a.t = Math.min(1, a.t + dt / a.seconds);
      a.fn(a.t);
      if (a.t >= 1) {
        this.anims.splice(this.anims.indexOf(a), 1);
        a.resolve();
      }
    }
  }

  drawCrown({ x, y, power, t }) {
    const g = this.crownG;
    const height = Math.sin(Math.min(1, t * 1.15) * Math.PI) * 24 * power;
    const rx = (6 + 12 * t) * (0.8 + power * 0.25);
    const ry = rx * 0.42;
    const SPIKES = 9;
    const half = Math.PI / SPIKES;
    const at = (a, up, k) => [x + Math.cos(a) * rx * k, y + Math.sin(a) * ry * k - up];
    // Vẽ nửa sau trước, nửa trước sau để có chiều sâu
    const order = Array.from({ length: SPIKES }, (_, i) => ((i + 0.5) / SPIKES) * Math.PI * 2).sort((a, b) => Math.sin(a) - Math.sin(b));
    for (const a of order) {
      const front = Math.sin(a) > 0;
      const spike = height * (0.75 + 0.25 * Math.sin(a * 5));
      g.fillStyle(front ? 0xe9f9ff : 0xa9dff2, (front ? 0.9 : 0.7) * (1 - t * 0.7));
      g.fillTriangle(...at(a - half, 0, 1), ...at(a + half, 0, 1), ...at(a, spike, 1.35));
      g.fillTriangle(...at(a - half, 0, 1), ...at(a + half, 0, 1), ...at(a + half, spike * 0.4, 1.12));
      if (front) {
        const [tx, ty] = at(a, spike, 1.35);
        g.fillStyle(0xffffff, 0.95 * (1 - t)).fillRect(Math.round(tx) - 1, Math.round(ty) - 1, 2, 2);
      }
    }
    g.fillStyle(0xffffff, 0.35 * (1 - t)).fillEllipse(x, y, rx * 2, ry * 2, 20);
  }
}
