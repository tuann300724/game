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

const plans = new WeakMap();

/** Mặt bằng một tầng: ô "x,y" → phòng (sàn, mặt tường, lối qua cửa), ô thiết bị, ô phải chừa lối đi. */
export function floorPlan(housing, template, floor) {
  if (!plans.has(template)) plans.set(template, []);
  const cache = plans.get(template);
  cache[floor] ??= buildPlan(housing, template, floor);
  return cache[floor];
}

function buildPlan(housing, template, index) {
  const spec = template.floors[index];
  const wallRows = housing.rules.wall_rows;
  const plan = {
    grid: spec.grid, rooms: spec.rooms, doors: spec.doors ?? [], fixtures: spec.fixtures ?? [], wallRows,
    floor: new Map(), wall: new Map(), passage: new Map(), fixed: new Map(), clear: new Set(),
  };
  const open = new Set((spec.open ?? []).flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]));
  plan.joined = (a, b) => open.has(`${a.id}|${b.id}`);
  plan.ownerAt = (x, y) => plan.floor.get(`${x},${y}`) ?? plan.wall.get(`${x},${y}`) ?? plan.passage.get(`${x},${y}`) ?? null;
  for (const r of spec.rooms) {
    const [x, y, w, h] = r.rect;
    for (let cy = y; cy < y + h; cy++) for (let cx = x; cx < x + w; cx++) plan.floor.set(`${cx},${cy}`, r);
  }
  for (const r of spec.rooms) {
    const [x, y, w] = r.rect;
    for (let cx = x; cx < x + w; cx++) {
      const above = plan.floor.get(`${cx},${y - 1}`);
      if (above && plan.joined(above, r)) continue;
      for (let cy = y - wallRows; cy < y; cy++) plan.wall.set(`${cx},${cy}`, r);
    }
  }
  for (const f of plan.fixtures) {
    const [w, h] = housing.fixture_types[f.type].size;
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) plan.fixed.set(`${f.x + dx},${f.y + dy}`, f);
    if (f.type === 'stairs') plan.clear.add(`${f.x},${f.y + h}`);
  }
  for (const d of plan.doors) {
    plan.clear.add(`${d.x},${d.y}`).add(d.dir === 'v' ? `${d.x - 1},${d.y}` : `${d.x},${d.y - wallRows - 1}`);
    if (d.dir === 'v') continue;
    for (let cy = d.y - wallRows; cy < d.y; cy++) {
      plan.passage.set(`${d.x},${cy}`, plan.wall.get(`${d.x},${cy}`));
      plan.wall.delete(`${d.x},${cy}`);
    }
  }
  if (index === 0) plan.clear.add(template.exit.join(','));
  return plan;
}

export const roomName = (housing, room) => room.name || housing.room_types[room.type].name;

/** Món này có được để ở loại phòng này không (đồ chuyên dụng, đồ ngoài trời). */
export const roomAllows = (def, room) => (!def.rooms || def.rooms.includes(room.type)) && (room.type !== 'balcony' || Boolean(def.outdoor));

/**
 * @returns {{ok: true} | {ok: false, code: string, message: string, key: any}}
 */
export function validateLayout(specs, template, catalog, housing) {
  const fail = (code, message, key) => ({ ok: false, code, message, key });
  const interior = specs.filter((s) => s.layer !== 'garden');
  if (interior.length > template.furniture_limit) {
    return fail('FURNITURE_LIMIT', `${template.name} chỉ chứa tối đa ${template.furniture_limit} món.`, null);
  }
  const occupied = new Set();
  const surfaces = new Set();
  for (const s of interior) {
    const def = catalog[s.furniture_id];
    if (!def) return fail('UNKNOWN_FURNITURE', 'Món đồ không tồn tại.', s.key);
    if (!ALLOWED[def.placement].includes(s.layer)) return fail('WRONG_LAYER', `${def.name} không đặt ở đây được.`, s.key);
    if (s.rotation !== 0 && !def.rotatable) return fail('BAD_ROTATION', `${def.name} không xoay được.`, s.key);
    if (!template.floors[s.floor]) return fail('BAD_FLOOR', 'Nhà không có tầng này.', s.key);
    const plan = floorPlan(housing, template, s.floor);
    const area = s.layer === 'wall' ? plan.wall : plan.floor;
    const cells = cellsOf(s, def).map((c) => c.join(','));
    const room = area.get(cells[0]);
    if (!cells.every((k) => area.has(k))) return fail('OUT_OF_ROOM', `${def.name} ra ngoài phòng.`, s.key);
    if (!cells.every((k) => area.get(k) === room)) return fail('CROSSES_WALL', `${def.name} phải nằm gọn trong một phòng.`, s.key);
    if (def.rooms && !def.rooms.includes(room.type)) {
      const names = def.rooms.map((r) => housing.room_types[r].name.toLowerCase()).join(' hoặc ');
      return fail('WRONG_ROOM', `${def.name} chỉ đặt được trong ${names}.`, s.key);
    }
    if (!roomAllows(def, room)) return fail('INDOOR_ONLY', `Ban công chỉ đặt cây và đồ ngoài trời, không để ${def.name} được.`, s.key);
    for (const k of cells) {
      if (s.layer === 'floor' && plan.fixed.has(k)) return fail('FIXTURE_HERE', `${def.name} vướng thiết bị cố định.`, s.key);
      if (s.layer === 'floor' && plan.clear.has(k)) return fail('BLOCKS_DOOR', `${def.name} chắn mất cửa hoặc cầu thang.`, s.key);
      const slot = `${s.floor}|${s.layer}|${k}`;
      if (occupied.has(slot)) return fail('OVERLAP', `${def.name} bị chồng lên món khác.`, s.key);
      occupied.add(slot);
      if (s.layer === 'floor' && def.surface) surfaces.add(`${s.floor}|${k}`);
    }
  }
  for (const s of interior) {
    if (s.layer !== 'top') continue;
    const def = catalog[s.furniture_id];
    if (!cellsOf(s, def).every(([cx, cy]) => surfaces.has(`${s.floor}|${cx},${cy}`))) {
      return fail('NO_SURFACE', `${def.name} phải đặt lên bàn hoặc kệ.`, s.key);
    }
  }
  return { ok: true };
}
