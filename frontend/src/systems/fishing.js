// Điều khiển một lượt câu: quăng cần -> phao nổi -> cá cắn (giờ do server hẹn) -> minigame -> gửi kết quả.
import { api } from '../api/client.js';
import { playFishingMinigame } from '../ui/fishingMinigame.js';
import { toast } from '../ui/toast.js';
import { audio } from './audio.js';
import { splash } from './effects.js';

export class FishingController {
  /**
   * @param {Phaser.Scene} scene
   * @param {{onResult: (res: object) => void, onError: (err: any) => void}} hooks
   */
  constructor(scene, hooks) {
    this.scene = scene;
    this.hooks = hooks;
    this.state = 'idle'; // idle | casting | waiting | playing | reeling
    this.objects = [];
    this.biteTimer = null;
    this.line = scene.add.graphics().setDepth(8e5);
    scene.events.once('shutdown', () => this.cleanup());
  }

  get active() {
    return this.state !== 'idle';
  }

  /** Bắt đầu câu. waterPoint: tâm ô nước gần nhất (để thả phao). */
  async start(pos, facing, waterPoint) {
    if (this.active) return;
    this.state = 'casting';
    const scene = this.scene;
    const rodX = pos.x + (facing === 'left' ? -12 : 12);
    const rodY = pos.y - 26;
    const rod = scene.add.image(rodX, rodY, 'tool_rod').setScale(0.5 * (facing === 'left' ? -1 : 1), 0.5).setDepth(pos.y + 1);
    const bobber = scene.add.image(rodX, rodY, 'bobber').setScale(0.5).setDepth(8e5 + 1);
    this.objects.push(rod, bobber);
    this.rodTip = { x: rodX + (facing === 'left' ? -7 : 7), y: rodY - 7 };
    this.bobber = bobber;
    audio.cast();

    // Phao bay theo đường cong tới mặt nước
    scene.tweens.add({ targets: rod, angle: facing === 'left' ? 30 : -30, duration: 160, yoyo: true });
    const flight = new Promise((resolve) => {
      scene.tweens.addCounter({
        from: 0,
        to: 1,
        duration: 520,
        ease: 'Sine.easeOut',
        onUpdate: (tw) => {
          const t = tw.getValue();
          bobber.x = rodX + (waterPoint.x - rodX) * t;
          bobber.y = rodY + (waterPoint.y - rodY) * t - Math.sin(t * Math.PI) * 40;
          this.drawLine();
        },
        onComplete: resolve,
      });
    });

    let res;
    try {
      [res] = await Promise.all([api.fishingCast(pos), flight]);
    } catch (err) {
      this.cleanup();
      this.hooks.onError(err);
      return;
    }
    if (this.state !== 'casting') return; // đã huỷ trong lúc chờ
    splash(scene, bobber.x, bobber.y);
    audio.splash();
    this.state = 'waiting';
    this.session = res;
    toast(`Đang câu ở ${res.location_name}… chờ phao động nhé!`, 'info', 2200);

    // Phao nhấp nhô nhẹ trong lúc chờ
    this.bobTween = scene.tweens.add({ targets: bobber, y: bobber.y + 2, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    this.biteTimer = scene.time.delayedCall(res.bite_in_seconds * 1000, () => this.onBite());
  }

  drawLine() {
    if (!this.bobber || !this.rodTip) return;
    this.line.clear();
    this.line.lineStyle(1, 0xffffff, 0.9);
    const midX = (this.rodTip.x + this.bobber.x) / 2;
    const midY = Math.max(this.rodTip.y, this.bobber.y) + 10;
    const curve = new Phaser.Curves.QuadraticBezier(
      new Phaser.Math.Vector2(this.rodTip.x, this.rodTip.y),
      new Phaser.Math.Vector2(midX, midY),
      new Phaser.Math.Vector2(this.bobber.x, this.bobber.y - 3),
    );
    curve.draw(this.line, 16);
  }

  async onBite() {
    if (this.state !== 'waiting') return;
    this.state = 'playing';
    const scene = this.scene;
    this.bobTween?.stop();
    audio.bite();
    splash(scene, this.bobber.x, this.bobber.y);
    scene.tweens.add({ targets: this.bobber, y: this.bobber.y + 5, duration: 90, yoyo: true, repeat: 3 });
    const mark = scene.add
      .text(this.rodTip.x, this.rodTip.y - 18, '!', {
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
    scene.tweens.add({ targets: mark, scale: { from: 0.4, to: 1.2 }, duration: 250, yoyo: true, repeat: 1 });

    const { toggles } = await playFishingMinigame(this.session.minigame);
    if (this.state !== 'playing') return;
    this.state = 'reeling';
    try {
      // Chỉ gửi nhịp bấm/thả; server tự chạy lại ván để biết thắng hay thua
      const res = await api.fishingReel(this.session.session_id, toggles);
      this.hooks.onResult(res, this.bobber ? { x: this.bobber.x, y: this.bobber.y } : null);
    } catch (err) {
      this.hooks.onError(err);
    } finally {
      this.cleanup();
    }
  }

  /** Thu cần khi đang chờ (không gửi gì lên server; phiên sẽ bị huỷ ở lần quăng sau). */
  cancel() {
    if (this.state === 'waiting' || this.state === 'casting') {
      toast('Đã thu cần.', 'info', 1500);
      this.cleanup();
    }
  }

  cleanup() {
    this.biteTimer?.remove(false);
    this.biteTimer = null;
    this.bobTween?.stop();
    this.objects.forEach((o) => o.destroy());
    this.objects = [];
    this.bobber = null;
    this.line?.clear();
    this.state = 'idle';
  }

  update() {
    if (this.state === 'waiting' || this.state === 'playing') this.drawLine();
  }
}
