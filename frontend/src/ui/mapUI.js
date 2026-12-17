// Minimap góc phải trên màn hình (kèm chú thích) và Bản đồ lớn (phím M) với danh sách địa điểm & chỉ đường.
import { h, uiRoot } from './dom.js';
import { BUILDING_ICONS } from './buildingPanels.js';
import { audio } from '../systems/audio.js';
import { CanvasGestures } from '../systems/gestures.js';
import { portalIcon } from '../systems/uiIcons.js';

/** Trích xuất danh sách địa điểm nổi bật từ dữ liệu world.json để hiển thị & chỉ đường. */
export function collectLocations(world) {
  const s = world.tile_size;
  const list = [];

  for (const p of world.spots ?? []) list.push({ id: `spot_${p.id}`, kind: 'zone', icon: '🎣', name: p.name, desc: 'Điểm câu có đàn cá', color: '#5fa8d8', x: (p.x + 0.5) * s, y: (p.y + 0.5) * s });

  if (world.home_lot) {
    const hl = world.home_lot;
    list.push({
      id: 'home_lot',
      kind: 'building',
      icon: '🏡',
      name: 'Nhà chính',
      desc: 'Ngôi nhà ấm áp của bạn',
      x: (hl.x + hl.w / 2) * s,
      y: (hl.y + hl.h + 0.6) * s,
    });
  }

  for (const b of world.buildings ?? []) {
    const icon = BUILDING_ICONS[b.name] ?? (b.name.includes('Cá')
      ? '🎣'
      : b.name.includes('Tạp Hóa')
        ? '🛍️'
        : b.name.includes('Mộc')
          ? '🪵'
          : b.name.includes('Rèn')
            ? '⚒️'
            : '🏠');
    list.push({
      id: `b_${b.x}_${b.y}`,
      kind: 'building',
      icon,
      name: b.name,
      desc: { city: 'Cửa hàng trong thành phố', marsh: 'Nhà trên đầm', harbor: 'Cửa tiệm ở cảng' }[world.map_id] ?? 'Công trình trong làng',
      x: (b.x + b.w / 2) * s,
      y: (b.y + b.h + 0.6) * s,
    });
  }

  for (const t of world.towers ?? []) {
    const door = { x: (t.x + t.w / 2) * s, y: (t.y + t.h + 0.6) * s };
    if (!world.tiles[world.rows[t.y + t.h]?.[Math.floor(door.x / s)]]?.walkable) continue; // tòa nền, không có lối vào
    list.push({ id: `t_${t.x}_${t.y}`, kind: 'building', icon: BUILDING_ICONS[t.name] ?? '🏙️', name: t.name, desc: `Nhà cao ${t.floors} tầng`, ...door });
  }

  for (const d of world.docks ?? []) {
    list.push({
      id: `dock_${d.id}`,
      kind: 'dock',
      icon: '⛵',
      name: d.label || 'Bến thuyền',
      desc: 'Di chuyển giữa các đảo',
      x: (d.x + d.w / 2) * s,
      y: (d.y + 0.5) * s,
    });
  }

  for (const z of world.zones ?? []) {
    const icon = z.id.includes('lake') || z.id.includes('pond')
      ? '🌊'
      : z.id.includes('forest')
        ? '🌲'
        : z.id.includes('mountain')
          ? '⛰️'
          : z.id.includes('farm')
            ? '🌾'
            : z.id.includes('meadow')
              ? '🌼'
              : z.id.includes('dock')
                ? '⚓'
                : '📍';
    list.push({
      id: `zone_${z.id}`,
      kind: 'zone',
      icon,
      name: z.name,
      desc: { city: 'Khu phố', marsh: 'Khu vực trong đầm', harbor: 'Khu vực ở cảng' }[world.map_id] ?? (world.map_id.startsWith('sea_') ? 'Vùng biển' : 'Khu vực trên đảo'),
      color: z.color,
      x: (z.x + z.w / 2) * s,
      y: (z.y + z.h / 2) * s,
    });
  }

  return list;
}

/** Hình nhỏ của cả bản đồ, cắt vừa khung quanh khu trung tâm, cho thẻ chọn nơi đến. */
export function mapThumb(world, width, height) {
  const base = renderBaseMap(world, BASE_SCALE);
  const canvas = h('canvas', { width, height, 'aria-hidden': 'true' });
  const w = Math.min(base.width, (base.height * width) / height);
  const t = (w * height) / width;
  const at = (center, tiles, size, span) => Math.max(0, Math.min(size - span, (center / world.tile_size / tiles) * size - span / 2));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(base, at(world.center.x, world.width, base.width, w), at(world.center.y, world.height, base.height, t), w, t, 0, 0, width, height);
  return canvas;
}

/** Vẽ lớp nền địa hình tĩnh (ô đất, công trình, bến thuyền) lên một canvas offscreen. */
function renderBaseMap(world, scale) {
  const w = world.width;
  const hPx = world.height;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(hPx * scale);
  const ctx = canvas.getContext('2d');

  // Nền ô đất
  for (let y = 0; y < hPx; y++) {
    const row = world.rows[y] || '';
    for (let x = 0; x < w; x++) {
      const ch = row[x];
      const tile = world.tiles[ch];
      ctx.fillStyle = tile?.color || '#bfe8b0';
      ctx.fillRect(x * scale, y * scale, Math.ceil(scale), Math.ceil(scale));
      if (ch === 'T' || ch === 'P') {
        ctx.fillStyle = '#7fc68e';
        ctx.beginPath();
        ctx.arc((x + 0.5) * scale, (y + 0.5) * scale, Math.max(1.5, scale * 0.42), 0, Math.PI * 2);
        ctx.fill();
      } else if (ch === 'R' || ch === '^') {
        ctx.fillStyle = '#a599b8';
        ctx.fillRect(x * scale + 0.5, y * scale + 0.5, Math.max(1, scale - 1), Math.max(1, scale - 1));
      } else if (ch === 'f') {
        ctx.fillStyle = '#cfa87e';
        ctx.fillRect(x * scale, y * scale + scale * 0.3, Math.ceil(scale), Math.max(1, scale * 0.4));
      }
    }
  }

  // Nhà riêng (trên đảo nhà)
  if (world.home_lot) {
    const hl = world.home_lot;
    ctx.fillStyle = '#f4a6b7';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1, scale * 0.14);
    ctx.fillRect(hl.x * scale, hl.y * scale, hl.w * scale, hl.h * scale);
    ctx.strokeRect(hl.x * scale, hl.y * scale, hl.w * scale, hl.h * scale);
  }

  // Các công trình
  for (const b of [...(world.towers ?? []), ...(world.buildings ?? [])]) {
    ctx.fillStyle = b.roof || '#f4a6b7';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1, scale * 0.14);
    ctx.fillRect(b.x * scale, b.y * scale, b.w * scale, b.h * scale);
    ctx.strokeRect(b.x * scale, b.y * scale, b.w * scale, b.h * scale);
  }

  // Bến thuyền
  for (const d of world.docks ?? []) {
    ctx.fillStyle = '#c9b6ff';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1, scale * 0.12);
    ctx.fillRect(d.x * scale, d.y * scale, d.w * scale, d.h * scale);
    ctx.strokeRect(d.x * scale, d.y * scale, d.w * scale, d.h * scale);
  }

  return canvas;
}

/**
 * Chọn chỗ đặt tên khu vực và công trình sao cho không đè nhau: thử ngay giữa, rồi nhích xuống/lên một hai dòng;
 * vẫn vướng thì ẩn tới khi phóng to hơn.
 * @param {number} scale điểm ảnh mỗi ô ở mức phóng hiện tại
 * @param {number} unit điểm ảnh canvas trên mỗi px CSS
 * Công trình được ưu tiên chỗ trước tên khu.
 * @returns {{text: string, x: number, y: number, font: string, color: string}[]} tọa độ tính từ góc bản đồ
 */
function layoutLabels(ctx, world, scale, unit) {
  const size = Math.max(10, Math.min(15, (scale / unit) * 0.95));
  const line = (size + 3) * unit;
  const labels = [];
  const placed = [];
  const houses = [...(world.towers ?? []), ...(world.buildings ?? []), ...(world.home_lot ? [world.home_lot] : [])];
  const onHouse = (x, y, half) => houses.some((b) => x + half > b.x * scale && x - half < (b.x + b.w) * scale
    && y + line / 2 > b.y * scale && y - line / 2 < (b.y + b.h) * scale);
  const add = (text, x, y, weight, color, rows, avoidHouses = false) => {
    const font = `${weight} ${Math.round(size * unit)}px Quicksand, sans-serif`;
    ctx.font = font;
    const half = ctx.measureText(text).width / 2 + 3 * unit;
    for (const row of rows) {
      const ly = y + row * line;
      if (placed.some((p) => Math.abs(p.x - x) < p.half + half && Math.abs(p.y - ly) < line)) continue;
      if (avoidHouses && onHouse(x, ly, half)) continue;
      placed.push({ x, y: ly, half });
      labels.push({ text, x, y: ly, font, color });
      return true;
    }
    return false;
  };
  const inside = (o, text) => add(text, (o.x + o.w / 2) * scale, (o.y + o.h / 2) * scale, 800, '#7a3c58', [0, 1, -1, 2, -2]);
  if (world.home_lot) inside(world.home_lot, 'Nhà chính');
  for (const b of [...(world.buildings ?? []), ...(world.towers ?? [])]) inside(b, b.name);
  for (const z of world.zones ?? []) {
    // Tên khu tránh nằm trên ô nhà kẻo tưởng là tên tiệm; hết chỗ mới chấp nhận
    const at = [z.name, (z.x + z.w / 2) * scale, (z.y + 1.1) * scale, 700, '#5b4a68'];
    if (!add(...at, [0, -1, 1, -2, 2, -3, 3, -4, 4], true)) add(...at, [0, -1, 1]);
  }
  return labels;
}

/** Viền khu vực và tên, vẽ lại mỗi khung nên chữ luôn nét ở mọi mức phóng. */
function drawLabels(ctx, world, scale, unit, labels) {
  ctx.save();
  ctx.lineWidth = 1.5 * unit;
  ctx.setLineDash([5 * unit, 4 * unit]);
  for (const z of world.zones ?? []) {
    ctx.strokeStyle = z.color || '#ffb3c7';
    ctx.strokeRect(z.x * scale, z.y * scale, z.w * scale, z.h * scale);
  }
  ctx.setLineDash([]);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3 * unit;
  ctx.strokeStyle = 'rgba(255, 252, 248, 0.95)';
  for (const l of labels) {
    ctx.font = l.font;
    ctx.strokeText(l.text, l.x, l.y);
    ctx.fillStyle = l.color;
    ctx.fillText(l.text, l.x, l.y);
  }
  ctx.restore();
}

/**
 * Vẽ lớp động: đường chỉ đường, NPC, người chơi khác và vị trí của bạn.
 * @param {number} [mark] cỡ để tính nét và chấm (phóng to bản đồ thì chấm không phình theo)
 */
function drawDynamicOverlay(ctx, world, scale, state, mark = scale) {
  const s = world.tile_size;
  const toCanvas = (px, py) => [(px / s) * scale, (py / s) * scale];

  // Đường chỉ đường
  if (state.navRoute?.points?.length) {
    ctx.save();
    ctx.strokeStyle = '#ff5c8a';
    ctx.lineWidth = Math.max(2, mark * 0.25);
    ctx.setLineDash([ctx.lineWidth * 2.2, ctx.lineWidth * 2]); // theo bề dày để không dính thành nét liền
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const [sx, sy] = toCanvas(state.pos.x, state.pos.y);
    ctx.moveTo(sx, sy);
    for (const pt of state.navRoute.points) {
      const [px, py] = toCanvas(pt.x, pt.y);
      ctx.lineTo(px, py);
    }
    ctx.stroke();

    const last = state.navRoute.points[state.navRoute.points.length - 1];
    const [gx, gy] = toCanvas(last.x, last.y);
    ctx.setLineDash([]);
    ctx.fillStyle = '#ff5c8a';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(gx, gy, Math.max(3.5, mark * 0.45), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // NPC
  for (const n of state.npcs ?? []) {
    const [nx, ny] = toCanvas(n.x, n.y);
    ctx.fillStyle = '#ffd166';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(nx, ny, Math.max(2.2, mark * 0.28), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Người chơi khác
  for (const rp of state.remotes ?? []) {
    const [rx, ry] = toCanvas(rp.x, rp.y);
    ctx.fillStyle = '#52b788';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(rx, ry, Math.max(2.4, mark * 0.3), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Vị trí người chơi (chấm hồng nổi bật)
  if (state.pos) {
    const [px, py] = toCanvas(state.pos.x, state.pos.y);
    ctx.fillStyle = 'rgba(240, 130, 165, 0.32)';
    ctx.beginPath();
    ctx.arc(px, py, Math.max(5.5, mark * 0.68), 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f04e84';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(px, py, Math.max(3.2, mark * 0.4), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

/**
 * Tạo minimap gắn ở góc phải màn hình kèm chú thích.
 * @param {{world: object, onOpenFull: () => void, onCancelNav: () => void}} opts
 */
export function createMinimap({ world, onOpenFull, onCancelNav }) {
  const scale = Math.min(3, 192 / world.width); // rộng tối đa 192px
  const base = renderBaseMap(world, scale);
  const canvas = h('canvas', {
    class: 'minimap-canvas',
    width: base.width,
    height: base.height,
    title: 'Bấm để mở Bản đồ lớn (M)',
  });
  const ctx = canvas.getContext('2d');

  const openBtn = h('button', { type: 'button', class: 'minimap-key', title: 'Mở bản đồ (M)' }, 'M');
  openBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    audio.click();
    onOpenFull();
  });

  const navLabel = h('span', { class: 'minimap-nav-text' });
  const cancelBtn = h('button', { type: 'button', class: 'minimap-nav-cancel', title: 'Tắt chỉ đường' }, '✕');
  cancelBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    audio.click();
    onCancelNav();
  });
  const navBar = h('div', { class: 'minimap-nav', hidden: true }, navLabel, cancelBtn);

  const legend = h(
    'div',
    { class: 'minimap-legend' },
    h('span', { class: 'leg-item' }, h('i', { class: 'leg-dot leg-you' }), 'Bạn'),
    h('span', { class: 'leg-item' }, h('i', { class: 'leg-dot leg-bld' }), 'Nhà'),
    h('span', { class: 'leg-item' }, h('i', { class: 'leg-dot leg-dock' }), 'Thuyền'),
    h('span', { class: 'leg-item' }, h('i', { class: 'leg-dot leg-water' }), 'Nước'),
  );

  const shortTitle = { hub: 'Sảnh Chính', city: 'Mây Xanh', home: 'Đảo Nhà' }[world.map_id] ?? world.name;
  const el = h(
    'div',
    { class: 'minimap-box' },
    h('div', { class: 'minimap-head' }, h('span', { class: 'minimap-title' }, `🗺️ ${shortTitle}`), openBtn),
    canvas,
    navBar,
    legend,
  );

  canvas.addEventListener('click', () => {
    audio.click();
    onOpenFull();
  });

  let lastDraw = 0;
  const update = (state, force = false) => {
    const now = performance.now();
    if (!force && now - lastDraw < 90) return;
    lastDraw = now;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(base, 0, 0);
    drawDynamicOverlay(ctx, world, scale, state);

    if (state.navRoute) {
      navBar.hidden = false;
      navLabel.textContent = `🧭 ${state.navRoute.name}`;
    } else {
      navBar.hidden = true;
    }
  };

  return { el, update };
}

let activeMapModal = null;

const MAX_ZOOM = 6;
const BASE_SCALE = 24; // điểm ảnh mỗi ô của nền vẽ sẵn, đủ nét khi phóng to

export function isFullMapOpen() {
  return Boolean(activeMapModal);
}

export function closeFullMap() {
  if (!activeMapModal) return;
  const m = activeMapModal;
  activeMapModal = null;
  m.dispose();
  m.el.remove();
}

/**
 * Mở cửa sổ Bản đồ lớn (phím M): xem toàn đảo, danh sách địa điểm, chú thích và bấm để chỉ đường.
 * Phóng to/thu nhỏ bằng lăn chuột, chụm hai ngón, nút hoặc phím + − 0; kéo để xem chỗ khác.
 */
export function openFullMap({ world, getState, onNavigate, onCancelNav, onTeleport }) {
  if (activeMapModal) {
    closeFullMap();
    return;
  }

  // Cỡ hiển thị khi chưa phóng (CSS tự co lại trên màn hẹp)
  const fit = Math.max(7, Math.min(11, Math.floor(Math.min((window.innerWidth * 0.56) / world.width, (window.innerHeight * 0.72) / world.height))));
  const base = renderBaseMap(world, BASE_SCALE);
  const canvas = h('canvas', { class: 'fullmap-canvas', width: world.width * fit, height: world.height * fit });
  canvas.style.width = `${world.width * fit}px`;
  const ctx = canvas.getContext('2d');
  const hoverTip = h('div', { class: 'fullmap-tip', hidden: true });
  const locations = collectLocations(world);

  // Khung nhìn: zoom 1 = thấy cả đảo; x, y = góc trên trái, tính bằng ô
  const view = { zoom: 1, x: 0, y: 0 };
  let labels = null;
  const unit = () => canvas.width / (canvas.clientWidth || canvas.width);
  const scaleNow = () => (canvas.width / world.width) * view.zoom;

  const clampView = () => {
    view.x = Math.max(0, Math.min(world.width * (1 - 1 / view.zoom), view.x));
    view.y = Math.max(0, Math.min(world.height * (1 - 1 / view.zoom), view.y));
  };
  /** Phóng theo tỉ lệ k, giữ nguyên chỗ nằm dưới điểm (cx, cy) của canvas. */
  const zoomAt = (k, cx = canvas.width / 2, cy = canvas.height / 2) => {
    const before = scaleNow();
    view.zoom = Math.max(1, Math.min(MAX_ZOOM, view.zoom * k));
    const after = scaleNow();
    view.x += cx / before - cx / after;
    view.y += cy / before - cy / after;
    clampView();
    labels = null;
    hoverTip.hidden = true;
    zoomOut.disabled = view.zoom <= 1;
    zoomReset.disabled = view.zoom <= 1;
    zoomIn.disabled = view.zoom >= MAX_ZOOM;
    zoomReset.textContent = `${Math.round(view.zoom * 100)}%`;
  };
  const panBy = (dx, dy) => {
    view.x -= dx / scaleNow();
    view.y -= dy / scaleNow();
    clampView();
  };

  const zoomButton = (text, label, fn) => {
    const b = h('button', { type: 'button', class: 'fullmap-zoom-btn', title: label, 'aria-label': label }, text);
    b.addEventListener('click', () => {
      audio.click();
      fn();
    });
    return b;
  };
  const zoomIn = zoomButton('+', 'Phóng to (+)', () => zoomAt(1.5));
  const zoomOut = zoomButton('−', 'Thu nhỏ (−)', () => zoomAt(1 / 1.5));
  const zoomReset = zoomButton('100%', 'Xem toàn bộ bản đồ (0)', () => zoomAt(0));
  const zoomMe = zoomButton('📍', 'Tới chỗ bạn đang đứng', () => {
    const { pos } = getState();
    zoomAt(Math.max(1, 3 / view.zoom));
    view.x = pos.x / world.tile_size - world.width / view.zoom / 2;
    view.y = pos.y / world.tile_size - world.height / view.zoom / 2;
    clampView();
  });

  const redraw = () => {
    // Canvas theo đúng số điểm ảnh thật đang hiển thị để chữ không nhòe
    const width = Math.round((canvas.clientWidth || world.width * fit) * Math.min(3, window.devicePixelRatio || 1));
    if (canvas.width !== width) {
      canvas.width = width;
      canvas.height = Math.round((width * world.height) / world.width);
      labels = null;
    }
    const scale = scaleNow();
    labels ??= layoutLabels(ctx, world, scale, unit());
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = scale < BASE_SCALE;
    ctx.drawImage(base, view.x * BASE_SCALE, view.y * BASE_SCALE, base.width / view.zoom, base.height / view.zoom, 0, 0, canvas.width, canvas.height);
    ctx.setTransform(1, 0, 0, 1, -Math.round(view.x * scale), -Math.round(view.y * scale));
    drawLabels(ctx, world, scale, unit(), labels);
    drawDynamicOverlay(ctx, world, scale, getState(), Math.min(scale, 15 * unit()));
  };

  const findHoverLabel = (px, py) => {
    const s = world.tile_size;
    const tx = px / s;
    const ty = py / s;
    for (const b of [...(world.buildings ?? []), ...(world.towers ?? []), ...(world.stalls ?? [])]) {
      if (tx >= b.x && tx <= b.x + b.w && ty >= b.y && ty <= b.y + b.h) return b.name;
    }
    if (world.home_lot) {
      const hl = world.home_lot;
      if (tx >= hl.x && tx <= hl.x + hl.w && ty >= hl.y && ty <= hl.y + hl.h) return 'Nhà chính';
    }
    for (const d of world.docks ?? []) {
      if (tx >= d.x && tx <= d.x + d.w && ty >= d.y && ty <= d.y + d.h) return d.label || 'Bến thuyền';
    }
    for (const z of world.zones ?? []) {
      if (tx >= z.x && tx <= z.x + z.w && ty >= z.y && ty <= z.y + z.h) return z.name;
    }
    const ch = world.rows[Math.floor(ty)]?.[Math.floor(tx)];
    return world.tiles[ch]?.name || '';
  };

  const toWorld = (p) => ({
    px: (view.x + p.x / scaleNow()) * world.tile_size,
    py: (view.y + p.y / scaleNow()) * world.tile_size,
  });

  const gestures = new CanvasGestures(canvas, {
    press() {},
    hold: () => false,
    dragStart: () => false, // luôn là kéo bản đồ
    drag() {},
    drop() {},
    cancel: () => canvas.classList.remove('panning'),
    pan(dx, dy) {
      hoverTip.hidden = true;
      canvas.classList.add('panning');
      panBy(dx, dy);
    },
    zoom(k, at, dx, dy) {
      panBy(dx, dy);
      zoomAt(k, at.x, at.y);
    },
    zoomEnd() {},
    hover(p) {
      const { px, py } = toWorld(p);
      const label = findHoverLabel(px, py);
      hoverTip.hidden = !label;
      if (!label) return;
      hoverTip.textContent = `📍 ${label} · Bấm để chỉ đường`;
      hoverTip.style.left = `${Math.max(8, Math.min(canvas.clientWidth - hoverTip.offsetWidth - 8, p.x / unit() + 10))}px`;
      hoverTip.style.top = `${Math.max(8, p.y / unit() - 28)}px`;
    },
    tap(p) {
      const { px, py } = toWorld(p);
      audio.click();
      onNavigate({ x: px, y: py, name: findHoverLabel(px, py) || 'Điểm đã chọn' });
      closeFullMap();
    },
  });
  canvas.addEventListener('pointerup', () => canvas.classList.remove('panning'));
  canvas.addEventListener('mouseleave', () => {
    hoverTip.hidden = true;
  });
  const onKey = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(e.target?.tagName ?? '')) return;
    if (e.key === '+' || e.key === '=') zoomAt(1.5);
    else if (e.key === '-' || e.key === '_') zoomAt(1 / 1.5);
    else if (e.key === '0') zoomAt(0);
  };

  const locButtons = locations.map((loc) => {
    const item = h(
      'button',
      { type: 'button', class: 'map-loc-btn' },
      h('span', { class: 'map-loc-icon' }, loc.icon),
      h('span', { class: 'map-loc-info' }, h('strong', {}, loc.name), h('small', {}, loc.desc)),
      h('span', { class: 'map-loc-go' }, 'Chỉ đường →'),
    );
    item.addEventListener('click', () => {
      audio.click();
      onNavigate(loc);
      closeFullMap();
    });
    return item;
  });

  const curNav = getState().navRoute;
  const clearNavBtn = curNav
    ? h('button', { type: 'button', class: 'btn btn-small map-clear-btn' }, `✕ Tắt chỉ đường (${curNav.name})`)
    : null;
  if (clearNavBtn) {
    clearNavBtn.addEventListener('click', () => {
      audio.click();
      onCancelNav();
      closeFullMap();
    });
  }

  const warpBtn = h('button', { type: 'button', class: 'btn btn-primary map-warp-btn' }, portalIcon(22), 'Dịch chuyển');
  warpBtn.addEventListener('click', () => {
    audio.click();
    closeFullMap();
    onTeleport();
  });

  const legendFull = h(
    'div',
    { class: 'fullmap-legend' },
    h('div', { class: 'fullmap-sub' }, 'Chú thích'),
    h(
      'div',
      { class: 'fullmap-legend-grid' },
      h('span', { class: 'leg-item' }, h('i', { class: 'leg-dot leg-you' }), 'Vị trí của bạn'),
      h('span', { class: 'leg-item' }, h('i', { class: 'leg-dot leg-other' }), 'Người chơi khác'),
      h('span', { class: 'leg-item' }, h('i', { class: 'leg-dot leg-npc' }), 'NPC dân đảo'),
      h('span', { class: 'leg-item' }, h('i', { class: 'leg-dot leg-bld' }), 'Nhà / Cửa hàng'),
      h('span', { class: 'leg-item' }, h('i', { class: 'leg-dot leg-dock' }), 'Bến thuyền'),
      h('span', { class: 'leg-item' }, h('i', { class: 'leg-dot leg-water' }), 'Hồ / Biển'),
      h('span', { class: 'leg-item' }, h('i', { class: 'leg-line' }), 'Đường chỉ dẫn'),
    ),
  );

  const closeBtn = h('button', { type: 'button', class: 'btn btn-round modal-close', 'aria-label': 'Đóng bản đồ' }, '✕');
  closeBtn.addEventListener('click', () => {
    audio.click();
    closeFullMap();
  });

  const modal = h(
    'div',
    { class: 'modal-backdrop' },
    h(
      'div',
      { class: 'panel map-modal', role: 'dialog', 'aria-label': 'Bản đồ đảo' },
      h('div', { class: 'modal-head' }, h('h2', {}, `🗺️ Bản đồ — ${world.name}`), closeBtn),
      h(
        'div',
        { class: 'map-modal-body' },
        h(
          'div',
          { class: 'fullmap-stage' },
          h('div', { class: 'fullmap-wrap' }, canvas, hoverTip,
            h('div', { class: 'fullmap-zoom' }, zoomIn, zoomReset, zoomOut, zoomMe)),
          h('p', { class: 'fullmap-hint' }, '💡 Lăn chuột hoặc chụm hai ngón để phóng to, kéo để xem chỗ khác. Bấm một điểm hoặc chọn địa điểm trong danh sách để chỉ đường. Nhấn M để đóng.'),
        ),
        h(
          'div',
          { class: 'fullmap-side' },
          warpBtn,
          clearNavBtn,
          h('div', { class: 'fullmap-sub' }, 'Địa điểm (bấm để chỉ đường)'),
          h('div', { class: 'map-loc-list' }, locButtons),
          legendFull,
        ),
      ),
    ),
  );

  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeFullMap();
  });

  const self = {
    el: modal,
    dispose() {
      gestures.destroy();
      window.removeEventListener('keydown', onKey);
    },
  };
  const tick = () => {
    if (activeMapModal !== self) return;
    redraw();
    requestAnimationFrame(tick);
  };
  activeMapModal = self;
  uiRoot().append(modal);
  window.addEventListener('keydown', onKey);
  zoomAt(1);
  tick();
}
