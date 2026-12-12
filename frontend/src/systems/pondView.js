// Ao cá trên đảo: vẽ đàn cá bơi dưới mặt nước và phản ứng với người chơi, thức ăn, thời tiết.
// Chuyển động tính ở pondSim.js và chỉ có trên máy này; danh sách cá do server gửi.
import { audio } from './audio.js';
import { itemTexture } from './effects.js';
import { finTexture, fishTextures, pelletTexture } from './pondArt.js';
import { Swimmer, WaterMap } from './pondSim.js';
import { glowTexture, waterFx } from './waterFx.js';

const DEPTH = -93; // trên nền nước (-100), dưới vòng sóng (-91)
const GLOW_DEPTH = 9.6e5; // trên lớp phủ đêm
const SCARE_PX = 66;
const PELLET_SECONDS = 10;
const DEEP_TINT = [0x5f, 0x9f, 0xc8]; // cá lặn sâu ngả dần về màu này
const waterMaps = new Map();

const rand = (a, b) => a + Math.random() * (b - a);

/** Không làm tròn tọa độ theo điểm ảnh màn hình: cá bơi chậm mới mượt. */
function smooth(obj) {
  const draw = obj.renderWebGL;
  obj.renderWebGL = (renderer, src, camera, matrix) => {
    const round = camera.roundPixels;
    camera.roundPixels = false;
    draw.call(src, renderer, src, camera, matrix);
    camera.roundPixels = round;
  };
  return obj;
}

/** Trộn trắng → màu nước theo độ sâu. */
function depthTint(z) {
  const [r, g, b] = DEEP_TINT.map((c) => Math.round(255 + (c - 255) * z * 0.6));
  return (r << 16) | (g << 8) | b;
}

export class PondView {
  /**
   * @param {Phaser.Scene} scene
   * @param {{night?: () => boolean, rain?: () => boolean}} [env]
   */
  constructor(scene, gameData, world, env = {}) {
    this.scene = scene;
    this.data = gameData;
    this.env = env;
    if (!waterMaps.has(world.map_id)) waterMaps.set(world.map_id, new WaterMap(world));
    this.water = waterMaps.get(world.map_id);
    this.fx = waterFx(scene);
    this.state = { fish: [] };
    this.entries = new Map(); // id → {info, swim, ...hình vẽ}
    this.foods = [];
    this.curious = null;
    this.time = 0;
    this.rainAt = 0;
    this.jumpIn = rand(6, 14);
  }

  /** Nhận trạng thái ao từ server. at: {id, x, y} chỗ con cá vừa thả rơi xuống. */
  set(pond, at = null) {
    this.state = pond;
    const ids = new Set(pond.fish.map((f) => f.id));
    for (const [id, e] of this.entries) {
      if (ids.has(id)) continue;
      e.objects.forEach((o) => o.destroy());
      this.entries.delete(id);
    }
    for (const info of pond.fish) {
      const e = this.entries.get(info.id);
      if (!e) {
        this.add(info, at?.id === info.id ? at : null);
        continue;
      }
      const grew = e.info.size !== info.size;
      e.info = info;
      e.swim.hungry = info.hungry;
      if (grew) {
        this.dress(e);
        this.fx.halo(e.swim.x, e.swim.y, 0xfff2a8, { size: 1.4 });
      }
    }
  }

  spec(info) {
    const sp = this.data.pond.species[info.fish_id];
    const length = Math.round(sp.length * this.data.pond.sizes[info.size].scale);
    return { id: info.id, styleId: sp.style, style: this.data.pond.styles[sp.style], length, hungry: info.hungry };
  }

  add(info, at) {
    const spec = this.spec(info);
    const bottom = spec.styleId === 'bottom';
    const swim = new Swimmer(spec, this.water, { at: at ?? (bottom ? this.shallowPoint() : null) });
    const e = { info, swim, objects: [], hidden: false, fade: at ? 0 : 1 };
    this.entries.set(info.id, e);
    this.dress(e);
  }

  /** Loài nằm đáy: chọn chỗ gần bờ cho dễ thấy. */
  shallowPoint() {
    let p = this.water.randomPoint();
    for (let i = 0; i < 30 && p.d > 34; i++) p = this.water.randomPoint();
    return p;
  }

  /** Dựng (lại) hình vẽ cho một con cá theo cỡ hiện tại. */
  dress(e) {
    const { scene, data } = this;
    e.objects.forEach((o) => o.destroy());
    e.objects = [];
    const spec = this.spec(e.info);
    if (spec.length !== e.swim.length) e.swim.configure(spec);
    const fish = data.fish.fish.find((f) => f.id === e.info.fish_id);
    const sp = data.pond.species[fish.id];
    const keep = (o) => {
      e.objects.push(o);
      return o;
    };
    if (e.swim.still) {
      e.scale = spec.length / 48;
      e.shell = keep(scene.add.image(e.swim.x, e.swim.y, itemTexture(scene, `fish_${fish.id}`, data)).setDepth(DEPTH - 5).setTint(0xa9cfe0));
      return;
    }
    const tex = fishTextures(scene, fish, sp, spec.style, spec.length);
    const { points } = e.swim.body;
    e.halfWidth = tex.halfWidth;
    e.shadow = keep(smooth(scene.add.rope(0, 0, tex.shadow, null, points, true)).setDepth(DEPTH - 4).setColors(0x1d5878));
    e.rope = keep(smooth(scene.add.rope(0, 0, tex.key, null, points, true)));
    e.fins = spec.style.fin_beat
      ? [-1, 1].map(() => keep(smooth(scene.add.image(0, 0, finTexture(scene, sp.mark ?? fish.color)).setOrigin(0.1, 0.5))))
      : null;
    e.glow = null;
    if (fish.rarity !== 'common') {
      const tint = Phaser.Display.Color.HexStringToColor(data.fish.rarities[fish.rarity].color).color;
      e.glow = keep(scene.add.image(0, 0, glowTexture(scene)).setBlendMode(Phaser.BlendModes.ADD).setTint(tint).setDepth(GLOW_DEPTH).setScale(spec.length / 40).setAlpha(0));
    }
    e.sparks = fish.rarity === 'legendary'
      ? [1, 3, 5].map((joint) => ({
        joint,
        seed: Math.random() * 6,
        img: keep(scene.add.image(0, 0, 'spark').setDepth(DEPTH + 1.5).setBlendMode(Phaser.BlendModes.ADD).setTint(0xfff3b8)),
      }))
      : null;
  }

  /* ---------- Phản ứng ---------- */

  /** Con cá gần điểm (x, y) nhất trong tầm chạm, hoặc null. */
  fishAt(x, y, reach = 13) {
    let best = null;
    for (const e of this.entries.values()) {
      if (e.hidden) continue;
      for (const p of e.swim.still ? [{ x: 0, y: 0 }] : e.swim.body.points) {
        const d = Math.hypot(e.swim.x + p.x - x, e.swim.y + p.y - y);
        if (d < reach && (!best || d < best.d)) best = { d, e };
      }
    }
    return best?.e.info ?? null;
  }

  /** Chạm mặt nước: gợn sóng, cá tò mò lại gần. */
  poke(x, y) {
    this.fx.ring(x, y, 18, 0.9);
    this.fx.spray(x, y, { count: 4, speed: 40 });
    audio.plop();
    this.curious = { x, y, until: this.time + 3.5 };
  }

  /** Điểm trên mặt nước trước mặt người đứng ở (x, y). */
  waterNear(x, y, inward = 26) {
    const p = this.water.nearest(x, y);
    const g = this.water.grad(p.x, p.y);
    return { x: p.x + g.x * inward, y: p.y + g.y * inward };
  }

  /** Rải thức ăn từ chỗ người chơi. */
  scatterFood(from) {
    const c = this.waterNear(from.x, from.y, 34);
    const hand = { x: from.x, y: from.y - 24 };
    const count = Math.min(18, Math.max(8, this.entries.size));
    for (let i = 0; i < count; i++) {
      let x = c.x + rand(-40, 40);
      let y = c.y + rand(-26, 26);
      if (this.water.dist(x, y) < 14) ({ x, y } = this.water.nearest(x, y));
      const img = this.scene.add.image(hand.x, hand.y, pelletTexture(this.scene)).setDepth(9e5);
      this.fx.anim(0.45 + Math.random() * 0.35, (t) => {
        img.setPosition(hand.x + (x - hand.x) * t, hand.y + (y - hand.y) * t - Math.sin(t * Math.PI) * 36);
      }).then(() => {
        img.setDepth(DEPTH + 1);
        this.fx.ring(x, y, 8, 0.5, 0.7);
        audio.plop(0.1);
        this.foods.push({ x, y, img, age: 0 });
      });
    }
  }

  /** Cá bay vòng cung từ tay xuống nước. Trả về chỗ nó rơi. */
  async dropIn(from, itemCode) {
    const at = this.waterNear(from.x, from.y);
    await this.fx.leap(itemTexture(this.scene, itemCode, this.data), { x: from.x, y: from.y - 26 }, at, { height: 46, seconds: 0.62, dive: true, endScale: 0.36 });
    this.splash(at.x, at.y, 0.8);
    return at;
  }

  splash(x, y, power = 0.6) {
    this.fx.crown(x, y, power);
    audio.plunge(power);
  }

  /** Một con cá nhảy khỏi mặt nước. */
  async jump(e) {
    const { swim } = e;
    let to = { x: swim.x + Math.cos(swim.heading) * 34, y: swim.y + Math.sin(swim.heading) * 34 };
    if (this.water.dist(to.x, to.y) < 18) {
      const g = this.water.grad(swim.x, swim.y);
      to = { x: swim.x + g.x * 30, y: swim.y + g.y * 30 };
    }
    e.hidden = true;
    this.fx.spray(swim.x, swim.y, { count: 8, speed: 80 });
    this.fx.ring(swim.x, swim.y, 16);
    audio.plop();
    await this.fx.leap(itemTexture(this.scene, `fish_${e.info.fish_id}`, this.data), swim, to, { height: 30, seconds: 0.75, scale: swim.length / 58 });
    e.hidden = false;
    e.fade = 0.2;
    swim.moveTo(to.x, to.y);
    this.splash(to.x, to.y, 0.5);
  }

  /* ---------- Vòng lặp ---------- */

  /**
   * @param {number} dt giây
   * @param {{x: number, y: number, running: boolean}|null} [player]
   */
  update(dt, player = null) {
    if (this.water.empty) return;
    // Ao ngoài màn hình thì không tính gì cả
    const v = this.scene.cameras.main.worldView;
    const b = this.water.bounds;
    if (v.right < b.x || v.x > b.x + b.w || v.bottom < b.y || v.y > b.y + b.h) return;
    this.time += dt;
    const night = Boolean(this.env.night?.());
    const rain = Boolean(this.env.rain?.());
    if (this.curious && this.time > this.curious.until) this.curious = null;
    if (rain && this.time > this.rainAt) {
      this.rainAt = this.time + 0.14;
      const p = this.water.randomPoint();
      this.fx.ring(p.x, p.y, rand(4, 8), 0.6, 0.55);
    }

    const list = [...this.entries.values()];
    const fish = list.map((e) => e.swim);
    if (player?.running) {
      for (const s of fish) if (Math.hypot(s.x - player.x, s.y - player.y) < SCARE_PX) s.startle(player.x, player.y);
    }
    const ctx = {
      fish,
      foods: this.foods,
      curious: this.curious,
      night,
      rain,
      onEat: (s) => {
        this.fx.ring(s.x, s.y, 12, 0.6);
        this.fx.spray(s.x, s.y, { count: 3, speed: 45 });
        audio.munch();
      },
    };
    for (const e of list) {
      if (!e.hidden) e.swim.update(dt, ctx);
      e.fade = Math.min(1, e.fade + dt * 1.2);
      this.draw(e, night);
    }

    this.foods = this.foods.filter((f) => {
      f.age += dt;
      f.img.setAlpha(Math.min(1, PELLET_SECONDS - f.age));
      if (!f.eaten && f.age < PELLET_SECONDS) return true;
      f.img.destroy();
      return false;
    });

    this.jumpIn -= dt * (rain ? 1.6 : 1);
    if (this.jumpIn <= 0) {
      this.jumpIn = rand(10, 24);
      const able = list.filter((e) => !e.swim.still && !e.hidden && e.swim.length < 48 && !['ray', 'eel'].includes(e.swim.styleId));
      if (able.length) this.jump(able[Math.floor(Math.random() * able.length)]);
    }
  }

  draw(e, night) {
    const { swim, fade } = e;
    const { x, y, z } = swim;
    if (e.shell) {
      e.shell.setPosition(x, y).setScale(e.scale, e.scale * (1 + Math.sin(this.time * 1.4 + swim.seed) * 0.05)).setAlpha(0.9 * fade);
      return;
    }
    // Lặn sâu: nhỏ lại, ngả xanh, mờ đi; bóng dưới đáy gần thân hơn
    const shown = !e.hidden;
    const scale = 1 - z * 0.18;
    const tint = depthTint(z);
    const alpha = (0.97 - z * 0.3) * fade;
    const depth = DEPTH - z * 2;
    e.rope.setVisible(shown).setPosition(x, y).setScale(scale).setAlpha(alpha).setDepth(depth).setColors(tint).setDirty();
    e.shadow.setVisible(shown).setPosition(x + 2, y + 10 - z * 5).setScale(scale * 0.92).setAlpha((0.16 + z * 0.1) * fade).setDirty();
    const pts = swim.body.points;
    if (e.fins) {
      const ang = Math.atan2(pts[1].y - pts[3].y, pts[1].x - pts[3].x);
      const flap = Math.sin(this.time * Math.PI * 2 * swim.style.fin_beat) * 0.45;
      e.fins.forEach((img, i) => {
        const side = i ? 1 : -1;
        const out = e.halfWidth * 0.85 * side;
        img.setVisible(shown)
          .setPosition(x + (pts[2].x - Math.sin(ang) * out) * scale, y + (pts[2].y + Math.cos(ang) * out) * scale)
          .setRotation(ang + side * (2 + flap)).setScale(scale).setTint(tint).setAlpha(alpha).setDepth(depth - 0.1);
      });
    }
    if (e.glow) {
      const want = night && shown ? 0.34 + 0.08 * Math.sin(this.time * 1.7 + swim.seed) : 0;
      e.glow.setPosition(x + pts[3].x, y + pts[3].y).setAlpha(e.glow.alpha + (want - e.glow.alpha) * 0.05);
    }
    e.sparks?.forEach(({ joint, seed, img }) => {
      const twinkle = Math.max(0, Math.sin(this.time * 2.4 + seed * 2.1));
      img.setVisible(shown)
        .setPosition(x + pts[joint].x * scale + Math.sin(seed * 9) * 4, y + pts[joint].y * scale + Math.cos(seed * 7) * 4)
        .setAlpha(twinkle * 0.9 * (1 - z * 0.5)).setScale(0.08 + twinkle * 0.14);
    });
  }
}
