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
    this.waterTiles = new Set(Object.values(gameData.fish.locations).flatMap((l) => l.tiles));
    // Tiệm chỉ có ở Sảnh chính (đảo riêng không có tòa nhà nào)
    const shopNames = new Set(gameData.shops.shops.map((s) => s.building));
    this.shops = gameData.shops.shops
      .map((shop) => ({ shop, b: (this.world.buildings ?? []).find((x) => x.name === shop.building) }))
      .filter(({ b }) => b)
      .map(({ shop, b }) => ({ shop, door: { x: (b.x + b.w / 2) * this.s, y: (b.y + b.h) * this.s } }));
    this.buildings = (this.world.buildings ?? [])
      .filter((b) => !shopNames.has(b.name))
      .map((b) => ({ building: b, door: { x: (b.x + b.w / 2) * this.s, y: (b.y + b.h) * this.s } }));
    this.dockReach = (gameData.home.rules?.dock_reach_px ?? 56) - MARGIN;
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
        if (!best || d < best.d) best = { x: tx * this.s + this.s / 2, y: ty * this.s + this.s / 2, d };
      }
    }
    return best;
  }

  nearShop(pos) {
    const reach = this.data.shops.interact_reach_px - MARGIN;
    return this.shops.find(({ door }) => Math.hypot(pos.x - door.x, pos.y - door.y) <= reach)?.shop ?? null;
  }

  nearBuilding(pos) {
    const reach = this.data.shops.interact_reach_px - MARGIN;
    return this.buildings.find(({ door }) => Math.hypot(pos.x - door.x, pos.y - door.y) <= reach)?.building ?? null;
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
      const plot = this.farm.get(tile.x, tile.y);
      if (!plot) return { kind: 'till', icon: '⛏️', label: 'Cuốc đất', tile };
      if (plot.state === 'withered') return { kind: 'till', icon: '🍂', label: 'Dọn cây héo', tile };
      if (plot.state === 'tilled') return { kind: 'plant', icon: '🌱', label: 'Gieo hạt', tile };
      if (plot.ready) return { kind: 'harvest', icon: '🧺', label: `Thu hoạch ${plot.crop_name}`, tile };
      if (!plot.wet) return { kind: 'water', icon: '💧', label: 'Tưới nước', tile };
      const mins = Math.ceil(plot.minutes_left ?? 0);
      return { kind: 'water', icon: '💧', label: `${plot.crop_name}: còn ~${mins} phút`, tile };
    }
    const house = this.houseTarget(pos);
    if (house) return house;
    const shop = this.nearShop(pos);
    if (shop) return { kind: 'shop', icon: '🛍️', label: `Vào ${shop.name}`, shop };
    const bld = this.nearBuilding(pos);
    if (bld) return { kind: 'building', icon: '🏠', label: `Vào ${bld.name}`, building: bld };
    const water = this.waterPoint(pos);
    if (water) return { kind: 'fish', icon: '🎣', label: 'Câu cá', water };
    return null;
  }
}
