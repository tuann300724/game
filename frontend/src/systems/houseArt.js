// Vẽ ngoại thất nhà theo mẫu (nhà gỗ, cấp 4, hai tầng, biệt thự) + quầng sáng cửa sổ ban đêm + biển "Bán".
import { shade } from './chibi.js';

const RES = 2;
export const HOUSE_SCALE = 1 / RES;

/** Kích thước bản vẽ nhà (px) cho lô rộng `lotW` ô; thân nhà luôn cao 2 ô ở mặt đất. */
export function houseArtSize(style, lotW, tile = 32) {
  const w = lotW * tile + 8;
  const extra = { cabin: 34, cottage: 40, twostory: 78, villa: 92 }[style] ?? 40;
  return { w, h: 2 * tile + extra };
}

/** Danh sách cửa sổ (x, y, w, h) theo kiểu nhà — dùng chung cho tranh nhà và quầng sáng ban đêm. */
function windows(style, W, H, tile) {
  const bodyTop = H - 2 * tile;
  const list = [
    [12, bodyTop + 14, 16, 14],
    [W - 28, bodyTop + 14, 16, 14],
  ];
  if (style === 'twostory' || style === 'villa') {
    const upperTop = bodyTop - (style === 'villa' ? 46 : 38);
    list.push([16, upperTop + 8, 16, 14], [W / 2 - 8, upperTop + 8, 16, 14], [W - 32, upperTop + 8, 16, 14]);
  }
  return list;
}

/**
 * Vẽ căn nhà vào ctx tại gốc (0,0), kích thước houseArtSize().
 * @param {{wall_color: string, roof_color: string}} colors
 */
export function drawHouse(ctx, style, lotW, colors, tile = 32) {
  const { w: W, h: H } = houseArtSize(style, lotW, tile);
  const wall = colors.wall_color;
  const roof = colors.roof_color;
  const wallLine = shade(wall, -0.24);
  const roofLine = shade(roof, -0.28);
  const bodyTop = H - 2 * tile;
  const x0 = 4;
  const bodyW = W - 8;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const box = (x, y, w, h, fill, stroke, r = 6, lw = 1.8) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.lineWidth = lw;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
  };

  const roofTri = (left, right, base, peak) => {
    // Đổ bóng mái lên tường
    ctx.fillStyle = 'rgba(91, 74, 104, 0.12)';
    ctx.fillRect(left + 6, base - 1, right - left - 12, 5);

    ctx.beginPath();
    ctx.moveTo(left, base);
    ctx.lineTo((left + right) / 2, peak);
    ctx.lineTo(right, base);
    ctx.closePath();
    ctx.fillStyle = roof;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = roofLine;
    ctx.stroke();

    // Đường ngói mềm mại
    ctx.strokeStyle = shade(roof, 0.32);
    ctx.lineWidth = 2.2;
    for (let i = 1; i < 4; i++) {
      const yy = base - (base - peak) * (i / 4);
      const half = ((right - left) / 2) * (1 - i / 4);
      ctx.beginPath();
      ctx.moveTo((left + right) / 2 - half + 8, yy);
      ctx.lineTo((left + right) / 2 + half - 8, yy);
      ctx.stroke();
    }

    // Viền diềm mái sò dễ thương
    const scallopCount = Math.max(6, Math.floor((right - left) / 14));
    const step = (right - left) / scallopCount;
    ctx.fillStyle = shade(roof, 0.18);
    ctx.strokeStyle = roofLine;
    ctx.lineWidth = 1.3;
    for (let i = 0; i < scallopCount; i++) {
      ctx.beginPath();
      ctx.arc(left + (i + 0.5) * step, base, step * 0.48, 0, Math.PI);
      ctx.fill();
      ctx.stroke();
    }

    // Cửa sổ tròn nhỏ trên gác mái
    const midX = (left + right) / 2;
    const midY = peak + (base - peak) * 0.52;
    if (base - peak >= 24) {
      ctx.fillStyle = '#cdeefc';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(midX, midY, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  };

  // Bóng nền dưới chân nhà
  ctx.fillStyle = 'rgba(70, 50, 90, 0.14)';
  ctx.beginPath();
  ctx.roundRect(x0, H - 5, bodyW, 7, 4);
  ctx.fill();

  if (style === 'cabin') {
    box(x0 + 4, bodyTop, bodyW - 8, 2 * tile, wall, wallLine);
    ctx.strokeStyle = shade(wall, -0.1);
    ctx.lineWidth = 1.4;
    for (let y = bodyTop + 10; y < H - 8; y += 9) {
      ctx.beginPath();
      ctx.moveTo(x0 + 7, y);
      ctx.lineTo(x0 + bodyW - 7, y);
      ctx.stroke();
    }
    // Ống khói ấm áp
    box(W - 30, 6, 11, 20, '#e8b4a8', '#b87f74', 3);
    roofTri(x0 - 2, x0 + bodyW + 2, bodyTop + 6, 2);
  } else if (style === 'cottage') {
    box(x0 + 2, bodyTop, bodyW - 4, 2 * tile, wall, wallLine);
    box(W - 32, 6, 11, 20, shade(roof, -0.15), roofLine, 3);
    roofTri(x0 - 4, x0 + bodyW + 4, bodyTop + 6, 2);
  } else {
    const upperH = style === 'villa' ? 46 : 38;
    const upperTop = bodyTop - upperH;
    box(x0 + 2, upperTop, bodyW - 4, upperH + 6, shade(wall, -0.03), wallLine);
    box(x0 + 2, bodyTop, bodyW - 4, 2 * tile, wall, wallLine);
    // Phào chỉ ngăn tầng
    box(x0, bodyTop - 2, bodyW, 5, '#fffaf2', wallLine, 2.5, 1.3);
    box(W - 32, 6, 11, 20, shade(roof, -0.15), roofLine, 3);
    roofTri(x0 - 4, x0 + bodyW + 4, upperTop + 6, 2);
    if (style === 'villa') {
      box(x0 - 2, upperTop - 8, 18, upperH + 2 * tile + 8, shade(wall, 0.14), wallLine, 4);
      box(W - 20, upperTop - 8, 18, upperH + 2 * tile + 8, shade(wall, 0.14), wallLine, 4);
      roofTri(x0 - 4, x0 + 18, upperTop - 6, upperTop - 26);
      roofTri(W - 22, W, upperTop - 6, upperTop - 26);
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < 7; i++) ctx.fillRect(W / 2 - 24 + i * 8, bodyTop - 8, 3, 8);
      ctx.fillRect(W / 2 - 26, bodyTop - 10, 54, 3);
    }
  }

  // Chân tường đá ấm
  ctx.fillStyle = '#ebe2d8';
  ctx.strokeStyle = wallLine;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.roundRect(x0 + 3, H - 8, bodyW - 6, 8, [0, 0, 5, 5]);
  ctx.fill();
  ctx.stroke();

  // Cửa sổ kèm chớp màu pastel + bồn hoa tầng trệt
  const groundFloor = bodyTop + 4;
  for (const [wx, wy, ww, wh] of windows(style, W, H, tile)) {
    // Cánh chớp hai bên
    box(wx - 4, wy + 1, 4, wh - 2, shade(roof, 0.15), roofLine, 2, 1);
    box(wx + ww, wy + 1, 4, wh - 2, shade(roof, 0.15), roofLine, 2, 1);
    // Khung kính
    box(wx, wy, ww, wh, '#cdeefc', '#ffffff', 4, 1.8);
    // Ánh phản chiếu kính
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(wx + 3, wy + wh - 4);
    ctx.lineTo(wx + 7, wy + 3);
    ctx.stroke();
    // Song cửa chữ thập
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(wx + ww / 2, wy + 1);
    ctx.lineTo(wx + ww / 2, wy + wh - 1);
    ctx.moveTo(wx + 1, wy + wh / 2);
    ctx.lineTo(wx + ww - 1, wy + wh / 2);
    ctx.stroke();

    // Bồn hoa dưới cửa sổ tầng trệt
    if (wy >= groundFloor) {
      box(wx - 2, wy + wh - 1, ww + 4, 5, '#c9966b', '#8e6240', 2, 1);
      for (const [fx, fc] of [[wx + 3, '#ff8fab'], [wx + ww / 2, '#ffd166'], [wx + ww - 3, '#a8e6cf']]) {
        ctx.fillStyle = fc;
        ctx.beginPath();
        ctx.arc(fx, wy + wh - 2, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Bậc thềm đá + thảm chùi chân pastel trước cửa
  const doorW = 20;
  ctx.fillStyle = '#dfd5cb';
  ctx.beginPath();
  ctx.roundRect(W / 2 - doorW / 2 - 4, H - 3, doorW + 8, 4, 2);
  ctx.fill();
  ctx.fillStyle = '#ffb3c7';
  ctx.beginPath();
  ctx.roundRect(W / 2 - 8, H - 2, 16, 3, 1.5);
  ctx.fill();

  // Cửa ra vào vòm gỗ ấm
  ctx.beginPath();
  ctx.roundRect(W / 2 - doorW / 2, H - 30, doorW, 28, [10, 10, 2, 2]);
  ctx.fillStyle = '#c9976d';
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = '#8e6240';
  ctx.stroke();
  // Ô kính nhỏ trên cửa
  box(W / 2 - 4, H - 24, 8, 7, '#dff4ff', '#8e6240', 3, 1.2);
  // Tay nắm vàng
  ctx.fillStyle = '#ffe08a';
  ctx.beginPath();
  ctx.arc(W / 2 + 5.5, H - 14, 1.8, 0, Math.PI * 2);
  ctx.fill();

  // Mái hiên sọc nhỏ xinh trên cửa
  const awX = W / 2 - doorW / 2 - 5;
  const awY = H - 35;
  const awW = doorW + 10;
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = i % 2 === 0 ? roof : '#fffaf2';
    ctx.beginPath();
    ctx.roundRect(awX + i * (awW / 5), awY, awW / 5 + 0.5, 6, [2, 2, 3, 3]);
    ctx.fill();
  }
  ctx.strokeStyle = roofLine;
  ctx.lineWidth = 1.2;
  ctx.strokeRect(awX, awY, awW, 6);

  // Hai chậu cây nhỏ hai bên cửa
  for (const px of [W / 2 - doorW / 2 - 9, W / 2 + doorW / 2 + 9]) {
    box(px - 3.5, H - 7, 7, 6, '#e29d7b', '#a46447', 2, 1);
    ctx.fillStyle = '#88d498';
    ctx.beginPath();
    ctx.arc(px, H - 10, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff9ebb';
    ctx.beginPath();
    ctx.arc(px - 1.5, H - 11, 1.5, 0, Math.PI * 2);
    ctx.arc(px + 2, H - 9.5, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Quầng sáng vàng ở các cửa sổ (đặt chồng lên nhà với blend ADD vào ban đêm). */
export function drawHouseGlow(ctx, style, lotW, tile = 32) {
  const { w: W, h: H } = houseArtSize(style, lotW, tile);
  for (const [wx, wy, ww, wh] of windows(style, W, H, tile)) {
    const cx = wx + ww / 2;
    const cy = wy + wh / 2;
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, 22);
    g.addColorStop(0, 'rgba(255, 205, 110, 0.75)');
    g.addColorStop(0.4, 'rgba(255, 190, 90, 0.3)');
    g.addColorStop(1, 'rgba(255, 190, 100, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - 24, cy - 24, 48, 48);
    ctx.fillStyle = 'rgba(255, 214, 120, 0.8)';
    ctx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
  }
}

/** Texture nhà theo kiểu + màu (cache theo key). */
export function houseTexture(scene, style, lotW, colors) {
  const key = `hx_${style}_${lotW}_${colors.wall_color}_${colors.roof_color}`;
  if (scene.textures.exists(key)) return key;
  const { w, h } = houseArtSize(style, lotW);
  const tex = scene.textures.createCanvas(key, w * RES, h * RES);
  const ctx = tex.getContext();
  ctx.scale(RES, RES);
  drawHouse(ctx, style, lotW, colors);
  tex.refresh();
  return key;
}

export function houseGlowTexture(scene, style, lotW) {
  const key = `hglow_${style}_${lotW}`;
  if (scene.textures.exists(key)) return key;
  const { w, h } = houseArtSize(style, lotW);
  const tex = scene.textures.createCanvas(key, w * RES, h * RES);
  const ctx = tex.getContext();
  ctx.scale(RES, RES);
  drawHouseGlow(ctx, style, lotW);
  tex.refresh();
  return key;
}

/** dataURL xem trước căn nhà (dùng trong bảng mua nhà / ngoại thất). */
export function housePreview(style, lotW, colors, maxW = 150) {
  const { w, h } = houseArtSize(style, lotW);
  const k = maxW / w;
  const c = document.createElement('canvas');
  c.width = Math.round(w * k);
  c.height = Math.round(h * k);
  const ctx = c.getContext('2d');
  ctx.scale(k, k);
  drawHouse(ctx, style, lotW, colors);
  return c.toDataURL();
}

export function saleSignTexture(scene) {
  const key = 'sale_sign';
  if (scene.textures.exists(key)) return key;
  const tex = scene.textures.createCanvas(key, 40 * RES, 40 * RES);
  const ctx = tex.getContext();
  ctx.scale(RES, RES);
  ctx.fillStyle = '#b98a62';
  ctx.fillRect(18, 18, 4, 22);
  ctx.beginPath();
  ctx.roundRect(3, 3, 34, 20, 5);
  ctx.fillStyle = '#fffaf2';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#c99f7a';
  ctx.stroke();
  ctx.fillStyle = '#e2627f';
  ctx.font = 'bold 11px Quicksand, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('BÁN', 20, 13.5);
  tex.refresh();
  return key;
}
