// Minimap góc phải trên màn hình (kèm chú thích) và Bản đồ lớn (phím M) với danh sách địa điểm & chỉ đường.
import { h, uiRoot } from './dom.js';
import { BUILDING_ICONS } from './buildingPanels.js';
import { audio } from '../systems/audio.js';

/** Trích xuất danh sách địa điểm nổi bật từ dữ liệu world.json để hiển thị & chỉ đường. */
export function collectLocations(world) {
  const s = world.tile_size;
  const list = [];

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
      desc: world.map_id === 'city' ? 'Cửa hàng trong thành phố' : 'Công trình trong làng',
      x: (b.x + b.w / 2) * s,
      y: (b.y + b.h + 0.6) * s,
    });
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
      desc: world.map_id === 'city' ? 'Khu phố' : 'Khu vực trên đảo',
      color: z.color,
      x: (z.x + z.w / 2) * s,
      y: (z.y + z.h / 2) * s,
    });
  }

  return list;
}

/** Vẽ lớp nền địa hình tĩnh (ô đất, công trình, bến thuyền) lên một canvas offscreen. */
function renderBaseMap(world, scale, showLabels) {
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

  // Viền khu vực nhẹ trên bản đồ lớn
  if (showLabels) {
    for (const z of world.zones ?? []) {
      ctx.save();
      ctx.strokeStyle = z.color || '#ffb3c7';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(z.x * scale, z.y * scale, z.w * scale, z.h * scale);
      ctx.restore();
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
  for (const b of world.buildings ?? []) {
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

  if (showLabels) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.max(10, Math.round(scale * 1.15))}px Quicksand, sans-serif`;
    for (const z of world.zones ?? []) {
      const lx = (z.x + z.w / 2) * scale;
      const ly = (z.y + 1.1) * scale;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255, 250, 242, 0.92)';
      ctx.strokeText(z.name, lx, ly);
      ctx.fillStyle = '#5b4a68';
      ctx.fillText(z.name, lx, ly);
    }

    ctx.font = `800 ${Math.max(9, Math.round(scale * 0.95))}px Quicksand, sans-serif`;
    let prev = null;
    for (const b of world.buildings ?? []) {
      const bx = (b.x + b.w / 2) * scale;
      let by = (b.y + b.h / 2) * scale;
      const half = ctx.measureText(b.name).width / 2 + 2;
      // Tên chạm tên tiệm bên cạnh thì lùi xuống một dòng
      if (prev && Math.abs(by - prev.y) < 11 && bx - half < prev.right) by += 12;
      prev = { y: by, right: bx + half };
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.strokeText(b.name, bx, by);
      ctx.fillStyle = '#7a3c58';
      ctx.fillText(b.name, bx, by);
    }
    if (world.home_lot) {
      const hl = world.home_lot;
      const hx = (hl.x + hl.w / 2) * scale;
      const hy = (hl.y + hl.h / 2) * scale;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.strokeText('Nhà chính', hx, hy);
      ctx.fillStyle = '#7a3c58';
      ctx.fillText('Nhà chính', hx, hy);
    }
  }

  return canvas;
}

/** Vẽ lớp động: đường chỉ đường, NPC, người chơi khác và vị trí của bạn. */
function drawDynamicOverlay(ctx, world, scale, state) {
  const s = world.tile_size;
  const toCanvas = (px, py) => [(px / s) * scale, (py / s) * scale];

  // Đường chỉ đường
  if (state.navRoute?.points?.length) {
    ctx.save();
    ctx.strokeStyle = '#ff5c8a';
    ctx.lineWidth = Math.max(2, scale * 0.25);
    ctx.setLineDash([5, 4]);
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
    ctx.arc(gx, gy, Math.max(3.5, scale * 0.45), 0, Math.PI * 2);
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
    ctx.arc(nx, ny, Math.max(2.2, scale * 0.28), 0, Math.PI * 2);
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
    ctx.arc(rx, ry, Math.max(2.4, scale * 0.3), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Vị trí người chơi (chấm hồng nổi bật)
  if (state.pos) {
    const [px, py] = toCanvas(state.pos.x, state.pos.y);
    ctx.fillStyle = 'rgba(240, 130, 165, 0.32)';
    ctx.beginPath();
    ctx.arc(px, py, Math.max(5.5, scale * 0.68), 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f04e84';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(px, py, Math.max(3.2, scale * 0.4), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

/**
 * Tạo minimap gắn ở góc phải màn hình kèm chú thích.
 * @param {{world: object, onOpenFull: () => void, onCancelNav: () => void}} opts
 */
export function createMinimap({ world, onOpenFull, onCancelNav }) {
  const scale = 3; // 64*3=192px, 48*3=144px (hoặc 48*3=144x108 cho đảo nhà)
  const base = renderBaseMap(world, scale, false);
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

  const shortTitle = { hub: 'Sảnh Chính', city: 'Mây Xanh' }[world.map_id] ?? 'Đảo Nhà';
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

export function isFullMapOpen() {
  return Boolean(activeMapModal);
}

export function closeFullMap() {
  if (!activeMapModal) return;
  const m = activeMapModal;
  activeMapModal = null;
  m.remove();
}

/**
 * Mở cửa sổ Bản đồ lớn (phím M): xem toàn đảo, danh sách địa điểm, chú thích và bấm để chỉ đường.
 */
export function openFullMap({ world, getState, onNavigate, onCancelNav }) {
  if (activeMapModal) {
    closeFullMap();
    return;
  }

  const scale = Math.max(7, Math.min(11, Math.floor(Math.min(window.innerWidth * 0.56, window.innerHeight * 0.72) / world.width)));
  const base = renderBaseMap(world, scale, true);
  const canvas = h('canvas', {
    class: 'fullmap-canvas',
    width: base.width,
    height: base.height,
  });
  const ctx = canvas.getContext('2d');
  const hoverTip = h('div', { class: 'fullmap-tip', hidden: true });
  const locations = collectLocations(world);

  const redraw = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(base, 0, 0);
    drawDynamicOverlay(ctx, world, scale, getState());
  };
  redraw();

  const findHoverLabel = (px, py) => {
    const s = world.tile_size;
    const tx = px / s;
    const ty = py / s;
    for (const b of world.buildings ?? []) {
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

  const eventToWorld = (e) => {
    const rect = canvas.getBoundingClientRect();
    const cx = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const cy = ((e.clientY - rect.top) / rect.height) * canvas.height;
    return {
      px: (cx / scale) * world.tile_size,
      py: (cy / scale) * world.tile_size,
      localX: e.clientX - rect.left,
      localY: e.clientY - rect.top,
    };
  };

  canvas.addEventListener('mousemove', (e) => {
    const { px, py, localX, localY } = eventToWorld(e);
    const label = findHoverLabel(px, py);
    if (label) {
      hoverTip.hidden = false;
      hoverTip.textContent = `📍 ${label} · Bấm để chỉ đường`;
      hoverTip.style.left = `${Math.min(canvas.clientWidth - 160, Math.max(8, localX + 10))}px`;
      hoverTip.style.top = `${Math.max(8, localY - 28)}px`;
    } else {
      hoverTip.hidden = true;
    }
  });
  canvas.addEventListener('mouseleave', () => {
    hoverTip.hidden = true;
  });
  canvas.addEventListener('click', (e) => {
    const { px, py } = eventToWorld(e);
    const name = findHoverLabel(px, py) || 'Điểm đã chọn';
    audio.click();
    onNavigate({ x: px, y: py, name });
    closeFullMap();
  });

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
          h('div', { class: 'fullmap-wrap' }, canvas, hoverTip),
          h('p', { class: 'fullmap-hint' }, '💡 Bấm vào bất kỳ điểm nào trên bản đồ hoặc chọn địa điểm bên cạnh để bật chỉ đường. Nhấn M để đóng.'),
        ),
        h(
          'div',
          { class: 'fullmap-side' },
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

  let raf = 0;
  const tick = () => {
    if (!activeMapModal) return;
    redraw();
    raf = requestAnimationFrame(tick);
  };
  activeMapModal = modal;
  uiRoot().append(modal);
  raf = requestAnimationFrame(tick);
}
