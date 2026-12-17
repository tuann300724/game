// Dựng bản đồ lên scene: mặt đất (terrain.js) + vật thể có chiều sâu (pixelProps.js, houseArt.js).
import { Breeze, growMeadow } from './breeze.js';
import { cityShopTexture } from './cityArt.js';
import { stallTexture, towerArt } from './cityTowers.js';
import { SIGNS, SIGN_COLORS, shopChimneyX, shopTexture } from './houseArt.js';
import { hash } from './pixelKit.js';
import { HILL_RISE, TREES, boatTexture, fenceTexture, fountainTexture, hillTexture, peakTexture, propTexture, rockTexture, treeTextures, waveAnim } from './pixelProps.js';
import { addShoreWaves } from './shoreWaves.js';
import { isWater, paintGround } from './terrain.js';
import { drawScenery, placeZoneTile, stiltTexture, zonePropTexture } from './zoneArt.js';

// Mặt đất không đổi trong phiên chơi nên chỉ vẽ một lần cho mỗi bản đồ
const groundCache = new Map();

function groundTextures(scene, world, key) {
  if (!groundCache.has(world.map_id)) groundCache.set(world.map_id, paintGround(world));
  const { base, foam, field } = groundCache.get(world.map_id);
  const webgl = scene.renderer.type === Phaser.WEBGL;
  for (const [k, canvas] of [[key, base], webgl ? [`${key}_field`, field] : [`${key}_foam`, foam]]) {
    if (!scene.textures.exists(k)) scene.textures.addCanvas(k, canvas).setFilter(Phaser.Textures.FilterMode.NEAREST);
  }
  return webgl;
}

// Màu lá rơi theo loại cây (thông, dừa không rụng lá)
const LEAF_TINT = { tree_oak: 0x8fd58f, tree_lime: 0xb9e58c, tree_apple: 0x8ad0a0, tree_sakura: 0xffc2d6 };

/** Gom các ô đồi 'n' thành từng khối chữ nhật (trả về danh sách {x, y, w, h} theo ô). */
function hillBlocks(rows) {
  const seen = new Set();
  const blocks = [];
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] !== 'n' || seen.has(`${x},${y}`)) continue;
      let w = 1;
      while (row[x + w] === 'n' && !seen.has(`${x + w},${y}`)) w++;
      let h = 1;
      while (rows[y + h]?.slice(x, x + w) === 'n'.repeat(w)) h++;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) seen.add(`${x + i},${y + j}`);
      blocks.push({ x, y, w, h });
    }
  });
  return blocks;
}

/**
 * Vẽ một bản đồ (Sảnh chính hoặc đảo riêng).
 * @param {Phaser.Scene} scene
 * @param {object} world dữ liệu world
 * @param {string} [groundKey] tên texture nền
 */
export function buildWorld(scene, world, groundKey = `ground_${world.map_id}`) {
  const s = world.tile_size;
  const W = world.width * s;
  const H = world.height * s;
  const rows = world.rows;

  // 1) Mặt đất + sóng vỗ bờ
  const webgl = groundTextures(scene, world, groundKey);
  scene.add.image(0, 0, groundKey).setOrigin(0, 0).setDepth(-100);
  if (webgl) addShoreWaves(scene, `${groundKey}_field`, W, H);
  else {
    const foam = scene.add.image(0, 0, `${groundKey}_foam`).setOrigin(0, 0).setDepth(-95);
    scene.tweens.add({ targets: foam, alpha: { from: 0.15, to: 0.9 }, duration: 1800, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
  }

  // 2) Lô đất xây nhà: viền nét đứt + biển gỗ
  const lotG = scene.add.graphics().setDepth(-50);
  for (const lot of world.house_lots ?? []) {
    const x = lot.x * s + 3;
    const y = lot.y * s + 3;
    const w = lot.w * s - 6;
    const h = lot.h * s - 6;
    lotG.lineStyle(2, 0xb39ddb, 0.9);
    const dash = 8;
    for (let i = 0; i < w; i += dash * 2) {
      lotG.lineBetween(x + i, y, x + Math.min(i + dash, w), y);
      lotG.lineBetween(x + i, y + h, x + Math.min(i + dash, w), y + h);
    }
    for (let i = 0; i < h; i += dash * 2) {
      lotG.lineBetween(x, y + i, x, y + Math.min(i + dash, h));
      lotG.lineBetween(x + w, y + i, x + w, y + Math.min(i + dash, h));
    }
  }

  // 3) Tên khu vực in mờ trên mặt đất
  for (const z of world.zones) {
    scene.add
      .text((z.x + z.w / 2) * s, (z.label_y ?? z.y + 0.6) * s, z.name, {
        fontFamily: 'Quicksand, "Segoe UI", sans-serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: z.color,
        strokeThickness: 5,
      })
      .setOrigin(0.5, 0)
      .setAlpha(0.85)
      .setDepth(-40)
      .setResolution(2);
  }

  // 4) Vật thể có chiều sâu (sắp theo y để nhân vật đi trước/sau)
  treeTextures(scene);
  const breeze = new Breeze(scene);
  growMeadow(scene, world, breeze);
  const tree = (img, key, root = 18) => {
    if (LEAF_TINT[key]) breeze.trees.push({ x: img.x, y: img.y, tint: LEAF_TINT[key] });
    return breeze.sway(img, key, { root });
  };
  const stand = (x, bottom, key, depth = bottom) => scene.add.image(Math.round(x), bottom, key).setOrigin(0.5, 1).setDepth(depth);
  const at = (ch, x, y) => (rows[y]?.[x] === ch ? 1 : 0);
  for (let ty = 0; ty < world.height; ty++) {
    for (let tx = 0; tx < world.width; tx++) {
      const ch = rows[ty][tx];
      const cx = tx * s + s / 2;
      const bottom = ty * s + s;
      const r = hash(tx, ty, 99);
      if (placeZoneTile(scene, ch, tx, ty, s, breeze)) continue;
      if (ch === 'T') {
        // Cây cùng loại mọc thành cụm
        const grove = hash(tx >> 2, ty >> 2, 98);
        const kind = r > 0.72 ? Math.floor(hash(tx, ty, 97) * TREES.length) : Math.floor(grove * TREES.length);
        tree(stand(cx + (r - 0.5) * 6, bottom + 3, TREES[kind], bottom), TREES[kind]);
      } else if (ch === 'P') {
        tree(stand(cx, bottom + 2, 'tree_palm', bottom).setFlipX(r > 0.5), 'tree_palm', 8);
      } else if (ch === 'R') {
        stand(cx, bottom + 1, rockTexture(scene, r > 0.5 ? 1 : 0), bottom);
      } else if (ch === '^') {
        // Đỉnh lớn xen đỉnh nhỏ trong một dãy cho đỡ chen chúc
        const run = at('^', tx - 1, ty) + at('^', tx + 1, ty);
        const big = run > 0 && (tx + ty) % 2 === 0;
        stand(cx, bottom + 2, peakTexture(scene, big, r > 0.5 ? 1 : 0), bottom);
      } else if (ch === 'f') {
        const mask = at('f', tx, ty - 1) | (at('f', tx + 1, ty) << 1) | (at('f', tx, ty + 1) << 2) | (at('f', tx - 1, ty) << 3);
        scene.add.image(tx * s, bottom, fenceTexture(scene, mask)).setOrigin(0, 1).setDepth(bottom - 1);
      }
    }
  }
  for (const b of hillBlocks(rows)) {
    const bottom = (b.y + b.h) * s;
    const cx = (b.x + b.w / 2) * s;
    stand(cx, bottom + 3, hillTexture(scene, b.w * s, b.h * s), bottom);
    const kind = TREES[hash(b.x, b.y, 95) > 0.5 ? 4 : 1];
    tree(stand(cx + (hash(b.x, b.y, 96) > 0.5 ? 1 : -1) * b.w * 7, bottom - HILL_RISE - 16, kind, bottom + 1), kind);
  }

  // 5) Nhà trong làng, cửa hàng ở phố + biển tên
  // Nhà cao che mất đường phía sau: cityView.js làm mờ khi nhân vật đi khuất
  const facades = [];
  const nameTag = (text, x, y, depth) => scene.add
    .text(x, y, text, {
      fontFamily: 'Quicksand, "Segoe UI", sans-serif',
      fontSize: '10px',
      fontStyle: 'bold',
      color: '#6b5b7b',
      backgroundColor: '#fffaf2',
      padding: { x: 5, y: 1 },
    })
    .setOrigin(0.5, 1)
    .setDepth(depth)
    .setResolution(3);
  for (const t of world.towers ?? []) {
    const bottom = (t.y + t.h) * s;
    const art = towerArt(scene, t, s);
    const img = scene.add.image(t.x * s, bottom, art.key).setOrigin(0, 1).setDepth(bottom);
    // Tòa nền phía sau dãy phố không có lối vào nên không treo biển
    const open = world.tiles[rows[t.y + t.h]?.[Math.floor(t.x + t.w / 2)]]?.walkable;
    facades.push({ def: t, img, art, tag: open ? nameTag(t.name, (t.x + t.w / 2) * s, bottom - 36, bottom + 1) : null });
  }
  for (const st of world.stalls ?? []) {
    const bottom = (st.y + st.h) * s;
    facades.push({ def: st, img: scene.add.image(st.x * s, bottom, stallTexture(scene, st, s)).setOrigin(0, 1).setDepth(bottom), tag: null });
  }
  for (const b of world.buildings ?? []) {
    const bottom = (b.y + b.h) * s;
    const img = scene.add.image(b.x * s - 4, bottom, b.style === 'city' ? cityShopTexture(scene, b, s, SIGNS[b.name], SIGN_COLORS) : b.style === 'stilt' ? stiltTexture(scene, b, s, SIGNS[b.name], SIGN_COLORS) : shopTexture(scene, b, s)).setOrigin(0, 1).setDepth(bottom);
    if (!b.style) breeze.smoke(img.x + shopChimneyX(b, img.width), bottom - img.height + 2, bottom + 0.5);
    const tag = nameTag(b.name, b.x * s + (b.w * s) / 2, bottom - img.height - 2, bottom + 1);
    if (b.style === 'city') facades.push({ def: b, img, tag });
  }

  // 5b) Đồ trang trí phố: đèn đường, ghế, bồn hoa, biển chỉ đường
  const glows = drawProps(scene, world, breeze);
  drawScenery(scene, world, glows, lampGlowTexture(scene));

  // 6) Bến thuyền: con thuyền nhỏ bập bềnh + biển chỉ đường
  for (const d of world.docks ?? []) drawDock(scene, world, d);

  // 7) Đài phun nước có tia nước nhảy (chỉ Sảnh chính có)
  if (world.fountain) drawFountain(scene, world.fountain, s);

  // 8) Gợn sóng trên mặt nước
  addWaves(scene, world);

  // Vật đứng yên của bản đồ. Chốt ngay tại đây, trước khi nhân vật và các thứ biết đi được thêm vào cảnh
  const statics = scene.children.list.filter((o) => ['Image', 'Sprite', 'Text'].includes(o.type) && o.width < 1000 && !glows.includes(o));
  return { width: W, height: H, glows, breeze, facades, statics, world };
}

/** Quầng sáng đèn đường (bật về chiều tối/ban đêm). */
export function lampGlowTexture(scene) {
  if (scene.textures.exists('lamp_glow')) return 'lamp_glow';
  const tex = scene.textures.createCanvas('lamp_glow', 96, 96);
  const ctx = tex.getContext();
  const g = ctx.createRadialGradient(48, 48, 4, 48, 48, 46);
  g.addColorStop(0, 'rgba(255,236,170,0.95)');
  g.addColorStop(0.4, 'rgba(255,214,140,0.45)');
  g.addColorStop(1, 'rgba(255,200,120,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 96, 96);
  tex.refresh();
  return 'lamp_glow';
}

/**
 * Vẽ đồ trang trí trong world.props (không chắn đường). Trả về danh sách quầng sáng đèn để cảnh bật/tắt theo giờ.
 * @returns {Phaser.GameObjects.Image[]}
 */
function drawProps(scene, world, breeze) {
  const s = world.tile_size;
  const glows = [];
  for (const p of world.props ?? []) {
    const key = propTexture(scene, p.type) ?? zonePropTexture(scene, p.type);
    if (!key) continue;
    const cx = p.x * s + s / 2;
    const bottom = p.y * s + s - 2;
    const img = scene.add.image(cx, bottom + 2, key).setOrigin(0.5, 1).setDepth(bottom);
    if (p.type === 'planter') breeze.sway(img, key, { root: 16 });
    if (p.type === 'lamp' || p.type === 'lantern') {
      glows.push(scene.add.image(cx, bottom - 46, lampGlowTexture(scene)).setDepth(9.6e5).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0));
    }
  }
  return glows;
}

/** Thuyền buồm cạnh đầu cầu gỗ xa nhất của bến + biển tên. */
function drawDock(scene, world, d) {
  const s = world.tile_size;
  // Đầu cầu: ô "=" xa đất liền nhất trong khu bến
  let end = null;
  for (let ty = d.y; ty < d.y + d.h; ty++) {
    for (let tx = d.x; tx < d.x + d.w; tx++) {
      if (world.rows[ty]?.[tx] !== '=') continue;
      const seaAround = world.rows[ty + 1]?.[tx] === '~' || world.rows[ty]?.[tx - 1] === '~';
      if (seaAround && (!end || ty > end.ty || tx < end.tx)) end = { tx, ty };
    }
  }
  if (!end) return;
  // Thuyền nằm bên cạnh đầu cầu, phía có nước
  const sideX = world.rows[end.ty]?.[end.tx + 1] === '~' ? 1 : world.rows[end.ty]?.[end.tx - 1] === '~' ? -1 : 0;
  const bx = Math.round((end.tx + 0.5 + (sideX || 1) * 1.8) * s);
  const by = Math.round((end.ty + (sideX ? 0.9 : 1.6)) * s);
  const boat = scene.add.image(bx, by, boatTexture(scene)).setOrigin(0.5, 0.92).setDepth(by);
  // Nhấp nhô theo từng điểm ảnh, không xoay để giữ nét pixel
  scene.tweens.add({ targets: boat, y: by + 3, duration: 1600, yoyo: true, repeat: -1, ease: 'Stepped', easeParams: [3] });
  scene.add
    .text((d.x + d.w / 2) * s, d.y * s - 4, `⛵ ${d.label}`, {
      fontFamily: 'Quicksand, "Segoe UI", sans-serif',
      fontSize: '10px',
      fontStyle: 'bold',
      color: '#6b5b7b',
      backgroundColor: '#fffaf2',
      padding: { x: 6, y: 2 },
    })
    .setOrigin(0.5, 1)
    .setDepth(d.y * s + 1)
    .setResolution(2);
}

function drawFountain(scene, f, s) {
  const bottom = (f.y + f.h) * s;
  scene.add.image((f.x + f.w / 2) * s, bottom, fountainTexture(scene)).setOrigin(0.5, 1).setDepth(bottom);
  const fx = (f.x + f.w / 2) * s;
  const fy = bottom - 100;
  for (let i = 0; i < 10; i++) {
    const drop = scene.add.rectangle(fx, fy, 3, 4, i % 2 ? 0xffffff : 0xb9f0fa).setDepth(bottom + 1);
    const side = i % 2 ? 1 : -1;
    const reach = 12 + (i % 5) * 4;
    scene.tweens.add({ targets: drop, x: fx + side * reach, duration: 900, delay: i * 90, repeat: -1 });
    scene.tweens.add({ targets: drop, y: { from: fy, to: fy + 58 }, alpha: { from: 1, to: 0.3 }, duration: 900, delay: i * 90, repeat: -1, ease: 'Back.easeIn' });
  }
}

function addWaves(scene, world) {
  const s = world.tile_size;
  const key = waveAnim(scene);
  let count = 0;
  for (let i = 0; i < 4000 && count < 90; i++) {
    const tx = Math.floor(hash(i, 7, 3) * world.width);
    const ty = Math.floor(hash(i, 11, 5) * world.height);
    if (world.palette === 'marsh' || ![-1, 0, 1].every((d) => isWater(world.rows[ty]?.[tx + d] ?? '~')) || !isWater(world.rows[ty + 1]?.[tx] ?? '~')) continue;
    count++;
    scene.add.sprite(tx * s + 16, ty * s + 16, key, 3).setAlpha(0.75).setDepth(-90).play({ key, delay: hash(i, 2) * 2400 });
  }
}
