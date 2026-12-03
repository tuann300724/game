// Phông nền pastel cho màn đăng nhập/tạo nhân vật: trời, mây trôi, biển, đảo nhỏ.

export class Backdrop {
  /** @param {Phaser.Scene} scene */
  constructor(scene) {
    this.scene = scene;
    this.sky = scene.add.graphics().setDepth(-100);
    this.sea = scene.add.graphics().setDepth(-90);
    this.clouds = [];
    for (let i = 0; i < 6; i++) {
      const c = scene.add.container(0, 0).setDepth(-95);
      const g = scene.add.graphics();
      g.fillStyle(0xffffff, 0.9);
      g.fillCircle(0, 0, 22);
      g.fillCircle(24, -8, 26);
      g.fillCircle(50, 0, 20);
      g.fillRoundedRect(-18, 0, 86, 18, 9);
      c.add(g);
      c.setScale(0.6 + Math.random() * 0.7);
      this.clouds.push(c);
    }
    this.draw();
    this.onResize = () => this.draw();
    scene.scale.on('resize', this.onResize);
    scene.events.once('shutdown', () => scene.scale.off('resize', this.onResize));
  }

  draw() {
    const { width: w, height: h } = this.scene.scale;
    this.sky.clear();
    this.sky.fillGradientStyle(0xbfe6ff, 0xbfe6ff, 0xffe1ee, 0xffe1ee, 1);
    this.sky.fillRect(0, 0, w, h);
    this.sky.fillStyle(0xfff3b0, 0.9);
    this.sky.fillCircle(w * 0.82, h * 0.16, 46);
    this.sky.fillStyle(0xfff3b0, 0.3);
    this.sky.fillCircle(w * 0.82, h * 0.16, 70);

    const seaY = h * 0.72;
    this.sea.clear();
    this.sea.fillStyle(0x9ad7f0, 1);
    this.sea.fillRect(0, seaY, w, h - seaY);
    this.sea.fillStyle(0xffffff, 0.5);
    for (let x = 0; x < w; x += 60) this.sea.fillEllipse(x + ((seaY / 7) % 60), seaY + 18, 26, 4);
    // Đảo nhỏ
    this.sea.fillStyle(0xfbe9c0, 1);
    this.sea.fillEllipse(w * 0.5, seaY + 6, Math.min(w * 0.7, 640), 60);
    this.sea.fillStyle(0xbfe8b0, 1);
    this.sea.fillEllipse(w * 0.5, seaY - 2, Math.min(w * 0.6, 560), 44);

    this.clouds.forEach((c, i) => {
      c.setPosition(((i * 0.23 + 0.05) % 1) * w, h * (0.08 + (i % 3) * 0.12));
      this.scene.tweens.killTweensOf(c);
      this.scene.tweens.add({
        targets: c,
        x: c.x + 80 + i * 10,
        duration: 9000 + i * 1500,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    });
  }

  get groundY() {
    return this.scene.scale.height * 0.72 - 6;
  }
}
