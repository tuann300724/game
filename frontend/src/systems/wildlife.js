// Sinh vật nhỏ làm cảnh: bướm ban ngày, đom đóm ban đêm, đàn chim bay ngang, lá rơi từ tán cây.
import { natureStill } from './breeze.js';
import { Pix } from './pixelKit.js';
import { OVERLAY_DEPTH } from './weatherFx.js';

const WINGS = [0xffb3cf, 0xfff0a0, 0xbfe0ff, 0xd9c2ff, 0xffffff, 0xffc9a0]; // mỗi màu một con bướm
// Trời xấu thì bướm, chim, đom đóm đi trốn
const ROUGH = new Set(['rain', 'storm', 'drizzle', 'snow', 'blizzard', 'cold_wind']);

function sheet(scene, key, frames, colors) {
  if (scene.textures.exists(key)) return;
  const w = frames[0][0].length;
  const h = frames[0].length;
  const p = new Pix(w * frames.length, h);
  frames.forEach((rows, i) => p.stamp(i * w, 0, rows, colors));
  const tex = scene.textures.addCanvas(key, p.canvas());
  frames.forEach((_, i) => tex.add(i, 0, i * w, 0, w, h));
  tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
}

export class Wildlife {
  /** @param {Phaser.Scene} scene @param {import('./breeze.js').Breeze} breeze */
  constructor(scene, breeze) {
    this.scene = scene;
    this.breeze = breeze;
    this.calm = natureStill();
    if (this.calm) return;
    sheet(scene, 'butterfly', [['ww...ww', 'wwwkwww', '.wwkww.', '.w.k.w.'], ['..w.w..', '..wkw..', '..wkw..', '...k...']], { w: '#ffffff', k: '#5a4668' });
    sheet(scene, 'bird', [['w.......w', '.ww...ww.', '...www...', '....w....'], ['.........', '...www...', '.wwwwwww.', 'w...w...w']], { w: '#fffaf4' });
    this.flies = WINGS.map((tint, i) => ({
      img: scene.add.image(0, 0, 'butterfly', 0).setScale(1.4).setTint(tint).setAlpha(0).setVisible(false),
      beat: i * 0.7,
      tx: 0,
      ty: 0,
    }));
    this.zone = new Phaser.Geom.Rectangle(0, 0, 10, 10);
    this.glow = scene.add.particles(0, 0, 'spark', {
      emitZone: { type: 'random', source: this.zone },
      emitting: false,
      speed: { min: 4, max: 16 },
      lifespan: { min: 2600, max: 4200 },
      frequency: 170,
      scale: { min: 0.2, max: 0.4 },
      alpha: { values: [0, 1, 0.25, 1, 0] },
      tint: [0xfff07a, 0xcfff7a],
    }).setDepth(OVERLAY_DEPTH + 1);
    // Lá lìa cành: mỗi lần chọn một cây đang thấy trên màn hình
    this.fall = scene.add.particles(0, 0, 'wx_leaf', {
      emitting: false,
      speedX: { onEmit: () => -8 - this.breeze.force * 34 - Math.random() * 14 },
      speedY: { min: 14, max: 26 },
      lifespan: 2600,
      rotate: { start: 0, end: 300 },
      scale: 0.8,
      alpha: { start: 1, end: 0, ease: 'Cubic.easeIn' },
    }).setDepth(OVERLAY_DEPTH - 2);
    this.leafWait = 600;
    this.birdWait = 5000;
  }

  update(delta, day, variant) {
    if (this.calm) return;
    const view = this.scene.cameras.main.worldView;
    const fine = !ROUGH.has(variant);
    const flying = day && fine && variant !== 'fog';
    this.zone.setTo(view.x, view.y, view.width, view.height);
    const glowing = fine && !day;
    if (glowing !== this.glow.emitting) this.glow[glowing ? 'start' : 'stop']();
    this.flutter(delta / 1000, view, flying);

    this.leafWait -= delta;
    if (this.leafWait <= 0) {
      this.leafWait = 900 / (0.4 + this.breeze.force * 1.3);
      const near = this.breeze.trees.filter((t) => view.contains(t.x, t.y));
      const tree = near[Math.floor(Math.random() * near.length)];
      if (tree) {
        this.fall.setParticleTint(tree.tint);
        this.fall.emitParticleAt(tree.x + (Math.random() - 0.5) * 34, tree.y - 26 - Math.random() * 18);
      }
    }

    this.birdWait -= delta;
    if (this.birdWait <= 0) {
      this.birdWait = 14000 + Math.random() * 16000;
      if (flying) this.flock(view);
    }
  }

  flutter(dt, view, out) {
    for (const f of this.flies) {
      const { img } = f;
      f.beat += dt;
      if (!out && !img.visible) continue;
      if (out && (!img.visible || !view.contains(img.x, img.y))) {
        // Xuất hiện lại ở một chỗ mới trong tầm nhìn
        img.setPosition(view.x + Math.random() * view.width, view.y + Math.random() * view.height).setAlpha(0.01).setVisible(true);
        f.tx = img.x;
        f.ty = img.y;
      }
      if (Math.hypot(f.tx - img.x, f.ty - img.y) < 6) {
        f.tx = img.x + (Math.random() - 0.5) * 150;
        f.ty = img.y + (Math.random() - 0.5) * 110;
      }
      const a = Math.atan2(f.ty - img.y, f.tx - img.x) + Math.sin(f.beat * 5) * 0.9;
      const speed = 22 + Math.sin(f.beat * 3) * 10;
      img.x += Math.cos(a) * speed * dt;
      img.y += Math.sin(a) * speed * dt + Math.sin(f.beat * 9) * 0.25;
      img.setFrame(Math.floor(f.beat * 9) % 2).setDepth(img.y + 20);
      img.setAlpha(Phaser.Math.Clamp(img.alpha + (out ? dt : -dt) * 1.5, 0, 1)).setVisible(img.alpha > 0);
    }
  }

  /** Đàn chim hình chữ V bay ngang màn hình, có bóng trên mặt đất. */
  flock(view) {
    const dir = Math.random() > 0.5 ? 1 : -1;
    const y0 = view.y + view.height * (0.15 + Math.random() * 0.5);
    const from = dir > 0 ? view.x - 30 : view.right + 30;
    const far = view.width + 220;
    const n = 3 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const back = Math.ceil(i / 2) * 18;
      const x = from - back * dir;
      const y = y0 + (i % 2 ? 1 : -1) * back * 0.6;
      const bird = this.scene.add.image(x, y, 'bird', 0).setDepth(OVERLAY_DEPTH - 2);
      const shade = this.scene.add.image(x + 14, y + 70, 'bird', 0).setTint(0x2c3166).setAlpha(0.22).setDepth(OVERLAY_DEPTH - 3);
      const pair = [bird, shade];
      this.scene.tweens.add({
        targets: pair,
        x: `${dir > 0 ? '+' : '-'}=${far}`,
        y: '-=40',
        duration: far * 9,
        onUpdate: () => pair.forEach((o) => o.setFrame(Math.floor(this.scene.time.now / 170 + i * 0.6) % 2)),
        onComplete: () => pair.forEach((o) => o.destroy()),
      });
    }
  }
}
