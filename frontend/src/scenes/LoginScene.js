// Màn hình đăng nhập / đăng ký.
import { api, setToken } from '../api/client.js';
import { Backdrop } from '../systems/backdrop.js';
import { CHIBI_SCALE, breathe, ensureChibiTexture, idleFrame } from '../systems/chibi.js';
import { audio } from '../systems/audio.js';
import { enterGame } from '../systems/session.js';
import { createAuthPanel } from '../ui/authPanel.js';
import { mountForScene } from '../ui/dom.js';
import { toast } from '../ui/toast.js';

export class LoginScene extends Phaser.Scene {
  constructor() {
    super('Login');
  }

  init(data) {
    this.message = data?.message;
  }

  create() {
    this.backdrop = new Backdrop(this);

    // Vài cư dân chibi đi dạo trên đảo cho vui mắt
    const palette = this.registry.get('gameData').character;
    this.walkers = [];
    for (let i = 0; i < 3; i++) {
      const hair = palette.hair_colors[(i * 3 + 1) % palette.hair_colors.length].hex;
      const shirt = palette.shirt_colors[(i * 2 + 2) % palette.shirt_colors.length].hex;
      const key = ensureChibiTexture(this, {
        hair,
        shirt,
        ...[
          { gender: 'female', outfit: 'hoodie_cat', headwear: 'cat_black' },
          { gender: 'male', outfit: 'hoodie_crown' },
          { gender: 'female', hairStyle: 'twintails', outfit: 'sailor', bottom: 'skirt_blue' },
        ][i],
      });
      const sprite = breathe(this.add.sprite(0, 0, key, idleFrame('down')).setOrigin(0.5, 1).setScale(2 * CHIBI_SCALE));
      this.walkers.push({ sprite, key, speed: 22 + i * 9, dir: i % 2 ? -1 : 1 });
    }
    this.layoutWalkers();
    this.scale.on('resize', this.layoutWalkers, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.layoutWalkers, this));

    mountForScene(
      this,
      createAuthPanel({
        onSubmit: async (mode, username, password) => {
          const res = mode === 'login' ? await api.login(username, password) : await api.register(username, password);
          setToken(res.access_token);
          audio.success();
          if (res.user.has_character) {
            await enterGame(this, `Chào mừng trở lại, ${username}!`);
          } else {
            toast(mode === 'register' ? 'Tạo tài khoản thành công!' : 'Đăng nhập thành công!', 'success');
            this.scene.start('CreateCharacter');
          }
        },
      }),
    );
    if (this.message) toast(this.message, 'error', 3500);
  }

  layoutWalkers() {
    const { width } = this.scale;
    this.walkers.forEach((w, i) => {
      w.sprite.setPosition(width * (0.3 + i * 0.2), this.backdrop.groundY + 4);
      w.sprite.play(`${w.key}_walk_${w.dir > 0 ? 'right' : 'left'}`);
    });
  }

  update(_time, delta) {
    const { width } = this.scale;
    const minX = width * 0.5 - Math.min(width * 0.28, 250);
    const maxX = width * 0.5 + Math.min(width * 0.28, 250);
    for (const w of this.walkers) {
      w.sprite.x += w.dir * w.speed * (delta / 1000);
      if (w.sprite.x < minX || w.sprite.x > maxX) {
        w.dir *= -1;
        w.sprite.x = Phaser.Math.Clamp(w.sprite.x, minX, maxX);
        w.sprite.play(`${w.key}_walk_${w.dir > 0 ? 'right' : 'left'}`);
      }
    }
  }
}
