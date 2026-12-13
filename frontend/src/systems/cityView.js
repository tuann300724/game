// Những thứ chuyển động và đổi theo giờ ở Thành phố Mây Xanh: nhà mờ khi che nhân vật, đèn cửa sổ,
// biển hiệu, màn hình quảng cáo, đèn lồng, mặt đường ướt, tuyết trên mái. Chỉ vẽ phần trong khung hình.
import { audio } from './audio.js';
import { shopWindows } from './cityArt.js';
import { CityLife } from './cityLife.js';
import { adTexture, lanternString, screenTexture, snowCap } from './cityTowers.js';
import { Fireworks } from './fireworks.js';
import { hash } from './pixelKit.js';
import { glowTexture, reducedMotion } from './waterFx.js';

const HIDDEN_ALPHA = 0.3; // nhà che nhân vật còn mờ chừng này
const BODY_W = 12;
const CULL_MS = 150;
const CULL_PAD = 96;
const GLOW_DEPTH = 9.6e5;
const WARM = ['#ffe9a8', '#ffdf90', '#fff3c8', '#ffd58a'];
const COOL = ['#d8f0ff', '#fff3c8', '#c4e4ff'];
const NEON = [0xff7fb0, 0x7fd4ff, 0xffd35c, 0xb892ff, 0x8ff0c0];
const PARK_ZONE = 'city_park';

export class CityView {
  /**
   * @param {Phaser.Scene} scene
   * @param {object} world data/city.json
   * @param {object} life data/city_life.json
   * @param {{facades: object[], glows: object[], statics: object[]}} built kết quả buildWorld
   * @param {{env: import('./environment.js').EnvironmentClock, bubbles: () => boolean}} opts
   */
  constructor(scene, world, life, built, opts) {
    this.scene = scene;
    this.world = world;
    this.env = opts.env;
    this.cfg = life.windows;
    this.s = world.tile_size;
    this.facades = built.facades;
    this.calm = reducedMotion();
    const before = new Set(scene.children.list);
    this.buildScreen();
    this.buildLanterns();
    this.sky = { dark: 0, wet: 0, hour: 12, raining: false };
    for (const f of this.facades) {
      f.alpha = 1;
      f.extra ??= [];
      this.buildLights(f);
    }
    this.buildWetRoad(built.glows);
    // Cảnh tĩnh (của bản đồ và vừa dựng ở trên): ngoài khung hình thì khỏi vẽ.
    // Không được lấy cả cảnh: nhân vật đã có sẵn trong đó, đi xa chỗ xuất hiện là bị ẩn theo
    const mine = scene.children.list.filter((o) => o.type === 'Image' && !before.has(o));
    this.statics = [...built.statics, ...mine].map((o) => ({ o, box: o.getBounds() }));
    this.cullAt = 0;
    this.slowAt = 0;
    this.streetAt = 0;
    this.life = new CityLife(scene, life, world, opts);
    // Pháo hoa trên nóc tháp, dưới phố cũng thấy
    this.show = life.tower.fireworks;
    const { img } = this.facades.find((f) => f.def.name === life.tower.building);
    this.showArea = { x: img.x - 130, y: img.y - img.height - 60, w: 260, h: 70, from: img.y - img.height };
    this.fireworks = new Fireworks(scene, { depth: GLOW_DEPTH + 1 });
    scene.events.once('shutdown', () => audio.city(0));
  }

  /** Lớp đèn cửa sổ và viền biển hiệu của một tòa nhà. */
  buildLights(f) {
    const { img, def } = f;
    const left = img.x - img.width * img.originX;
    const top = img.y - img.height;
    const windows = f.art?.windows ?? shopWindows.get(def.name);
    if (windows) {
      const key = `lit_${def.name}`;
      if (this.scene.textures.exists(key)) this.scene.textures.remove(key);
      const tex = this.scene.textures.createCanvas(key, img.width, img.height);
      tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
      const seed = def.x * 7 + def.y;
      f.lit = { tex, on: new Uint8Array(windows.length), windows, seed, cool: def.style === 'glass', shop: !f.art };
      f.extra.push(this.scene.add.image(left, top, key).setOrigin(0).setDepth(img.depth + 0.1));
      // Tầng trên sáng xuyên lớp phủ đêm; tầng dưới thì không, kẻo lóa lên người đứng trước nhà
      const low = !f.art ? 66 : f.tag ? 50 : 96;
      f.bloom = this.scene.add.image(left, top, key).setOrigin(0).setCrop(0, 0, img.width, img.height - low).setDepth(GLOW_DEPTH).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
    }
    // Biển hiệu đổi màu: cửa hàng và khách sạn
    if (def.style === 'city' || def.style === 'hotel' || def.style === 'cloud') {
      const y = def.style === 'city' ? img.y - 62 : top + (def.style === 'hotel' ? 60 : 40);
      const x = def.style === 'hotel' ? left + img.width - 14 : left + img.width / 2;
      const glow = this.scene.add.image(x, y, glowTexture(this.scene)).setDepth(GLOW_DEPTH).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
      if (def.style === 'city') glow.setScale(img.width / 60, 0.9);
      else glow.setScale(1.1, def.style === 'hotel' ? 2.4 : 1.2);
      f.neon = glow;
    }
  }

  /** Mặt đường bóng nước: tấm phủ xanh và vệt đèn loang dưới chân cột. */
  buildWetRoad(glows) {
    const s = this.s;
    this.wetG = this.scene.add.graphics().setDepth(-70).setAlpha(0);
    this.wetG.fillStyle(0x39508f, 0.3);
    for (const r of this.world.roads) {
      const len = (r.to - r.from) * s;
      if (r.dir === 'h') this.wetG.fillRect(r.from * s, r.at * s, len, r.size * s);
      else this.wetG.fillRect(r.at * s, r.from * s, r.size * s, len);
    }
    const onRoad = (x, y) => 'azZ'.includes(this.world.rows[Math.floor(y / s)]?.[Math.floor(x / s)] ?? '-');
    this.streaks = glows.map((g) => {
      // Đèn gần đường thì vệt sáng đổ xuống mặt đường phía trước hoặc phía sau nó
      const y = [g.y + 100, g.y + 76, g.y - 8].find((v) => onRoad(g.x, v));
      return y && this.scene.add.image(g.x, y, glowTexture(this.scene)).setScale(0.55, 1.5).setTint(0xffdf9a).setDepth(-65).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
    }).filter(Boolean);
  }

  /** Cửa sổ nào đang sáng: mỗi ô có giờ bật, giờ tắt riêng nên cả phố lên đèn dần từng ô. */
  lightWindows(f, hour) {
    const { lit } = f;
    const c = this.cfg;
    let changed = false;
    const ctx = lit.tex.getContext();
    lit.windows.forEach(([x, y, w, h], i) => {
      const a = hash(i, lit.seed, 81);
      const b = hash(i, lit.seed, 82);
      const from = c.on_from + (lit.shop ? a * 0.6 : a * c.on_spread);
      const to = c.off_from + b * c.off_spread;
      const late = hour < 12 ? hour + 24 : hour;
      const used = lit.shop || hash(i, lit.seed, 83) < 0.82; // vài nhà đi vắng
      const on = used && ((late >= from && late < to) || (b < c.all_night && (late >= from && late < 24 + c.morning[1])) || (a < 0.25 && hour >= c.morning[0] && hour < c.morning[1])) ? 1 : 0;
      if (on === lit.on[i]) return;
      lit.on[i] = on;
      changed = true;
      ctx.clearRect(x, y, w, h);
      if (!on) return;
      const colors = lit.cool ? COOL : WARM;
      ctx.fillStyle = colors[Math.floor(hash(i, lit.seed, 84) * colors.length)];
      ctx.globalAlpha = lit.shop ? 0.55 : 1;
      ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 1;
    });
    if (changed) lit.tex.refresh();
  }

  /** Việc không cần làm mỗi khung hình: đèn, tuyết, tiếng phố. */
  slow(time, pos) {
    const { env, sky } = this;
    if (!env.ready) return;
    sky.hour = env.hour();
    sky.raining = env.raining;
    const dark = { night: 1, dusk: 0.6, dawn: 0.35 }[env.phase().id] ?? 0;
    sky.darkTo = dark;
    const snowy = env.base.season?.id === 'winter';
    for (const f of this.facades) {
      if (f.lit) this.lightWindows(f, sky.hour);
      if (snowy && !f.snow) {
        f.snow = this.scene.add.image(f.img.x - f.img.width * f.img.originX, f.img.y - f.img.height, snowCap(this.scene, f.img.texture.key)).setOrigin(0).setDepth(f.img.depth + 0.2).setAlpha(f.alpha);
        f.extra.push(f.snow);
      }
      f.snow?.setVisible(snowy);
    }
    const s = this.s;
    const zone = this.world.zones.find((z) => pos.x / s >= z.x && pos.x / s < z.x + z.w && pos.y / s >= z.y && pos.y / s < z.y + z.h);
    const level = (zone?.id === PARK_ZONE ? 0.3 : 1) * (sky.hour >= 23 || sky.hour < 5 ? 0.5 : 1);
    if (audio.ctx) {
      audio.city(level);
      if (time > this.streetAt) {
        if (this.streetAt) audio.street(level);
        this.streetAt = time + 9000 + Math.random() * 14000;
      }
    }
  }

  buildScreen() {
    const a = this.world.ad_screen;
    if (!a) return;
    const w = a.w * this.s;
    const bottom = (a.y + a.h) * this.s;
    const img = this.scene.add.image(a.x * this.s, bottom, screenTexture(this.scene, w)).setOrigin(0, 1).setDepth(bottom);
    const top = bottom - img.height;
    this.ad = this.scene.add.image(a.x * this.s + 5, top + 5, adTexture(this.scene, w, 0)).setOrigin(0).setDepth(bottom + 0.1);
    this.facades.push({ def: a, img, tag: null, extra: [this.ad] });
  }

  buildLanterns() {
    this.bulbs = [];
    for (const l of this.world.lanterns ?? []) {
      const { key, bulbs } = lanternString(this.scene, Math.round((l.x1 - l.x0) * this.s));
      const y = l.y * this.s;
      this.scene.add.image(l.x0 * this.s, y - 52, key).setOrigin(0).setDepth(y);
      for (const [x, by, c] of bulbs) this.bulbs.push({
        x,
        glow: this.scene.add.image(l.x0 * this.s + x, y - 44 + by, glowTexture(this.scene)).setScale(0.9).setTint([0xff7a6a, 0xffb84d, 0xff9fc8][c]).setDepth(GLOW_DEPTH).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0),
      });
    }
  }

  /** Nhân vật đứng sau nhà nào thì nhà đó mờ đi. */
  fade(pos, dt) {
    for (const f of this.facades) {
      const { img } = f;
      const left = img.x - img.width * img.originX;
      const top = img.y - img.height;
      const behind = pos.y < img.y && pos.y > top && pos.x + BODY_W > left && pos.x - BODY_W < left + img.width;
      const target = behind ? HIDDEN_ALPHA : 1;
      if (f.alpha === target) continue;
      f.alpha = Math.abs(target - f.alpha) < 0.02 ? target : f.alpha + (target - f.alpha) * Math.min(1, dt * 9);
      for (const o of [img, f.tag, ...f.extra]) o?.setAlpha(f.alpha);
    }
  }

  near({ x, y, w, h }) {
    const v = this.scene.cameras.main.worldView;
    return x + w > v.x && x < v.right && y + h > v.y && y < v.bottom;
  }

  cull() {
    const v = this.scene.cameras.main.worldView;
    const r = v.right + CULL_PAD;
    const b = v.bottom + CULL_PAD;
    for (const { o, box } of this.statics) o.setVisible(box.right > v.x - CULL_PAD && box.x < r && box.bottom > v.y - CULL_PAD && box.y < b);
  }

  /** @param {{x: number, y: number}[]} players mọi người chơi đang thấy, mình đứng đầu */
  update(time, dt, players) {
    const [pos] = players;
    const { sky } = this;
    this.fade(pos, dt);
    if (time > this.slowAt) {
      this.slowAt = time + 500;
      this.slow(time, pos);
    }
    const k = Math.min(1, dt * 0.8);
    sky.dark += ((sky.darkTo ?? 0) - sky.dark) * k;
    sky.wet += (this.env.wetness() - sky.wet) * k; // tạnh mưa rồi đường còn bóng nước một lúc
    this.wetG.setAlpha(sky.wet).setVisible(sky.wet > 0.02);
    const beat = this.calm ? 0 : Math.floor(time / 1400);
    for (const f of this.facades) f.bloom?.setAlpha(sky.dark * 0.5 * f.alpha);
    for (const [i, f] of this.facades.entries()) f.neon?.setAlpha(sky.dark * 0.55 * f.alpha).setTint(NEON[(beat + i) % NEON.length]);
    for (const b of this.bulbs) b.glow.setAlpha(sky.dark * (this.calm ? 0.55 : 0.48 + Math.sin(time / 700 + b.x) * 0.1));
    for (const l of this.streaks) l.setAlpha(sky.wet * (0.12 + sky.dark * 0.6));
    this.life.update(time, players, sky);
    if (this.env.ready && this.near(this.showArea)) this.fireworks.runShow(this.show, sky.hour, this.showArea);
    this.fireworks.update(dt);
    if (time > this.cullAt) {
      this.cullAt = time + CULL_MS;
      this.cull();
    }
    const ad = Math.floor(time / 4000);
    if (this.ad && ad !== this.adIndex) {
      this.adIndex = ad;
      this.ad.setTexture(adTexture(this.scene, this.world.ad_screen.w * this.s, ad));
    }
  }
}
