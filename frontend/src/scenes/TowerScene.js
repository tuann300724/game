// Tháp Mây: thang máy lên sân thượng, ngắm toàn cảnh thành phố và bắn pháo hoa.
// Chạy chồng lên thành phố (cảnh kia tạm dừng). Với server, nhân vật vẫn đứng trước cửa tháp.
import { audio } from '../systems/audio.js';
import { CHIBI_ORIGIN_Y, CHIBI_SCALE, ensureChibiTexture, idleFrame, lookOf } from '../systems/chibi.js';
import { lanternString } from '../systems/cityTowers.js';
import { Breeze } from '../systems/breeze.js';
import { DayNight } from '../systems/dayNight.js';
import { Fireworks } from '../systems/fireworks.js';
import { MoveInput } from '../systems/input.js';
import { isTouchDevice } from '../systems/joystick.js';
import { Pix, bayer, hash, mix, noise, pixTexture, ramp } from '../systems/pixelKit.js';
import { propTexture } from '../systems/pixelProps.js';
import { floorPix } from '../systems/roomArt.js';
import { attachTeleport } from '../systems/teleport.js';
import { vitals } from '../systems/vitals.js';
import { glowTexture, reducedMotion } from '../systems/waterFx.js';
import { createActionButton } from '../ui/actionButton.js';
import { h, mountForScene } from '../ui/dom.js';

const W = 960;
const H = 420;
const FLOOR = 326; // mép sân thượng
const HORIZON = 176;
const SPEED = 120;
const LIFT_X = 70;
const LIFT_MS = 2400;
const SHOT_MS = 700;

/** Màu trời [đỉnh, giữa, chân trời], nước, dãy nhà xa/gần, nhà sáng đèn bao nhiêu phần. */
const LOOKS = {
  day: { sky: ['#7cc4f2', '#b3e1fa', '#fdeef4'], sea: '#7cc9e4', far: '#b9c9e6', near: '#93a6d0', lit: 0 },
  dawn: { sky: ['#8fa8e0', '#f6c1cf', '#ffe6c0'], sea: '#a9c3e0', far: '#c3b2d4', near: '#9c8dbb', lit: 0.15 },
  dusk: { sky: ['#5b62b0', '#ee8fa6', '#ffd08a'], sea: '#c08fb0', far: '#9a7fae', near: '#6c5a92', lit: 0.45 },
  night: { sky: ['#141a42', '#2b2f6b', '#5a4c8a'], sea: '#2c3a72', far: '#3a3d74', near: '#262a58', lit: 0.6 },
};

/** Toàn cảnh vẽ một lần cho mỗi buổi trong ngày. */
function viewPix(look) {
  const p = new Pix(W, FLOOR + 12);
  const [top, mid, low] = look.sky;
  const shade = (t) => (t < 0.55 ? mix(top, mid, t / 0.55) : mix(mid, low, (t - 0.55) / 0.45));
  const bands = Array.from({ length: 19 }, (_, i) => shade(i / 18));
  p.area(0, 0, W, HORIZON, (x, y) => bands[Math.min(18, Math.floor((y / HORIZON) * 18 + bayer(x, y)))]);
  const night = look === LOOKS.night;
  if (night) {
    for (let i = 0; i < 170; i++) {
      const [x, y] = [Math.floor(hash(i, 1) * W), Math.floor(hash(i, 2) ** 1.6 * (HORIZON - 30))];
      p.set(x, y, hash(i, 3) > 0.3 ? '#cdd4ff' : '#fff6cf');
      if (i % 17 === 0) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) p.set(x + dx, y + dy, '#8f97d8');
    }
    p.ball(700, 46, 19, 19, { h: '#fffdf0', l: '#fff6d2', b: '#f6e8b8', d: '#e3d09a', o: '#f6e8b8' }, false);
  } else {
    const y = { day: 44, dawn: 138, dusk: 142 }[Object.keys(LOOKS).find((k) => LOOKS[k] === look)];
    p.ball(look === LOOKS.dawn ? 250 : 700, y, 18, 18, { h: '#fffbe0', l: '#ffefb0', b: '#ffe08a', d: '#ffcf78', o: '#ffe08a' }, false);
  }
  // Núi xa, mặt biển lấp lánh, hai hòn đảo
  const hill = mix(look.far, low, 0.45);
  p.area(0, HORIZON - 46, W, 46, (x, y) => (HORIZON - y < noise(x, 0, 90, 5) * 44 - 4 ? hill : null));
  p.area(0, HORIZON, W, 60, (x, y) => (hash(x >> 2, y, 9) > 0.965 ? mix(look.sea, '#ffffff', 0.5) : y === HORIZON ? mix(look.sea, '#ffffff', 0.35) : look.sea));
  for (const [cx, r] of [[180, 34], [520, 22]]) {
    p.area(cx - r, HORIZON - 4, r * 2, 10, (x, y) => (((x - cx) / r) ** 2 + ((y - HORIZON - 1) / 5) ** 2 < 1 ? mix('#8fd08a', look.far, 0.45) : null));
    p.ball(cx - 6, HORIZON - 8, 8, 6, ramp(mix('#f4a6c0', look.far, 0.35)), false);
  }
  // Ba dãy nhà, càng gần càng cao và đậm
  [[214, 26, 22, 0.15], [246, 44, 32, 0.5], [290, 66, 46, 1]].forEach(([base, rise, width, near], row) => {
    const tone = mix(look.far, look.near, near);
    for (let x = -10, i = 0; x < W; i++) {
      const w = Math.round(width * (0.7 + hash(i, row, 11) * 0.8));
      const y0 = base - Math.round(rise * (0.35 + hash(i, row, 12) * 0.75));
      const r = ramp(mix(tone, ['#f4a6c0', '#8fc4f0', '#ffd79a', '#b5a0e0'][Math.floor(hash(i, row, 13) * 4)], night ? 0.08 : 0.2));
      p.box(x, y0, w, p.h - y0 + 2, { ...r, o: mix(r.b, '#3a2148', 0.25) });
      if (hash(i, row, 14) > 0.6) p.area(x + (w >> 1), y0 - 8, 1, 8, r.o);
      if (hash(i, row, 15) > 0.7) p.area(x + 4, y0 - 4, w - 8, 4, mix('#7cc878', tone, 0.4));
      const step = row + 4;
      for (let wy = y0 + 5; wy < base + 40; wy += step + 1) {
        for (let wx = x + 4; wx < x + w - 4; wx += step) {
          const on = hash(wx, wy, 16) < look.lit;
          p.area(wx, wy, row > 0 ? 2 : 1, row > 1 ? 3 : 2, on ? ['#ffe9a8', '#ffd58a', '#fff6d8'][Math.floor(hash(wx, wy, 17) * 3)] : mix(r.b, night ? '#0f1438' : '#ffffff', 0.25));
        }
      }
      x += w + Math.floor(hash(i, row, 18) * 4);
    }
  });
  return p;
}

const cloudTexture = (scene) => pixTexture(scene, 'tower_cloud', () => {
  const p = new Pix(120, 40);
  const r = { h: '#ffffff', l: '#ffffff', b: '#f3f1fb', d: '#dcd9ef', o: '#ffffff' };
  for (const [x, y, rx, ry] of [[30, 26, 24, 10], [86, 27, 26, 9], [58, 19, 26, 15]]) p.ball(x, y, rx, ry, r, false);
  return p;
});

const railTexture = (scene) => pixTexture(scene, 'tower_rail', () => {
  const p = new Pix(W, 26);
  const steel = ramp('#f2eef8');
  for (let x = 0; x < W; x += 12) p.area(x, 4, 2, 20, (ix) => (ix === x ? steel.b : steel.d));
  for (let x = 0; x < W; x += 96) p.box(x, 0, 6, 26, steel);
  return p.box(0, 2, W, 5, steel).area(0, 22, W, 3, steel.d);
});

const liftTexture = (scene) => pixTexture(scene, 'tower_lift', () => {
  const p = new Pix(72, 76);
  const wall = ramp('#cfc3ea');
  p.box(2, 6, 68, 68, wall).box(0, 0, 72, 10, ramp('#8f86c8'));
  p.box(16, 24, 40, 50, ramp('#f2eef8')).box(19, 27, 17, 47, ramp('#9fc4dc')).box(36, 27, 17, 47, ramp('#9fc4dc'));
  return p.box(26, 13, 20, 9, ramp('#4a3a5e')).area(34, 15, 4, 1, '#ffd76a').area(33, 16, 6, 1, '#ffd76a').area(32, 17, 8, 1, '#ffd76a');
});

export class TowerScene extends Phaser.Scene {
  constructor() {
    super('Tower');
  }

  /** @param {{building: object, env: import('../systems/environment.js').EnvironmentClock, onClose: () => void}} data */
  init(data) {
    this.building = data.building;
    this.env = data.env;
    this.onClose = data.onClose;
    this.warpOpts = { delivery: data.delivery, onJobCancelled: data.onJobCancelled };
    this.closing = false;
    this.shotAt = 0;
    this.actionAt = 0;
    this.lookId = null;
    this.fireworks = null;
  }

  create() {
    this.calm = reducedMotion();
    this.cfg = this.registry.get('gameData').city_life.tower.fireworks;
    this.cameras.main.setBackgroundColor('#141a42').setBounds(0, 0, W, H);
    this.view = this.add.image(0, 0, '__DEFAULT').setOrigin(0).setDepth(-100);
    this.buildTerrace();
    // Mây trôi ngang tầm mắt
    this.clouds = Array.from({ length: 7 }, (_, i) => this.add.image(hash(i, 1) * W, 60 + hash(i, 2) * 190, cloudTexture(this)).setDepth(-60 + i).setScale(1 + hash(i, 3)).setAlpha(0.75));
    this.pos = { x: LIFT_X, y: 372 };
    this.facing = 'down';
    const key = ensureChibiTexture(this, lookOf(this.registry.get('character'), vitals.mood, vitals.heavy));
    this.player = this.add.sprite(this.pos.x, this.pos.y, key, idleFrame('down')).setOrigin(0.5, CHIBI_ORIGIN_Y).setScale(CHIBI_SCALE);
    this.cameras.main.startFollow(this.player, false, 0.1, 0.1, 0, 110);
    // Thời tiết dùng lại lớp mưa, tuyết của thế giới; màu đêm thì toàn cảnh đã vẽ sẵn
    this.dayNight = new DayNight(this, { width: W, height: H, floor: FLOOR, breeze: new Breeze(this) }, { phase: () => ({ tint: '#ffffff', alpha: 0 }), weather: () => this.env.weather() });

    const exit = h('button', { type: 'button', class: 'btn btn-primary btn-small' }, 'Xuống phố');
    exit.addEventListener('click', () => this.close());
    const ui = mountForScene(this, h('div', { class: 'world-ui' },
      h('div', { class: 'shop-bar' }, h('span', { class: 'shop-bar-name' }, `🗼 ${this.building.name}`), h('span', { class: 'shop-bar-side' }, exit))));
    attachTeleport(this, { ...this.warpOpts, mount: (el) => exit.before(el), blocked: () => (this.riding || this.closing) && 'Đang đi thang máy, tới nơi đã nhé.' });
    this.moveInput = new MoveInput(this, ui);
    this.actionButton = createActionButton({ onPress: () => this.doAction(), keyHint: !isTouchDevice() });
    ui.append(this.actionButton.el);
    const press = (e) => !e.repeat && this.doAction();
    this.input.keyboard.on('keydown-E', press);
    this.input.keyboard.on('keydown-SPACE', press);
    this.input.keyboard.on('keydown-ESC', () => this.close());

    this.refreshLook();
    this.fit();
    this.scale.on('resize', this.fit, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.fit, this));
    this.rideLift(ui);
  }

  /** Thang máy đi lên: số tầng chạy rồi cửa mở ra sân thượng. Chạm để bỏ qua. */
  rideLift(ui) {
    const { floors } = this.building;
    const number = h('b', { class: 'lift-floor' }, '1');
    const lift = h('div', { class: 'lift' }, h('i', { class: 'lift-door' }), h('i', { class: 'lift-door' }), number);
    ui.append(lift);
    this.riding = true;
    const open = () => {
      if (!this.riding) return;
      this.riding = false;
      timer.remove();
      number.textContent = String(floors);
      lift.classList.add('open');
      audio.elevator();
      setTimeout(() => lift.remove(), this.calm ? 0 : 700);
    };
    let floor = 1;
    const timer = this.time.addEvent({
      delay: this.calm ? 1 : LIFT_MS / (floors - 1),
      repeat: floors - 2,
      callback: () => {
        floor += 1;
        number.textContent = String(floor);
        if (floor >= floors) open();
      },
    });
    lift.addEventListener('pointerdown', open);
  }

  buildTerrace() {
    const tiles = { pattern: 'checker', color: '#efe8f7', accent: '#dcd2ec' };
    this.add.image(0, FLOOR, pixTexture(this, 'tower_floor', () => floorPix(tiles, W, H - FLOOR))).setOrigin(0).setDepth(-20);
    this.add.image(0, FLOOR - 18, railTexture(this)).setOrigin(0).setDepth(-10);
    this.add.image(LIFT_X, FLOOR + 22, liftTexture(this)).setOrigin(0.5, 1).setDepth(-5);
    const prop = (type, x, y) => this.add.image(x, y, propTexture(this, type)).setOrigin(0.5, 1).setDepth(y);
    for (const x of [230, 420, 610, 800]) prop('bench', x, FLOOR + 22);
    for (const x of [325, 515, 705, 930]) prop('planter', x, FLOOR + 20);
    const { key, bulbs } = lanternString(this, 760);
    this.add.image(150, FLOOR - 46, key).setOrigin(0).setDepth(-4);
    this.glows = bulbs.map(([x, y, c]) => this.add.image(150 + x, FLOOR - 38 + y, glowTexture(this)).setScale(0.8).setTint([0xff7a6a, 0xffb84d, 0xff9fc8][c]).setBlendMode(Phaser.BlendModes.ADD).setDepth(900));
    this.dim = this.add.rectangle(0, FLOOR - 70, W, H, 0x2a2f6b, 1).setOrigin(0).setDepth(890);
  }

  /** Đổi toàn cảnh theo buổi trong ngày. */
  refreshLook() {
    const { id } = this.env.phase();
    if (id === this.lookId) return;
    this.lookId = id;
    this.view.setTexture(pixTexture(this, `tower_view_${id}`, () => viewPix(LOOKS[id] ?? LOOKS.day)));
    const dark = id === 'night' || id === 'dusk';
    for (const g of this.glows) g.setVisible(dark);
    // Sân thượng tối theo trời, giữ phần toàn cảnh đã có màu đêm
    this.dim.setVisible(dark).setAlpha(id === 'night' ? 0.28 : 0.12);
    for (const c of this.clouds) c.setTint(id === 'night' ? 0x5a5f9a : id === 'day' ? 0xffffff : 0xffd9d0).setAlpha(id === 'night' ? 0.4 : 0.75);
    this.fireworks?.destroy();
    this.fireworks = new Fireworks(this, { depth: -50, size: 78, night: dark });
  }

  fit() {
    const { width, height } = this.scale;
    this.cameras.main.setZoom(Math.ceil(Math.max(height / H, width / W) * 4) / 4);
  }

  doAction() {
    if (this.closing || this.riding) return;
    const a = this.findAction();
    if (a.kind === 'exit') this.close();
    else this.shoot();
  }

  findAction() {
    if (Math.abs(this.pos.x - LIFT_X) < 40 && this.pos.y < 366) return { kind: 'exit', icon: '🗼', label: 'Xuống phố' };
    return { kind: 'firework', icon: '🎆', label: 'Bắn pháo hoa' };
  }

  shoot() {
    if (this.time.now < this.shotAt) return;
    this.shotAt = this.time.now + SHOT_MS;
    audio.whoosh();
    const v = this.cameras.main.worldView;
    const x = Phaser.Math.Clamp(this.pos.x + (Math.random() - 0.5) * v.width * 0.6, v.x + 40, v.right - 40);
    this.fireworks.launch(x, Math.max(v.y + 60, 50) + Math.random() * 60, FLOOR);
  }

  update(time, delta) {
    if (this.closing) return;
    const dt = Math.min(delta, 50) / 1000;
    const v = this.riding ? { x: 0, y: 0 } : this.moveInput.vector();
    if (v.x || v.y) {
      const step = SPEED * vitals.speed * dt;
      this.pos.x = Phaser.Math.Clamp(this.pos.x + v.x * step, 20, W - 20);
      this.pos.y = Phaser.Math.Clamp(this.pos.y + v.y * step, FLOOR + 28, H - 12);
      this.facing = Math.abs(v.x) > Math.abs(v.y) ? (v.x > 0 ? 'right' : 'left') : v.y > 0 ? 'down' : 'up';
      this.player.play(`${this.player.texture.key}_walk_${this.facing}`, true);
    } else if (this.player.anims.isPlaying) {
      this.player.stop();
      this.player.setFrame(idleFrame(this.facing));
    }
    this.player.setPosition(this.pos.x, this.pos.y).setDepth(this.pos.y);
    if (!this.calm) {
      for (const [i, c] of this.clouds.entries()) {
        c.x += dt * (3 + i);
        if (c.x - c.displayWidth / 2 > W) c.x = -c.displayWidth / 2;
      }
    }
    this.dayNight.update(delta);
    if (!this.riding) this.fireworks.runShow(this.cfg, this.env.hour(), { x: 60, y: 40, w: W - 120, h: 90, from: FLOOR });
    this.fireworks.update(dt);
    if (time > this.actionAt) {
      this.actionAt = time + 200;
      this.refreshLook();
      this.actionButton.set(this.riding ? null : this.findAction());
    }
  }

  close() {
    if (this.closing) return;
    this.closing = true;
    audio.pop();
    this.events.once('shutdown', () => this.onClose?.());
    this.scene.stop();
  }
}
