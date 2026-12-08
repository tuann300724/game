// Phông nền pixel cho màn đăng nhập/tạo nhân vật: trời chuyển sắc, mặt trời, núi xa, biển và đảo nhỏ.
import { Pix, bayer, hash, noise, pixTexture } from './pixelKit.js';
import { hillTexture, peakTexture, treeTextures, waveAnim } from './pixelProps.js';

const SKY = ['#9fd4f7', '#b4def9', '#cae6f8', '#dfe6f6', '#f2dff0', '#ffdbe6', '#ffe6d8'];
const SEA = ['#a8ecec', '#7fd6ea', '#62bfe3', '#55abd9'];
const PX = 3; // mỗi điểm ảnh của phông to 3px màn hình

function cloudPix(v) {
  const p = new Pix(60, 26);
  const c = { h: '#ffffff', l: '#ffffff', b: '#eef3ff', d: '#d3def6', o: '#d3def6' };
  for (const [x, y, r] of [[14, 17, 8], [44, 17, 7], [22, 12, 9], [35, 11, 10 - v], [29, 18, 8]]) p.ball(x, y, r, r, c, false);
  return p.area(9, 21, 42, 3, '#d3def6');
}

export class Backdrop {
  /** @param {Phaser.Scene} scene */
  constructor(scene) {
    this.scene = scene;
    treeTextures(scene);
    this.layers = [];
    this.clouds = Array.from({ length: 6 }, (_, i) => scene.add.image(0, 0, pixTexture(scene, `bg_cloud${i % 2}`, () => cloudPix(i % 2))).setScale(i % 3 ? PX : PX - 1).setDepth(-95));
    this.draw();
    this.onResize = () => this.draw();
    scene.scale.on('resize', this.onResize);
    scene.events.once('shutdown', () => scene.scale.off('resize', this.onResize));
  }

  draw() {
    const { scene } = this;
    const { width: w, height: h } = scene.scale;
    for (const o of this.layers) o.destroy();
    this.layers = [];
    const add = (x, y, key, depth, scale = PX) => {
      const img = scene.add.image(Math.round(x), Math.round(y), key).setOrigin(0.5, 1).setScale(scale).setDepth(depth);
      this.layers.push(img);
      return img;
    };

    const cw = Math.max(1, Math.ceil(w / PX));
    const ch = Math.max(1, Math.ceil(h / PX));
    const seaY = Math.round(ch * 0.72);
    const sun = { x: cw * 0.82, y: ch * 0.16 };
    const isle = { x: cw / 2, rx: Math.min(cw * 0.38, 115), ry: 13 };
    const p = new Pix(cw, ch).area(0, 0, cw, ch, (x, y) => {
      if (y < seaY) {
        const d = Math.hypot(x - sun.x, y - sun.y);
        if (d < 14) return d < 11 ? '#fff6c4' : '#ffe99a';
        if (d < 21 && bayer(x, y) > 0.55) return '#fff3cf';
        const t = (y / seaY) * (SKY.length - 1);
        return SKY[Math.min(SKY.length - 1, Math.floor(t + bayer(x, y)))];
      }
      const q = Math.hypot((x - isle.x) / isle.rx, (y - seaY - 2) / isle.ry) + (noise(x, y, 9, 2) - 0.5) * 0.08;
      if (q < 0.82 && y < seaY + 8) return noise(x, y, 12, 3) > 0.55 ? '#b4e28e' : '#9fd584';
      if (q < 0.9 && y < seaY + 10) return '#74b472';
      if (q < 1) return hash(x, y, 4) > 0.9 ? '#eccf9a' : '#fbe6b8';
      if (q < 1.05) return '#ffffff';
      const t = ((y - seaY) / (ch - seaY)) * 3.4;
      if (hash(x >> 3, y, 5) > 0.975) return '#d6f6fb';
      return SEA[Math.min(3, Math.floor(t + bayer(x, y) * 0.6))];
    });
    const key = 'bg_scene';
    if (scene.textures.exists(key)) scene.textures.remove(key);
    pixTexture(scene, key, () => p);
    this.layers.push(scene.add.image(0, 0, key).setOrigin(0, 0).setScale(PX).setDepth(-100));

    // Núi tuyết phía xa, đồi và cây trên đảo
    const base = seaY * PX;
    const span = isle.rx * PX;
    add(w / 2 - span * 0.34, base + 4, peakTexture(scene, true, 0), -90, 2);
    add(w / 2 + span * 0.02, base, peakTexture(scene, true, 1), -91, 2);
    add(w / 2 + span * 0.4, base + 8, hillTexture(scene, 96, 32), -89, 2);
    add(w / 2 + span * 0.46, base - 70, 'tree_sakura', -88, 2);
    add(w / 2 - span * 0.66, base + 12, 'tree_palm', -87, 2);
    add(w / 2 + span * 0.76, base + 14, 'tree_palm', -87, 2).setFlipX(true);
    const wave = waveAnim(scene);
    for (let i = 0; i < 12; i++) {
      const s = scene.add.sprite(hash(i, 1) * w, base + 54 + hash(i, 2) * (h - base - 60), wave, 3).setScale(PX).setDepth(-86).play({ key: wave, delay: hash(i, 3) * 2400 });
      this.layers.push(s);
    }

    this.clouds.forEach((c, i) => {
      scene.tweens.killTweensOf(c);
      c.setPosition(((i * 0.23 + 0.05) % 1) * w, h * (0.08 + (i % 3) * 0.12));
      scene.tweens.add({ targets: c, x: c.x + 80 + i * 10, duration: 9000 + i * 1500, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    });
  }

  get groundY() {
    return this.scene.scale.height * 0.72 + 14;
  }
}
