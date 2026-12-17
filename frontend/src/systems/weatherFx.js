// Hiệu ứng của từng kiểu thời tiết: hạt mưa/tuyết/hoa/lá, sương mù, bóng mây, tia nắng, cầu vồng, sấm chớp, sao băng.
// Kiểu thời tiết do server chọn (data/environment.json → variants); bảng KINDS chỉ quyết định cách vẽ.
import { audio } from './audio.js';
import { calmMotion, natureStill } from './breeze.js';
import { Pix, bayer, pixTexture } from './pixelKit.js';
import { isWater } from './terrain.js';

export const OVERLAY_DEPTH = 9.5e5;

/**
 * wind: sức gió 0..2 · emit: hạt nào, dày cỡ nào · tint: [màu phủ, độ đục] ban ngày
 * cloud / fog / rays: độ đậm bóng mây, sương, tia nắng · rain, gale: độ lớn tiếng mưa, tiếng gió
 */
export const KINDS = {
  clear: { wind: 0.6, cloud: 0.45, rays: 0.5 },
  stars: { wind: 0.5 },
  cloudy: { wind: 0.75, cloud: 1, tint: [0x8290ba, 0.12] },
  breezy: { wind: 1.25, cloud: 0.6, emit: { streak: 0.35, leaf: 0.5 }, gale: 0.5 },
  fog: { wind: 0.25, fog: 1, tint: [0xcfd8e8, 0.16] },
  heat: { wind: 0.2, rays: 1, emit: { mote: 1 }, tint: [0xffbf5e, 0.15] },
  petals: { wind: 0.9, cloud: 0.35, rays: 0.4, emit: { petal: 1 }, tint: [0xffd3e2, 0.08] },
  leaves: { wind: 1, cloud: 0.4, emit: { dryLeaf: 1 }, tint: [0xffc98a, 0.08] },
  starfall: { wind: 0.45, meteors: true },
  rain: { wind: 1.05, emit: { far: 1, rain: 1, near: 1, splash: 1, ripple: 1 }, fog: 0.16, tint: [0x5a6a9a, 0.22], rain: 1 },
  drizzle: { wind: 0.5, emit: { far: 0.5, drizzle: 1, splash: 0.35, ripple: 0.4 }, fog: 0.25, tint: [0x8494b8, 0.15], rain: 0.4 },
  storm: { wind: 1.9, emit: { far: 1.8, storm: 1, near: 2.2, splash: 1.8, ripple: 1.8, leaf: 0.5, streak: 0.5 }, fog: 0.28, tint: [0x3a4372, 0.38], rain: 1.7, gale: 1, lightning: true },
  sunshower: { wind: 0.6, rays: 0.7, emit: { far: 0.5, drizzle: 1, splash: 0.4, ripple: 0.4 }, tint: [0xffe0a0, 0.08], rain: 0.4, rainbow: true },
  snow: { wind: 0.4, emit: { snow: 1 }, tint: [0xb9c9ea, 0.2] },
  blizzard: { wind: 1.9, emit: { blizzard: 1, streak: 1 }, fog: 0.4, tint: [0xa9bde0, 0.32], gale: 1.2 },
  cold_wind: { wind: 1.5, emit: { streak: 1 }, tint: [0x9db4d8, 0.16], gale: 0.9 },
};

/** Màu phủ ban ngày của thời tiết, undefined nếu trời trong. */
export const weatherTint = (variant) => KINDS[variant]?.tint;

/* ---------------------------- Texture ---------------------------- */
/** Nhiễu mượt lặp liền mạch theo chu kỳ size, giá trị 0..1. */
export function tileNoise(size, cells, seed) {
  const rand = (x, y, o) => {
    const v = Math.sin(x * 127.1 + y * 311.7 + o * 74.7 + seed * 19.3) * 43758.5453;
    return v - Math.floor(v);
  };
  const ease = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    let sum = 0;
    let amp = 0.5;
    let n = cells;
    for (let o = 0; o < 4; o++) {
      const u = (x / size) * n;
      const v = (y / size) * n;
      const [x0, y0] = [Math.floor(u), Math.floor(v)];
      const [fx, fy] = [ease(u - x0), ease(v - y0)];
      const at = (i, j) => rand((x0 + i) % n, (y0 + j) % n, o);
      const top = at(0, 0) + (at(1, 0) - at(0, 0)) * fx;
      const low = at(0, 1) + (at(1, 1) - at(0, 1)) * fx;
      sum += amp * (top + (low - top) * fy);
      amp /= 2;
      n *= 2;
    }
    return sum / 0.9375;
  };
}

const each = (w, h, paint) => {
  const p = new Pix(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) paint(p, x, y);
  return p;
};

function textures(scene) {
  pixTexture(scene, 'wx_clouds', () => {
    const n = tileNoise(256, 3, 4);
    return each(256, 256, (p, x, y) => {
      if (n(x, y) + (bayer(x, y) - 0.5) * 0.03 > 0.55) p.set(x, y, '#2c3166', 255);
    });
  });
  pixTexture(scene, 'wx_fog', () => {
    const n = tileNoise(256, 3, 9);
    return each(256, 256, (p, x, y) => {
      // Chia nấc + chấm xen kẽ để sương vẫn ra chất pixel
      const a = Math.floor(Math.max(0, (n(x, y) - 0.4) / 0.35) * 7 + bayer(x, y));
      if (a > 0) p.set(x, y, '#f4f8ff', Math.min(225, a * 32));
    });
  });
  pixTexture(scene, 'wx_rays', () => each(256, 160, (p, x, y) => {
    const u = x + y * 0.55; // tia chéo từ trên phải xuống
    const beam = Math.max(0, Math.sin(u * 0.045) * 0.6 + Math.sin(u * 0.1 + 1) * 0.4 - 0.25);
    const q = Math.floor(beam * (1 - y / 160) * (1 - (x / 256) * 0.5) * 8 + bayer(x, y) * 0.8);
    if (q > 0) p.set(x, y, '#fff0bd', Math.min(150, q * 18));
  }));
  pixTexture(scene, 'wx_rainbow', () => {
    const bands = ['#ff9fb2', '#ffc59a', '#fff0a0', '#b6ecb0', '#a4d8ff', '#cdb6ff'];
    return each(300, 150, (p, x, y) => {
      const band = bands[Math.floor((147 - Math.hypot(x + 0.5 - 150, y + 0.5 - 150)) / 5)];
      if (band) p.set(x, y, band, Math.round(235 * Math.min(1, (150 - y) / 70)));
    });
  });
  pixTexture(scene, 'wx_petal', () => new Pix(5, 5).stamp(0, 0, ['.ww..', 'wwww.', 'wwwww', '.wwww', '..ww.'], { w: '#ffffff' }));
  pixTexture(scene, 'wx_leaf', () => new Pix(7, 6).stamp(0, 0, ['....ww.', '..wwwww', '.wwwdww', 'wwwdww.', '.wdww..', 'd......'], { w: '#ffffff', d: '#c4b8b0' }));
  pixTexture(scene, 'wx_splash', () => new Pix(9, 5).stamp(0, 0, ['..w...w..', '....w....', '.ww...ww.', 'w.......w', '.wwwwwww.'], { w: '#e6f5ff' }));
  rippleTexture(scene);
  pixTexture(scene, 'wx_meteor', () => {
    const p = new Pix(60, 30);
    for (let i = 0; i < 54; i++) for (const j of [0, 1]) p.set(2 + i, 26 - Math.round(i / 2) + j, '#fff6d0', Math.round(255 * (1 - i / 54)));
    return p.area(0, 25, 5, 5, '#ffffff').area(1, 24, 3, 6, '#ffffff');
  });
}

/** Vòng nước lan khi hạt mưa rơi xuống hồ, biển, vũng nước. */
export const rippleTexture = (scene) => pixTexture(scene, 'wx_ripple', () => new Pix(13, 6).stamp(0, 0, ['...wwwwwww...', '.ww.......ww.', 'w...........w', 'w...........w', '.ww.......ww.', '...wwwwwww...'], { w: '#e9f7ff' }));

/* ---------------------------- Lớp hiệu ứng ---------------------------- */
export class WeatherFx {
  /**
   * @param {Phaser.Scene} scene
   * @param {{width: number, height: number, world?: object, floor?: number}} size world: để biết chỗ nào là nước; floor: mép trên mặt sàn (sân thượng)
   * @param {import('./breeze.js').Breeze} breeze
   */
  constructor(scene, size, breeze) {
    this.scene = scene;
    this.breeze = breeze;
    this.variant = null;
    this.kind = {};
    this.calm = calmMotion();
    this.size = size;
    textures(scene);

    // Vùng phát hạt: trên trời (lệch sang phải vì gió thổi về trái) và mặt đất đang nhìn thấy
    this.sky = new Phaser.Geom.Rectangle(0, 0, 10, 10);
    this.ground = new Phaser.Geom.Rectangle(0, 0, 10, 10);
    // Hạt rơi xuống đất thì bắn tung, rơi xuống nước thì loang vòng
    this.land = this.pickZone(false);
    this.water = this.pickZone(true);
    const emitter = (texture, config, zone = this.sky, depth = OVERLAY_DEPTH + 1) => ({
      e: scene.add.particles(0, 0, texture, { emitZone: { type: 'random', source: zone }, emitting: false, ...config }).setDepth(depth),
      every: config.frequency,
    });
    // Mưa xiên theo sức gió từng lúc: gió giật thì cả màn mưa ngả theo
    const drop = (fast, config) => emitter('raindrop', {
      alpha: { start: 0.85, end: 0.2 },
      scale: 0.5,
      speedY: { min: fast * 0.92, max: fast * 1.08 },
      speedX: { onEmit: () => -fast * this.slant() },
      rotate: { onEmit: () => Phaser.Math.RadToDeg(Math.atan(this.slant())) },
      ...config,
    });
    const flutter = (texture, config) => emitter(texture, {
      speedX: { min: -85, max: -25 },
      speedY: { min: 22, max: 48 },
      accelerationX: { min: -14, max: 14 },
      lifespan: 6500,
      rotate: { start: 0, end: 420 },
      alpha: { start: 1, end: 0.1, ease: 'Quad.easeIn' },
      ...config,
    });
    this.emitters = {
      rain: drop(580, { lifespan: 650, quantity: 5, frequency: 28 }),
      drizzle: drop(340, { lifespan: 900, quantity: 3, frequency: 30, alpha: { start: 0.8, end: 0.15 }, scale: 0.45 }),
      storm: drop(750, { lifespan: 620, quantity: 13, frequency: 24, scale: { min: 0.5, max: 0.8 } }),
      // Hai lớp tạo chiều sâu: màn mưa mờ phía xa và vài giọt lớn sát mắt
      far: drop(400, { lifespan: 850, quantity: 5, frequency: 28, scale: 0.34, alpha: { start: 0.45, end: 0.1 } }),
      near: drop(930, { lifespan: 520, quantity: 1, frequency: 55, scale: { min: 0.9, max: 1.3 }, alpha: { start: 0.5, end: 0.12 } }),
      snow: emitter('snowflake', { speedY: { min: 45, max: 80 }, speedX: { min: -25, max: 15 }, lifespan: 5000, frequency: 40, scale: { min: 0.5, max: 1 }, alpha: { start: 0.95, end: 0 } }),
      blizzard: emitter('snowflake', { speedY: { min: 90, max: 170 }, speedX: { min: -380, max: -230 }, lifespan: 2300, quantity: 6, frequency: 22, scale: { min: 0.5, max: 1.2 }, alpha: { start: 1, end: 0.2 } }),
      streak: emitter('windstreak', { speedX: { min: -420, max: -300 }, speedY: { min: -8, max: 14 }, lifespan: 900, frequency: 110, alpha: { start: 0.8, end: 0 } }),
      petal: flutter('wx_petal', { frequency: 45, tint: [0xffc2d6, 0xffe3ec, 0xff9fc0] }),
      leaf: flutter('wx_leaf', { frequency: 75, tint: [0x9bd47a, 0x6fb866, 0xc9ee9f] }),
      dryLeaf: flutter('wx_leaf', { frequency: 75, tint: [0xe8a33d, 0xd9663a, 0xf2c95c, 0xb5503c] }),
      mote: emitter('spark', { speedY: { min: -22, max: -8 }, speedX: { min: -8, max: 8 }, lifespan: 3200, frequency: 110, scale: { min: 0.15, max: 0.35 }, alpha: { start: 0.9, end: 0 }, tint: [0xffe27a, 0xfff3c0] }, this.ground),
      splash: emitter('wx_splash', { lifespan: 260, frequency: 22, scale: { start: 0.4, end: 0.95 }, alpha: { start: 0.85, end: 0 } }, this.land, -30),
      ripple: emitter('wx_ripple', { lifespan: 620, frequency: 26, scale: { start: 0.25, end: 1.1 }, alpha: { start: 0.75, end: 0 } }, this.water, -80),
    };

    const layer = (key, depth, scale) => scene.add.tileSprite(0, 0, size.width, size.height, key).setOrigin(0, 0).setTileScale(scale).setDepth(depth).setAlpha(0).setVisible(false);
    this.clouds = layer('wx_clouds', OVERLAY_DEPTH - 1, 3);
    this.fog = [layer('wx_fog', OVERLAY_DEPTH + 2, 3), layer('wx_fog', OVERLAY_DEPTH + 3, 2)];
    const pinned = (key) => scene.add.image(0, 0, key).setDepth(OVERLAY_DEPTH + 2).setAlpha(0).setVisible(false);
    this.rays = pinned('wx_rays').setOrigin(0, 0).setBlendMode(Phaser.BlendModes.ADD);
    this.rainbow = pinned('wx_rainbow').setOrigin(0.5, 1);
    this.flash = scene.add.rectangle(0, 0, size.width, size.height, 0xf2f0ff).setOrigin(0, 0).setDepth(OVERLAY_DEPTH + 4).setAlpha(0).setVisible(false);
    this.nextEvent = 0;
    this.zoneFog = 0; // sương riêng của khu (đầm lúc sáng sớm và đêm), cộng với sương của thời tiết
    scene.events.once('shutdown', () => {
      audio.rain(0);
      audio.wind(0);
    });
  }

  /** Độ xiên của mưa (px ngang trên mỗi px rơi). */
  slant() {
    return Math.min(0.72, 0.08 + this.breeze.force * 0.2 + Math.random() * 0.03);
  }

  /** Vùng chọn điểm rơi ngẫu nhiên trong khung nhìn, chỉ lấy nước hoặc chỉ lấy đất. */
  pickZone(wantWater) {
    const { world, floor = -1e9 } = this.size;
    const zone = new Phaser.Geom.Rectangle(0, 0, 10, 10);
    zone.getRandomPoint = (point) => {
      for (let i = 0; i < 8; i++) {
        this.ground.getRandomPoint(point);
        const ch = world?.rows[Math.floor(point.y / world.tile_size)]?.[Math.floor(point.x / world.tile_size)];
        if (point.y >= floor && isWater(ch) === wantWater) return point;
      }
      return point.setTo(-999, -999); // quanh đây không có chỗ phù hợp
    };
    return zone;
  }

  setVariant(variant) {
    if (variant === this.variant) return;
    this.variant = variant;
    this.kind = KINDS[variant] ?? KINDS.clear;
    const { emit = {}, wind, rain = 0, gale = 0 } = this.kind;
    for (const [name, { e }] of Object.entries(this.emitters)) {
      if (emit[name]) e.start();
      else e.stop();
    }
    this.area = 0; // tính lại độ dày hạt
    this.breeze.setWind(wind);
    audio.rain(rain);
    audio.wind(gale);
    this.nextEvent = 2500;
  }

  update(delta, day) {
    const view = this.scene.cameras.main.worldView;
    const { emit = {}, cloud = 0, rays = 0, rainbow, lightning, meteors } = this.kind;
    const fog = Math.max(this.kind.fog ?? 0, this.zoneFog);
    // Mưa rơi nhanh nên phát từ phía trên; hạt bay chậm hoặc bay ngang thì phát khắp màn hình
    this.sky.setTo(view.x - 40, view.y - 80, view.width * 1.35 + 80, view.height * (this.kind.rain ? 0.7 : 1));
    this.ground.setTo(view.x, view.y, view.width, view.height);

    // Màn hình rộng hay thu nhỏ thì nhìn thấy nhiều đất hơn: phát hạt dày hơn tương ứng
    // Gió giật thì mưa, lá cũng ào tới dày hơn
    const area = Phaser.Math.Clamp((view.width * view.height) / 400000, 0.5, 2.5) * (1 + this.breeze.gust * 0.6);
    if (Math.abs(area - this.area) > 0.1) {
      this.area = area;
      for (const [name, amount] of Object.entries(emit)) this.emitters[name].e.frequency = this.emitters[name].every / (amount * area);
    }

    const k = Math.min(1, delta / 1500);
    const fade = (obj, to) => obj.setAlpha(obj.alpha + (to - obj.alpha) * k).setVisible(to > 0 || obj.alpha > 0.004);
    const move = natureStill() ? 0 : delta / 1000;
    const wind = this.breeze.force;
    fade(this.clouds, day ? cloud * 0.17 : 0);
    this.clouds.tilePositionX += move * (3 + wind * 5);
    this.clouds.tilePositionY -= move * 1.2;
    fade(this.fog[0], fog * 0.9);
    fade(this.fog[1], fog * 0.5);
    this.fog[0].tilePositionX += move * (2 + wind * 5);
    this.fog[1].tilePositionX += move * (5 + wind * 9);
    this.fog[1].tilePositionY += move * 1.5;

    const t = this.scene.time.now / 1000;
    fade(this.rays, day ? rays * (0.42 + 0.1 * Math.sin(t * 0.7)) : 0);
    this.rays.setPosition(view.x, view.y).setDisplaySize(view.width, view.height);
    fade(this.rainbow, day && rainbow ? 0.5 : 0);
    const wide = Math.min(view.width * 0.95, view.height * 1.5);
    this.rainbow.setPosition(view.centerX, view.y + view.height * 0.62).setDisplaySize(wide, wide / 2);

    if (!lightning && !meteors) return;
    this.nextEvent -= delta;
    if (this.nextEvent > 0) return;
    if (lightning) {
      this.strike(view);
      this.nextEvent = 7000 + Math.random() * 10000;
    } else {
      if (!day) this.meteor(view);
      this.nextEvent = 900 + Math.random() * 2600;
    }
  }

  /** Tia chớp, sấm đến sau. Chỉ lóe nhẹ một lần; máy bật "giảm chuyển động" thì chỉ còn tiếng sấm. */
  strike(view) {
    const { scene } = this;
    if (!this.calm) {
      const g = scene.add.graphics().setDepth(OVERLAY_DEPTH + 5);
      let x = view.x + view.width * (0.15 + Math.random() * 0.7);
      let y = view.y - 10;
      const end = view.y + view.height * (0.35 + Math.random() * 0.25);
      while (y < end) {
        const nx = x + (Math.random() - 0.5) * 44;
        const ny = y + 14 + Math.random() * 20;
        g.lineStyle(6, 0xcdbcff, 0.45).lineBetween(x, y, nx, ny).lineStyle(2, 0xffffff, 1).lineBetween(x, y, nx, ny);
        if (Math.random() > 0.65) g.lineStyle(1, 0xffffff, 0.8).lineBetween(nx, ny, nx + (Math.random() - 0.5) * 60, ny + 24);
        x = nx;
        y = ny;
      }
      scene.tweens.add({ targets: g, alpha: 0, duration: 420, ease: 'Quad.easeIn', onComplete: () => g.destroy() });
      this.flash.setVisible(true).setAlpha(0.3);
      scene.tweens.add({ targets: this.flash, alpha: 0, duration: 500, onComplete: () => this.flash.setVisible(false) });
    }
    scene.time.delayedCall(350 + Math.random() * 1200, () => audio.thunder());
  }

  meteor(view) {
    if (this.calm) return;
    const { scene } = this;
    const x = view.x + view.width * (0.35 + Math.random() * 0.75);
    const y = view.y + view.height * (Math.random() * 0.4 - 0.1);
    const star = scene.add.image(x, y, 'wx_meteor').setDepth(OVERLAY_DEPTH + 3).setBlendMode(Phaser.BlendModes.ADD).setScale(0.8 + Math.random() * 0.7).setAlpha(0);
    const far = 190 + Math.random() * 130;
    scene.tweens.add({ targets: star, x: x - far, y: y + far / 2, duration: 850, onComplete: () => star.destroy() });
    scene.tweens.add({ targets: star, alpha: { from: 0, to: 1 }, duration: 320, yoyo: true, hold: 200 });
  }
}
