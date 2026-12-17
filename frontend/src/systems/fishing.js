// Điều khiển một lượt câu: giữ nút lấy lực -> thả ra quăng cần -> phao nổi -> cá rỉa -> cá cắn (giờ do server hẹn) -> minigame -> giật cần.
// Mọi hiệu ứng ở đây chỉ để nhìn: thắng thua và loài cá do server quyết định. Hình học cần và dây ở fishingRig.js.
import { api } from '../api/client.js';
import { playFishingMinigame } from '../ui/fishingMinigame.js';
import { toast } from '../ui/toast.js';
import { audio } from './audio.js';
import { ensureChibiTexture, ensureEmoteAnim, ensureFishingTexture, fishFrame, fishGrip, idleFrame } from './chibi.js';
import { dust, floatText, itemTexture } from './effects.js';
import { cells, clamp, lerp, linePoints, restAngle, rodBehind, rodPoints, spring } from './fishingRig.js';
import { RODS } from './itemArt.js';
import { Pix, mix, pixTexture, ramp, rgb } from './pixelKit.js';
import { SwimBody } from './pondSim.js';
import { glowTexture, reducedMotion, waterFx } from './waterFx.js';

const GEAR_DEPTH = 8e5;
const FACING = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const WIND_UP = { seconds: 0.3, angle: { left: -0.85, right: -0.85, up: -0.35, down: -0.7 } }; // ngả cần ra sau lúc giữ nút
const LINE_DANGER = [0xf2, 0x3d, 0x5c];
const SKIN = { fill: 0xffe2cf, line: 0xb96a5c };
// Độ mạnh của nước bắn và thời gian cá bay theo độ hiếm
const CATCH = {
  common: { power: 1, seconds: 0.75 },
  rare: { power: 1.45, seconds: 0.85, halo: 0x7ec8ff },
  epic: { power: 1.75, seconds: 0.95, halo: 0xc79bff },
  treasure: { power: 1.3, seconds: 0.95, halo: 0xffe08a },
  legendary: { power: 2, seconds: 1.05, halo: 0xffe08a },
};
// Ảnh phao, từ trên xuống: ăng-ten, thân, rồi dây móc và mồi (chỉ thấy khi phao ở trên không)
const BOB = { w: 11, h: 27, water: 10, body: 16 }; // water: hàng ngang mặt nước, body: hết phần thân
const HANG = 16; // từ ngọn cần tới mớn nước của phao khi treo lủng lẳng
const SPLIT_AT = 6; // cần gãy ở điểm thứ mấy của rodPoints

const clamp01 = (v) => clamp(v, 0, 1);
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

/** Phao: nửa trên mang màu của mồi, nửa dưới trắng, ăng-ten đỏ; bên dưới là lưỡi câu móc mồi. */
function bobberTexture(scene, bait) {
  return pixTexture(scene, `bobber_${bait.id}`, () => {
    const r = ramp(bait.color);
    const white = ramp('#fbf6ff');
    return new Pix(BOB.w, BOB.h)
      .area(1, 4, 9, 12, (x, y) => {
        if (((x - 5) / 3.7) ** 2 + ((y + 0.5 - 10) / 4.6) ** 2 > 1) return null;
        const c = y < 10 ? r : white;
        return x < 4 ? c.h : x > 6 ? c.d : c.b;
      })
      .outline(r.o)
      .area(2, 10, 7, 1, '#5b4a68') // vạch mớn nước
      .area(5, 2, 1, 4, '#5b4a68').area(5, 0, 1, 2, '#ff4d5e')
      .area(5, 16, 1, 5, '#e6dcf0')
      .area(5, 21, 1, 3, '#7b8296').set(4, 24, '#7b8296').set(3, 23, '#7b8296')
      .area(4, 23, 3, 3, (_x, y) => (y === 23 ? r.l : r.b)).set(5, 26, r.d);
  });
}

export class FishingController {
  /**
   * @param {Phaser.Scene} scene cảnh có `player` (sprite nhân vật)
   * @param {{gear: () => {rod: object, durability: number, bait: object}, look: () => object, canFish: (x: number, y: number) => boolean,
   *   onCast: (res: object) => void, onResult: (res: object) => void, onError: (err: any) => void}} hooks
   */
  constructor(scene, hooks) {
    this.scene = scene;
    this.hooks = hooks;
    this.state = 'idle'; // idle | charging (đang giữ nút) | casting | waiting | playing | reeling
    this.turn = 0; // đổi mỗi lượt câu, để việc đang chờ của lượt cũ tự bỏ
    this.objects = [];
    this.timers = [];
    this.gear = scene.add.graphics().setDepth(GEAR_DEPTH); // dây và gợn nước quanh phao
    this.rodG = scene.add.graphics();
    this.drag = null; // x của phao khi đang quay dây kéo về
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
    this.trophy = false; // đang giơ cá lên khoe: cất cần đi
    this.pos = { x: pos.x, y: pos.y };
    this.pose = 'back';
    const { shaft, grip } = RODS[this.kit.rod.level] ?? RODS[1];
    const tone = (hex) => {
      const r = ramp(hex);
      return { light: num(r.l), dark: num(r.d) };
    };
    this.paint = { shaft: shaft.map(tone), grip: tone(grip), outline: num(mix(shaft[0], '#3a2148', 0.7)) };
    // Cần: angle tính từ phương thẳng đứng, dương = ngả về phía nước; bend = độ cong
    this.rod = { angle: 0.6, bend: 0 };
    this.rest = 0.9;
    this.sag = 0; // dây võng xuống bao nhiêu px
    this.mid = null; // giữa dây, đuổi theo chỗ của nó như lò xo nên dây biết quật và rung
    this.tension = 0;
    this.danger = 0;
    this.shake = 0;
    this.mode = 'hang'; // phao: hang (treo ở ngọn cần) | fly (hoạt cảnh tự đặt chỗ) | float (nổi trên nước) | gone
    this.dip = 0; // phao chìm bao nhiêu px so với mớn nước
    this.dipV = 0;
    this.chargedAt = scene.time.now;
    const key = bobberTexture(scene, this.kit.bait);
    // Phần chìm vẽ bằng một ảnh thứ hai mờ xanh, ngay dưới mặt nước
    [this.sunk, this.bobber] = [0, 1].map((i) => scene.add.image(pos.x, pos.y, key).setOrigin(0.5, BOB.water / BOB.h).setDepth(GEAR_DEPTH + 1 + i));
    this.sunk.setTint(0x4aa3cf).setAlpha(0.4).setVisible(false);
    this.objects.push(this.bobber, this.sunk);
    if (this.kit.bait.glow) {
      this.lure = scene.add.image(pos.x, pos.y, glowTexture(scene)).setTint(num(this.kit.bait.color)).setBlendMode(Phaser.BlendModes.ADD).setDepth(-91).setVisible(false);
      this.objects.push(this.lure);
    }
    this.turnTo(facing);
    const tip = this.rodTip();
    this.bob = { x: tip.x, y: tip.y + HANG, vx: 0, vy: 0 };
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

  /** Vung cần tới; phao bay theo đường cong, kéo dây theo, rồi chìm xuống và nổi lên (hoặc rơi bịch xuống đất). */
  async castAway(power, onWater, perfect) {
    const { fx, spot } = this;
    const turn = this.turn;
    const start = { ...this.rod };
    this.rest = restAngle(this.facing, this.gripPoint('hold'), spot);
    const swing = Math.min(1.45, this.rest + 0.3); // vung quá đà một chút rồi mới về thế chờ
    audio.whoosh();
    audio.cast();
    if (perfect) {
      audio.perfect();
      floatText(this.scene, this.pos.x, this.pos.y - 60, 'Quăng hoàn hảo!', '#fff3b0', '#d98a1f');
    }
    await fx.anim(0.17, (t) => {
      if (turn !== this.turn) return;
      if (t > 0.45) this.pose = 'throw';
      this.rod.angle = lerp(start.angle, swing, t * t);
      this.rod.bend = lerp(start.bend, 0.35, t) - Math.sin(t * Math.PI) * (0.5 + power * 0.4); // ngọn cần trễ hơn thân
    });
    if (turn !== this.turn) return;
    const from = { x: this.bob.x, y: this.bob.y };
    this.mode = 'fly';
    this.ray = perfect ? 1 : 0;
    const dist = Math.hypot(spot.x - from.x, spot.y - from.y);
    const arc = 10 + Math.min(52, dist * 0.28);
    await fx.anim(0.34 + Math.min(0.5, dist * 0.0022), (t) => {
      if (turn !== this.turn) return;
      Object.assign(this.bob, { x: lerp(from.x, spot.x, t), y: lerp(from.y, spot.y, t) - Math.sin(t * Math.PI) * arc });
      this.bobShadow = { x: this.bob.x, y: lerp(this.pos.y, spot.y, t), k: t }; // bóng của phao chạy trên mặt nước phía dưới
      // Dây kéo phía sau nên đầu phao quay về phía cần; gần chạm nước thì dựng dậy
      const tip = this.rodTip();
      this.tilt = Math.atan2(tip.x - this.bob.x, this.bob.y - tip.y) * 0.8 * (1 - clamp01((t - 0.6) / 0.4));
      if (perfect) {
        for (let i = 0; i < 2; i++) {
          fx.drop(this.bob.x, this.bob.y, (Math.random() - 0.5) * 60, (Math.random() - 0.7) * 60, spot.y + 60, { tint: [0xffffff, 0xfff3a0, 0xffc93c][Math.floor(Math.random() * 3)], gravity: 40, life: 0.6, scale: 0.9 });
        }
      }
      const settle = clamp01(t * 1.5);
      if (settle > 0.6) this.pose = 'hold';
      this.rod.angle = lerp(swing, this.rest, settle * settle * (3 - 2 * settle));
      this.rod.bend = Math.cos(settle * 10) * 0.35 * (1 - settle) + 0.08 * settle;
      this.sag = lerp(-6, 8, t); // lúc đầu dây vồng lên theo đà, sau đó chùng xuống
    });
    if (turn !== this.turn) return;
    this.bobShadow = null;
    this.tilt = 0;
    if (!onWater) {
      dust(this.scene, spot.x, spot.y);
      audio.place();
      return;
    }
    this.mode = 'float';
    this.surface = spot.y;
    this.dip = 5;
    this.dipV = 70; // rơi xuống thì chìm hẳn rồi bật lên, dập dềnh vài nhịp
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
    toast('Hụt rồi! Phao phải rơi xuống nước cơ.', 'info', 2000);
    this.state = 'reeling';
    await this.fx.wait(0.35);
    if (turn !== this.turn) return;
    await this.reelIn(false);
    if (turn === this.turn) this.cleanup();
  }

  /** Quay dây: phao rê về phía người (rẽ nước nếu đang nổi), rồi nhấc lên treo ở ngọn cần. */
  async reelIn(wet) {
    const { fx } = this;
    const turn = this.turn;
    const from = { x: this.bob.x, y: wet ? this.surface : this.bob.y };
    const [dx, dy] = FACING[this.facing];
    const dist = Math.hypot(from.x - this.pos.x, from.y - this.pos.y);
    const near = Math.min(dist, 26);
    const shore = { x: this.pos.x + dx * near, y: this.pos.y + dy * near };
    const { angle } = this.rod;
    if (wet) this.drag = from.x;
    this.pose = 'back';
    let tickAt = 0;
    await fx.anim(0.22 + Math.min(0.55, dist * 0.004), (t) => {
      if (turn !== this.turn) return;
      this.rod.angle = lerp(angle, Math.max(0.1, this.rest - 0.45), easeOut(t));
      this.rod.bend = lerp(this.rod.bend, wet ? 0.5 : 0.25, 0.2);
      this.sag = lerp(this.sag, 0, 0.25);
      const k = t * t * (3 - 2 * t);
      const p = { x: lerp(from.x, shore.x, k), y: lerp(from.y, shore.y, k) };
      if (wet) {
        this.drag = p.x;
        this.surface = p.y;
      } else Object.assign(this.bob, p);
      if (t > tickAt) {
        tickAt = t + 0.14;
        audio.reelTick();
        if (wet) {
          fx.ring(p.x, p.y, 8, 0.6, 0.6);
          fx.spray(p.x, p.y, { count: 2, speed: 30 });
        }
      }
    });
    if (turn !== this.turn) return;
    if (wet) fx.spray(shore.x, shore.y, { count: 5, speed: 45 });
    const lift = { x: this.bob.x, y: this.bob.y };
    this.mode = 'fly';
    await fx.anim(0.2, (t) => {
      if (turn !== this.turn) return;
      const tip = this.rodTip();
      Object.assign(this.bob, { x: lerp(lift.x, tip.x, t), y: lerp(lift.y, tip.y + HANG, easeOut(t)) });
      this.rod.bend = lerp(this.rod.bend, 0.1, t);
    });
    if (turn !== this.turn) return;
    Object.assign(this.bob, { vx: -dx * 60, vy: 0 });
    this.mode = 'hang';
    await fx.wait(0.22);
  }

  /** Bóng cá lượn quanh phao trong lúc chờ. */
  addShadow() {
    const body = new SwimBody(this.spot.x + 40, this.spot.y, 0, 24, 0.12);
    const rope = this.scene.add.rope(0, 0, shadowTexture(this.scene), null, body.points, true).setDepth(-92).setColors(0x174a66).setAlpha(0);
    this.shadow = { body, rope, angle: Math.random() * 6, radius: 34, lunge: 0, gone: 0 };
    this.objects.push(rope);
  }

  /** Cá rỉa mồi: phao giật xuống hai cái nhẹ rồi nổi lại. */
  nibble() {
    if (this.state !== 'waiting') return;
    if (this.shadow) this.shadow.lunge = 1;
    const turn = this.turn;
    for (const delay of [0.35, 0.62]) {
      this.fx.wait(delay).then(() => {
        if (turn !== this.turn || this.state !== 'waiting') return;
        this.dipV += 55;
        this.fx.ring(this.spot.x, this.spot.y, 9, 0.5);
        audio.nibble();
      });
    }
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
    this.dipV += 130; // bị lôi tuột xuống nước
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
      this.tension = clamp01(Math.max(0.35 + sim.progress * 0.35 + (holding ? 0.25 : 0) + (sim.inside ? 0 : 0.15), sim.tension));
      this.danger = Math.max(this.danger, clamp01((sim.tension - 0.55) / 0.35)); // dây đỏ dần trước khi đứt
      this.shake = 0.4 + this.danger + (holding ? 0.3 : 0) + (sim.surging ? 0.9 : 0);
      const now = performance.now();
      if (now > foamAt) {
        foamAt = now + 130;
        const p = this.bobberPoint();
        fx.ring(p.x, p.y, 5 + this.tension * 8, 0.5, 0.7);
        fx.spray(p.x, p.y, { count: 2, speed: 35 + this.tension * 35 });
        if (this.tension > 0.6) audio.strain(this.danger || this.tension - 0.5);
      }
    }, this.session.hint);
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
    await (res.caught ? this.playCatch(res) : this.playMiss(res.reason === 'snapped'));
    if (turn !== this.turn) return;
    if (this.broke) await this.playBreak();
    if (turn !== this.turn) return;
    this.cleanup();
    this.hooks.onResult(res);
  }

  /** Khoảnh khắc chính: khựng hình → cần bật → nước nổ tung → cá (hoặc báu vật) bay về tay → giơ lên khoe. */
  async playCatch(res) {
    const { scene, fx, dir } = this;
    const turn = this.turn;
    const { power, seconds, halo } = CATCH[res.fish?.rarity ?? 'treasure'];
    const legendary = res.fish?.rarity === 'legendary';
    const sprite = itemTexture(scene, res.fish ? `fish_${res.fish.id}` : `treasure_${res.treasure.id}`, scene.gameData);
    const at = this.bobberPoint();
    // Lấy đà: cần cong hết cỡ rồi khựng lại
    this.pose = 'back';
    this.rod.bend = 1.5;
    this.tension = 1;
    this.danger = 0;
    this.shake = 0;
    await fx.freeze(0.08);
    if (turn !== this.turn) return;

    // Bật cần: cá còn mắc ở lưỡi câu nên dây và phao bay về cùng cá
    this.mode = 'fly';
    this.sag = 0;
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
    this.snapRod();
    await fx.leap(sprite, at, () => ({ x: this.pos.x - dir * 10, y: this.pos.y - 18 }), {
      height: 48 + power * 10,
      seconds,
      scale: 0.5,
      endScale: legendary ? 0.62 : 0.5,
      onMove: (x, y) => {
        if (turn !== this.turn) return;
        const tip = this.rodTip();
        const d = Math.hypot(tip.x - x, tip.y - y) || 1;
        const k = Math.min(16, d * 0.6) / d;
        Object.assign(this.bob, { x: lerp(x, tip.x, k), y: lerp(y, tip.y, k) });
        this.tilt = Math.atan2(tip.x - x, y - tip.y);
      },
    });
    if (turn !== this.turn) return;
    Object.assign(this.bob, { vx: 0, vy: 0 });
    this.mode = 'hang';
    // Cá vào tay
    const hand = { x: this.pos.x - dir * 10, y: this.pos.y - 18 };
    audio.pop();
    fx.spray(hand.x, hand.y, { count: 6, speed: 50 });
    if (halo) fx.halo(hand.x, hand.y, halo, { size: 2.2, seconds: 0.8 });
    await this.showOff(res, sprite, hand, { halo, legendary });
  }

  /** Cất cần, nhảy mừng và giơ con cá qua đầu. Cá càng nặng hình càng to; cá quý thì giơ lâu hơn và rực sáng. */
  async showOff(res, sprite, hand, { halo, legendary }) {
    const { scene, fx } = this;
    const turn = this.turn;
    const proud = halo || res.first_time || res.new_record || res.island_record;
    const size = 0.5 + Math.min(0.55, (res.fish?.kg ?? 1) / 22);
    this.trophy = true;
    this.mode = 'gone';
    scene.nameTag?.setVisible(false); // tên nằm đúng chỗ con cá
    scene.player.play(ensureEmoteAnim(scene, this.hooks.look(), 'cheer'));
    const held = scene.add.image(hand.x, hand.y, sprite).setScale(0.5).setDepth(9e5 + 5);
    this.objects.push(held);
    const top = this.pos.y - 48 - size * 22;
    if (legendary) {
      audio.wonder();
      fx.confetti(this.pos.x, this.pos.y - 40, 60);
      // Hào quang xoay sau lưng con cá
      const rays = scene.add.graphics().setDepth(9e5 + 4).setPosition(this.pos.x, top);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        rays.fillStyle(i % 2 ? 0xfff3b0 : 0xffd9ee, 0.55).fillTriangle(0, 0, Math.cos(a - 0.13) * 74, Math.sin(a - 0.13) * 74, Math.cos(a + 0.13) * 74, Math.sin(a + 0.13) * 74);
      }
      this.objects.push(rays);
      fx.anim(2, (t) => rays.active && rays.setRotation(reducedMotion() ? 0 : t * 1.6).setAlpha(Math.sin(Math.min(1, t * 1.15) * Math.PI)));
    }
    if (halo) fx.halo(this.pos.x, top, halo, { size: legendary ? 3 : 2.4, seconds: 1 });
    if (res.fish) floatText(scene, this.pos.x, top - 14, `${String(res.fish.kg).replace('.', ',')} kg`, '#fffaf0', '#6a4b7a');
    await fx.anim(legendary ? 2 : proud ? 1.3 : 0.7, (t) => {
      if (turn !== this.turn) return;
      const up = easeOut(Math.min(1, t * (proud ? 5 : 3)));
      held.setPosition(lerp(hand.x, this.pos.x, up), lerp(hand.y, top, up)).setScale(lerp(0.5, size, up)).setAngle(Math.sin(t * 22) * 7);
    });
    this.trophy = false;
    scene.nameTag?.setVisible(true);
    if (this.broke && turn === this.turn) held.setVisible(false); // sắp diễn cảnh cần gãy
  }

  /** Cần bật thẳng rồi rung tắt dần. */
  snapRod() {
    const turn = this.turn;
    const { angle } = this.rod;
    this.fx.anim(0.5, (t) => {
      if (turn !== this.turn) return;
      const k = Math.min(1, t * 4);
      this.rod.angle = lerp(angle, 0.12, easeOut(k));
      this.rod.bend = 1.5 * (1 - k) - Math.sin(t * 30) * 0.5 * (1 - t) * k;
    });
  }

  /** Hụt: dây bật ngược, nước bắn nhỏ, bóng cá lặn mất. snapped: đứt dây vì cá quá khỏe. */
  async playMiss(snapped = false) {
    const { fx } = this;
    const turn = this.turn;
    const at = this.bobberPoint();
    const tip = this.rodTip();
    const { angle } = this.rod;
    audio.snap();
    audio.plunge(snapped ? 0.8 : 0.4);
    if (snapped) {
      floatText(this.scene, this.pos.x, this.pos.y - 52, 'Đứt dây rồi!', '#ffe1e6', '#b3324c');
      if (!reducedMotion()) this.scene.cameras.main.shake(140, 0.003);
    }
    fx.spray(at.x, at.y, { count: 8, speed: 70 });
    fx.ripples(at.x, at.y, 18);
    this.mode = 'gone';
    this.shake = 0;
    this.danger = 0;
    if (this.shadow) this.shadow.gone = 0.001;
    await fx.anim(0.75, (t) => {
      if (turn !== this.turn) return;
      this.rod.angle = lerp(angle, Math.max(0.1, this.rest - 0.5), easeOut(Math.min(1, t * 3)));
      this.rod.bend = Math.sin(t * 34) * 0.4 * (1 - t);
      // Đoạn dây đứt co giật về phía đầu cần
      const len = Math.max(0, 1 - t * 1.6);
      this.broken = len > 0 ? { x: lerp(tip.x, at.x, len), y: lerp(tip.y, at.y, len), wave: t } : null;
    });
    this.broken = null;
  }

  /** Cần hết độ bền: rắc một tiếng, nửa trên gãy rời rồi rơi xuống. */
  async playBreak() {
    const { scene, fx } = this;
    const turn = this.turn;
    this.state = 'reeling';
    this.mode = 'gone';
    this.lure?.setVisible(false);
    this.rod = { angle: 0.3, bend: 0.5 };
    const mid = this.rodPoints()[SPLIT_AT];
    audio.crack();
    if (!reducedMotion()) {
      scene.cameras.main.shake(160, 0.003);
      navigator.vibrate?.([40, 30, 90]);
    }
    const wood = (RODS[this.kit.rod.level] ?? RODS[1]).shaft.map(num);
    for (let i = 0; i < 14; i++) {
      fx.drop(mid.x, mid.y, (Math.random() - 0.5) * 150, -40 - Math.random() * 130, this.pos.y + Math.random() * 8, { tint: wood[i % wood.length], gravity: 380, scale: 0.6 + Math.random() * 0.7 });
    }
    floatText(scene, this.pos.x, this.pos.y - 52, 'Cần gãy rồi!', '#ffe1e6', '#b3324c');
    await fx.anim(0.95, (t) => {
      if (turn !== this.turn) return;
      this.split = t;
      this.rod.bend = 0.5 * (1 - Math.min(1, t * 5));
    });
    if (turn === this.turn) toast(`${this.kit.rod.name} gãy mất rồi! Mang tới tiệm đồ câu sửa nhé.`, 'error', 4000);
  }

  /** Thu cần khi đang chờ (không gửi gì lên server; phiên sẽ bị huỷ ở lần quăng sau). Mồi đã mất thì thôi. */
  async cancel() {
    if (this.state !== 'waiting') return;
    toast('Đã thu cần.', 'info', 1500);
    const { turn } = this;
    this.state = 'reeling';
    if (this.shadow) this.shadow.gone = 0.001;
    await this.reelIn(true);
    if (turn !== this.turn) return;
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
    this.sunk = null;
    this.bobShadow = null;
    this.drag = null;
    this.tilt = 0;
    this.mode = 'gone';
    this.shadow = null;
    this.broken = null;
    this.lure = null;
    this.split = null;
    if (this.trophy) this.scene.nameTag?.setVisible(true);
    this.trophy = false;
    this.ray = 0;
    this.scene.cameras?.main?.setFollowOffset(0, 0);
    this.gear?.clear();
    this.aimG?.clear();
    this.rodG?.clear();
    const { player } = this.scene;
    if (this.state !== 'idle' && player?.scene) player.stop().setTexture(ensureChibiTexture(this.scene, this.hooks.look()), idleFrame(this.facing));
    this.state = 'idle';
  }

  /* ---------- Chuyển động mỗi khung hình ---------- */

  /** Chỗ tay nắm cần, nhấp nhô theo nhịp thở của khung hình. */
  gripPoint(pose = this.pose) {
    const g = fishGrip(pose, this.facing);
    const breath = String(this.scene.player.frame.name).includes('|') ? 1 : 0;
    return { x: this.pos.x + g.x, y: this.scene.player.y + g.y + breath };
  }

  /** Các điểm dọc cần, từ đuôi cán tới ngọn. */
  rodPoints() {
    return rodPoints(this.gripPoint(), this.facing, this.rod.angle, this.rod.bend);
  }

  rodTip() {
    return this.rodPoints().at(-1);
  }

  /** Chỗ phao chạm mặt nước. */
  bobberPoint() {
    return { x: this.bob.x, y: this.mode === 'float' ? this.surface : this.bob.y };
  }

  /** Chỗ buộc dây: đầu ăng-ten, hoặc mặt nước nếu phao đã chìm hẳn. */
  linePoint() {
    if (this.mode === 'float') return { x: this.bobber.x, y: Math.min(this.bobber.y - BOB.water, Math.round(this.surface)) };
    const r = this.bobber.rotation;
    return { x: this.bob.x + Math.sin(r) * BOB.water, y: this.bob.y - Math.cos(r) * BOB.water };
  }

  /** Gọi mỗi khung hình. @param {number} delta giây */
  update(delta = 0) {
    if (!this.active) return;
    const dt = Math.min(delta, 1 / 30);
    const t = this.scene.time.now / 1000;
    if (this.state === 'charging') {
      const k = easeOut(clamp01((this.scene.time.now - this.chargedAt) / 1000 / WIND_UP.seconds));
      this.rod.angle = lerp(0.6, WIND_UP.angle[this.facing] - this.power * 0.12, k);
      this.rod.bend = -0.1 * k - 0.45 * this.power;
    } else if (this.state === 'waiting') {
      this.pose = 'hold';
      this.rod.angle += (this.rest + Math.sin(t * 1.3) * 0.02 - this.rod.angle) * Math.min(1, dt * 8);
      this.rod.bend += (0.1 + Math.max(0, this.dip) * 0.03 - this.rod.bend) * Math.min(1, dt * 14);
      this.sag += (5 + Math.min(12, Math.abs(this.spot.x - this.pos.x) * 0.08) - this.sag) * Math.min(1, dt * 2);
    } else if (this.state === 'playing') {
      // Giằng co: cần cong và rung theo lực kéo; căng quá thì ghì cần ra sau
      if (this.tension > 0.62) this.pose = 'back';
      else if (this.tension < 0.5) this.pose = 'hold';
      const jitter = (Math.random() - 0.5) * this.shake;
      this.rod.bend += (0.35 + this.tension * 0.95 + jitter * 0.12 - this.rod.bend) * Math.min(1, dt * 10);
      const want = Math.max(0.08, this.rest - 0.3 - this.tension * 0.25);
      this.rod.angle += (want + jitter * 0.05 - this.rod.angle) * Math.min(1, dt * 9);
      this.sag += (0 - this.sag) * Math.min(1, dt * 6);
    }
    if (this.mode === 'float') this.floatBobber(t, dt);
    else if (this.mode === 'hang') this.swingBobber(dt);
    this.placeBobber();
    if (this.lure) {
      const p = this.bobberPoint();
      this.lure.setVisible(this.mode === 'float').setPosition(p.x, p.y + 5).setScale(0.75 + Math.sin(t * 2.6) * 0.14).setAlpha(0.75 + Math.sin(t * 4.1) * 0.2);
    }
    this.moveShadow(dt);
    if (this.trophy) {
      this.gear.clear();
      this.rodG.clear();
      return;
    }
    this.posePlayer();
    this.drawGear(dt);
  }

  /** Phao nổi: dập dềnh theo sóng, chìm xuống rồi bật lên như lò xo; cá kéo thì lặn hẳn và bị lôi qua lại. */
  floatBobber(t, dt) {
    const pulled = this.drag === null && (this.state === 'playing' || this.state === 'reeling');
    [this.dip, this.dipV] = spring(this.dip, this.dipV, pulled ? 11 : 0, 120, 6, dt);
    if (this.dip < -3) [this.dip, this.dipV] = [-3, 0];
    if (this.drag !== null) {
      this.bob.x = this.drag;
      return;
    }
    const sway = pulled ? Math.sin(t * 2.1) * 9 + Math.sin(t * 5.3) * 4 : Math.sin(t * 0.9) * 1.5;
    this.bob.x += (this.spot.x + sway - this.bob.x) * Math.min(1, dt * 8);
    this.surface = this.spot.y + (pulled ? 0 : Math.sin(t * 2.2) * 0.9);
    if (!pulled && t > (this.rippleAt ?? 0)) {
      this.rippleAt = t + 1.5;
      this.fx.ring(this.bob.x, this.surface, 7, 1.2, 0.45);
    }
  }

  /** Phao treo ở ngọn cần: con lắc đung đưa theo cần. */
  swingBobber(dt) {
    if (!dt) return;
    const { bob } = this;
    const tip = this.rodTip();
    const was = { x: bob.x, y: bob.y };
    const drag = Math.exp(-2.5 * dt);
    const x = bob.x + bob.vx * drag * dt;
    const y = bob.y + (bob.vy * drag + 600 * dt) * dt;
    const d = Math.hypot(x - tip.x, y - tip.y) || 1;
    // Phao còn ở xa (vừa gỡ cá) thì dây thu ngắn dần lại, không giật cái vèo
    const k = Math.max(HANG, Math.min(d, Math.hypot(was.x - tip.x, was.y - tip.y) - 200 * dt)) / d;
    bob.x = tip.x + (x - tip.x) * k;
    bob.y = tip.y + (y - tip.y) * k;
    bob.vx = clamp((bob.x - was.x) / dt, -420, 420);
    bob.vy = clamp((bob.y - was.y) / dt, -420, 420);
    this.tilt = Math.atan2(tip.x - bob.x, bob.y - tip.y);
  }

  /** Đặt ảnh phao; đang nổi thì cắt đúng mặt nước: phần trên rõ, phần dưới mờ xanh. */
  placeBobber() {
    const { bobber, sunk, mode } = this;
    bobber.setVisible(mode !== 'gone');
    sunk.setVisible(mode === 'float');
    if (mode === 'gone') return;
    if (mode !== 'float') {
      bobber.setCrop().setPosition(this.bob.x, this.bob.y).setRotation(this.tilt || 0);
      return;
    }
    const dip = Math.round(this.dip);
    const cut = clamp(BOB.water - dip, 0, BOB.body);
    const x = Math.round(this.bob.x) + 0.5;
    const y = Math.round(this.surface) + dip;
    bobber.setRotation(0).setPosition(x, y).setCrop(0, 0, BOB.w, cut);
    sunk.setPosition(x, y).setCrop(0, cut, BOB.w, BOB.body - cut).setAlpha(clamp(0.42 - this.dip * 0.025, 0.1, 0.42)); // càng sâu càng mờ
    this.bob.y = y;
  }

  /** Cho nhân vật cầm cần đúng tư thế (nhịp thở tự thêm hậu tố |neck, |chest vào tên khung). */
  posePlayer() {
    const { player } = this.scene;
    const frame = fishFrame(this.pose, this.facing);
    if (player.texture.key !== this.poseKey) {
      // Lần đầu, hoặc cảnh vừa đổi diện mạo giữa chừng
      this.poseKey = ensureFishingTexture(this.scene, this.hooks.look());
      player.anims.stop();
      player.setTexture(this.poseKey, frame);
    } else if (String(player.frame.name).split('|')[0] !== frame) player.setFrame(frame);
  }

  moveShadow(dt) {
    const s = this.shadow;
    if (!s) return;
    if (s.gone) {
      // Lặn mất
      s.gone += dt;
      s.radius += dt * 60;
      s.rope.setAlpha(Math.max(0, 0.4 - s.gone));
    } else {
      s.rope.setAlpha(Math.min(0.4, s.rope.alpha + dt * 0.25));
      const want = s.lunge === 2 ? 4 : s.lunge === 1 ? 7 : 30 + Math.sin(this.scene.time.now / 900) * 8;
      s.radius += (want - s.radius) * Math.min(1, dt * (s.lunge ? 6 : 1.5));
      if (s.lunge === 1 && s.radius < 11) s.lunge = 0;
      s.angle += dt * (s.lunge ? 2.2 : 0.9);
    }
    const c = s.gone ? this.spot : this.bobberPoint();
    const x = c.x + Math.cos(s.angle) * s.radius;
    const y = c.y + Math.sin(s.angle) * s.radius * 0.6 + 3;
    const heading = Math.atan2(Math.cos(s.angle) * 0.6, -Math.sin(s.angle));
    s.body.phase += dt * 9;
    s.body.follow(x, y, heading);
    s.rope.setPosition(x, y).setDirty();
  }

  /* ---------- Vẽ ---------- */

  drawGear(dt) {
    const g = this.gear;
    g.clear();
    this.rodG.clear();
    this.aimG.clear();
    const rod = this.rodPoints();
    const tip = rod.at(-1);
    if (this.bobShadow) {
      const { x, y, k } = this.bobShadow;
      g.fillStyle(0x1d3350, 0.1 + k * 0.15).fillRect(Math.round(x) - 3, Math.round(y), 7, 2).fillRect(Math.round(x) - 2, Math.round(y) - 1, 5, 4);
    }
    if (this.mode === 'gone') this.mid = null;
    else {
      const d = this.danger;
      const color = rgb(this.kit.rod.line_color).reduce((v, c, i) => (v << 8) | Math.round(lerp(c, LINE_DANGER[i], d)), 0);
      const line = cells(this.curve(tip, this.linePoint(), dt));
      if (this.ray) this.pixels(g, line, 0xffe08a, 0.5 * this.ray, 3); // tia sáng của cú quăng hoàn hảo
      this.pixels(g, line, color, 0.9);
    }
    if (this.mode === 'float') {
      // Gợn nước ôm quanh phao
      const [x, y] = [Math.round(this.bob.x), Math.round(this.surface)];
      g.fillStyle(0xffffff, 0.75).fillRect(x - 6, y, 3, 1).fillRect(x + 4, y, 3, 1);
      g.fillStyle(0xffffff, 0.45).fillRect(x - 4, y + 1, 9, 1);
    }
    if (this.broken) {
      const b = this.broken;
      const mid = { x: (tip.x + b.x) / 2, y: (tip.y + b.y) / 2 + Math.sin(b.wave * 40) * 14 };
      this.pixels(g, cells(linePoints(tip, mid, b)), 0xffffff, 0.8 * (1 - b.wave));
    }
    const behind = rodBehind(this.facing, this.rod.angle);
    this.rodG.setDepth(behind ? this.pos.y - 0.1 : GEAR_DEPTH + 3);
    this.drawRod(this.rodG, rod, behind);
    if (this.state === 'charging') this.drawAim(this.aimG);
  }

  /** Dây từ ngọn cần tới phao: giữa dây trễ theo quán tính; phần chạm nước thì nằm trên mặt nước. */
  curve(tip, end, dt) {
    const hang = this.mode === 'hang';
    const want = { x: (tip.x + end.x) / 2, y: (tip.y + end.y) / 2 + (hang ? 0 : this.sag * 2) };
    if (!this.mid || hang) this.mid = { ...want, vx: 0, vy: 0 };
    const m = this.mid;
    [m.x, m.vx] = spring(m.x, m.vx, want.x, 260, 16, dt);
    [m.y, m.vy] = spring(m.y, m.vy, want.y, 260, 16, dt);
    const hum = this.state === 'playing' ? Math.sin(this.scene.time.now / 18) * this.shake * 1.5 : 0;
    const floor = this.mode === 'float' ? (t) => lerp(this.pos.y, this.surface, t) : null;
    return linePoints(tip, { x: m.x + hum, y: m.y + hum }, end, floor);
  }

  /** Tô các ô điểm ảnh, gộp ô liền nhau cùng hàng cho nhẹ. */
  pixels(g, list, color, alpha = 1, size = 1) {
    g.fillStyle(color, alpha);
    const o = (size - 1) / 2;
    for (let i = 0; i < list.length; i++) {
      const { y } = list[i];
      let a = list[i].x;
      let b = a;
      while (list[i + 1]?.y === y) {
        i++;
        a = Math.min(a, list[i].x);
        b = Math.max(b, list[i].x);
      }
      g.fillRect(a - o, y - o, b - a + size, size);
    }
  }

  /** Thân cần kiểu pixel: cán, máy quay dây, thân thon dần có khoen dẫn dây; sắp gãy thì có vết nứt. */
  drawRod(g, rod, behind) {
    const { level } = this.kit.rod;
    const { shaft, grip, outline } = this.paint;
    const parts = [cells(rod)];
    if (this.split !== null && this.split !== undefined) {
      // Gãy: nửa trên rơi và xoay rời ra
      const cut = SPLIT_AT / (rod.length - 1);
      const c = rod[SPLIT_AT];
      const a = this.split * 2.4 * this.dir;
      const [fallX, fallY] = [this.split * 16 * this.dir, this.split ** 2 * 34];
      const upper = rod.slice(SPLIT_AT).map((p) => ({
        x: c.x + fallX + (p.x - c.x) * Math.cos(a) - (p.y - c.y) * Math.sin(a),
        y: c.y + fallY + (p.x - c.x) * Math.sin(a) + (p.y - c.y) * Math.cos(a),
      }));
      parts[0] = parts[0].filter((p) => p.k <= cut);
      parts.push(cells(upper).map((p) => ({ ...p, k: lerp(cut, 1, p.k) })));
    }
    for (const list of parts) {
      // Viền dày ở gốc, hết hẳn ở đoạn ngọn để cần trông thon
      g.fillStyle(outline, 1);
      for (const { x, y, k } of list) {
        if (k < 0.55) g.fillRect(x - 1, y, 4, 2).fillRect(x, y - 1, 2, 4);
        else if (k < 0.86) g.fillRect(x - 1, y, 3, 1).fillRect(x, y - 1, 1, 3);
      }
      const tone = (k) => (k < 0.26 ? grip : shaft[Math.min(shaft.length - 1, Math.floor(((k - 0.26) / 0.74) * shaft.length))]);
      for (const { x, y, k } of list) if (k < 0.55) g.fillStyle(tone(k).dark, 1).fillRect(x, y, 2, 2);
      for (const { x, y, k } of list) g.fillStyle(k > 0.86 ? tone(k).dark : tone(k).light, 1).fillRect(x, y, 1, 1);
      for (const at of [0.45, 0.65, 0.82, 1]) {
        const p = list.find((c) => c.k >= at - 0.001);
        if (p && p !== list[0]) g.fillStyle(level === 1 ? 0x4f7a34 : 0xfff3d0, 1).fillRect(p.x, p.y, 1, 1); // mắt tre / khoen
      }
    }
    const base = parts[0];
    const wheel = base.find((p) => p.k >= 0.24);
    const wx = wheel.x - (this.dir > 0 ? 2 : 0);
    g.fillStyle(outline, 1).fillRect(wx - 1, wheel.y + 1, 5, 3).fillRect(wx, wheel.y, 3, 5);
    g.fillStyle(num((RODS[level] ?? RODS[1]).reel), 1).fillRect(wx, wheel.y + 1, 3, 3);
    g.fillStyle(0xffffff, 0.9).fillRect(wx, wheel.y + 1, 1, 1);
    if (level >= 3) {
      const t = this.scene.time.now / 260;
      const p = base[Math.min(base.length - 1, Math.floor(base.length * (0.3 + 0.1 * (Math.floor(t) % 7))))];
      const s = Math.round(Math.abs(Math.sin(t * Math.PI)) * 2);
      g.fillStyle(level === 4 ? 0xfff3a0 : 0xffffff, 1).fillRect(p.x - s, p.y, s * 2 + 1, 1).fillRect(p.x, p.y - s, 1, s * 2 + 1);
    }
    if (this.low && parts.length === 1) {
      g.fillStyle(0x2a1420, 1);
      for (const at of [0.4, 0.62]) {
        const p = base.find((c) => c.k >= at);
        g.fillRect(p.x - 1, p.y - 1, 1, 2).fillRect(p.x, p.y + 1, 1, 1).fillRect(p.x + 1, p.y + 2, 2, 1);
      }
    }
    if (!behind) {
      // Nắm tay khép quanh cán
      const [x, y] = [Math.round(rod[1].x), Math.round(rod[1].y)];
      g.fillStyle(SKIN.line, 1).fillRect(x - 2, y - 1, 5, 3).fillRect(x - 1, y - 2, 3, 5);
      g.fillStyle(SKIN.fill, 1).fillRect(x - 1, y - 1, 3, 3);
    }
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
}
