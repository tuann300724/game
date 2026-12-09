// Gộp bàn phím (WASD + mũi tên) và joystick ảo thành một vector di chuyển.
import { VirtualJoystick, wantsJoystick } from './joystick.js';
import { settingsEvents } from './settings.js';

export class MoveInput {
  /**
   * @param {Phaser.Scene} scene
   * @param {HTMLElement} uiParent nơi gắn joystick
   */
  constructor(scene, uiParent) {
    const kb = scene.input.keyboard;
    this.keys = kb.addKeys({
      up: 'UP',
      down: 'DOWN',
      left: 'LEFT',
      right: 'RIGHT',
      w: 'W',
      a: 'A',
      s: 'S',
      d: 'D',
    }, false); // không chặn phím toàn cục, để ô nhập liệu ở màn khác vẫn gõ được W/A/S/D
    this.uiParent = uiParent;
    this.joystick = null;
    this.enabled = true;
    this.syncJoystick();
    // Bật/tắt joystick ngay khi đổi cài đặt, xoay màn hình hay đổi cỡ cửa sổ
    const sync = () => this.syncJoystick();
    settingsEvents.addEventListener('change', sync);
    window.addEventListener('resize', sync);

    // Mất focus khi đang giữ phím thì trình duyệt không gửi keyup -> nhân vật tự đi mãi.
    // Vì vậy reset toàn bộ phím khi cửa sổ mất focus hoặc tab bị ẩn.
    const release = () => kb.resetKeys();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') release();
    };
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', onVisibility);

    scene.events.once('shutdown', () => {
      this.joystick?.destroy();
      this.joystick = null;
      document.body.classList.remove('has-joystick');
      settingsEvents.removeEventListener('change', sync);
      window.removeEventListener('resize', sync);
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', onVisibility);
    });
  }

  /** Tắt thì gỡ hẳn joystick: vùng chạm của nó phủ 55% màn hình phía dưới, che mất canvas. */
  setEnabled(enabled) {
    this.enabled = enabled;
    this.syncJoystick();
  }

  /** Tạo hoặc gỡ joystick cho khớp cài đặt hiện tại. */
  syncJoystick() {
    const want = this.enabled && wantsJoystick();
    if (want && !this.joystick) {
      // Đặt joystick đầu tiên trong lớp UI để HUD/nút/chat luôn nằm trên và bấm được
      this.joystick = new VirtualJoystick(this.uiParent);
      this.uiParent.prepend(this.joystick.zone);
    } else if (!want && this.joystick) {
      this.joystick.destroy();
      this.joystick = null;
    }
    document.body.classList.toggle('has-joystick', want);
  }

  /** Vector di chuyển, độ dài tối đa 1. */
  vector() {
    const k = this.keys;
    let x = (k.right.isDown || k.d.isDown ? 1 : 0) - (k.left.isDown || k.a.isDown ? 1 : 0);
    let y = (k.down.isDown || k.s.isDown ? 1 : 0) - (k.up.isDown || k.w.isDown ? 1 : 0);
    if (x === 0 && y === 0 && this.joystick) {
      ({ x, y } = this.joystick.vector);
    }
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    return { x, y };
  }
}
