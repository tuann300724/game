// Điều khiển một lượt câu: giữ nút lấy lực -> thả ra quăng cần -> phao nổi -> cá rỉa -> cá cắn (giờ do server hẹn) -> minigame -> giật cần.
// Mọi hiệu ứng ở đây chỉ để nhìn: thắng thua và loài cá do server quyết định.
import { api } from '../api/client.js';
import { playFishingMinigame } from '../ui/fishingMinigame.js';
import { toast } from '../ui/toast.js';
import { audio } from './audio.js';
import { dust, floatText, itemTexture } from './effects.js';
import { RODS } from './itemArt.js';
import { Pix, mix, pixTexture, ramp, rgb } from './pixelKit.js';
import { SwimBody } from './pondSim.js';
import { glowTexture, reducedMotion, waterFx } from './waterFx.js';

const ROD_LENGTH = 36;
const GEAR_DEPTH = 8e5;
const FACING = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const WIND_UP = { seconds: 0.3, angle: -0.85 }; // ngả cần ra sau lúc giữ nút
const LINE_DANGER = [0xf2, 0x3d, 0x5c];
// Độ mạnh của nước bắn và thời gian cá bay theo độ hiếm
const CATCH = {
  common: { power: 1, seconds: 0.75 },
  rare: { power: 1.45, seconds: 0.85, halo: 0x7ec8ff },
  legendary: { power: 2, seconds: 1.05, halo: 0xffe08a },
};

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const num = (hex) => parseInt(hex.slice(1), 16);
const easeOut = (t) => 1 - (1 - t) ** 3;

/** Bóng cá nhìn từ trên, dùng lúc cá lượn quanh phao. */
function shadowTexture(scene) {
  return pixTexture(scene, 'fish_shadow', () => new Pix(26, 9).area(0, 0, 26, 9, (x, y) => {
    const t = x / 26;
    const half = t < 0.75 ? 4 * Math.sqrt(Math.max(0, 1 - ((t - 0.28) / (t < 0.28 ? 0.28 : 0.5)) ** 2)) : (t - 0.72) * 15;
    return Math.abs(y - 4) <= half ? '#ffffff' : null;
  }));
}

/** Phao mang màu của mồi. */
function bobberTexture(scene, bait) {
  return pixTexture(scene, `bobber_${bait.id}`, () => {
    const r = ramp(bait.color);
    const inside = (x, y) => ((x + 0.5 - 6) / 4.4) ** 2 + ((y + 0.5 - 8) / 4.4) ** 2 <= 1;
    return new Pix(12, 14)
      .ball(6, 8, 4.4, 4.4, ramp('#ffffff'), false)
      .area(1, 3, 10, 5, (x, y) => (inside(x, y) ? (x < 5 ? r.l : r.b) : null))
      .area(5, 1, 2, 3, '#5b4a68')
      .outline(r.o);
  });
}

export class FishingController {
  /**
   * @param {Phaser.Scene} scene cảnh có `player` (sprite nhân vật)
   * @param {{gear: () => {rod: object, durability: number, bait: object}, canFish: (x: number, y: number) => boolean,
   *   onCast: (res: object) => void, onResult: (res: object) => void, onError: (err: any) => void}} hooks
   */
  constructor(scene, hooks) {
    this.scene = scene;
    this.hooks = hooks;
    this.state = 'idle'; // idle | charging (đang giữ nút) | casting | waiting | playing | reeling
    this.turn = 0; // đổi mỗi lượt câu, để việc đang chờ của lượt cũ tự bỏ
    this.objects = [];
    this.timers = [];
    this.gear = scene.add.graphics().setDepth(GEAR_DEPTH);
    this.aimG = scene.add.graphics().setDepth(1e6 + 1); // thanh lực và chấm đích: nổi trên cả màn đêm
    this.fx = waterFx(scene);
    const cancel = () => this.cancelCharge();
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', cancel);
    scene.events.once('shutdown', () => {
      window.removeEventListener('blur', cancel);
      document.removeEventListener('visibilitychange', cancel);
      this.cleanup();
    });
  }

  get active() {
    return this.state !== 'idle';
  }

  /* ---------- Giữ nút: lấy lực ---------- */

  /** Bắt đầu giữ nút. Thả ra bằng release(), bỏ bằng cancelCharge(). */
  charge(pos, facing) {
    if (this.active) return;
    const { scene } = this;
    this.turn++;
    this.state = 'charging';
    this.kit = this.hooks.gear();
    this.low = this.kit.durability < this.kit.rod.durability * scene.gameData.fish.casting.low_durability;
    this.broke = false;
    this.pos = { x: pos.x, y: pos.y };
    // Cần: angle tính từ phương thẳng đứng, dương = ngả về phía nước; bend = độ cong
    this.rod = { angle: 0.5, bend: 0 };
    this.sag = 0.4; // dây chùng (0 căng .. 1 chùng)
    this.tension = 0;
    this.danger = 0;
    this.shake = 0;
    this.dip = 0;
    this.line = false;
    this.chargedAt = scene.time.now;
    this.bobber = scene.add.image(pos.x, pos.y, bobberTexture(scene, this.kit.bait)).setDepth(GEAR_DEPTH + 1);
    this.objects.push(this.bobber);
    if (this.kit.bait.glow) {
      this.lure = scene.add.image(pos.x, pos.y, glowTexture(scene)).setTint(num(this.kit.bait.color)).setBlendMode(Phaser.BlendModes.ADD).setDepth(-91).setVisible(false);
      this.objects.push(this.lure);
    }
    this.turnTo(facing);
  }

  /** Đổi hướng quăng trong lúc giữ. */
  turnTo(facing) {
    if (this.state !== 'charging') return;
    this.facing = facing;
    this.dir = facing === 'left' ? -1 : 1;
    this.look(this.aim(1));
  }

  /** Lực hiện tại 0..1: chạy lên rồi xuống liên tục. */
  get power() {
    if (this.state !== 'charging') return 0;
    const t = ((this.scene.time.now - this.chargedAt) / 1000 / this.scene.gameData.fish.casting.cycle_seconds) % 2;
    return t < 1 ? t : 2 - t;
  }

  /** Chỗ phao sẽ rơi với lực này — cùng công thức với landing_spot ở server. */
  aim(power) {
    const { rows, tile_size: s } = this.scene.world;
    const [dx, dy] = FACING[this.facing];
    const reach = power * this.kit.rod.range_tiles * s;
    const x = Math.max(0, Math.min(rows[0].length * s - 1, this.pos.x + dx * reach));
    const y = Math.max(0, Math.min(rows.length * s - 1, this.pos.y + dy * reach));
    return { x, y, ok: this.hooks.canFish(x, y) };
  }

  cancelCharge() {
    if (this.state === 'charging') this.cleanup();
  }

  /** Thả nút: quăng cần với lực lúc này. */
  async release() {
    if (this.state !== 'charging') return;
    const { scene, fx } = this;
    const { turn } = this;
    const power = Math.round(this.power * 1000) / 1000;
    const spot = this.aim(power);
    const perfect = spot.ok && power >= scene.gameData.fish.casting.perfect_from;
    this.spot = { x: spot.x, y: spot.y };
    this.state = 'casting';
    this.look(this.spot);

    // Rơi lên đất thì khỏi hỏi server: không mất gì cả
    const request = spot.ok
      ? api.fishingCast(this.pos, { facing: this.facing, power, bait: this.kit.bait.id }).then((res) => {
          // Đồ đã bị trừ dù lượt này có bị bỏ giữa chừng hay không
          if (scene.sys.isActive()) this.hooks.onCast(res);
          return res;
        })
      : null;
    request?.catch(() => {}); // lỗi được xử lý ở await bên dưới
    await this.castAway(power, spot.ok, perfect);
    if (turn !== this.turn) return;
    let res = { landed: false };
    try {
      if (request) res = await request;
    } catch (err) {
      if (turn !== this.turn) return;
      this.cleanup();
      this.hooks.onError(err);
      return;
    }
    if (turn !== this.turn) return; // đã huỷ trong lúc chờ
    if (!res.landed) {
      await this.playLand();
      return;
    }
    this.state = 'waiting';
    this.session = res;
    this.spot = { ...res.spot };
    this.broke = res.character.gear.rods.some((r) => r.level === res.rod_level && r.durability <= 0);
    if (!perfect) toast(`Đang câu ở ${res.location_name}… chờ phao động nhé!`, 'info', 2200);
    this.addShadow();

    // Cá rỉa thử trước khi cắn thật (cá cắn quá nhanh thì thôi)
    const bite = res.bite_in_seconds;
    const nibbles = bite > 4 ? [0.5, 0.78] : bite > 1.8 ? [0.6] : [];
    for (const k of nibbles) this.after(bite * k, () => this.nibble());
    this.after(bite, () => this.onBite());
    fx.ring(this.spot.x, this.spot.y, 14);
  }

  /** Dời camera vừa đủ để thấy điểm p khi nó ở xa; extraY: nhích thêm cho bảng minigame. */
  look(p, extraY = 0) {
    const cam = this.scene.cameras.main;
    const need = (d, size) => Math.sign(d) * Math.max(0, Math.abs(d) - (size / cam.zoom / 2 - 60));
    cam.setFollowOffset(-need(p.x - this.pos.x, cam.width), -need(p.y - this.pos.y, cam.height) - extraY);
  }

  after(seconds, fn) {
    this.timers.push(this.scene.time.delayedCall(seconds * 1000, fn));
  }

  /** Vung cần tới; phao bay theo đường cong rồi chạm nước (hoặc rơi bịch xuống đất). */
  async castAway(power, onWater, perfect) {
    const { fx, dir, spot } = this;
    const turn = this.turn;
    const { player } = this.scene;
    const start = { ...this.rod };
    audio.whoosh();
    audio.cast();
    if (perfect) {
      audio.perfect();
      floatText(this.scene, this.pos.x, this.pos.y - 60, 'Quăng hoàn hảo!', '#fff3b0', '#d98a1f');
    }
    await fx.anim(0.14, (t) => {
      if (turn !== this.turn) return;
      this.rod.angle = lerp(start.angle, 1.15, t);
      this.rod.bend = lerp(start.bend, 0.3, t); // ngọn cần trễ hơn thân
      player.setAngle(lerp(-9, 8, t) * dir);
      this.hangBobber();
    });
    if (turn !== this.turn) return;
    const from = { x: this.bobber.x, y: this.bobber.y };
    this.line = true;
    this.ray = perfect ? 1 : 0;
    const arc = 18 + power * 44;
    await fx.anim(0.32 + power * 0.3, (t) => {
      if (turn !== this.turn) return;
      this.bobber.setPosition(lerp(from.x, spot.x, t), lerp(from.y, spot.y, t) - Math.sin(t * Math.PI) * arc).setAngle(t * 360 * dir);
      if (perfect) {
        for (let i = 0; i < 2; i++) {
          fx.drop(this.bobber.x, this.bobber.y, (Math.random() - 0.5) * 60, (Math.random() - 0.7) * 60, spot.y + 60, { tint: [0xffffff, 0xfff3a0, 0xffc93c][Math.floor(Math.random() * 3)], gravity: 40, life: 0.6, scale: 0.9 });
        }
      }
      const settle = Math.min(1, t * 1.6);
      this.rod.angle = lerp(1.15, 0.85, settle);
      this.rod.bend = Math.sin(settle * 9) * 0.25 * (1 - settle);
      this.sag = lerp(-0.5, 0.5, t);
      player.setAngle(lerp(8, 0, settle) * dir);
    });
    if (turn !== this.turn) return;
    this.bobber.setAngle(0);
    if (!onWater) {
      dust(this.scene, spot.x, spot.y);
      audio.place();
      return;
    }
    fx.spray(spot.x, spot.y, { count: 8, speed: 70 });
    fx.ripples(spot.x, spot.y, 20);
    audio.splash();
    audio.plop();
    if (perfect) {
      fx.halo(spot.x, spot.y, 0xffe08a, { size: 2.2, seconds: 0.7 });
      fx.anim(0.5, (t) => {
        if (turn === this.turn) this.ray = 1 - t;
      });
    }
  }

  /** Phao rơi trên đất: thu dây về, không mất gì. */
  async playLand() {
    const turn = this.turn;
    const { spot } = this;
    toast('Hụt rồi! Phao phải rơi xuống nước cơ.', 'info', 2000);
    this.state = 'reeling';
    await this.fx.wait(0.35);
    await this.fx.anim(0.3, (t) => {
      if (turn !== this.turn) return;
      const tip = this.rodTip();
      this.bobber.setPosition(lerp(spot.x, tip.x, t), lerp(spot.y, tip.y + 5, t));
    });
    if (turn === this.turn) this.cleanup();
  }

  hangBobber() {
    const tip = this.rodTip();
    this.bobber?.setPosition(tip.x, tip.y + 5);
  }

  /** Bóng cá lượn quanh phao trong lúc chờ. */
  addShadow() {
    const body = new SwimBody(this.spot.x + 40, this.spot.y, 0, 24, 0.12);
    const rope = this.scene.add.rope(0, 0, shadowTexture(this.scene), null, body.points, true).setDepth(-92).setColors(0x174a66).setAlpha(0);
    this.shadow = { body, rope, angle: Math.random() * 6, radius: 34, lunge: 0, gone: 0 };
    this.objects.push(rope);
  }

  nibble() {
    if (this.state !== 'waiting') return;
    if (this.shadow) this.shadow.lunge = 1;
    const turn = this.turn;
    this.fx.wait(0.35).then(() => {
      if (turn !== this.turn || this.state !== 'waiting') return;
      this.dip = 3;
      this.fx.ring(this.spot.x, this.spot.y, 9, 0.5);
      audio.nibble();
    });
  }

  async onBite() {
    if (this.state !== 'waiting') return;
    this.state = 'playing';
    const { scene, fx, spot } = this;
    const turn = this.turn;
    audio.bite();
    audio.plunge(0.5);
    if (!reducedMotion()) navigator.vibrate?.(60);
    fx.crown(spot.x, spot.y, 0.5);
    if (this.shadow) this.shadow.lunge = 2;
    this.dip = 9;
    this.sag = 0;
    this.tension = 0.6;
    const mark = scene.add
      .text(this.pos.x, this.pos.y - 52, '!', {
        fontFamily: 'Quicksand, sans-serif',
        fontSize: '26px',
        fontStyle: 'bold',
        color: '#ff5c8a',
        stroke: '#ffffff',
        strokeThickness: 5,
      })
      .setOrigin(0.5)
      .setDepth(1e6)
      .setResolution(2);
    this.objects.push(mark);
    scene.tweens.add({ targets: mark, scale: { from: 0.4, to: 1.2 }, duration: 250, yoyo: true, repeat: 1, onComplete: () => mark.setVisible(false) });

    // Màn hình dọc: bảng minigame nằm ở nửa dưới nên nhích camera cho thấy phao
    const cam = scene.cameras.main;
    if (scene.scale.height > scene.scale.width) this.look(spot, (scene.scale.height * 0.2) / cam.zoom);

    let foamAt = 0;
    const { toggles } = await playFishingMinigame(this.session.minigame, (sim, holding) => {
      // Chỉ đọc trạng thái ván chơi để vẽ, không đụng vào mô phỏng
      this.danger = clamp01((0.3 - sim.progress) / 0.25);
      this.tension = clamp01(0.35 + sim.progress * 0.35 + (holding ? 0.25 : 0) + (sim.inside ? 0 : 0.15));
      this.shake = 0.4 + this.danger + (holding ? 0.3 : 0);
      this.pull = sim.fishVel;
      const now = performance.now();
      if (now > foamAt) {
        foamAt = now + 130;
        const p = this.bobberPoint();
        fx.ring(p.x, p.y, 5 + this.tension * 8, 0.5, 0.7);
        fx.spray(p.x, p.y, { count: 2, speed: 35 + this.tension * 35 });
        if (this.tension > 0.6) audio.strain(this.danger || this.tension - 0.5);
      }
    });
    if (turn !== this.turn || this.state !== 'playing') return;
    this.state = 'reeling';
    let res;
    try {
      // Chỉ gửi nhịp bấm/thả; server tự chạy lại ván để biết thắng hay thua
      res = await api.fishingReel(this.session.session_id, toggles);
    } catch (err) {
      if (turn !== this.turn) return;
      this.cleanup();
      this.hooks.onError(err);
      return;
    }
    if (turn !== this.turn) return;
    await (res.caught ? this.playCatch(res) : this.playMiss());
    if (turn !== this.turn) return;
    if (this.broke) await this.playBreak();
    if (turn !== this.turn) return;
    this.cleanup();
    this.hooks.onResult(res);
  }

  /** Khoảnh khắc chính: khựng hình → cần bật → nước nổ tung → cá bay về tay. */
  async playCatch(res) {
    const { scene, fx, dir } = this;
    const { player } = scene;
    const turn = this.turn;
    const { power, seconds, halo } = CATCH[res.fish.rarity];
    const legendary = res.fish.rarity === 'legendary';
    const at = this.bobberPoint();
    // Lấy đà: cần cong hết cỡ rồi khựng lại
    this.rod.bend = 1.5;
    this.tension = 1;
    this.danger = 0;
    this.shake = 0;
    player.setAngle(6 * dir);
    await fx.freeze(0.08);
    if (turn !== this.turn) return;

    // Bật cần
    this.line = false;
    this.bobber.setVisible(false);
    if (this.shadow) this.shadow.rope.setVisible(false);
    audio.yank(power);
    fx.crown(at.x, at.y, power);
    if (!reducedMotion()) {
      scene.cameras.main.shake(140 + power * 70, 0.0025 * power);
      navigator.vibrate?.(legendary ? [80, 40, 120] : 80);
    }
    if (halo) {
      fx.halo(at.x, at.y - 10, halo, { size: 2 + power, seconds: 0.9 });
      audio.wonder();
    }
    if (legendary) {
      fx.column(at.x, at.y);
      fx.slowMotion(0.5);
    }
    this.snapRod(dir);
    await fx.leap(itemTexture(scene, `fish_${res.fish.id}`, scene.gameData), at, () => ({ x: this.pos.x - dir * 10, y: this.pos.y - 18 }),
      { height: 48 + power * 10, seconds, scale: 0.5, endScale: legendary ? 0.62 : 0.5 });
    if (turn !== this.turn) return;
    // Cá vào tay
    const hand = { x: this.pos.x - dir * 10, y: this.pos.y - 18 };
    audio.pop();
    fx.spray(hand.x, hand.y, { count: 6, speed: 50 });
    if (halo) fx.halo(hand.x, hand.y, halo, { size: 2.2, seconds: 0.8 });
    if (legendary) fx.confetti(this.pos.x, this.pos.y - 40);
    const held = scene.add.image(hand.x, hand.y, itemTexture(scene, `fish_${res.fish.id}`, scene.gameData)).setScale(0.5).setDepth(9e5 + 5);
    this.objects.push(held);
    await fx.anim(legendary ? 0.9 : 0.45, (t) => held.setAngle(Math.sin(t * 26) * 10 * (1 - t)).setScale(0.5 + Math.sin(t * Math.PI) * 0.1));
  }

  /** Cần bật thẳng rồi rung tắt dần. */
  snapRod(dir) {
    const turn = this.turn;
    const { player } = this.scene;
    this.fx.anim(0.5, (t) => {
      if (turn !== this.turn) return;
      const k = Math.min(1, t * 4);
      this.rod.angle = lerp(0.85, 0.15, easeOut(k));
      this.rod.bend = 1.5 * (1 - k) - Math.sin(t * 30) * 0.5 * (1 - t) * k;
      player.setAngle(lerp(6, -10, k) * dir * (1 - Math.max(0, t - 0.5) * 2));
    });
  }

  /** Hụt: dây đứt bật ngược, nước bắn nhỏ, bóng cá lặn mất. */
  async playMiss() {
    const { fx, dir } = this;
    const turn = this.turn;
    const at = this.bobberPoint();
    const tip = this.rodTip();
    audio.snap();
    audio.plunge(0.4);
    fx.spray(at.x, at.y, { count: 8, speed: 70 });
    fx.ripples(at.x, at.y, 18);
    this.line = false;
    this.bobber.setVisible(false);
    this.shake = 0;
    this.danger = 0;
    if (this.shadow) this.shadow.gone = 0.001;
    await fx.anim(0.75, (t) => {
      if (turn !== this.turn) return;
      this.rod.angle = lerp(0.85, 0.3, easeOut(Math.min(1, t * 3)));
      this.rod.bend = Math.sin(t * 34) * 0.4 * (1 - t);
      // Đoạn dây đứt co giật về phía đầu cần
      const len = Math.max(0, 1 - t * 1.6);
      this.broken = len > 0 ? { x: lerp(tip.x, at.x, len), y: lerp(tip.y, at.y, len), wave: t, dir } : null;
    });
    this.broken = null;
  }

  /** Cần hết độ bền: rắc một tiếng, nửa trên gãy rời rồi rơi xuống. */
  async playBreak() {
    const { scene, fx } = this;
    const turn = this.turn;
    this.state = 'reeling';
    this.line = false;
    this.bobber?.setVisible(false);
    this.lure?.setVisible(false);
    this.rod = { angle: 0.3, bend: 0.5 };
    const mid = this.rodPoints()[4];
    audio.crack();
    if (!reducedMotion()) {
      scene.cameras.main.shake(160, 0.003);
      navigator.vibrate?.([40, 30, 90]);
    }
    const wood = RODS[this.kit.rod.level].shaft.map(num);
    for (let i = 0; i < 14; i++) {
      fx.drop(mid.x, mid.y, (Math.random() - 0.5) * 150, -40 - Math.random() * 130, this.pos.y + Math.random() * 8, { tint: wood[i % wood.length], gravity: 380, scale: 0.6 + Math.random() * 0.7 });
    }
    floatText(scene, this.pos.x, this.pos.y - 52, 'Cần gãy rồi!', '#ffe1e6', '#b3324c');
    await fx.anim(0.95, (t) => {
      if (turn !== this.turn) return;
      this.split = t;
      this.rod.bend = 0.5 * (1 - Math.min(1, t * 5));
    });
    if (turn === this.turn) toast(`${this.kit.rod.name} gãy mất rồi! Mang tới Tiệm Cá sửa nhé.`, 'error', 4000);
  }

  /** Thu cần khi đang chờ (không gửi gì lên server; phiên sẽ bị huỷ ở lần quăng sau). Mồi đã mất thì thôi. */
  async cancel() {
    if (this.state !== 'waiting') return;
    toast('Đã thu cần.', 'info', 1500);
    const { turn } = this;
    if (this.broke) await this.playBreak();
    if (turn === this.turn) this.cleanup();
  }

  cleanup() {
    this.turn++;
    this.timers.forEach((t) => t.remove(false));
    this.timers = [];
    this.objects.forEach((o) => o.destroy());
    this.objects = [];
    this.bobber = null;
    this.shadow = null;
    this.broken = null;
    this.lure = null;
    this.split = null;
    this.ray = 0;
    this.line = false;
    this.scene.cameras?.main?.setFollowOffset(0, 0);
    this.gear?.clear();
    this.aimG?.clear();
    if (this.state !== 'idle') this.scene.player?.setAngle(0);
    this.state = 'idle';
  }

  /* ---------- Vẽ ---------- */

  /** Các điểm dọc cần, từ tay tới ngọn. */
  rodPoints() {
    const { angle, bend } = this.rod;
    const pts = [{ x: this.pos.x + this.dir * 7, y: this.pos.y - 16 }];
    const N = 8;
    for (let i = 1; i <= N; i++) {
      const a = angle + bend * (i / N) ** 1.6;
      const p = pts[i - 1];
      pts.push({ x: p.x + Math.sin(a) * this.dir * (ROD_LENGTH / N), y: p.y - Math.cos(a) * (ROD_LENGTH / N) });
    }
    return pts;
  }

  rodTip() {
    return this.rodPoints().at(-1);
  }

  bobberPoint() {
    return this.bobber ? { x: this.bobber.x, y: this.bobber.y } : this.spot;
  }

  /** Gọi mỗi khung hình. @param {number} dt giây */
  update(dt = 0) {
    if (!this.active) return;
    const t = this.scene.time.now / 1000;
    if (this.state === 'charging') {
      const k = easeOut(clamp01((this.scene.time.now - this.chargedAt) / 1000 / WIND_UP.seconds));
      this.rod.angle = lerp(0.5, WIND_UP.angle, k);
      this.rod.bend = -0.1 * k - 0.6 * this.power;
      this.scene.player.setAngle((-4 * k - 6 * this.power) * this.dir);
      this.hangBobber();
    } else if (this.state === 'waiting') {
      this.dip = Math.max(0, (this.dip ?? 0) - dt * 9);
      this.bobber.setPosition(this.spot.x + Math.sin(t * 1.1), this.spot.y + Math.sin(t * 3.2) * 1.3 + this.dip);
      this.rod.angle = 0.85 + Math.sin(t * 1.3) * 0.02;
      this.rod.bend = 0.08 + this.dip * 0.03;
    } else if (this.state === 'playing') {
      // Giằng co: phao bị lôi qua lại, cần cong và rung theo lực kéo
      const tug = Math.sin(t * 2.1) * 9 + Math.sin(t * 5.3) * 4 + (this.pull ?? 0) * 6;
      const jitter = (Math.random() - 0.5) * this.shake;
      this.dip += (5 - this.dip) * Math.min(1, dt * 8);
      this.bobber.setPosition(this.spot.x + tug, this.spot.y + this.dip + Math.sin(t * 7) * 1.5);
      const want = 0.35 + this.tension * 0.95;
      this.rod.bend += (want + jitter * 0.12 - this.rod.bend) * Math.min(1, dt * 10);
      this.rod.angle = 0.55 + jitter * 0.05 - this.tension * 0.2;
      this.sag += (0.02 - this.sag) * Math.min(1, dt * 6);
      this.scene.player.setAngle((-5 * this.tension + jitter) * this.dir);
    } else if (this.state === 'reeling' && this.line) {
      this.rod.bend += (1.2 - this.rod.bend) * Math.min(1, dt * 6);
    }
    if (this.lure && this.bobber) {
      const p = this.bobberPoint();
      const wet = this.state === 'waiting' || this.state === 'playing';
      this.lure.setVisible(wet).setPosition(p.x, p.y + 5).setScale(0.75 + Math.sin(t * 2.6) * 0.14).setAlpha(0.75 + Math.sin(t * 4.1) * 0.2);
    }
    this.moveShadow(dt);
    this.drawGear();
  }

  moveShadow(dt) {
    const s = this.shadow;
    if (!s) return;
    if (s.gone) {
      // Lặn mất
      s.gone += dt;
      s.radius += dt * 110;
      s.rope.setAlpha(Math.max(0, 0.4 - s.gone * 0.6));
    } else {
      s.rope.setAlpha(Math.min(0.4, s.rope.alpha + dt * 0.25));
      const want = s.lunge === 2 ? 4 : s.lunge === 1 ? 7 : 30 + Math.sin(this.scene.time.now / 900) * 8;
      s.radius += (want - s.radius) * Math.min(1, dt * (s.lunge ? 6 : 1.5));
      if (s.lunge === 1 && s.radius < 11) s.lunge = 0;
      s.angle += dt * (s.lunge ? 2.2 : 0.9);
    }
    const c = this.bobberPoint();
    const x = c.x + Math.cos(s.angle) * s.radius;
    const y = c.y + Math.sin(s.angle) * s.radius * 0.6 + 3;
    const heading = Math.atan2(Math.cos(s.angle) * 0.6, -Math.sin(s.angle));
    s.body.phase += dt * 9;
    s.body.follow(x, y, heading);
    s.rope.setPosition(x, y).setDirty();
  }

  drawGear() {
    const g = this.gear;
    g.clear();
    this.aimG.clear();
    const rod = this.rodPoints();
    const tip = rod.at(-1);
    if (this.line && this.bobber) {
      const d = this.danger;
      const color = rgb(this.kit.rod.line_color).reduce((v, c, i) => (v << 8) | Math.round(lerp(c, LINE_DANGER[i], d)), 0);
      const end = { x: this.bobber.x, y: this.bobber.y - 3 };
      const hum = this.state === 'playing' ? Math.sin(this.scene.time.now / 18) * this.shake * 1.2 : 0;
      const mid = { x: (tip.x + end.x) / 2 + hum, y: lerp((tip.y + end.y) / 2, Math.max(tip.y, end.y) + 12, this.sag) + hum };
      if (this.ray) this.stroke(g, tip, mid, end, 5, 0xffe08a, 0.55 * this.ray); // tia sáng của cú quăng hoàn hảo
      this.stroke(g, tip, mid, end, 1 + d * 0.6, color, 0.95);
    }
    if (this.broken) {
      const b = this.broken;
      this.stroke(g, tip, { x: (tip.x + b.x) / 2, y: (tip.y + b.y) / 2 + Math.sin(b.wave * 40) * 14 }, b, 1, 0xffffff, 0.8 * (1 - b.wave));
    }
    this.drawRod(g, rod);
    if (this.state === 'charging') this.drawAim(this.aimG);
  }

  /** Thân cần: mỗi loại một màu, thon dần về ngọn; sắp gãy thì có vết nứt. */
  drawRod(g, rod) {
    const { level } = this.kit.rod;
    const { shaft, grip } = RODS[level] ?? RODS[1];
    const outline = num(mix(shaft[0], '#3a2148', 0.62));
    const last = rod.length - 1;
    const half = Math.ceil(last / 2);
    // Gãy: nửa trên rơi và xoay rời ra
    let pts = rod;
    let upper = null;
    if (this.split !== null && this.split !== undefined) {
      pts = rod.slice(0, half + 1);
      const c = rod[half];
      const a = this.split * 2.4 * this.dir;
      const [fallX, fallY] = [this.split * 16 * this.dir, this.split ** 2 * 34];
      upper = rod.slice(half).map((p) => ({
        x: c.x + fallX + (p.x - c.x) * Math.cos(a) - (p.y - c.y) * Math.sin(a),
        y: c.y + fallY + (p.x - c.x) * Math.sin(a) + (p.y - c.y) * Math.cos(a),
      }));
    }
    const part = (list, first) => {
      for (const top of [false, true]) {
        for (let i = 0; i < list.length - 1; i++) {
          const n = first + i;
          const width = (top ? 1.7 : 3.2) * (1 - n * 0.08) + (n < 1 ? 0.8 : 0);
          const color = !top ? outline : n < 1 ? num(grip) : num(shaft[Math.floor((n / last) * shaft.length) % shaft.length]);
          g.lineStyle(Math.max(1, width), color, 1);
          g.lineBetween(list[i].x, list[i].y, list[i + 1].x, list[i + 1].y);
        }
      }
    };
    part(pts, 0);
    if (upper) part(upper, half);
    if (level === 1) for (const i of [2, 4, 6]) if (i < pts.length) g.fillStyle(0x4f7a34, 1).fillRect(Math.round(pts[i].x) - 1, Math.round(pts[i].y), 2, 1); // mắt tre
    if (level >= 3) {
      const t = this.scene.time.now / 260;
      const p = pts[Math.min(pts.length - 1, 2 + (Math.floor(t) % 6))];
      const s = 1 + Math.abs(Math.sin(t * Math.PI));
      g.fillStyle(level === 4 ? 0xfff3a0 : 0xffffff, 1).fillRect(p.x - s, p.y - 0.5, s * 2, 1).fillRect(p.x - 0.5, p.y - s, 1, s * 2);
    }
    if (this.low && !upper) {
      for (const i of [3, 5]) {
        const p = rod[i];
        g.lineStyle(1, 0x2a1420, 1);
        g.lineBetween(p.x - 2, p.y - 2, p.x, p.y).lineBetween(p.x, p.y, p.x - 1, p.y + 1).lineBetween(p.x - 1, p.y + 1, p.x + 2, p.y + 3);
      }
    }
    g.fillStyle(outline, 1).fillRect(Math.round(rod[0].x) - 2, Math.round(rod[0].y) - 1, 4, 4);
  }

  /** Thanh lực trên đầu và chấm báo chỗ phao sẽ rơi (xanh: nước, đỏ: đất). */
  drawAim(g) {
    const { power } = this;
    const { perfect_from: perfect, far_from: far } = this.scene.gameData.fish.casting;
    const at = this.aim(power);
    const color = at.ok ? 0x2fd07a : 0xff4058;
    g.fillStyle(0x1d1730, 0.3).fillEllipse(at.x, at.y + 1, 19, 13);
    g.fillStyle(color, 0.55).fillEllipse(at.x, at.y, 16, 10);
    g.lineStyle(2, 0xffffff, 0.95).strokeEllipse(at.x, at.y, 16, 10);
    g.fillStyle(0xffffff, 1).fillRect(at.x - 1, at.y - 1, 2, 2);

    const w = 56;
    const h = 8;
    const x = Math.round(this.pos.x - w / 2);
    const y = Math.round(this.pos.y - 82);
    g.fillStyle(0xffffff, 1).fillRoundedRect(x - 3, y - 3, w + 6, h + 6, 5);
    g.fillStyle(0x4b3a5c, 1).fillRect(x, y, w, h);
    g.fillStyle(0xffd35c, 0.45).fillRect(x + w * perfect, y, w * (1 - perfect), h);
    g.fillStyle(power >= perfect ? 0xffd035 : power >= far ? 0xff9a3d : 0x58d08a, 1).fillRect(x, y, w * power, h);
    g.fillStyle(0xffffff, 0.8).fillRect(Math.round(x + w * far), y, 1, h).fillRect(Math.round(x + w * perfect), y - 1, 2, h + 2);
  }

  /** Đường cong bậc hai qua ba điểm. */
  stroke(g, a, m, b, width, color, alpha) {
    g.lineStyle(width, color, alpha);
    g.beginPath();
    g.moveTo(a.x, a.y);
    for (let i = 1; i <= 14; i++) {
      const t = i / 14;
      const u = 1 - t;
      g.lineTo(u * u * a.x + 2 * u * t * m.x + t * t * b.x, u * u * a.y + 2 * u * t * m.y + t * t * b.y);
    }
    g.strokePath();
  }
}
