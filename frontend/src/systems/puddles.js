// Vũng nước sau mưa: đọng dần khi mưa, co lại rồi khô sau khi tạnh. Vị trí cố định theo bản đồ, độ ướt tính từ giờ server
// nên mọi người thấy giống nhau. Lúc mới tạnh, nước còn nhỏ giọt từ tán cây.
import { natureStill } from './breeze.js';
import { Pix, hash, noise, pixTexture } from './pixelKit.js';
import { rippleTexture } from './weatherFx.js';

// Ô đất phẳng đọng được nước và tỉ lệ có vũng trên mỗi ô
const CHANCE = { ':': 0.16, r: 0.075, p: 0.08, a: 0.06, '.': 0.05, '*': 0.05, h: 0.06, m: 0.05 };
const SHAPES = 5;
const STAGES = 6; // từ vũng bé tới đầy
const FW = 44;
const FH = 20;
const DEPTH = -46; // trên mặt đất, dưới chân người và chữ tên khu
const TICK_MS = 140;

/** Độ ướt 0..1 của mặt đất. rain: phần "rain" trong /world/environment; now: giờ server (ms). */
export function wetnessAt(rain, now) {
  if (!rain) return 0;
  const minutes = (iso) => (now - Date.parse(iso)) / 60000;
  const end = rain.ended_at ? Math.max(0, minutes(rain.ended_at)) : 0;
  const full = rain.wet * Math.min(1, Math.max(0, minutes(rain.started_at) - end) / rain.fill_minutes);
  return full * Math.max(0, 1 - end / rain.dry_minutes);
}

/** Chỗ đọng nước trên bản đồ: {x, y: tâm (px), v: hình, order: 0..1 đọng sớm hay muộn, most: cỡ lớn nhất, flip}. */
export function placePuddles(world) {
  const s = world.tile_size;
  const flat = (x, y) => (world.rows[y]?.[x] ?? '') in CHANCE;
  const out = [];
  world.rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const r = (n) => hash(x, y, 140 + n);
      // Vũng rộng hơn một ô: hai bên và phía dưới cũng phải là đất phẳng
      if (!(r(0) < CHANCE[row[x]]) || !flat(x - 1, y) || !flat(x + 1, y) || !flat(x, y + 1)) continue;
      out.push({ x: Math.round((x + 0.3 + r(1) * 0.4) * s), y: Math.round((y + 0.4 + r(2) * 0.4) * s), v: Math.floor(r(3) * SHAPES), order: r(4), most: 2 + Math.ceil(r(6) * 4), flip: r(5) > 0.5 });
    }
  });
  return out;
}

/** Cỡ vũng 0..STAGES (0 = khô) theo độ ướt: chỗ trũng (order nhỏ) đọng trước, khô sau. */
export const puddleStage = (wet, order) => Math.ceil(Math.min(1, Math.max(0, (wet - order * 0.5) / 0.5)) * STAGES);

/** Dải khung của một vũng: mỗi cỡ có hai khung để mặt nước lấp lánh. */
function puddleSheet(scene, v) {
  const key = `puddle_${v}`;
  if (scene.textures.exists(key)) return key;
  const p = new Pix(FW * STAGES * 2, FH);
  for (let stage = 1; stage <= STAGES; stage++) {
    const size = 0.3 + 0.56 * (stage / STAGES);
    const depth = (x, y) => {
      const u = (x + 0.5 - FW / 2) / (FW / 2 - 1);
      const w = (y + 0.5 - FH / 2) / (FH / 2 - 1);
      return size - (Math.abs(u) ** 2.4 + Math.abs(w) ** 2.4) ** (1 / 2.4) - (noise(x + v * 61, y * 1.7 + v * 23, 11, 141) - 0.5) * 0.34;
    };
    for (let glint = 0; glint < 2; glint++) {
      const ox = ((stage - 1) * 2 + glint) * FW;
      for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) {
        const d = depth(x, y);
        if (d <= -0.09) continue;
        if (d <= 0) p.set(ox + x, y, '#3c4a72', 70); // đất ẩm quanh mép
        else if (depth(x, y - 1) <= 0 || depth(x, y - 2) <= 0) p.set(ox + x, y, '#4d6d9e', 225); // bờ trên có bóng
        else if (depth(x, y + 1) <= 0) p.set(ox + x, y, '#cfe8fa', 225); // mép dưới bắt sáng
        else {
          // Mây trời phản chiếu từng mảng, vài vạch sáng nhỏ đổi chỗ cho lấp lánh
          const sky = noise(x + v * 31 + glint * 2, y * 2.6, 8, 142);
          const spark = d > 0.14 && y % 4 === 1 && hash((x + glint * 4) >> 2, y + v * 9, 143) > 0.86;
          p.set(ox + x, y, spark ? '#f6fdff' : sky > 0.56 ? '#a9d3ef' : sky > 0.4 ? '#8fbfe4' : '#7aabd8', 215);
        }
      }
    }
  }
  const tex = scene.textures.addCanvas(key, p.canvas());
  for (let i = 0; i < STAGES * 2; i++) tex.add(i, 0, i * FW, 0, FW, FH);
  tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
  return key;
}

export class Puddles {
  /** @param {Phaser.Scene} scene @param {object} world @param {import('./breeze.js').Breeze} breeze */
  constructor(scene, world, breeze) {
    this.scene = scene;
    this.breeze = breeze;
    this.spots = placePuddles(world).map((p) => ({ ...p, img: null, stage: 0 }));
    this.damp = scene.add.rectangle(0, 0, world.width * world.tile_size, world.height * world.tile_size, 0x2b3f70).setOrigin(0).setDepth(-72).setAlpha(0).setVisible(false);
    this.rings = scene.add.particles(0, 0, rippleTexture(scene), { emitting: false, lifespan: 600, scale: { start: 0.2, end: 0.85 }, alpha: { start: 0.9, end: 0 } }).setDepth(DEPTH + 1);
    this.spray = scene.add.particles(0, 0, pixTexture(scene, 'wx_bead', () => new Pix(2, 2).area(0, 0, 2, 2, '#dff2ff')), {
      emitting: false, lifespan: 330, speed: { min: 30, max: 75 }, angle: { min: 205, max: 335 }, gravityY: 330, alpha: { start: 1, end: 0.2 },
    });
    this.drips = scene.add.particles(0, 0, 'raindrop', { emitting: false, lifespan: 420, speedY: 95, accelerationY: 260, scale: 0.4, alpha: { start: 0.9, end: 0.4 } });
    this.wait = 0;
    this.wet = 0;
  }

  /** @param {number} wet độ ướt 0..1 @param {number} rain độ lớn cơn mưa đang rơi, 0 = đã tạnh */
  update(delta, wet, rain) {
    this.wait -= delta;
    if (this.wait > 0) return;
    this.wait = TICK_MS;
    this.wet = wet;
    this.damp.setAlpha(wet * 0.13).setVisible(wet > 0.01);
    const view = this.scene.cameras.main.worldView;
    const still = natureStill();
    const beat = this.scene.time.now / 620;
    for (const p of this.spots) {
      const seen = p.x > view.x - FW && p.x < view.right + FW && p.y > view.y - FH && p.y < view.bottom + FH;
      p.stage = seen ? Math.ceil((puddleStage(wet, p.order) * p.most) / STAGES) : 0;
      if (!p.stage) {
        p.img?.setVisible(false);
        continue;
      }
      const glint = still ? 0 : Math.floor(beat + p.order * 4) % 2;
      p.img ??= this.scene.add.image(p.x, p.y, puddleSheet(this.scene, p.v)).setFlipX(p.flip).setDepth(DEPTH);
      p.img.setFrame((p.stage - 1) * 2 + glint).setVisible(true);
      if (rain && Math.random() < rain * 0.3) {
        const a = Math.random() * Math.PI * 2;
        const far = Math.random() * 0.45 * (p.stage / STAGES);
        this.rings.emitParticleAt(p.x + Math.cos(a) * far * FW, p.y + Math.sin(a) * far * FH);
      }
    }
    // Vừa tạnh: tán cây còn nhỏ giọt, thưa dần theo độ khô
    if (rain || still || wet < 0.25 || Math.random() > wet * 1.1) return;
    const near = this.breeze.trees.filter((t) => view.contains(t.x, t.y));
    const tree = near[Math.floor(Math.random() * near.length)];
    if (!tree) return;
    const x = tree.x + (Math.random() - 0.5) * 34;
    this.drips.setDepth(tree.y + 1).emitParticleAt(x, tree.y - 24);
    this.scene.time.delayedCall(400, () => this.rings.emitParticleAt(x, tree.y + 4));
  }

  /** Bước chân giẫm vào vũng: nước bắn lên. Trả về true nếu có vũng ở đó. */
  step(x, y) {
    const hit = this.spots.some((p) => p.stage > 1 && Math.hypot((x - p.x) / FW, (y - p.y) / FH) < 0.46 * (0.3 + 0.56 * (p.stage / STAGES)));
    if (!hit) return false;
    this.rings.emitParticleAt(x, y + 1);
    this.spray.setDepth(y + 1).emitParticleAt(x, y - 1, 7);
    return true;
  }
}
