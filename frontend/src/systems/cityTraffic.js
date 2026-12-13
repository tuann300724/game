// Giao thông Thành phố Mây Xanh: tính thuần (không Phaser) để thử được bằng node --test.
// Vị trí mong muốn của mỗi xe là hàm của giờ server và hạt giống nên máy nào cũng thấy gần như nhau;
// đèn đỏ, xe trước và người đi bộ chỉ làm xe trễ lại một lúc rồi đuổi kịp. Xe không bao giờ đẩy người chơi.

const GAP = 10; // px chừa trước mũi xe
const LANE_HALF = 15;
const SEE_AHEAD = 170;
const SNAP_LAG = 900; // trễ quá xa (tab vừa ngủ dậy) thì nhảy về đúng chỗ
const ASPHALT = new Set(['a', 'z', 'Z']);
const ZEBRA = new Set(['z', 'Z']);

const mod = (a, n) => ((a % n) + n) % n;

/** Ngã tư = chỗ một đường ngang cắt một đường dọc. */
export function junctions(world) {
  const list = [];
  for (const h of world.roads.filter((r) => r.dir === 'h')) {
    for (const v of world.roads.filter((r) => r.dir === 'v')) {
      if (h.at + h.size > v.from && h.at < v.to) list.push({ x: v.at, w: v.size, y: h.at, h: h.size, offset: (v.at * 7 + h.at * 3) % 13 });
    }
  }
  return list;
}

/** Màu đèn ở một ngã tư theo giờ server (giây): {h, v} mỗi chiều 'green' | 'amber' | 'red'. */
export function signalAt(sig, j, t) {
  const half = [sig.green_h, sig.amber, sig.all_red];
  const cycle = sig.green_h + sig.green_v + 2 * (sig.amber + sig.all_red);
  let p = mod(t + j.offset, cycle);
  for (const [axis, green] of [['h', sig.green_h], ['v', sig.green_v]]) {
    half[0] = green;
    for (const [i, color] of ['green', 'amber', 'red'].entries()) {
      if (p < half[i]) return { h: 'red', v: 'red', [axis]: color };
      p -= half[i];
    }
  }
  return { h: 'red', v: 'red' };
}

/** Tuyến xe thành các đoạn thẳng kèm vạch dừng và vạch qua đường gặp trên đoạn. */
export function buildRoute(route, world, js) {
  const s = world.tile_size;
  const pts = route.path.map(([x, y]) => [x * s, y * s]);
  if (route.loop) pts.push(pts[0]);
  const char = (x, y) => world.rows[Math.floor(y / s)]?.[Math.floor(x / s)];
  const segs = [];
  const stops = []; // {d, j, axis}: mũi xe không vượt quá d khi đèn đỏ
  const zebras = []; // {d0, d1, x, y, w, h}
  let length = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i], pts[i + 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const seg = { x: a[0], y: a[1], dx: Math.sign(b[0] - a[0]), dy: Math.sign(b[1] - a[1]), len, d: length };
    const axis = seg.dx ? 'h' : 'v';
    const at = (d) => [seg.x + seg.dx * d, seg.y + seg.dy * d];
    segs.push(seg);
    // Vạch qua đường: từng dải ô z/Z liền nhau dọc đoạn
    const bands = [];
    let open = null;
    for (let d = 0; d <= len; d += 4) {
      const on = ZEBRA.has(char(...at(d)));
      if (on && !open) open = { d0: d, d1: d };
      else if (on) open.d1 = d;
      if (open && (!on || d + 4 > len)) {
        bands.push(open);
        open = null;
      }
    }
    for (const z of bands) {
      const [x0, y0] = at(z.d0);
      const [x1, y1] = at(z.d1);
      const road = world.roads.find((r) => r.dir === axis && (axis === 'h' ? y0 >= r.at * s && y0 < (r.at + r.size) * s : x0 >= r.at * s && x0 < (r.at + r.size) * s));
      const rect = axis === 'h'
        ? { x: Math.min(x0, x1), w: Math.abs(x1 - x0), y: road.at * s, h: road.size * s }
        : { x: road.at * s, w: road.size * s, y: Math.min(y0, y1), h: Math.abs(y1 - y0) };
      zebras.push({ d0: length + z.d0, d1: length + z.d1, ...rect });
    }
    for (const j of js) {
      const inLane = axis === 'h' ? a[1] >= j.y * s && a[1] < (j.y + j.h) * s : a[0] >= j.x * s && a[0] < (j.x + j.w) * s;
      if (!inLane) continue;
      const enter = axis === 'h' ? (seg.dx > 0 ? j.x * s - a[0] : a[0] - (j.x + j.w) * s) : seg.dy > 0 ? j.y * s - a[1] : a[1] - (j.y + j.h) * s;
      if (enter <= 24 || enter >= len) continue;
      const band = bands.find((z) => Math.abs(z.d1 - enter) <= 8);
      stops.push({ d: length + (band ? band.d0 : enter) - 4, j, axis });
    }
    length += len;
  }
  return { id: route.id, loop: Boolean(route.loop), segs, stops, zebras, length };
}

export class Traffic {
  /** @param {object} cfg data/city_life.json  @param {object} world data/city.json */
  constructor(cfg, world) {
    this.cfg = cfg;
    this.world = world;
    this.junctions = junctions(world);
    this.cars = [];
    for (const def of cfg.routes) {
      const route = buildRoute(def, world, this.junctions);
      def.fleet.forEach((kind, i) => {
        const spec = cfg.vehicles[kind];
        const car = { kind, spec, route, i: this.cars.length, seed: this.cars.length * 17 + 5, v: 0, hold: 0, stopAt: -1 };
        car.phase = (route.length * (i + ((car.seed * 37) % 10) / 40)) / def.fleet.length;
        car.busStops = kind === 'bus' ? (def.bus_stops ?? []).map(([x]) => this.alongX(route, (x + 0.5) * world.tile_size)) : [];
        // Đi chậm hơn sức xe để còn bù được lúc dừng đèn
        car.lap = route.length / spec.cruise;
        this.cars.push(car);
      });
    }
    this.time = null;
  }

  alongX(route, x) {
    const g = route.segs[0];
    return (x - g.x) * g.dx;
  }

  /** Quãng đường "lẽ ra đã đi" của xe ở giờ t (giây). */
  ideal(car, t) {
    return mod(t, car.lap * 1e4) * car.spec.cruise + car.phase;
  }

  /** Đặt xe đúng chỗ theo giờ rồi chạy thử vài giây cho hàng xe tự giãn ra. */
  start(t) {
    const warm = 12;
    this.time = t - warm;
    for (const c of this.cars) {
      c.s = this.ideal(c, this.time);
      c.v = c.spec.cruise;
      this.locate(c);
    }
    while (this.time < t - 0.05) this.step(0.1, []);
    this.time = t;
  }

  locate(c) {
    c.d = mod(c.s, c.route.length);
    const seg = c.route.segs.find((g) => c.d < g.d + g.len) ?? c.route.segs[0];
    const along = c.d - seg.d;
    c.x = seg.x + seg.dx * along;
    c.y = seg.y + seg.dy * along;
    c.dx = seg.dx;
    c.dy = seg.dy;
    c.segEnd = seg.d + seg.len;
  }

  /** @param {{x: number, y: number}[]} people người chơi và người đi đường */
  update(t, people) {
    if (this.time === null || t < this.time - 1 || t - this.time > 5) this.start(t);
    for (let left = t - this.time; left > 0.001; left -= 0.05) this.step(Math.min(0.05, left), people);
  }

  step(dt, people) {
    this.time += dt;
    const onRoad = people.filter((p) => ASPHALT.has(this.world.rows[Math.floor(p.y / 32)]?.[Math.floor(p.x / 32)]));
    for (const c of this.cars) {
      const lag = this.ideal(c, this.time) - c.s;
      if (Math.abs(lag) > SNAP_LAG) {
        // Chỉ dời khi xe khuất mắt; đang trong khung hình thì cứ chạy tiếp
        if (!c.visible || Math.abs(lag) > c.route.length) {
          c.s += lag;
          this.locate(c);
        }
      }
      const { spec } = c;
      const want = Math.max(spec.cruise * 0.45, Math.min(spec.max_speed, spec.cruise + lag * 0.4));
      const gap = this.freeAhead(c, onRoad, dt);
      const allowed = gap <= 0 ? 0 : Math.sqrt(2 * this.cfg.brake * 0.5 * gap);
      c.v = Math.min(want, allowed, c.v + this.cfg.accel * dt);
      c.braking = gap < 60;
      c.s += Math.min(c.v * dt, Math.max(0, gap));
      this.locate(c);
    }
  }

  /** Khoảng trống (px) trước mũi xe tới thứ gần nhất phải dừng: đèn đỏ, người, xe trước, trạm buýt. */
  freeAhead(c, people, dt) {
    const { route, spec } = c;
    const half = spec.length / 2;
    const nose = c.d + half;
    let gap = Infinity;
    const ahead = (d) => mod(d - nose + 60, route.length) - 60; // hơi quá vạch vẫn tính là đang ở vạch
    for (const st of route.stops) {
      const g = ahead(st.d);
      if (g < -6 || g > SEE_AHEAD || g >= gap) continue;
      const light = signalAt(this.cfg.signal, st.j, this.time)[st.axis];
      if (light === 'red' || (light === 'amber' && g > (c.v * c.v) / this.cfg.brake)) gap = Math.max(0, g);
    }
    // Có người trên vạch qua đường thì dừng trước vạch
    for (const z of route.zebras) {
      const g = ahead(z.d0 - GAP);
      if (g < -4 || g > SEE_AHEAD || g >= gap) continue;
      if (people.some((p) => p.x >= z.x - 4 && p.x <= z.x + z.w + 4 && p.y >= z.y && p.y <= z.y + z.h)) gap = Math.max(0, g);
    }
    for (const p of people) {
      const rx = p.x - c.x;
      const ry = p.y - c.y;
      const along = rx * c.dx + ry * c.dy;
      const side = Math.abs(rx * c.dy) + Math.abs(ry * c.dx);
      if (side > LANE_HALF + 4 || along < -half || along > half + SEE_AHEAD) continue;
      gap = Math.min(gap, Math.max(0, along - half - GAP * 1.6));
    }
    for (const o of this.cars) {
      if (o === c || o.dx !== c.dx || o.dy !== c.dy) continue;
      const rx = o.x - c.x;
      const ry = o.y - c.y;
      const along = rx * c.dx + ry * c.dy;
      if (Math.abs(rx * c.dy) + Math.abs(ry * c.dx) > LANE_HALF || along < 0 || along > half + o.spec.length / 2 + SEE_AHEAD) continue;
      if (along === 0 && o.i > c.i) continue;
      gap = Math.min(gap, Math.max(0, along - half - o.spec.length / 2 - GAP));
    }
    for (const d of c.busStops) {
      const g = ahead(d + half);
      if (c.stopAt === d) {
        if (g < -30 || g > SEE_AHEAD) c.stopAt = -1;
        continue;
      }
      if (g < -4 || g > SEE_AHEAD) continue;
      if (g < 2) {
        c.hold += dt;
        if (c.hold >= spec.stop_seconds) {
          c.hold = 0;
          c.stopAt = d;
          continue;
        }
      }
      gap = Math.min(gap, Math.max(0, g));
    }
    return gap;
  }
}

/* ---------------- Người đi đường ---------------- */
/** Vị trí người đi dạo theo giờ server: đi qua từng điểm, đứng ngắm hoặc ngồi nghỉ ở điểm có thời gian chờ. */
export function walkerAt(w, t, tile) {
  if (!w.legs) {
    const px = ([x, y]) => [x * tile + tile / 2, y * tile + tile / 2];
    w.legs = [];
    w.total = 0;
    w.path.forEach((p, i) => {
      const [x0, y0] = px(p);
      const [x1, y1] = px(w.path[(i + 1) % w.path.length]);
      if (p[2]) w.legs.push({ x0, y0, x1: x0, y1: y0, time: p[2], act: p[3] });
      w.legs.push({ x0, y0, x1, y1, time: Math.hypot(x1 - x0, y1 - y0) / w.speed, act: 'walk' });
    });
    w.total = w.legs.reduce((n, l) => n + l.time, 0);
    w.start = w.path.reduce((n, [x, y]) => n + x * 31 + y * 17, 0) % w.total;
  }
  let p = mod(t + w.start, w.total);
  for (const l of w.legs) {
    if (p <= l.time) {
      const k = l.time ? p / l.time : 0;
      const dx = l.x1 - l.x0;
      const dy = l.y1 - l.y0;
      const facing = l.act === 'look' ? 'up' : l.act === 'sit' ? 'down' : Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
      return { x: l.x0 + dx * k, y: l.y0 + dy * k, facing, act: l.act };
    }
    p -= l.time;
  }
  return { x: w.legs[0].x0, y: w.legs[0].y0, facing: 'down', act: 'walk' };
}
