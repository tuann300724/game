// Tìm đường đi ngắn nhất trên lưới ô WalkGrid (BFS) để chỉ đường tới địa điểm trên bản đồ.

/**
 * Tìm ô đi được gần nhất với (tx, ty) nếu ô đích bị chặn (nhà, hồ, bến thuyền...).
 * @param {import('./collision.js').WalkGrid} grid
 * @param {number} tx
 * @param {number} ty
 * @returns {{tx: number, ty: number} | null}
 */
function nearestWalkableTile(grid, tx, ty) {
  const cx = Math.max(0, Math.min(grid.width - 1, tx));
  const cy = Math.max(0, Math.min(grid.height - 1, ty));
  const isOk = (x, y) => grid.walk[y * grid.width + x] === 1 && !grid.blocked.has(y * grid.width + x);
  if (isOk(cx, cy)) return { tx: cx, ty: cy };

  for (let r = 1; r <= 8; r++) {
    let best = null;
    let bestD2 = Infinity;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= grid.width || ny >= grid.height) continue;
        if (!isOk(nx, ny)) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = { tx: nx, ty: ny };
        }
      }
    }
    if (best) return best;
  }
  return null;
}

/**
 * Tìm đường đi từ vị trí pixel (startX, startY) tới vị trí pixel (goalX, goalY).
 * @param {import('./collision.js').WalkGrid} grid
 * @param {number} startX
 * @param {number} startY
 * @param {number} goalX
 * @param {number} goalY
 * @returns {{x: number, y: number}[] | null} Danh sách điểm pixel từ vị trí hiện tại tới đích.
 */
export function findPath(grid, startX, startY, goalX, goalY) {
  const s = grid.tile;
  const sx = Math.max(0, Math.min(grid.width - 1, Math.floor(startX / s)));
  const sy = Math.max(0, Math.min(grid.height - 1, Math.floor(startY / s)));
  const rawGx = Math.max(0, Math.min(grid.width - 1, Math.floor(goalX / s)));
  const rawGy = Math.max(0, Math.min(grid.height - 1, Math.floor(goalY / s)));

  const startTile = nearestWalkableTile(grid, sx, sy);
  const goalTile = nearestWalkableTile(grid, rawGx, rawGy);
  if (!startTile || !goalTile) return null;

  const w = grid.width;
  const h = grid.height;
  const total = w * h;
  const startIdx = startTile.ty * w + startTile.tx;
  const goalIdx = goalTile.ty * w + goalTile.tx;
  if (startIdx === goalIdx) {
    return [{ x: goalTile.tx * s + s / 2, y: goalTile.ty * s + s / 2 }];
  }

  const parent = new Int32Array(total).fill(-1);
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  visited[startIdx] = 1;
  queue[tail++] = startIdx;

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  let found = false;
  while (head < tail) {
    const cur = queue[head++];
    if (cur === goalIdx) {
      found = true;
      break;
    }
    const cx = cur % w;
    const cy = (cur - cx) / w;
    for (let i = 0; i < 4; i++) {
      const nx = cx + dirs[i][0];
      const ny = cy + dirs[i][1];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const ni = ny * w + nx;
      if (visited[ni]) continue;
      if (grid.walk[ni] !== 1 || grid.blocked.has(ni)) continue;
      visited[ni] = 1;
      parent[ni] = cur;
      queue[tail++] = ni;
    }
  }

  if (!found) return null;

  const points = [];
  let cur = goalIdx;
  while (cur !== -1 && cur !== startIdx) {
    const cx = cur % w;
    const cy = (cur - cx) / w;
    points.push({ x: cx * s + s / 2, y: cy * s + s / 2 });
    cur = parent[cur];
  }
  points.reverse();
  return points;
}
