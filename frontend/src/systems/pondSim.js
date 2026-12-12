// Mô phỏng cá bơi trong ao (toán thuần, không dùng Phaser nên chạy thử được bằng Node: frontend/tests/).
// Chỉ chạy trên máy người chơi: server không biết cá đang ở đâu. Số liệu từng kiểu bơi nằm ở data/pond.json.

const CELL = 4; // độ mịn của bản đồ khoảng cách tới bờ (px)
const WET = 0.6; // ngưỡng "là nước", khớp với mép nước vẽ trong terrain.js
export const JOINTS = 7; // 7 khớp = thân chia 6 đốt
const SHORE = 13; // đầu cá luôn cách bờ ít nhất chừng này px
const TAIL_SHORE = 9; // thân và đuôi cách bờ ít nhất chừng này (chừa chỗ cho đuôi vẫy)
const MAX_BEND = 0.55; // góc gập lớn nhất giữa hai đốt liền nhau (rad)
const TAU = Math.PI * 2;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Vùng nước hồ của một bản đồ: hỏi khoảng cách tới bờ và hướng ra giữa ao. */
export class WaterMap {
  /** @param {{rows: string[], tile_size: number}} world @param {string} tile ký hiệu ô nước */
  constructor(world, tile = 'w') {
    const s = world.tile_size;
    const tiles = [];
    world.rows.forEach((row, y) => [...row].forEach((ch, x) => ch === tile && tiles.push([x, y])));
    this.empty = !tiles.length;
    if (this.empty) return;
    const xs = tiles.map((t) => t[0]);
    const ys = tiles.map((t) => t[1]);
    const x0 = (Math.min(...xs) - 1) * s;
    const y0 = (Math.min(...ys) - 1) * s;
    const x1 = (Math.max(...xs) + 2) * s;
    const y1 = (Math.max(...ys) + 2) * s;
    this.bounds = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    this.w = Math.round((x1 - x0) / CELL);
    this.h = Math.round((y1 - y0) / CELL);
    const mask = (tx, ty) => (world.rows[ty]?.[tx] === tile ? 1 : 0);
    // Độ "nước" nội suy giữa tâm các ô, giống cách terrain.js vẽ bờ cong
    const wet = (px, py) => {
      const gx = px / s - 0.5;
      const gy = py / s - 0.5;
      const ix = Math.floor(gx);
      const iy = Math.floor(gy);
      const u = gx - ix;
      const v = gy - iy;
      return (mask(ix, iy) * (1 - u) + mask(ix + 1, iy) * u) * (1 - v) + (mask(ix, iy + 1) * (1 - u) + mask(ix + 1, iy + 1) * u) * v;
    };
    const dry = [];
    const water = [];
    const isWet = (i, j) => wet(x0 + (i + 0.5) * CELL, y0 + (j + 0.5) * CELL) > WET;
    for (let j = 0; j < this.h; j++) {
      for (let i = 0; i < this.w; i++) {
        if (isWet(i, j)) water.push([i, j]);
        else if (isWet(i + 1, j) || isWet(i - 1, j) || isWet(i, j + 1) || isWet(i, j - 1)) dry.push([i, j]);
      }
    }
    this.field = new Float32Array(this.w * this.h);
    this.points = []; // các điểm nước cách bờ đủ xa, để chọn chỗ thả cá
    for (const [i, j] of water) {
      let best = Infinity;
      for (const [a, b] of dry) best = Math.min(best, (a - i) ** 2 + (b - j) ** 2);
      const d = Math.sqrt(best) * CELL;
      this.field[j * this.w + i] = d;
      if (d > SHORE + 6) this.points.push({ x: x0 + (i + 0.5) * CELL, y: y0 + (j + 0.5) * CELL, d });
    }
    this.center = this.points.reduce((a, b) => (b.d > a.d ? b : a), this.points[0]);
  }

  /** Khoảng cách (px) từ một điểm tới bờ; 0 nếu ở trên cạn. */
  dist(x, y) {
    const gx = clamp((x - this.bounds.x) / CELL - 0.5, 0, this.w - 1.001);
    const gy = clamp((y - this.bounds.y) / CELL - 0.5, 0, this.h - 1.001);
    const i = Math.floor(gx);
    const j = Math.floor(gy);
    const u = gx - i;
    const v = gy - j;
    const p = j * this.w + i;
    const f = this.field;
    return (f[p] * (1 - u) + f[p + 1] * u) * (1 - v) + (f[p + this.w] * (1 - u) + f[p + this.w + 1] * u) * v;
  }

  /** Hướng ra xa bờ (vector đơn vị). */
  grad(x, y) {
    const e = CELL * 1.5;
    let gx = this.dist(x + e, y) - this.dist(x - e, y);
    let gy = this.dist(x, y + e) - this.dist(x, y - e);
    if (Math.hypot(gx, gy) < 1e-3) {
      gx = this.center.x - x;
      gy = this.center.y - y;
    }
    const l = Math.hypot(gx, gy) || 1;
    return { x: gx / l, y: gy / l };
  }

  randomPoint(rng = Math.random) {
    return this.points[Math.floor(rng() * this.points.length)];
  }

  /** Điểm nước gần (x, y) nhất. */
  nearest(x, y) {
    return this.points.reduce((a, b) => (Math.hypot(b.x - x, b.y - y) < Math.hypot(a.x - x, a.y - y) ? b : a));
  }

  contains(x, y) {
    return !this.empty && this.dist(x, y) > 3;
  }
}

const OPEN_WATER = { dist: () => Infinity };

/** Thân cá: chuỗi khớp, khớp sau kéo theo khớp trước; sóng hình sin chạy từ đầu xuống đuôi. */
export class SwimBody {
  constructor(x, y, heading, length, sway, water = OPEN_WATER) {
    this.water = water;
    this.length = length;
    this.sway = sway;
    this.phase = 0;
    this.amp = 1;
    const seg = length / (JOINTS - 1);
    this.joints = Array.from({ length: JOINTS }, (_, i) => ({ x: x - Math.cos(heading) * seg * i, y: y - Math.sin(heading) * seg * i }));
    /** Điểm vẽ (khớp + sóng), so với đầu cá. */
    this.points = Array.from({ length: JOINTS }, () => ({ x: 0, y: 0 }));
  }

  /** Dời đầu tới (x, y), nhìn về heading; thân trườn theo. */
  follow(x, y, heading) {
    const j = this.joints;
    const seg = this.length / (JOINTS - 1);
    j[0].x = x;
    j[0].y = y;
    let prev = heading + Math.PI; // hướng của đốt, tính từ đầu về đuôi
    for (let i = 1; i < JOINTS; i++) {
      const want = Math.atan2(j[i].y - j[i - 1].y, j[i].x - j[i - 1].x);
      const a = prev + clamp(wrap(want - prev), -MAX_BEND, MAX_BEND);
      j[i].x = j[i - 1].x + Math.cos(a) * seg;
      j[i].y = j[i - 1].y + Math.sin(a) * seg;
      const d = this.water.dist(j[i].x, j[i].y);
      if (d < TAIL_SHORE) {
        // Đuôi quét sát bờ thì trượt dọc theo bờ
        const g = this.water.grad(j[i].x, j[i].y);
        j[i].x += g.x * (TAIL_SHORE - d);
        j[i].y += g.y * (TAIL_SHORE - d);
      }
      prev = Math.atan2(j[i].y - j[i - 1].y, j[i].x - j[i - 1].x);
    }
    const k = this.length * this.sway * this.amp;
    for (let i = 0; i < JOINTS; i++) {
      const t = i / (JOINTS - 1);
      const a = j[Math.max(0, i - 1)];
      const b = j[Math.min(JOINTS - 1, i + 1)];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l = Math.hypot(dx, dy) || 1;
      const off = k * (0.08 + 0.92 * t ** 1.6) * Math.sin(this.phase - t * TAU * 0.85);
      this.points[i].x = j[i].x - (dy / l) * off - x;
      this.points[i].y = j[i].y + (dx / l) * off - y;
    }
  }
}

/** Một con cá. Sau mỗi update: x, y (đầu), heading, z (0 mặt nước .. 1 đáy), body.points để vẽ. */
export class Swimmer {
  /**
   * @param {{id: number, style: object, styleId: string, length: number, hungry?: boolean}} spec
   * @param {WaterMap} water
   */
  constructor(spec, water, { rng = Math.random, at = null } = {}) {
    this.id = spec.id;
    this.water = water;
    this.rng = rng;
    const p = at ?? water.randomPoint(rng);
    this.x = p.x;
    this.y = p.y;
    // Quay đầu dọc theo bờ để thân nằm trọn dưới nước
    const g = water.grad(p.x, p.y);
    this.heading = Math.atan2(g.x, -g.y) + (rng() < 0.5 ? Math.PI : 0);
    this.omega = 0;
    this.seed = rng() * 100;
    this.t = 0;
    this.side = rng() < 0.5 ? -1 : 1;
    this.scared = 0;
    this.calm = 0;
    this.glide = 0;
    this.moodT = 1 + rng() * 3;
    this.zT = 0;
    this.configure(spec);
    this.z = this.zGoal;
    this.speed = this.style.speed * 0.6;
  }

  /** Đặt lại loài/cỡ (cá lớn lên) mà vẫn giữ chỗ đang bơi. */
  configure({ style, styleId, length, hungry = false }) {
    this.style = style;
    this.styleId = styleId;
    this.length = length;
    this.hungry = hungry;
    const [z0, z1] = style.depth;
    this.zGoal ??= z0 + (z1 - z0) * this.rng();
    this.body = new SwimBody(this.x, this.y, this.heading, length, style.sway, this.water);
    this.body.phase = this.seed;
    this.body.follow(this.x, this.y, this.heading);
  }

  get still() {
    return this.styleId === 'bottom';
  }

  /** Đặt cá sang chỗ khác (vừa nhảy khỏi mặt nước rơi xuống). */
  moveTo(x, y) {
    for (const j of this.body.joints) {
      j.x += x - this.x;
      j.y += y - this.y;
    }
    this.x = x;
    this.y = y;
    this.z = 0.05;
    this.body.follow(x, y, this.heading);
  }

  /** Giật mình bơi vọt ra xa điểm (x, y). */
  startle(x, y) {
    if (this.still || this.calm > 0) return;
    this.scared = 0.7 + this.rng() * 0.4;
    this.calm = 2.5;
    this.fleeX = this.x - x;
    this.fleeY = this.y - y;
    const l = Math.hypot(this.fleeX, this.fleeY) || 1;
    this.fleeX /= l;
    this.fleeY /= l;
  }

  /**
   * @param {number} dt giây
   * @param {{fish: Swimmer[], foods: {x: number, y: number, eaten?: boolean}[], curious: {x: number, y: number}|null, night: boolean, rain: boolean, onEat?: Function}} ctx
   */
  update(dt, ctx) {
    const st = this.style;
    this.t += dt;
    this.scared = Math.max(0, this.scared - dt);
    this.calm = Math.max(0, this.calm - dt);
    if (this.still) return;

    const fx = Math.cos(this.heading);
    const fy = Math.sin(this.heading);
    // Lang thang: lệch hướng từ từ theo hai nhịp chậm khác nhau
    const w = 0.75 * Math.sin(this.t * 0.55 + this.seed) + 0.55 * Math.sin(this.t * 0.23 + this.seed * 2.7);
    let sx = Math.cos(this.heading + w);
    let sy = Math.sin(this.heading + w);

    // Nhìn trước: bờ càng gần càng bẻ hướng ra giữa ao
    const margin = SHORE + 10 + this.length * 0.25;
    for (const look of [0, 16, 34]) {
      const px = this.x + fx * look;
      const py = this.y + fy * look;
      const d = this.water.dist(px, py);
      if (d >= margin) continue;
      const g = this.water.grad(this.x + fx * look * 0.6, this.y + fy * look * 0.6);
      const k = ((margin - d) / margin) * 2.4;
      sx += g.x * k;
      sy += g.y * k;
      const facing = g.x * fx + g.y * fy;
      const cross = fx * g.y - fy * g.x;
      if (facing > -0.5) this.side = cross >= 0 ? 1 : -1;
      else {
        // Lao thẳng vào bờ: chọn hẳn một bên để rẽ, tránh lưỡng lự lắc đầu
        sx += -fy * this.side * k;
        sy += fx * this.side * k;
      }
    }

    // Tránh nhau, và bơi theo đàn với cá cùng kiểu
    let n = 0;
    let cx = 0;
    let cy = 0;
    let ax = 0;
    let ay = 0;
    for (const o of ctx.fish) {
      if (o === this) continue;
      const dx = this.x - o.x;
      const dy = this.y - o.y;
      const d = Math.hypot(dx, dy) || 0.01;
      const r = (this.length + o.length) * 0.5 + 8;
      if (d < r && !o.still) {
        const k = (1 - d / r) * 1.8;
        sx += (dx / d) * k;
        sy += (dy / d) * k;
      }
      if (this.styleId === 'school' && o.styleId === 'school' && d < 130) {
        n++;
        cx += o.x;
        cy += o.y;
        ax += Math.cos(o.heading);
        ay += Math.sin(o.heading);
      }
    }
    if (n) {
      const dx = cx / n - this.x;
      const dy = cy / n - this.y;
      const d = Math.hypot(dx, dy);
      if (d > 28) {
        sx += (dx / d) * 0.55;
        sy += (dy / d) * 0.55;
      }
      sx += (ax / n) * 0.7;
      sy += (ay / n) * 0.7;
    }

    // Thức ăn, chỗ nước động, hoảng sợ
    let food = null;
    for (const f of ctx.foods) {
      if (f.eaten) continue;
      const d = Math.hypot(f.x - this.x, f.y - this.y);
      if (!food || d < food.d) food = { f, d };
    }
    let pace = 1;
    if (this.scared > 0) {
      sx += this.fleeX * 2.6;
      sy += this.fleeY * 2.6;
      pace = 3.2;
    } else if (food) {
      const k = 3 / (food.d || 1);
      sx += (food.f.x - this.x) * k;
      sy += (food.f.y - this.y) * k;
      pace = food.d < 18 ? 1.3 : 2.4;
      if (food.d < 5 + this.length * 0.12) {
        food.f.eaten = true;
        ctx.onEat?.(this, food.f);
      }
    } else if (ctx.curious) {
      const dx = ctx.curious.x - this.x;
      const dy = ctx.curious.y - this.y;
      const d = Math.hypot(dx, dy);
      if (d > 22 && d < 220) {
        sx += (dx / d) * 1.3;
        sy += (dy / d) * 1.3;
        pace = 1.3;
      } else if (d <= 22) pace = 0.4;
    }

    // Xoay từ từ: có quán tính xoay nên không bao giờ giật cục
    const diff = wrap(Math.atan2(sy, sx) - this.heading);
    const turn = st.turn * (this.scared > 0 ? 2 : food ? 1.8 : 1);
    this.omega += (clamp(diff * 3, -turn, turn) - this.omega) * Math.min(1, dt * 5);
    this.heading = wrap(this.heading + this.omega * dt);

    // Xen kẽ vẫy đuôi và lướt
    this.moodT -= dt;
    if (this.moodT <= 0) {
      this.glide = this.glide ? 0 : this.rng() < st.glide ? 1 : 0;
      this.moodT = this.glide ? 0.7 + this.rng() * 1.1 : 1.6 + this.rng() * 3;
    }
    const gliding = this.glide && pace <= 1;
    const base = st.speed * (ctx.night ? 0.6 : 1) * (this.hungry ? 0.65 : 1);
    const target = base * pace * (gliding ? 0.5 : 1) * (1 - 0.35 * Math.min(1, Math.abs(diff) / 2));
    const accel = st.speed * (pace > 1 ? 5 : 1.6);
    this.speed += clamp(target - this.speed, -st.speed * 1.2 * dt, accel * dt);

    this.x += Math.cos(this.heading) * this.speed * dt;
    this.y += Math.sin(this.heading) * this.speed * dt;
    const d = this.water.dist(this.x, this.y);
    if (d < SHORE) {
      const g = this.water.grad(this.x, this.y);
      this.x += g.x * (SHORE - d);
      this.y += g.y * (SHORE - d);
    }

    // Vẫy đuôi theo tốc độ
    const ratio = this.speed / st.speed;
    this.body.phase += dt * TAU * st.beat * Math.min(2.3, 0.4 + 0.6 * ratio);
    const amp = gliding ? 0.22 : clamp(0.45 + 0.55 * ratio, 0.4, 1.35);
    this.body.amp += (amp - this.body.amp) * Math.min(1, dt * 3);

    // Nổi lên / lặn xuống
    this.zT -= dt;
    if (this.zT <= 0) {
      this.zT = 4 + this.rng() * 6;
      const [z0, z1] = st.depth;
      this.zGoal = (z0 + (z1 - z0) * this.rng()) * (ctx.rain ? 0.4 : 1);
    }
    const z = food || ctx.curious ? Math.min(this.zGoal, 0.08) : this.scared > 0 ? Math.max(this.zGoal, 0.7) : this.zGoal;
    this.z += (z - this.z) * Math.min(1, dt * (food ? 2.5 : 0.7));

    this.body.follow(this.x, this.y, this.heading);
  }
}
