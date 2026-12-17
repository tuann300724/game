// Va chạm theo lưới ô của data/world.json — cùng quy tắc "ô đi được" với server.

export class WalkGrid {
  /** @param {object} world dữ liệu world từ /game-data */
  constructor(world) {
    this.tile = world.tile_size;
    this.width = world.width;
    this.height = world.height;
    this.pixelWidth = this.width * this.tile;
    this.pixelHeight = this.height * this.tile;
    this.walk = new Uint8Array(this.width * this.height);
    this.rows = world.rows;
    this.tiles = world.tiles;
    // Ô bị chặn động (ví dụ thân nhà người chơi đã mua) — chỉ ảnh hưởng va chạm phía client
    this.blocked = new Set();
    world.rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        this.walk[y * this.width + x] = world.tiles[row[x]]?.walkable ? 1 : 0;
      }
    });
  }

  isWalkable(px, py) {
    if (px < 0 || py < 0) return false;
    const tx = Math.floor(px / this.tile);
    const ty = Math.floor(py / this.tile);
    if (tx >= this.width || ty >= this.height) return false;
    return this.walk[ty * this.width + tx] === 1 && !this.blocked.has(ty * this.width + tx);
  }

  /** Ô đang đứng (để biết lội nước đi chậm, bị ướt). */
  tileAt(px, py) {
    return this.tiles[this.rows[Math.floor(py / this.tile)]?.[Math.floor(px / this.tile)]];
  }

  setBlocked(tx, ty, on) {
    const k = ty * this.width + tx;
    if (on) this.blocked.add(k);
    else this.blocked.delete(k);
  }

  /** Hộp va chạm (tâm cx, cy; nửa rộng hw; nửa cao hh) có nằm trọn trên ô đi được không. */
  canOccupy(cx, cy, hw, hh) {
    return (
      this.isWalkable(cx - hw, cy - hh) &&
      this.isWalkable(cx + hw, cy - hh) &&
      this.isWalkable(cx - hw, cy + hh) &&
      this.isWalkable(cx + hw, cy + hh)
    );
  }

  /**
   * Di chuyển có trượt theo tường: thử trục X rồi trục Y riêng biệt.
   * @returns {{x: number, y: number}}
   */
  move(x, y, dx, dy, hw, hh) {
    let nx = x;
    let ny = y;
    if (dx !== 0 && this.canOccupy(x + dx, y, hw, hh)) nx = x + dx;
    if (dy !== 0 && this.canOccupy(nx, y + dy, hw, hh)) ny = y + dy;
    return { x: nx, y: ny };
  }
}
