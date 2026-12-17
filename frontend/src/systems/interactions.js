// Xác định hành động phù hợp với chỗ nhân vật đang đứng/nhìn: ruộng, cửa tiệm, mép nước.
// Đây chỉ là gợi ý giao diện — server luôn kiểm tra lại khoảng cách và điều kiện.

const FACING_VEC = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const MARGIN = 6; // client chặt hơn server một chút để tránh bị từ chối do lệch số

function distToRect(px, py, x, y, w, h) {
  const dx = Math.max(x - px, 0, px - (x + w));
  const dy = Math.max(y - py, 0, py - (y + h));
  return Math.hypot(dx, dy);
}

export class InteractionFinder {
  constructor(gameData, farmView, world) {
    this.data = gameData;
    this.world = world;
    this.farm = farmView;
    this.s = this.world.tile_size;
    // Khu mới tự khai báo ô nào câu được; các bản đồ cũ dùng chung tiles trong fish.json
    this.waterTiles = new Set(world.fish_locations ? Object.keys(world.fish_locations) : Object.values(gameData.fish.locations).flatMap((l) => l.tiles));
    // Tiệm chỉ có ở Sảnh chính và thành phố (đảo riêng không có tòa nhà nào)
    this.stations = new Set(gameData.travel.stations.map((s) => s.building));
    const shops = new Map(gameData.shops.shops.map((s) => [s.building, s]));
    // Trong các nhà cao tầng chỉ Tháp Mây vào được
    this.tower = (this.world.towers ?? []).find((t) => t.name === gameData.city_life.tower.building);
    this.doors = [...(this.world.buildings ?? []), ...(this.tower ? [this.tower] : [])].map((b) => ({
      building: b,
      shop: shops.get(b.name) ?? null,
      door: { x: (b.x + b.w / 2) * this.s, y: (b.y + b.h) * this.s },
    }));
    this.dockReach = (gameData.home.rules?.dock_reach_px ?? 56) - MARGIN;
  }

  /** Bảng thông báo ở Sảnh. */
  get board() {
    const p = (this.world.props ?? []).find((b) => b.type === 'notice_board');
    return p ? { x: (p.x + 0.5) * this.s, y: (p.y + 1) * this.s } : null;
  }

  /** Cảng: bảng dự báo thời tiết biển, hoặc đầu cầu tàu chỗ thuyền cập bến. */
  seaTarget(pos) {
    if (this.world.map_id !== this.data.sea.harbor_map) return null;
    const board = (this.world.props ?? []).find((p) => p.type === 'sea_board');
    if (board && Math.hypot(pos.x - (board.x + 0.5) * this.s, pos.y - (board.y + 1) * this.s) <= 46) return { kind: 'sea_board', icon: '🌦️', label: 'Xem dự báo biển' };
    const pier = this.data.sea.return_point;
    return Math.hypot(pos.x - pier.x, pos.y - pier.y) <= 56 ? { kind: 'sea_office', icon: '⛵', label: 'Ra khơi' } : null;
  }

  boardTarget(pos, reach = 52) {
    const b = this.board;
    return b && Math.hypot(pos.x - b.x, pos.y - b.y) <= reach ? { kind: 'news', icon: '📢', label: 'Xem thông báo' } : null;
  }

  /** Đứng ở bến thuyền → hành động đi thuyền sang bản đồ khác. */
  dockTarget(pos) {
    for (const d of this.world.docks ?? []) {
      if (distToRect(pos.x, pos.y, d.x * this.s, d.y * this.s, d.w * this.s, d.h * this.s) <= this.dockReach) {
        return { kind: 'travel', icon: '⛵', label: d.label, to: d.to };
      }
    }
    return null;
  }

  /** Ô ruộng phù hợp nhất: gần điểm phía trước mặt nhân vật, trong tầm với. */
  farmTarget(pos, facing) {
    const [fx, fy] = FACING_VEC[facing];
    const front = { x: pos.x + fx * 20, y: pos.y + fy * 20 };
    const reach = this.data.crops.config.reach_px - MARGIN;
    const ptx = Math.floor(pos.x / this.s);
    const pty = Math.floor(pos.y / this.s);
    let best = null;
    for (let ty = pty - 2; ty <= pty + 2; ty++) {
      for (let tx = ptx - 2; tx <= ptx + 2; tx++) {
        if (!this.farm.isFarmTile(tx, ty)) continue;
        if (distToRect(pos.x, pos.y, tx * this.s, ty * this.s, this.s, this.s) > reach) continue;
        const d = Math.hypot(tx * this.s + this.s / 2 - front.x, ty * this.s + this.s / 2 - front.y);
        if (!best || d < best.d) best = { x: tx, y: ty, d };
      }
    }
    return best;
  }

  /** Tâm ô nước gần nhất trong tầm câu (để thả phao), hoặc null. */
  waterPoint(pos) {
    const reach = this.data.fish.reach_px - MARGIN;
    const ptx = Math.floor(pos.x / this.s);
    const pty = Math.floor(pos.y / this.s);
    let best = null;
    for (let ty = pty - 2; ty <= pty + 2; ty++) {
      const row = this.world.rows[ty];
      if (!row) continue;
      for (let tx = ptx - 2; tx <= ptx + 2; tx++) {
        if (!this.waterTiles.has(row[tx])) continue;
        const d = distToRect(pos.x, pos.y, tx * this.s, ty * this.s, this.s, this.s);
        if (d > reach) continue;
        if (!best || d < best.d) best = { x: tx * this.s + this.s / 2, y: ty * this.s + this.s / 2, d, tile: row[tx] };
      }
    }
    return best;
  }

  /** Phao rơi ở (x, y) có câu được không. Ao nhà là bể nuôi cá nên không. */
  canFishAt(x, y) {
    const tile = this.world.rows[Math.floor(y / this.s)]?.[Math.floor(x / this.s)];
    return this.waterTiles.has(tile) && !this.isHomePond(tile);
  }

  isHomePond(tile) {
    return this.world.map_id === 'home' && this.data.fish.locations.lake.tiles.includes(tile);
  }

  /** Hướng nên quăng: hướng đang nhìn nếu có nước trong tầm cần (px), không thì hướng có nước gần nhất, hoặc null. */
  castFacing(pos, facing, range) {
    const dist = (f) => {
      const [dx, dy] = FACING_VEC[f];
      for (let d = 8; d <= range; d += 8) if (this.canFishAt(pos.x + dx * d, pos.y + dy * d)) return d;
      return Infinity;
    };
    if (dist(facing) < Infinity) return facing;
    const best = Object.keys(FACING_VEC).reduce((a, b) => (dist(b) < dist(a) ? b : a));
    return dist(best) < Infinity ? best : null;
  }

  /** Cửa tiệm gần nhất trong tầm → hành động bước vào trong. */
  doorTarget(pos, reach = this.data.shops.interact_reach_px - MARGIN) {
    let best = null;
    for (const t of this.doors) {
      const d = Math.hypot(pos.x - t.door.x, pos.y - t.door.y);
      if (d <= reach && (!best || d < best.d)) best = { ...t, d };
    }
    if (best && this.stations.has(best.building.name)) return { kind: 'station', icon: '🚏', label: `Mua vé ở ${best.building.name}`, building: best.building };
    if (best && best.building.name === this.data.sea.boat_house) return { kind: 'sea_office', icon: '⛵', label: 'Ra khơi', building: best.building };
    if (best && best.building === this.tower) return { kind: 'tower', icon: '🗼', label: `Lên sân thượng ${best.building.name}`, building: best.building };
    return best && { kind: 'enter_shop', icon: '🚪', label: `Vào ${best.building.name}`, building: best.building, shop: best.shop };
  }

  /** Quầy hạt giống cạnh cổng vườn ở đảo nhà. */
  nearStall(pos) {
    if (this.world.map_id !== 'home') return false;
    const { x, y, reach_px: reach } = this.data.garden.stall;
    return Math.hypot(pos.x - (x + 0.5) * this.s, pos.y - (y + 1) * this.s) <= reach - MARGIN;
  }

  /** Gắn HousesView để nhận diện cửa nhà và lô đất. */
  setHouses(houses) {
    this.houses = houses;
  }

  houseTarget(pos) {
    if (!this.houses) return null;
    const doorReach = this.data.housing.rules.door_reach_px - MARGIN;
    const lotReach = this.data.housing.rules.lot_reach_px - MARGIN - 16;
    for (const lot of this.houses.lots) {
      if (lot.house) {
        const door = this.houses.doorOf(lot);
        if (Math.hypot(pos.x - door.x, pos.y - door.y) <= doorReach) {
          if (lot.house.is_mine) return { kind: 'house_menu', icon: '🏠', label: 'Nhà của bạn', lot };
          return lot.house.can_visit
            ? { kind: 'visit', icon: '🚪', label: `Thăm nhà ${lot.house.owner_name}`, lot }
            : { kind: 'visit', icon: '🔒', label: `Nhà ${lot.house.owner_name} đang đóng cửa`, lot, disabled: true };
        }
      } else {
        const r = this.houses.lotRect(lot);
        if (distToRect(pos.x, pos.y, r.x, r.y, r.w, r.h) <= lotReach) {
          return { kind: 'lot', icon: '🏡', label: 'Lô đất đang bán', lot };
        }
      }
    }
    return null;
  }

  /**
   * Hành động hiện có. Trả về {kind, icon, label, disabled?, tile?, shop?, water?} hoặc null.
   */
  find(pos, facing) {
    const tile = this.farmTarget(pos, facing);
    if (tile) {
      const bed = this.farm.lockedBed(tile.x, tile.y);
      if (bed) return { kind: 'expand', icon: '🔓', label: bed.next ? `Mở luống · ${bed.price.toLocaleString('vi-VN')} xu` : `${bed.name} chưa mở`, disabled: !bed.next, tile };
      const plot = this.farm.get(tile.x, tile.y);
      if (!plot) return { kind: 'till', icon: '⛏️', label: 'Cuốc đất', tile };
      if (plot.state === 'withered') return { kind: 'till', icon: '🍂', label: 'Dọn cây héo', tile };
      if (plot.state === 'tilled') return { kind: 'plant', icon: '🌱', label: 'Gieo hạt', tile };
      if (plot.ready) return { kind: 'harvest', icon: '🧺', label: `Thu hoạch ${plot.crop_name}${plot.size ? ` ${this.data.garden.size.tiers.find((t) => t.id === plot.size).name}` : ''}`, tile };
      if (!plot.wet) return { kind: 'water', icon: '💧', label: 'Tưới nước', tile };
      const mins = Math.ceil(plot.minutes_left ?? 0);
      return { kind: 'care', icon: '🌿', label: `${plot.crop_name}: còn ~${mins} phút`, tile };
    }
    if (this.nearStall(pos)) return { kind: 'garden', icon: '🌱', label: this.data.garden.stall.name };
    const sea = this.seaTarget(pos);
    if (sea) return sea;
    const house = this.houseTarget(pos);
    if (house) return house;
    const door = this.doorTarget(pos);
    if (door) return door;
    const water = this.waterPoint(pos);
    if (water && this.isHomePond(water.tile)) return { kind: 'pond', icon: '🐟', label: 'Ao cá' };
    if (water) return { kind: 'fish', icon: '🎣', label: 'Giữ để quăng cần' };
    return null;
  }
}
