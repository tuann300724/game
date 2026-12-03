// Vẽ nội thất bằng canvas: đồ nhìn từ trên xuống (xoay được), đồ nhìn chính diện (tủ, cây, đèn...),
// đồ treo tường, đồ để bàn và đồ sân vườn. Mỗi món một texture, dùng chung cho phòng và icon DOM.
import { shade } from './chibi.js';

export const CELL = 32;
const RES = 2;

// Đồ nhìn từ trên xuống: xoay bằng cách quay ảnh
const TOPDOWN = new Set(['bed', 'table', 'table_round', 'chair', 'armchair', 'sofa', 'rug_round', 'rug_rect', 'rug_cloud']);
// Phần cao vượt lên trên ô (px) của đồ nhìn chính diện
const EXTRA_H = {
  wardrobe: 34, bookshelf: 14, bookshelf_tall: 40, lamp_floor: 38, plant_cactus: 10, plant_big: 26,
  plant_sakura: 44, tv: 18, teddy: 8, balloons: 44,
  lamp_table: 6, duck: 0, vase: 8, books: 0, teapot: 0, cake: 2,
  g_tree: 22, g_flowers: 0, g_bench: 0, g_gnome: 8, g_lantern: 18, g_birdbath: 6, g_mushroom: 6,
};

export function isTopDown(def) {
  return TOPDOWN.has(def.shape);
}

function rr(ctx, x, y, w, h, r, fill, stroke, lw = 1.5) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.lineWidth = lw;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function circle(ctx, x, y, r, fill, stroke, lw = 1.5) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.lineWidth = lw;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function ellipse(ctx, x, y, rx, ry, fill, stroke, lw = 1.5) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.lineWidth = lw;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function shadow(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(80, 60, 100, 0.16)';
  ctx.beginPath();
  ctx.roundRect(x + 2, y + 3, w, h, 6);
  ctx.fill();
}

/** Kích thước canvas (px, chưa nhân RES) cho món đồ ở hướng gốc. */
export function artSize(def) {
  const [w, h] = def.size;
  if (def.placement === 'wall') return { w: w * CELL, h: h * CELL };
  if (isTopDown(def)) return { w: w * CELL, h: h * CELL };
  return { w: w * CELL, h: h * CELL + (EXTRA_H[def.shape] ?? 0) };
}

/** Vẽ món đồ vào ctx tại (0,0) với kích thước artSize(def). */
export function drawFurniture(ctx, def) {
  const { w: W, h: H } = artSize(def);
  const c = def.color;
  const a = def.accent;
  const line = shade(c, -0.35);
  const aline = shade(a, -0.3);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const base = H - def.size[1] * CELL; // đỉnh vùng ô sàn với đồ chính diện

  switch (def.shape) {
    /* ---------- Nhìn từ trên xuống ---------- */
    case 'bed': {
      shadow(ctx, 2, 2, W - 4, H - 4);
      rr(ctx, 2, 2, W - 4, H - 4, 8, c, line, 2);
      rr(ctx, 6, 6, W - 12, H - 12, 6, '#ffffff', shade('#ffffff', -0.12));
      rr(ctx, W * 0.2, 9, W * 0.6, 14, 6, '#fffaf2', '#e8dccb');
      rr(ctx, 6, H * 0.38, W - 12, H * 0.62 - 6, 6, a, aline);
      ctx.strokeStyle = shade(a, -0.15);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(8, H * 0.38 + 6);
      ctx.lineTo(W - 8, H * 0.38 + 6);
      ctx.stroke();
      for (let i = 0; i < 4; i++) circle(ctx, 12 + ((W - 24) / 3) * i, H * 0.7, 2, shade(a, 0.4));
      break;
    }
    case 'table':
    case 'table_round': {
      const round = def.shape === 'table_round';
      shadow(ctx, 3, 3, W - 6, H - 6);
      if (round) ellipse(ctx, W / 2, H / 2, W / 2 - 3, H / 2 - 3, c, line, 2);
      else rr(ctx, 3, 3, W - 6, H - 6, 6, c, line, 2);
      if (round) ellipse(ctx, W / 2, H / 2, W / 2 - 9, H / 2 - 9, null, shade(c, -0.12), 1.5);
      else rr(ctx, 7, 7, W - 14, H - 14, 4, null, shade(c, -0.12), 1.5);
      if (a && round) {
        ctx.save();
        ctx.globalAlpha = 0.55;
        ellipse(ctx, W / 2, H / 2, W / 4, H / 4, a);
        ctx.restore();
      } else if (a) {
        ctx.save();
        ctx.globalAlpha = 0.5;
        rr(ctx, W * 0.15, H * 0.3, W * 0.7, H * 0.4, 4, a);
        ctx.restore();
      }
      break;
    }
    case 'chair':
    case 'armchair': {
      shadow(ctx, 5, 5, W - 10, H - 10);
      const arm = def.shape === 'armchair';
      rr(ctx, 4, 4, W - 8, H - 8, 6, c, line, 2);
      rr(ctx, 4, 4, W - 8, 8, 4, shade(c, -0.15), line);
      rr(ctx, 8, 13, W - 16, H - 20, 5, a, aline);
      if (arm) {
        rr(ctx, 3, 8, 6, H - 12, 3, shade(c, -0.1), line);
        rr(ctx, W - 9, 8, 6, H - 12, 3, shade(c, -0.1), line);
      }
      break;
    }
    case 'sofa': {
      shadow(ctx, 2, 3, W - 4, H - 4);
      rr(ctx, 2, 2, W - 4, H - 4, 8, c, line, 2);
      rr(ctx, 2, 2, W - 4, 10, 6, shade(c, -0.12), line);
      rr(ctx, 2, 6, 8, H - 8, 5, shade(c, -0.08), line);
      rr(ctx, W - 10, 6, 8, H - 8, 5, shade(c, -0.08), line);
      const seats = def.size[0];
      const sw = (W - 20) / seats;
      for (let i = 0; i < seats; i++) rr(ctx, 10 + i * sw + 1, 13, sw - 2, H - 18, 4, a, aline);
      break;
    }
    case 'rug_round':
      ellipse(ctx, W / 2, H / 2, W / 2 - 2, H / 2 - 2, c, shade(c, -0.15), 2);
      ellipse(ctx, W / 2, H / 2, W / 2 - 9, H / 2 - 9, null, a, 3);
      ellipse(ctx, W / 2, H / 2, W / 6, H / 6, a);
      break;
    case 'rug_rect': {
      rr(ctx, 2, 2, W - 4, H - 4, 4, c, shade(c, -0.15), 2);
      ctx.fillStyle = a;
      for (let y = 8; y < H - 6; y += 10) ctx.fillRect(6, y, W - 12, 4);
      ctx.strokeStyle = shade(c, -0.2);
      ctx.lineWidth = 1.5;
      for (let x = 4; x < W - 2; x += 4) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, 3);
        ctx.moveTo(x, H - 3);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
      break;
    }
    case 'rug_cloud': {
      ctx.fillStyle = c;
      ctx.strokeStyle = a;
      ctx.lineWidth = 3;
      const bumps = [[0.3, 0.3], [0.6, 0.25], [0.75, 0.5], [0.6, 0.75], [0.3, 0.72], [0.22, 0.5], [0.48, 0.5]];
      ctx.beginPath();
      for (const [bx, by] of bumps) {
        ctx.moveTo(bx * W + W * 0.22, by * H);
        ctx.arc(bx * W, by * H, W * 0.22, 0, Math.PI * 2);
      }
      ctx.stroke();
      ctx.fill();
      ctx.fillStyle = shade(a, 0.45);
      for (const [bx, by] of [[0.35, 0.4], [0.62, 0.62], [0.45, 0.7]]) circle(ctx, bx * W, by * H, 3, shade(a, 0.3));
      break;
    }

    /* ---------- Nhìn chính diện, đặt sàn ---------- */
    case 'wardrobe': {
      rr(ctx, 3, 4, W - 6, H - 6, 5, c, line, 2);
      rr(ctx, 3, 4, W - 6, 8, 4, shade(c, -0.12), line);
      ctx.strokeStyle = line;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(W / 2, 14);
      ctx.lineTo(W / 2, H - 8);
      ctx.stroke();
      circle(ctx, W / 2 - 5, H * 0.55, 2.2, a);
      circle(ctx, W / 2 + 5, H * 0.55, 2.2, a);
      rr(ctx, 8, H - 6, 6, 4, 1, line);
      rr(ctx, W - 14, H - 6, 6, 4, 1, line);
      break;
    }
    case 'bookshelf':
    case 'bookshelf_tall': {
      rr(ctx, 3, 3, W - 6, H - 5, 4, c, line, 2);
      const shelves = def.shape === 'bookshelf_tall' ? 3 : 2;
      const inner = (H - 12) / shelves;
      const colors = [a, '#a0c4ff', '#ffd28a', '#a8e6cf', '#cdb4ff', '#ff9eb5'];
      for (let s = 0; s < shelves; s++) {
        const top = 7 + s * inner;
        rr(ctx, 7, top, W - 14, inner - 4, 2, shade(c, -0.25));
        let x = 9;
        let k = s * 2;
        while (x < W - 12) {
          const bw = 4 + ((k * 7) % 3);
          const bh = inner - 8 - ((k * 5) % 4);
          rr(ctx, x, top + inner - 5 - bh, bw, bh, 1, colors[k % colors.length]);
          x += bw + 1;
          k++;
        }
      }
      break;
    }
    case 'lamp_floor': {
      ellipse(ctx, W / 2, H - 4, 8, 3, shade(def.accent, -0.1));
      ctx.strokeStyle = def.accent;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(W / 2, H - 5);
      ctx.lineTo(W / 2, 18);
      ctx.stroke();
      ctx.fillStyle = c;
      ctx.strokeStyle = shade(c, -0.25);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(W / 2 - 7, 4);
      ctx.lineTo(W / 2 + 7, 4);
      ctx.lineTo(W / 2 + 12, 20);
      ctx.lineTo(W / 2 - 12, 20);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'plant_cactus':
    case 'plant_big':
    case 'plant_sakura': {
      const potW = def.shape === 'plant_sakura' ? W * 0.45 : W * 0.55;
      const potTop = H - 14;
      ctx.fillStyle = def.shape === 'plant_sakura' ? a : '#e8a87c';
      ctx.strokeStyle = shade(ctx.fillStyle, -0.3);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(W / 2 - potW / 2, potTop);
      ctx.lineTo(W / 2 + potW / 2, potTop);
      ctx.lineTo(W / 2 + potW / 2 - 3, H - 2);
      ctx.lineTo(W / 2 - potW / 2 + 3, H - 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      if (def.shape === 'plant_cactus') {
        rr(ctx, W / 2 - 5, potTop - 22, 10, 24, 5, c, shade(c, -0.3));
        rr(ctx, W / 2 - 11, potTop - 14, 6, 10, 3, c, shade(c, -0.3));
        rr(ctx, W / 2 + 5, potTop - 18, 6, 10, 3, c, shade(c, -0.3));
        circle(ctx, W / 2, potTop - 23, 3, a);
      } else if (def.shape === 'plant_big') {
        for (const [dx, dy, ang] of [[-8, -20, -0.6], [8, -22, 0.6], [0, -30, 0], [-12, -10, -1.1], [12, -10, 1.1]]) {
          ctx.save();
          ctx.translate(W / 2 + dx, potTop + dy);
          ctx.rotate(ang);
          ellipse(ctx, 0, 0, 7, 11, c, shade(c, -0.3));
          ctx.strokeStyle = shade(c, 0.3);
          ctx.beginPath();
          ctx.moveTo(0, -9);
          ctx.lineTo(0, 9);
          ctx.stroke();
          ctx.restore();
        }
      } else {
        ctx.strokeStyle = a;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(W / 2, potTop);
        ctx.quadraticCurveTo(W / 2 - 4, potTop - 30, W / 2 + 4, potTop - 50);
        ctx.stroke();
        for (const [dx, dy, r] of [[-16, -54, 14], [14, -56, 15], [0, -70, 15], [-6, -40, 11], [12, -38, 10]]) {
          circle(ctx, W / 2 + dx, potTop + dy + 10, r, c, shade(c, -0.15));
        }
        for (let i = 0; i < 8; i++) circle(ctx, W / 2 - 20 + i * 6, potTop - 48 + ((i * 13) % 20), 1.8, '#ffffff');
      }
      break;
    }
    case 'tv': {
      rr(ctx, 4, H - 14, W - 8, 12, 3, shade(c, 0.1), line);
      rr(ctx, 3, 2, W - 6, H - 18, 5, c, line, 2);
      rr(ctx, 7, 6, W - 14, H - 26, 3, a, shade(a, -0.3));
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.moveTo(10, 8);
      ctx.lineTo(22, 8);
      ctx.lineTo(12, 18);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'teddy': {
      const cy = H - 14;
      circle(ctx, W / 2 - 9, cy - 16, 5, c, line);
      circle(ctx, W / 2 + 9, cy - 16, 5, c, line);
      ellipse(ctx, W / 2, cy + 3, 11, 10, c, line);
      circle(ctx, W / 2, cy - 9, 10, c, line);
      ellipse(ctx, W / 2, cy - 6, 4, 3, shade(c, 0.4));
      circle(ctx, W / 2 - 4, cy - 11, 1.5, '#3b2f40');
      circle(ctx, W / 2 + 4, cy - 11, 1.5, '#3b2f40');
      circle(ctx, W / 2, cy + 3, 3.5, a);
      break;
    }
    case 'balloons': {
      const colors = [c, a, '#ffd23f', '#a8e6cf'];
      ctx.strokeStyle = '#8d7d99';
      ctx.lineWidth = 1;
      const tops = [[W / 2 - 8, 14], [W / 2 + 8, 12], [W / 2, 24], [W / 2 - 12, 30]];
      tops.forEach(([bx, by]) => {
        ctx.beginPath();
        ctx.moveTo(bx, by + 8);
        ctx.quadraticCurveTo(W / 2 + 3, H - 20, W / 2, H - 6);
        ctx.stroke();
      });
      tops.forEach(([bx, by], i) => {
        ellipse(ctx, bx, by, 7, 9, colors[i], shade(colors[i], -0.3));
        ellipse(ctx, bx - 2, by - 3, 2, 3, 'rgba(255,255,255,0.6)');
      });
      rr(ctx, W / 2 - 5, H - 8, 10, 6, 2, '#c9a77c', '#a8865c');
      break;
    }

    /* ---------- Đồ để bàn ---------- */
    case 'lamp_table':
      rr(ctx, W / 2 - 3, H - 14, 6, 12, 2, a, shade(a, -0.3));
      ctx.fillStyle = c;
      ctx.strokeStyle = shade(c, -0.3);
      ctx.beginPath();
      ctx.ellipse(W / 2, H - 15, 12, 10, 0, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      for (const [dx, dy] of [[-5, -20], [4, -22], [0, -17]]) circle(ctx, W / 2 + dx, H + dy, 1.8, '#ffffff');
      break;
    case 'duck':
      ellipse(ctx, W / 2, H - 9, 10, 7, c, line);
      circle(ctx, W / 2 + 6, H - 18, 6, c, line);
      ctx.fillStyle = a;
      ctx.beginPath();
      ctx.moveTo(W / 2 + 11, H - 19);
      ctx.lineTo(W / 2 + 16, H - 17);
      ctx.lineTo(W / 2 + 11, H - 15);
      ctx.fill();
      circle(ctx, W / 2 + 7, H - 20, 1.3, '#3b2f40');
      break;
    case 'vase':
      ctx.fillStyle = c;
      ctx.strokeStyle = line;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(W / 2 - 4, H - 22);
      ctx.quadraticCurveTo(W / 2 - 11, H - 10, W / 2 - 6, H - 3);
      ctx.lineTo(W / 2 + 6, H - 3);
      ctx.quadraticCurveTo(W / 2 + 11, H - 10, W / 2 + 4, H - 22);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      for (const [dx, dy] of [[-6, -30], [5, -32], [0, -36], [-2, -26]]) {
        ctx.strokeStyle = '#6fbf73';
        ctx.beginPath();
        ctx.moveTo(W / 2, H - 22);
        ctx.lineTo(W / 2 + dx, H + dy + 4);
        ctx.stroke();
        circle(ctx, W / 2 + dx, H + dy, 3.5, a, shade(a, -0.3), 1);
      }
      break;
    case 'books':
      [[c, 0], [a, 6], ['#ffd28a', 12]].forEach(([col, off], i) =>
        rr(ctx, W / 2 - 11 + (i % 2) * 2, H - 6 - off, 22 - i * 2, 6, 1.5, col, shade(col, -0.3)));
      break;
    case 'teapot':
      ellipse(ctx, W / 2, H - 9, 10, 8, c, shade(c, -0.25));
      ctx.strokeStyle = shade(c, -0.25);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(W / 2 + 9, H - 12);
      ctx.lineTo(W / 2 + 15, H - 17);
      ctx.moveTo(W / 2 - 9, H - 14);
      ctx.arc(W / 2 - 12, H - 10, 4, -Math.PI / 2, Math.PI / 2, true);
      ctx.stroke();
      ellipse(ctx, W / 2, H - 17, 5, 2, a);
      for (let i = 0; i < 3; i++) circle(ctx, W / 2 - 4 + i * 4, H - 9, 1.8, a);
      break;
    case 'cake':
      rr(ctx, W / 2 - 11, H - 16, 22, 13, 3, c, shade(c, -0.2));
      rr(ctx, W / 2 - 11, H - 16, 22, 4, 2, a);
      for (const dx of [-6, 0, 6]) circle(ctx, W / 2 + dx, H - 19, 2.6, a, shade(a, -0.3), 1);
      rr(ctx, W / 2 - 1, H - 27, 2, 6, 1, '#a0c4ff');
      ellipse(ctx, W / 2, H - 29, 1.6, 2.4, '#ffd23f');
      break;

    /* ---------- Treo tường ---------- */
    case 'painting':
    case 'painting_cat': {
      rr(ctx, 3, 3, W - 6, H - 6, 3, a, shade(a, -0.3), 2);
      rr(ctx, 7, 7, W - 14, H - 14, 2, c);
      if (def.shape === 'painting') {
        ctx.fillStyle = shade(c, 0.4);
        circle(ctx, W - 16, 13, 4, '#fff6a8');
        ctx.fillStyle = '#8fd19e';
        ctx.beginPath();
        ctx.moveTo(7, H - 7);
        ctx.lineTo(W * 0.35, 12);
        ctx.lineTo(W * 0.6, H - 7);
        ctx.fill();
        ctx.fillStyle = '#7cc8a0';
        ctx.beginPath();
        ctx.moveTo(W * 0.4, H - 7);
        ctx.lineTo(W * 0.7, 15);
        ctx.lineTo(W - 7, H - 7);
        ctx.fill();
      } else {
        circle(ctx, W / 2, H / 2 + 2, 7, '#ffcf99', '#d9a46a', 1);
        ctx.fillStyle = '#ffcf99';
        ctx.beginPath();
        ctx.moveTo(W / 2 - 7, H / 2 - 2);
        ctx.lineTo(W / 2 - 5, H / 2 - 9);
        ctx.lineTo(W / 2 - 1, H / 2 - 4);
        ctx.moveTo(W / 2 + 7, H / 2 - 2);
        ctx.lineTo(W / 2 + 5, H / 2 - 9);
        ctx.lineTo(W / 2 + 1, H / 2 - 4);
        ctx.fill();
        circle(ctx, W / 2 - 3, H / 2 + 1, 1, '#3b2f40');
        circle(ctx, W / 2 + 3, H / 2 + 1, 1, '#3b2f40');
      }
      break;
    }
    case 'clock':
      circle(ctx, W / 2, H / 2, W / 2 - 4, c, a, 3);
      ctx.strokeStyle = '#5b4a68';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(W / 2, H / 2);
      ctx.lineTo(W / 2, H / 2 - 8);
      ctx.moveTo(W / 2, H / 2);
      ctx.lineTo(W / 2 + 6, H / 2 + 2);
      ctx.stroke();
      for (let i = 0; i < 12; i++) {
        const ang = (i / 12) * Math.PI * 2;
        circle(ctx, W / 2 + Math.cos(ang) * 9, H / 2 + Math.sin(ang) * 9, 0.9, '#8d7d99');
      }
      break;
    case 'mirror':
      ellipse(ctx, W / 2, H / 2, W / 2 - 4, H / 2 - 3, c, a, 3);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(W / 2 - 6, H / 2 - 2);
      ctx.lineTo(W / 2 - 1, H / 2 - 8);
      ctx.moveTo(W / 2 - 3, H / 2 + 3);
      ctx.lineTo(W / 2 + 4, H / 2 - 5);
      ctx.stroke();
      break;
    case 'lamp_wall':
      rr(ctx, W / 2 - 3, H / 2, 6, 10, 2, a, shade(a, -0.3));
      ctx.fillStyle = c;
      ctx.strokeStyle = shade(c, -0.3);
      ctx.beginPath();
      ctx.moveTo(W / 2 - 9, H / 2 + 2);
      ctx.lineTo(W / 2 + 9, H / 2 + 2);
      ctx.lineTo(W / 2 + 5, H / 2 - 10);
      ctx.lineTo(W / 2 - 5, H / 2 - 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;

    /* ---------- Sân vườn ---------- */
    case 'g_tree':
      rr(ctx, W / 2 - 3, H - 16, 6, 14, 2, a, shade(a, -0.3));
      circle(ctx, W / 2, H - 26, 13, c, shade(c, -0.3));
      circle(ctx, W / 2 - 8, H - 20, 8, c, shade(c, -0.3));
      circle(ctx, W / 2 + 8, H - 20, 8, c, shade(c, -0.3));
      circle(ctx, W / 2 - 4, H - 31, 4, shade(c, 0.35));
      break;
    case 'g_flowers':
      rr(ctx, 3, H - 12, W - 6, 10, 4, '#a77b55', '#8a6448');
      for (let i = 0; i < 5; i++) {
        const fx = 7 + i * ((W - 14) / 4);
        ctx.strokeStyle = '#6fbf73';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(fx, H - 10);
        ctx.lineTo(fx, H - 18);
        ctx.stroke();
        circle(ctx, fx, H - 20, 3.5, i % 2 ? a : c);
        circle(ctx, fx, H - 20, 1.3, '#ffffff');
      }
      break;
    case 'g_bench':
      rr(ctx, 3, H - 18, W - 6, 6, 3, c, shade(c, -0.3));
      rr(ctx, 3, H - 11, W - 6, 4, 2, a, shade(a, -0.3));
      rr(ctx, 5, H - 8, 4, 6, 1, shade(a, -0.15));
      rr(ctx, W - 9, H - 8, 4, 6, 1, shade(a, -0.15));
      break;
    case 'g_gnome':
      ellipse(ctx, W / 2, H - 9, 8, 8, a, shade(a, -0.3));
      circle(ctx, W / 2, H - 19, 6, '#ffe3cc', '#e9b796', 1);
      ellipse(ctx, W / 2, H - 15, 5, 3.5, '#ffffff');
      ctx.fillStyle = c;
      ctx.strokeStyle = shade(c, -0.3);
      ctx.beginPath();
      ctx.moveTo(W / 2 - 7, H - 22);
      ctx.lineTo(W / 2 + 7, H - 22);
      ctx.lineTo(W / 2 + 2, H - 38);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'g_lantern':
      rr(ctx, W / 2 - 2, H - 30, 4, 28, 1, a);
      rr(ctx, W / 2 - 7, H - 44, 14, 14, 3, c, shade(c, -0.35));
      ctx.fillStyle = a;
      ctx.fillRect(W / 2 - 9, H - 46, 18, 3);
      rr(ctx, W / 2 - 8, H - 4, 16, 3, 1, a);
      break;
    case 'g_birdbath':
      rr(ctx, W / 2 - 3, H - 18, 6, 15, 2, c, shade(c, -0.25));
      ellipse(ctx, W / 2, H - 20, 13, 5, c, shade(c, -0.25));
      ellipse(ctx, W / 2, H - 21, 10, 3, a);
      ellipse(ctx, W / 2 + 6, H - 27, 4, 3, '#a0c4ff', '#6a95cf', 1);
      break;
    case 'g_mushroom':
      rr(ctx, W / 2 - 4, H - 14, 8, 12, 3, a, shade(a, -0.2));
      ctx.fillStyle = c;
      ctx.strokeStyle = shade(c, -0.3);
      ctx.beginPath();
      ctx.ellipse(W / 2, H - 14, 13, 11, 0, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      for (const [dx, dy] of [[-6, -19], [4, -21], [0, -16]]) circle(ctx, W / 2 + dx, H + dy, 2.2, '#ffffff');
      break;
    default:
      rr(ctx, 3, base + 3, W - 6, H - base - 6, 5, c, line);
  }
}

/** Texture Phaser cho món đồ (vẽ gấp đôi để nét khi phóng to). */
export function furnitureTexture(scene, def) {
  const key = `furn_${def.id}`;
  if (scene.textures.exists(key)) return key;
  const { w, h } = artSize(def);
  const tex = scene.textures.createCanvas(key, w * RES, h * RES);
  const ctx = tex.getContext();
  ctx.scale(RES, RES);
  drawFurniture(ctx, def);
  tex.refresh();
  return key;
}

export const FURN_SCALE = 1 / RES;

const iconCache = new Map();
/** dataURL icon cho DOM, vừa khung size×size. */
export function furnitureIcon(def, size = 56) {
  const key = `${def.id}@${size}`;
  if (iconCache.has(key)) return iconCache.get(key);
  const { w, h } = artSize(def);
  const src = document.createElement('canvas');
  src.width = w * RES;
  src.height = h * RES;
  const sctx = src.getContext('2d');
  sctx.scale(RES, RES);
  drawFurniture(sctx, def);
  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const k = Math.min((size - 6) / (w * RES), (size - 6) / (h * RES));
  const dw = w * RES * k;
  const dh = h * RES * k;
  out.getContext('2d').drawImage(src, (size - dw) / 2, (size - dh) / 2, dw, dh);
  const url = out.toDataURL();
  iconCache.set(key, url);
  return url;
}
