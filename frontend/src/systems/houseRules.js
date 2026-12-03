// Bản sao phía client của luật đặt nội thất (backend/app/services/house_rules.py).
// Chỉ để xem trước xanh/đỏ — server luôn kiểm tra lại khi Lưu.

const ALLOWED = {
  floor: ['floor'],
  rug: ['rug'],
  wall: ['wall'],
  tabletop: ['top', 'floor'],
  garden: ['garden'],
};

export function footprint(def, rotation) {
  const [w, h] = def.size;
  return rotation % 2 === 1 ? [h, w] : [w, h];
}

export function cellsOf(spec, def) {
  const [w, h] = footprint(def, spec.rotation);
  const out = [];
  for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) out.push([spec.x + dx, spec.y + dy]);
  return out;
}

export function doorCell(template) {
  return [Math.floor(template.room[0] / 2), template.room[1] - 1];
}

/**
 * @returns {{ok: true} | {ok: false, code: string, message: string, key: any}}
 */
export function validateLayout(specs, template, catalog, wallRows) {
  const fail = (code, message, key) => ({ ok: false, code, message, key });
  const interior = specs.filter((s) => s.layer !== 'garden');
  if (interior.length > template.furniture_limit) {
    return fail('FURNITURE_LIMIT', `${template.name} chỉ chứa tối đa ${template.furniture_limit} món.`, null);
  }
  const [roomW, roomH] = template.room;
  const [doorX, doorY] = doorCell(template);
  const occupied = new Map();
  const surfaces = new Map();
  for (const s of specs) {
    const def = catalog[s.furniture_id];
    if (!def) return fail('UNKNOWN_FURNITURE', 'Món đồ không tồn tại.', s.key);
    if (!ALLOWED[def.placement].includes(s.layer)) return fail('WRONG_LAYER', `${def.name} không đặt ở đây được.`, s.key);
    if (s.rotation !== 0 && !def.rotatable) return fail('BAD_ROTATION', `${def.name} không xoay được.`, s.key);
    if (s.layer === 'garden') continue;
    if (s.floor < 0 || s.floor >= template.floors) return fail('BAD_FLOOR', 'Nhà không có tầng này.', s.key);
    const [w, h] = footprint(def, s.rotation);
    const limitH = s.layer === 'wall' ? wallRows : roomH;
    if (s.x < 0 || s.y < 0 || s.x + w > roomW || s.y + h > limitH) return fail('OUT_OF_ROOM', `${def.name} ra ngoài phòng.`, s.key);
    const gridKey = `${s.floor}|${s.layer}`;
    if (!occupied.has(gridKey)) occupied.set(gridKey, new Map());
    const grid = occupied.get(gridKey);
    for (const [cx, cy] of cellsOf(s, def)) {
      const k = `${cx},${cy}`;
      if (grid.has(k)) return fail('OVERLAP', `${def.name} bị chồng lên món khác.`, s.key);
      grid.set(k, s.key);
      if (s.layer === 'floor' && s.floor === 0 && cx === doorX && cy === doorY) {
        return fail('BLOCKS_DOOR', `${def.name} chắn mất cửa.`, s.key);
      }
    }
    if (s.layer === 'floor' && def.surface) {
      if (!surfaces.has(s.floor)) surfaces.set(s.floor, new Set());
      for (const [cx, cy] of cellsOf(s, def)) surfaces.get(s.floor).add(`${cx},${cy}`);
    }
  }
  for (const s of specs) {
    if (s.layer !== 'top') continue;
    const def = catalog[s.furniture_id];
    const surf = surfaces.get(s.floor) ?? new Set();
    if (!cellsOf(s, def).every(([cx, cy]) => surf.has(`${cx},${cy}`))) {
      return fail('NO_SURFACE', `${def.name} phải đặt lên bàn hoặc kệ.`, s.key);
    }
  }
  return { ok: true };
}
