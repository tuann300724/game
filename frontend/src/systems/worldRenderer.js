// Vẽ đảo bằng canvas: nền đất một texture lớn (không có đường nối giữa ô) + vật thể có chiều sâu.
import { shade } from './chibi.js';

const WATER = new Set(['~', 'w']);
const BASE_OF = { T: '.', f: '.', R: 'm', '^': 'm', B: 'p', o: 'p', '=': 'w', H: '.', h: '.' };

/** Số giả ngẫu nhiên ổn định theo tọa độ ô (để mỗi lần vẽ giống nhau). */
function hash(x, y, seed = 0) {
  let n = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/* ---------- Nền từng loại ô ---------- */
function drawGroundTile(ctx, ch, tx, ty, s, tiles) {
  const px = tx * s;
  const py = ty * s;
  const base = BASE_OF[ch] ?? ch;
  const color = tiles[base].color;
  ctx.fillStyle = color;
  ctx.fillRect(px, py, s, s);
  const r = (k) => hash(tx, ty, k);

  switch (base) {
    case '.':
    case '*': {
      ctx.strokeStyle = shade(color, -0.12);
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 3; i++) {
        const gx = px + 4 + r(i) * 24;
        const gy = py + 8 + r(i + 7) * 20;
        ctx.beginPath();
        ctx.moveTo(gx - 2, gy - 3);
        ctx.lineTo(gx, gy);
        ctx.lineTo(gx + 2, gy - 3);
        ctx.stroke();
      }
      if (ch === '*') {
        const petals = ['#ffb3c7', '#fff6a8', '#ffffff', '#cdb4ff'];
        for (let i = 0; i < 3; i++) {
          const fx = px + 6 + r(i + 20) * 20;
          const fy = py + 6 + r(i + 30) * 20;
          ctx.fillStyle = petals[Math.floor(r(i + 40) * petals.length)];
          for (let p = 0; p < 5; p++) {
            const a = (p / 5) * Math.PI * 2;
            ctx.beginPath();
            ctx.arc(fx + Math.cos(a) * 2.2, fy + Math.sin(a) * 2.2, 1.6, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = '#ffcf5a';
          ctx.beginPath();
          ctx.arc(fx, fy, 1.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case ',':
    case 'm': {
      ctx.fillStyle = shade(color, -0.1);
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.arc(px + r(i) * s, py + r(i + 9) * s, 0.8 + r(i + 3), 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case ':': {
      ctx.fillStyle = shade(color, -0.08);
      for (let i = 0; i < 3; i++) {
        rr(ctx, px + r(i) * 26, py + r(i + 5) * 26, 4 + r(i + 2) * 3, 3, 1.5);
        ctx.fill();
      }
      break;
    }
    case 'r': {
      // Đường lát đá cuội: hai hàng viên đá bo tròn so le
      for (let row = 0; row < 3; row++) {
        const off = row % 2 === 0 ? 0 : 5;
        for (let col = -1; col < 4; col++) {
          const sx = px + off + col * 10 + 1;
          const sy = py + row * 10 + 1;
          const k = row * 7 + col + 3;
          ctx.fillStyle = shade(color, -0.04 - r(k) * 0.06);
          rr(ctx, Math.max(px, sx), sy, Math.min(8.5, px + s - Math.max(px, sx)), 8.5, 3);
          ctx.fill();
        }
      }
      break;
    }
    case 'p': {
      ctx.strokeStyle = shade(color, -0.06);
      ctx.lineWidth = 1;
      const off = ty % 2 === 0 ? 0 : s / 2;
      ctx.strokeRect(px + 0.5, py + 0.5, s - 1, s / 2 - 1);
      ctx.beginPath();
      ctx.moveTo(px + off, py + s / 2);
      ctx.lineTo(px + off, py + s);
      ctx.stroke();
      break;
    }
    case 'F': {
      ctx.fillStyle = shade(color, -0.12);
      for (let i = 0; i < 3; i++) {
        rr(ctx, px + 2, py + 5 + i * 10, s - 4, 4, 2);
        ctx.fill();
      }
      break;
    }
    case 'h': {
      ctx.fillStyle = shade(color, 0.3);
      ctx.beginPath();
      ctx.arc(px + 8 + r(1) * 16, py + 8 + r(2) * 16, 1.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case '~':
    case 'w': {
      if (r(3) > 0.55) {
        ctx.strokeStyle = 'rgba(255,255,255,0.55)';
        ctx.lineWidth = 1.5;
        const wx = px + 4 + r(4) * 16;
        const wy = py + 8 + r(5) * 18;
        ctx.beginPath();
        ctx.arc(wx, wy, 4, Math.PI * 1.1, Math.PI * 1.9);
        ctx.arc(wx + 8, wy, 4, Math.PI * 1.1, Math.PI * 1.9);
        ctx.stroke();
      }
      break;
    }
    default:
      break;
  }

  if (ch === '=') {
    // Cầu gỗ: các tấm ván ngang
    ctx.fillStyle = tiles['='].color;
    rr(ctx, px + 1, py, s - 2, s, 3);
    ctx.fill();
    ctx.strokeStyle = shade(tiles['='].color, -0.25);
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(px + 2, py + i * 8);
      ctx.lineTo(px + s - 2, py + i * 8);
      ctx.stroke();
    }
  }
}

/** Viền bọt sóng trắng ở mép nước giáp đất. */
function drawShoreFoam(ctx, rows, tx, ty, s) {
  const ch = rows[ty][tx];
  if (!WATER.has(ch)) return;
  const px = tx * s;
  const py = ty * s;
  const land = (x, y) => {
    const row = rows[y];
    if (!row || x < 0 || x >= row.length) return false;
    return !WATER.has(row[x]);
  };
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  if (land(tx, ty - 1)) ctx.fillRect(px, py, s, 3);
  if (land(tx, ty + 1)) ctx.fillRect(px, py + s - 3, s, 3);
  if (land(tx - 1, ty)) ctx.fillRect(px, py, 3, s);
  if (land(tx + 1, ty)) ctx.fillRect(px + s - 3, py, 3, s);
}

/* ---------- Texture vật thể ---------- */
function canvasTexture(scene, key, w, h, draw) {
  if (scene.textures.exists(key)) return key;
  const tex = scene.textures.createCanvas(key, w, h);
  draw(tex.getContext(), w, h);
  tex.refresh();
  return key;
}

function makeTreeTextures(scene) {
  const leaves = ['#8fd19e', '#a5dca0', '#7cc8a0'];
  leaves.forEach((leaf, i) => {
    canvasTexture(scene, `tree${i}`, 44, 64, (ctx) => {
      ctx.fillStyle = 'rgba(60,40,80,0.16)';
      ctx.beginPath();
      ctx.ellipse(22, 60, 14, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c99f7a';
      rr(ctx, 18, 38, 8, 22, 3);
      ctx.fill();
      const blobs = [
        [22, 22, 16],
        [12, 30, 11],
        [32, 30, 11],
        [22, 34, 13],
      ];
      ctx.strokeStyle = shade(leaf, -0.25);
      ctx.lineWidth = 2;
      for (const [x, y, r] of blobs) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = leaf;
      for (const [x, y, r] of blobs) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = shade(leaf, 0.35);
      ctx.beginPath();
      ctx.ellipse(16, 16, 6, 4, -0.5, 0, Math.PI * 2);
      ctx.fill();
      if (i === 2) {
        // Cây có quả nhỏ màu hồng
        ctx.fillStyle = '#ff9eb5';
        for (const [x, y] of [[14, 26], [28, 20], [26, 36], [18, 38]]) {
          ctx.beginPath();
          ctx.arc(x, y, 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    });
  });
}

function makeRockTextures(scene) {
  ['#c9c0d6', '#d8cfe2'].forEach((col, i) => {
    canvasTexture(scene, `rock${i}`, 36, 32, (ctx) => {
      ctx.fillStyle = 'rgba(60,40,80,0.16)';
      ctx.beginPath();
      ctx.ellipse(18, 28, 14, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = col;
      ctx.strokeStyle = shade(col, -0.3);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(4, 27);
      ctx.quadraticCurveTo(2, 12, 14, 7 + i * 2);
      ctx.quadraticCurveTo(26, 3, 32, 16);
      ctx.quadraticCurveTo(35, 26, 30, 28);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = shade(col, 0.45);
      ctx.beginPath();
      ctx.ellipse(14, 13, 5, 3, -0.4, 0, Math.PI * 2);
      ctx.fill();
    });
  });
}

function makePeakTextures(scene) {
  ['#c4b8d4', '#b6a9c9'].forEach((col, i) => {
    canvasTexture(scene, `peak${i}`, 48, 60, (ctx) => {
      ctx.fillStyle = col;
      ctx.strokeStyle = shade(col, -0.3);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(2, 58);
      ctx.lineTo(22 + i * 3, 6);
      ctx.lineTo(46, 58);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Mũ tuyết
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(22 + i * 3, 6);
      ctx.lineTo(13 + i * 2, 28);
      ctx.lineTo(19, 24);
      ctx.lineTo(24, 30);
      ctx.lineTo(29, 24);
      ctx.lineTo(33 + i, 28);
      ctx.closePath();
      ctx.fill();
    });
  });
}

/** Hàng rào: vẽ thanh ngang/dọc nối sang các ô rào bên cạnh (mask 4 bit: trên, phải, dưới, trái). */
function fenceTexture(scene, mask) {
  return canvasTexture(scene, `fence${mask}`, 32, 40, (ctx) => {
    const wood = '#e6c49c';
    const line = '#b98e66';
    ctx.fillStyle = wood;
    ctx.strokeStyle = line;
    ctx.lineWidth = 1.5;
    const rail = (x, y, w, h) => {
      rr(ctx, x, y, w, h, 2);
      ctx.fill();
      ctx.stroke();
    };
    if (mask & 8) rail(0, 22, 18, 4);
    if (mask & 2) rail(14, 22, 18, 4);
    if (mask & 8) rail(0, 30, 18, 4);
    if (mask & 2) rail(14, 30, 18, 4);
    if (mask & 1) rail(14, 0, 4, 26);
    if (mask & 4) rail(14, 24, 4, 16);
    rail(12, 16, 8, 22);
    ctx.fillStyle = shade(wood, 0.3);
    ctx.fillRect(13, 17, 6, 2);
  });
}

function houseTexture(scene, index, b, s) {
  const w = b.w * s;
  const wallH = b.h * s;
  const roofH = 40;
  return canvasTexture(scene, `house${index}`, w + 8, wallH + roofH, (ctx) => {
    const ox = 4;
    // Tường
    ctx.fillStyle = b.wall;
    ctx.strokeStyle = shade(b.wall, -0.25);
    ctx.lineWidth = 2;
    rr(ctx, ox + 4, roofH - 4, w - 8, wallH, 6);
    ctx.fill();
    ctx.stroke();
    // Mái
    ctx.fillStyle = b.roof;
    ctx.strokeStyle = shade(b.roof, -0.3);
    ctx.beginPath();
    ctx.moveTo(ox - 2, roofH + 4);
    ctx.lineTo(ox + w / 2, 4);
    ctx.lineTo(ox + w + 2, roofH + 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = shade(b.roof, 0.3);
    ctx.lineWidth = 3;
    for (let i = 1; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(ox + 6 + i * 6, roofH - i * 9);
      ctx.lineTo(ox + w - 6 - i * 6, roofH - i * 9);
      ctx.stroke();
    }
    // Cửa
    const doorW = 18;
    ctx.fillStyle = '#c99f7a';
    ctx.strokeStyle = '#9d7552';
    ctx.lineWidth = 2;
    rr(ctx, ox + w / 2 - doorW / 2, roofH + wallH - 30, doorW, 26, [9, 9, 2, 2]);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffe08a';
    ctx.beginPath();
    ctx.arc(ox + w / 2 + 5, roofH + wallH - 16, 1.8, 0, Math.PI * 2);
    ctx.fill();
    // Mái hiên sọc trên cửa (cho phố thêm sinh động)
    const awnW = 34;
    const ax = ox + w / 2 - awnW / 2;
    const ay = roofH + wallH - 40;
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 === 0 ? b.roof : '#ffffff';
      ctx.fillRect(ax + (i * awnW) / 6, ay, awnW / 6 + 0.5, 8);
    }
    ctx.strokeStyle = shade(b.roof, -0.3);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(ax, ay, awnW, 8);
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.arc(ax + (i + 0.5) * (awnW / 6), ay + 8, awnW / 12, 0, Math.PI);
      ctx.fillStyle = i % 2 === 0 ? b.roof : '#ffffff';
      ctx.fill();
    }
    // Cửa sổ
    for (const wx of [ox + 12, ox + w - 28]) {
      ctx.fillStyle = '#cdeefc';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      rr(ctx, wx, roofH + 6, 16, 14, 4);
      ctx.fill();
      ctx.stroke();
    }
  });
}

function fountainTexture(scene, s) {
  const w = 3 * s;
  return canvasTexture(scene, 'fountain', w, w + 20, (ctx) => {
    const cy = w + 20 - s * 1.4;
    ctx.fillStyle = '#e8e0f0';
    ctx.strokeStyle = '#bfb3d1';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(w / 2, cy, w / 2 - 3, s * 1.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#a8def5';
    ctx.beginPath();
    ctx.ellipse(w / 2, cy, w / 2 - 12, s * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e8e0f0';
    ctx.strokeStyle = '#bfb3d1';
    rr(ctx, w / 2 - 6, cy - 34, 12, 34, 4);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(w / 2, cy - 34, 16, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });
}

/**
 * Dựng toàn bộ thế giới lên scene.
 * @param {Phaser.Scene} scene
 * @param {object} world dữ liệu world
 */
/**
 * Vẽ một bản đồ (Sảnh chính hoặc đảo riêng).
 * @param {string} [groundKey] tên texture nền — cảnh "ngắm đảo" chạy song song nên cần tên riêng
 */
export function buildWorld(scene, world, groundKey = `ground_${world.map_id}`) {
  const s = world.tile_size;
  const W = world.width * s;
  const H = world.height * s;
  const rows = world.rows;

  // 1) Nền: một canvas lớn
  if (scene.textures.exists(groundKey)) scene.textures.remove(groundKey);
  const ground = scene.textures.createCanvas(groundKey, W, H);
  const ctx = ground.getContext();
  for (let ty = 0; ty < world.height; ty++) {
    for (let tx = 0; tx < world.width; tx++) {
      drawGroundTile(ctx, rows[ty][tx], tx, ty, s, world.tiles);
    }
  }
  for (let ty = 0; ty < world.height; ty++) {
    for (let tx = 0; tx < world.width; tx++) drawShoreFoam(ctx, rows, tx, ty, s);
  }
  ground.refresh();
  scene.add.image(0, 0, groundKey).setOrigin(0, 0).setDepth(-100);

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
  makeTreeTextures(scene);
  makeRockTextures(scene);
  makePeakTextures(scene);
  const at = (ch, x, y) => (rows[y] && rows[y][x] === ch ? 1 : 0);
  for (let ty = 0; ty < world.height; ty++) {
    for (let tx = 0; tx < world.width; tx++) {
      const ch = rows[ty][tx];
      const cx = tx * s + s / 2;
      const bottom = ty * s + s;
      const r = hash(tx, ty, 99);
      if (ch === 'T') {
        scene.add.image(cx + (r - 0.5) * 6, bottom + 2, `tree${Math.floor(r * 3)}`).setOrigin(0.5, 1).setDepth(bottom);
      } else if (ch === 'R') {
        scene.add.image(cx, bottom, `rock${r > 0.5 ? 1 : 0}`).setOrigin(0.5, 1).setDepth(bottom);
      } else if (ch === '^') {
        scene.add.image(cx, bottom + 2, `peak${r > 0.5 ? 1 : 0}`).setOrigin(0.5, 1).setDepth(bottom);
      } else if (ch === 'f') {
        const mask = at('f', tx, ty - 1) | (at('f', tx + 1, ty) << 1) | (at('f', tx, ty + 1) << 2) | (at('f', tx - 1, ty) << 3);
        scene.add.image(tx * s, bottom, fenceTexture(scene, mask)).setOrigin(0, 1).setDepth(bottom - 1);
      }
    }
  }

  // 5) Nhà trong làng + biển tên
  (world.buildings ?? []).forEach((b, i) => {
    const key = houseTexture(scene, i, b, s);
    const bottom = (b.y + b.h) * s;
    const img = scene.add.image(b.x * s - 4, bottom, key).setOrigin(0, 1).setDepth(bottom);
    scene.add
      .text(b.x * s + (b.w * s) / 2, bottom - img.height - 2, b.name, {
        fontFamily: 'Quicksand, "Segoe UI", sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#6b5b7b',
        backgroundColor: '#fffaf2',
        padding: { x: 6, y: 2 },
      })
      .setOrigin(0.5, 1)
      .setDepth(bottom + 1)
      .setResolution(2);
  });

  // 5b) Đồ trang trí phố: đèn đường, ghế, bồn hoa, biển chỉ đường
  const glows = drawProps(scene, world);

  // 6) Bến thuyền: con thuyền nhỏ bập bềnh + biển chỉ đường
  for (const d of world.docks ?? []) drawDock(scene, world, d);

  // 7) Đài phun nước có tia nước nhảy (chỉ Sảnh chính có)
  const f = world.fountain;
  if (f) drawFountain(scene, f, s);

  // 8) Lấp lánh trên mặt nước
  addWaterSparkles(scene, world);

  return { width: W, height: H, glows };
}

/** Quầng sáng đèn đường (bật về chiều tối/ban đêm). */
function lampGlowTexture(scene) {
  return canvasTexture(scene, 'lamp_glow', 96, 96, (ctx) => {
    const g = ctx.createRadialGradient(48, 48, 4, 48, 48, 46);
    g.addColorStop(0, 'rgba(255,236,170,0.95)');
    g.addColorStop(0.4, 'rgba(255,214,140,0.45)');
    g.addColorStop(1, 'rgba(255,200,120,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 96, 96);
  });
}

/**
 * Vẽ đồ trang trí trong world.props (không chắn đường). Trả về danh sách quầng sáng đèn để cảnh bật/tắt theo giờ.
 * @returns {Phaser.GameObjects.Image[]}
 */
function drawProps(scene, world) {
  const s = world.tile_size;
  const glows = [];
  if (!world.props?.length) return glows;
  lampGlowTexture(scene);
  for (const p of world.props) {
    const cx = p.x * s + s / 2;
    const bottom = p.y * s + s - 2;
    const g = scene.add.graphics().setDepth(bottom);
    if (p.type === 'lamp') {
      g.fillStyle(0x6b5b7b, 1);
      g.fillRoundedRect(cx - 2, bottom - 40, 4, 40, 2);
      g.fillRoundedRect(cx - 6, bottom - 3, 12, 4, 2);
      g.fillStyle(0x6b5b7b, 1);
      g.fillRoundedRect(cx - 7, bottom - 52, 14, 4, 2);
      g.fillStyle(0xfff3c4, 1);
      g.lineStyle(2, 0x6b5b7b, 1);
      g.fillRoundedRect(cx - 5, bottom - 49, 10, 11, 3);
      g.strokeRoundedRect(cx - 5, bottom - 49, 10, 11, 3);
      g.fillStyle(0xf082a5, 1);
      g.fillTriangle(cx - 8, bottom - 51, cx + 8, bottom - 51, cx, bottom - 58);
      const glow = scene.add.image(cx, bottom - 44, 'lamp_glow').setDepth(9.6e5).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
      glows.push(glow);
    } else if (p.type === 'bench') {
      g.fillStyle(0x9d7552, 1);
      g.fillRect(cx - 12, bottom - 4, 3, 5);
      g.fillRect(cx + 9, bottom - 4, 3, 5);
      g.fillStyle(0xd9a77c, 1);
      g.lineStyle(1.5, 0x9d7552, 1);
      g.fillRoundedRect(cx - 14, bottom - 9, 28, 6, 2);
      g.strokeRoundedRect(cx - 14, bottom - 9, 28, 6, 2);
      g.fillRoundedRect(cx - 14, bottom - 18, 28, 5, 2);
      g.strokeRoundedRect(cx - 14, bottom - 18, 28, 5, 2);
    } else if (p.type === 'planter') {
      g.fillStyle(0xf3d9c6, 1);
      g.lineStyle(2, 0xc79f86, 1);
      g.fillRoundedRect(cx - 12, bottom - 12, 24, 12, 3);
      g.strokeRoundedRect(cx - 12, bottom - 12, 24, 12, 3);
      g.fillStyle(0x8fd19e, 1);
      g.fillCircle(cx - 6, bottom - 15, 6);
      g.fillCircle(cx + 6, bottom - 15, 6);
      g.fillCircle(cx, bottom - 19, 7);
      const petals = [0xff9ec3, 0xfff6a8, 0xffffff, 0xcdb4ff];
      [[-7, -17], [6, -18], [0, -23], [-2, -14], [8, -13]].forEach(([dx, dy], i) => {
        g.fillStyle(petals[i % petals.length], 1);
        g.fillCircle(cx + dx, bottom + dy, 2.4);
      });
    } else if (p.type === 'signpost') {
      g.fillStyle(0x9d7552, 1);
      g.fillRect(cx - 2, bottom - 34, 4, 34);
      g.fillStyle(0xfffaf2, 1);
      g.lineStyle(1.5, 0x9d7552, 1);
      g.fillRoundedRect(cx - 16, bottom - 34, 30, 9, 2);
      g.strokeRoundedRect(cx - 16, bottom - 34, 30, 9, 2);
      g.fillRoundedRect(cx - 14, bottom - 22, 30, 9, 2);
      g.strokeRoundedRect(cx - 14, bottom - 22, 30, 9, 2);
      g.fillStyle(0xf082a5, 1);
      g.fillTriangle(cx + 14, bottom - 34, cx + 19, bottom - 29.5, cx + 14, bottom - 25);
      g.fillStyle(0x8fbfe8, 1);
      g.fillTriangle(cx - 14, bottom - 22, cx - 19, bottom - 17.5, cx - 14, bottom - 13);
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
      const seaAround = ['~'].includes(world.rows[ty + 1]?.[tx]) || ['~'].includes(world.rows[ty]?.[tx - 1]);
      if (seaAround && (!end || ty > end.ty || tx < end.tx)) end = { tx, ty };
    }
  }
  if (!end) return;
  // Thuyền nằm bên cạnh đầu cầu, phía có nước
  const sideX = world.rows[end.ty]?.[end.tx + 1] === '~' ? 1 : world.rows[end.ty]?.[end.tx - 1] === '~' ? -1 : 0;
  const bx = (end.tx + 0.5 + (sideX || 1) * 1.3) * s;
  const by = (end.ty + (sideX ? 0.7 : 1.4)) * s;
  const boat = scene.add.container(bx, by).setDepth(by);
  const g = scene.add.graphics();
  g.fillStyle(0xc99f7a, 1);
  g.lineStyle(2, 0x8a6446, 1);
  g.beginPath();
  g.moveTo(-26, -6);
  g.lineTo(26, -6);
  g.lineTo(18, 8);
  g.lineTo(-18, 8);
  g.closePath();
  g.fillPath();
  g.strokePath();
  g.fillStyle(0xffffff, 0.9);
  g.fillRect(-24, -4, 48, 2);
  g.fillStyle(0x8a6446, 1);
  g.fillRect(-1.5, -46, 3, 40);
  g.fillStyle(0xfff6ea, 1);
  g.lineStyle(2, 0xf082a5, 1);
  g.beginPath();
  g.moveTo(2, -44);
  g.lineTo(24, -12);
  g.lineTo(2, -12);
  g.closePath();
  g.fillPath();
  g.strokePath();
  g.fillStyle(0xff8fb8, 1);
  g.fillTriangle(-1, -46, -14, -42, -1, -38);
  boat.add(g);
  scene.tweens.add({ targets: boat, y: by + 3, angle: { from: -2, to: 2 }, duration: 1600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
  scene.add
    .text((d.x + d.w / 2) * s, d.y * s - 4, `⛵ ${d.label}`, {
      fontFamily: 'Quicksand, "Segoe UI", sans-serif',
      fontSize: '11px',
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
  const fBottom = (f.y + f.h) * s;
  scene.add.image(f.x * s, fBottom, fountainTexture(scene, s)).setOrigin(0, 1).setDepth(fBottom);
  const fx = (f.x + f.w / 2) * s;
  const fy = fBottom - s * 1.4 - 40;
  for (let i = 0; i < 6; i++) {
    const drop = scene.add.circle(fx, fy, 3, 0xbfeaff).setDepth(fBottom + 1);
    const angle = (i / 6) * Math.PI * 2;
    scene.tweens.add({
      targets: drop,
      x: fx + Math.cos(angle) * 22,
      y: fy + 26 + Math.sin(angle) * 8,
      alpha: { from: 1, to: 0.1 },
      duration: 900,
      delay: i * 150,
      repeat: -1,
      ease: 'Quad.easeIn',
    });
  }
}

function addWaterSparkles(scene, world) {
  const s = world.tile_size;
  const rows = world.rows;
  let sparkles = 0;
  for (let i = 0; i < 4000 && sparkles < 70; i++) {
    const tx = Math.floor(hash(i, 7, 3) * world.width);
    const ty = Math.floor(hash(i, 11, 5) * world.height);
    if (!WATER.has(rows[ty][tx])) continue;
    sparkles++;
    const sp = scene.add.ellipse(tx * s + 16, ty * s + 16, 8, 3, 0xffffff, 0).setDepth(-90);
    scene.tweens.add({
      targets: sp,
      fillAlpha: { from: 0, to: 0.8 },
      duration: 700 + hash(i, 1) * 900,
      yoyo: true,
      repeat: -1,
      delay: hash(i, 2) * 3000,
      repeatDelay: 1000 + hash(i, 3) * 2500,
    });
  }
}
