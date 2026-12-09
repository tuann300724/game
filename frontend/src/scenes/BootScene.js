// Scene khởi động: tải số liệu game, kiểm tra phiên đăng nhập, điều hướng.
import { api, getToken } from '../api/client.js';
import { loadClothing } from '../systems/manifest.js';
import { enterGame } from '../systems/session.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create() {
    const { width, height } = this.scale;
    this.cameras.main.setBackgroundColor('#ffe9f2');
    this.status = this.add
      .text(width / 2, height / 2, 'Đang tải đảo…', {
        fontFamily: 'Quicksand, "Segoe UI", sans-serif',
        fontSize: '22px',
        fontStyle: 'bold',
        color: '#c06c8c',
        align: 'center',
        wordWrap: { width: Math.min(420, width - 40) },
      })
      .setOrigin(0.5);
    this.tweens.add({ targets: this.status, scale: 1.06, yoyo: true, repeat: -1, duration: 700 });
    this.start();
  }

  /** Thử lại vô hạn khi mất mạng — banner mất kết nối do ConnectionMonitor hiển thị. */
  async withRetry(fn) {
    for (;;) {
      try {
        return await fn();
      } catch (err) {
        if (!err.isNetwork) throw err;
        this.status?.setText('Chưa kết nối được máy chủ.\nĐang thử lại…');
        await sleep(3000);
      }
    }
  }

  async start() {
    const data = await this.withRetry(() => api.gameData());
    await loadClothing(data);
    this.registry.set('gameData', data);

    if (!getToken()) {
      this.scene.start('Login');
      return;
    }
    try {
      await this.withRetry(() => enterGame(this, 'Chào mừng trở lại đảo!'));
    } catch (err) {
      // 401 đã được main.js xử lý (quay về màn đăng nhập); lỗi khác cũng quay về đăng nhập
      if (err.status !== 401) this.scene.start('Login', { message: err.message });
    }
  }
}
