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
  const wallLine = shade(wall, -0.28);
  const roofLine = shade(roof, -0.3);
  const bodyTop = H - 2 * tile;
  const x0 = 4;
  const bodyW = W - 8;
  ctx.lineJoin = 'round';

  const box = (x, y, w, h, fill, stroke, r = 6) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  };
  const roofTri = (left, right, base, peak) => {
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
    ctx.strokeStyle = shade(roof, 0.3);
    ctx.lineWidth = 3;
    for (let i = 1; i < 3; i++) {
      const yy = base - (base - peak) * (i / 3);
      const half = ((right - left) / 2) * (1 - i / 3);
      ctx.beginPath();
      ctx.moveTo((left + right) / 2 - half + 6, yy);
      ctx.lineTo((left + right) / 2 + half - 6, yy);
      ctx.stroke();
    }
  };

  if (style === 'cabin') {
    box(x0 + 4, bodyTop, bodyW - 8, 2 * tile, wall, wallLine);
    ctx.strokeStyle = shade(wall, -0.12);
    ctx.lineWidth = 1.5;
    for (let y = bodyTop + 8; y < H - 4; y += 8) {
      ctx.beginPath();
      ctx.moveTo(x0 + 6, y);
      ctx.lineTo(x0 + bodyW - 6, y);
      ctx.stroke();
    }
    roofTri(x0 - 2, x0 + bodyW + 2, bodyTop + 6, 2);
  } else if (style === 'cottage') {
    box(x0 + 2, bodyTop, bodyW - 4, 2 * tile, wall, wallLine);
    roofTri(x0 - 4, x0 + bodyW + 4, bodyTop + 6, 2);
    // Ống khói
    box(W - 30, 8, 10, 18, shade(roof, -0.15), roofLine, 2);
  } else {
    const upperH = style === 'villa' ? 46 : 38;
    const upperTop = bodyTop - upperH;
    box(x0 + 2, upperTop, bodyW - 4, upperH + 6, shade(wall, -0.04), wallLine);
    box(x0 + 2, bodyTop, bodyW - 4, 2 * tile, wall, wallLine);
    roofTri(x0 - 4, x0 + bodyW + 4, upperTop + 6, 2);
    if (style === 'villa') {
      // Tháp nhỏ hai bên + ban công
      box(x0 - 2, upperTop - 8, 18, upperH + 2 * tile + 8, shade(wall, 0.15), wallLine, 4);
      box(W - 20, upperTop - 8, 18, upperH + 2 * tile + 8, shade(wall, 0.15), wallLine, 4);
      roofTri(x0 - 4, x0 + 18, upperTop - 6, upperTop - 26);
      roofTri(W - 22, W, upperTop - 6, upperTop - 26);
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < 7; i++) ctx.fillRect(W / 2 - 24 + i * 8, bodyTop - 8, 3, 8);
      ctx.fillRect(W / 2 - 26, bodyTop - 10, 54, 3);
    }
  }

  // Cửa sổ
  for (const [wx, wy, ww, wh] of windows(style, W, H, tile)) {
    box(wx, wy, ww, wh, '#cdeefc', '#ffffff', 4);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(wx + ww / 2, wy + 1);
    ctx.lineTo(wx + ww / 2, wy + wh - 1);
    ctx.stroke();
  }
  // Cửa ra vào ở giữa cạnh dưới
  const doorW = 18;
  box(W / 2 - doorW / 2, H - 28, doorW, 27, '#c99f7a', '#9d7552', 8);
  ctx.fillStyle = '#ffe08a';
  ctx.beginPath();
  ctx.arc(W / 2 + 5, H - 14, 1.8, 0, Math.PI * 2);
  ctx.fill();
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
