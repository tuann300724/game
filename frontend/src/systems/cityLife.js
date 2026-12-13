// Vẽ xe cộ, đèn giao thông và người đi đường của thành phố. Phần tính toán nằm ở cityTraffic.js.
import { CHIBI_ORIGIN_Y, CHIBI_SCALE, ensureChibiTexture, ensureEmoteAnim, idleFrame, sitFrame } from './chibi.js';
import { umbrellaTexture, vehicleTexture } from './cityArt.js';
import { Traffic, signalAt, walkerAt } from './cityTraffic.js';
import { trafficLightTexture } from './cityTowers.js';
import { speechBubble } from './remotePlayers.js';
import { serverNow } from './serverTime.js';
import { glowTexture } from './waterFx.js';

const GLOW_DEPTH = 9.6e5; // trên lớp phủ đêm, như đèn đường
const LAMP = { red: 0xff5a5a, amber: 0xffc94d, green: 0x6fe08a };
const LAMP_Y = { red: 0, amber: 8, green: 16 };
const PAD = 120;

/** Chùm sáng đèn pha, chiếu sang phải. */
function beamTexture(scene) {
  if (scene.textures.exists('city_beam')) return 'city_beam';
  const tex = scene.textures.createCanvas('city_beam', 96, 56);
  const ctx = tex.getContext();
  const g = ctx.createRadialGradient(0, 28, 4, 0, 28, 94);
  g.addColorStop(0, 'rgba(255,244,200,0.85)');
  g.addColorStop(0.5, 'rgba(255,236,170,0.3)');
  g.addColorStop(1, 'rgba(255,230,150,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, 22);
  ctx.lineTo(96, 2);
  ctx.lineTo(96, 54);
  ctx.lineTo(0, 34);
  ctx.fill();
  tex.refresh();
  return 'city_beam';
}

export class CityLife {
  /**
   * @param {Phaser.Scene} scene
   * @param {object} cfg data/city_life.json
   * @param {object} world data/city.json
   * @param {{env: object, bubbles: () => boolean}} opts
   */
  constructor(scene, cfg, world, opts) {
    this.scene = scene;
    this.cfg = cfg;
    this.world = world;
    this.opts = opts;
    this.s = world.tile_size;
    this.traffic = new Traffic(cfg, world);
    const add = scene.add;
    this.cars = this.traffic.cars.map((car) => ({
      car,
      img: add.image(0, 0, vehicleTexture(scene, car.kind, car.seed, 'side')).setOrigin(0.5, 1).setVisible(false),
      mirror: add.image(0, 0, vehicleTexture(scene, car.kind, car.seed, 'side')).setOrigin(0.5, 1).setFlipY(true).setDepth(-60).setVisible(false),
      beam: car.kind === 'bike' ? null : add.image(0, 0, beamTexture(scene)).setOrigin(0, 0.5).setDepth(GLOW_DEPTH).setBlendMode(Phaser.BlendModes.ADD).setVisible(false),
    }));
    this.lights = this.traffic.junctions.flatMap((j) => {
      const post = (axis, x, y) => {
        const img = add.image(x, y, trafficLightTexture(scene)).setOrigin(0.5, 1).setDepth(y);
        const dot = add.image(x, y - 53, glowTexture(scene)).setScale(0.22).setDepth(y + 0.1);
        const glow = add.image(x, y - 53, glowTexture(scene)).setScale(0.8).setDepth(GLOW_DEPTH).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
        return { j, axis, img, dot, glow, x, y };
      };
      const right = (j.x + j.w) * this.s + 10;
      return [post('h', right, j.y * this.s - 3), post('v', j.x * this.s - 10, (j.y + j.h) * this.s + 22)];
    });
    this.walkers = cfg.walkers.map((def, i) => {
      const look = { ...def.look };
      return {
        def: { ...def, path: def.path },
        look,
        key: null,
        i,
        x: 0,
        y: 0,
        alpha: 1,
        greetAt: 0,
        umbrella: null,
      };
    });
    this.people = [];
  }

  inView(x, y) {
    const v = this.scene.cameras.main.worldView;
    return x > v.x - PAD && x < v.right + PAD && y > v.y - PAD && y < v.bottom + PAD;
  }

  /**
   * @param {{x: number, y: number}[]} players người chơi (mình đứng đầu)
   * @param {{dark: number, wet: number, hour: number, raining: boolean}} sky
   */
  update(time, players, sky) {
    const t = serverNow() / 1000;
    this.updateWalkers(time, t, players[0], sky);
    const people = [...players, ...this.people];
    this.traffic.update(t, people);
    for (const c of this.cars) this.drawCar(c, sky);
    for (const l of this.lights) {
      const seen = this.inView(l.x, l.y);
      for (const o of [l.img, l.dot, l.glow]) o.setVisible(seen);
      if (!seen) continue;
      const color = signalAt(this.cfg.signal, l.j, t)[l.axis];
      const y = l.y - 53 + LAMP_Y[color];
      l.dot.setPosition(l.x, y).setTint(LAMP[color]);
      l.glow.setPosition(l.x, y).setTint(LAMP[color]).setAlpha(0.25 + sky.dark * 0.6);
    }
  }

  drawCar(c, sky) {
    const { car, img, mirror, beam } = c;
    const seen = this.inView(car.x, car.y);
    car.visible = seen;
    img.setVisible(seen);
    mirror.setVisible(seen && sky.wet > 0.05);
    beam?.setVisible(seen && sky.dark > 0.1);
    if (!seen) return;
    const view = car.dx ? 'side' : car.dy > 0 ? 'down' : 'up';
    if (c.view !== view) {
      c.view = view;
      const key = vehicleTexture(this.scene, car.kind, car.seed, view);
      img.setTexture(key);
      mirror.setTexture(key);
    }
    const bottom = Math.round(car.dx ? car.y + 12 : car.y + img.height / 2);
    const x = Math.round(car.x);
    img.setPosition(x, bottom).setFlipX(car.dx < 0).setDepth(car.dx ? bottom - 2 : car.y + img.height / 2 - 6);
    if (mirror.visible) mirror.setPosition(x, bottom + img.height - 6).setFlipX(car.dx < 0).setAlpha(0.2 * sky.wet);
    if (beam?.visible) {
      const reach = car.dx ? img.width / 2 - 4 : 0;
      beam.setPosition(x + car.dx * reach, car.dx ? bottom - 16 : car.dy > 0 ? bottom - 18 : bottom - img.height + 8)
        .setAngle(car.dx > 0 ? 0 : car.dx < 0 ? 180 : car.dy > 0 ? 90 : -90)
        .setAlpha(sky.dark * 0.8);
    }
  }

  updateWalkers(time, t, me, sky) {
    this.people.length = 0;
    const { greet } = this.cfg;
    for (const w of this.walkers) {
      const { hours } = w.def;
      const out = !hours || (sky.hour >= hours[0] && sky.hour < hours[1]);
      w.alpha += ((out ? 1 : 0) - w.alpha) * 0.04;
      const p = walkerAt(w.def, t, this.s);
      w.x = p.x;
      w.y = p.y;
      if (w.alpha < 0.05) {
        this.show(w, false);
        continue;
      }
      this.people.push(w);
      const seen = this.inView(p.x, p.y);
      this.show(w, seen);
      if (!seen) continue;
      if (!w.sprite) {
        w.key = ensureChibiTexture(this.scene, w.look);
        w.sprite = this.scene.add.sprite(0, 0, w.key, idleFrame('down')).setOrigin(0.5, CHIBI_ORIGIN_Y).setScale(CHIBI_SCALE);
      }
      const near = Math.hypot(me.x - p.x, me.y - p.y) < greet.reach_px;
      if (near && time > w.greetAt && this.opts.bubbles()) this.greet(w, time, sky);
      const { sprite } = w;
      const waving = time < (w.waveUntil ?? 0) && p.act === 'look';
      if (waving) {
        const anim = ensureEmoteAnim(this.scene, w.look, 'wave');
        if (sprite.anims.currentAnim?.key !== anim || !sprite.anims.isPlaying) sprite.play(anim);
      } else if (p.act === 'walk') {
        const anim = `${w.key}_walk_${p.facing}`;
        if (sprite.anims.currentAnim?.key !== anim || !sprite.anims.isPlaying) sprite.play(anim);
      } else {
        sprite.anims.stop();
        sprite.setTexture(w.key, p.act === 'sit' ? sitFrame('down') : idleFrame(p.facing));
      }
      const sit = p.act === 'sit' ? 10 : 0;
      sprite.setPosition(p.x, p.y).setDepth(p.y + sit).setAlpha(w.alpha);
      if (sky.raining && !w.umbrella) w.umbrella = this.scene.add.image(0, 0, umbrellaTexture(this.scene, w.i)).setOrigin(0.5, 1);
      w.umbrella?.setVisible(sky.raining).setPosition(p.x + 3, p.y - 22).setDepth(p.y + sit + 0.5).setAlpha(w.alpha);
      w.bubble?.setPosition(p.x, p.y - (sky.raining ? 72 : 56));
    }
  }

  show(w, on) {
    w.sprite?.setVisible(on);
    if (!on) w.umbrella?.setVisible(false);
    w.bubble?.setVisible(on);
  }

  greet(w, time, sky) {
    const { greet } = this.cfg;
    w.greetAt = time + greet.cooldown_seconds * 1000;
    w.waveUntil = time + greet.bubble_seconds * 1000;
    const pool = sky.raining ? greet.rain_lines : sky.dark > 0.4 && Math.random() < 0.5 ? greet.night_lines : greet.lines;
    w.bubble = speechBubble(this.scene, pool[Math.floor(Math.random() * pool.length)]);
    this.scene.time.delayedCall(greet.bubble_seconds * 1000, () => {
      w.bubble?.destroy();
      w.bubble = null;
    });
  }
}
