// Hình học của cần, dây và phao (toán thuần, không đụng Phaser/DOM nên chạy test bằng node được).
// Góc cần tính từ phương thẳng đứng: dương = ngả về phía mặt nước, âm = ngả ra sau lưng.

export const ROD_LENGTH = 42;
const SEGMENTS = 10;
const BUTT = 5; // đoạn cán thò ra sau nắm tay
/** Một bước về phía trước trên mặt đất trông dài bao nhiêu trên màn hình (góc nhìn từ trên xuống, hơi nghiêng). */
const GROUND = { left: [-1, 0], right: [1, 0], up: [0.3, -0.75], down: [0.42, 0.75] };
/** Góc cần lúc chờ cá khi phao ở đủ xa. Nhìn xuống thì phải hạ thấp hơn, không cần sẽ ngắn cụt vì phối cảnh. */
const REST = { left: 1, right: 1, up: 0.95, down: 1.4 };

export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Góc cần lúc chờ: phao rơi gần thì dựng cần lên để ngọn cần không vượt quá phao. */
export function restAngle(facing, grip, spot) {
  const [gx, gy] = GROUND[facing];
  const ahead = gy ? Math.abs(spot.y - grip.y) / Math.abs(gy) : (spot.x - grip.x) * gx;
  return clamp(Math.asin(clamp((ahead - 5) / ROD_LENGTH, 0, 1)), 0.12, REST[facing]);
}

/** Các điểm dọc cần: từ đuôi cán, qua nắm tay (điểm thứ hai), tới ngọn. bend: ngọn cong thêm bao nhiêu so với gốc. */
export function rodPoints(grip, facing, angle, bend) {
  const [gx, gy] = GROUND[facing];
  const step = (a, len) => {
    const s = Math.sin(a);
    return [(gy ? Math.abs(s) : s) * gx * len, (s * gy - Math.cos(a)) * len];
  };
  const [bx, by] = step(angle, BUTT);
  const pts = [{ x: grip.x - bx, y: grip.y - by }, { x: grip.x, y: grip.y }];
  for (let i = 1; i <= SEGMENTS; i++) {
    const [dx, dy] = step(angle + bend * (i / SEGMENTS) ** 1.6, ROD_LENGTH / SEGMENTS);
    const p = pts.at(-1);
    pts.push({ x: p.x + dx, y: p.y + dy });
  }
  return pts;
}

/** Cần đang ở phía bên kia người (bị người che)? */
export const rodBehind = (facing, angle) => (facing === 'up' ? angle > 0 : angle < (facing === 'down' ? 0 : -0.15));

/**
 * Dây từ ngọn cần `a` tới phao `b`, võng qua điểm điều khiển `mid`.
 * floor: hàm t → y của mặt nước dưới dây; chỗ nào chạm nước thì dây nằm trên mặt nước chứ không chìm xuống.
 */
export function linePoints(a, mid, b, floor = null, n = 18) {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const u = 1 - t;
    const y = u * u * a.y + 2 * u * t * mid.y + t * t * b.y;
    return { x: u * u * a.x + 2 * u * t * mid.x + t * t * b.x, y: floor && i < n ? Math.min(y, floor(t)) : y };
  });
}

/** Đường gấp khúc → các ô điểm ảnh nối liền nhau, kèm k = vị trí dọc đường (0..1). */
export function cells(points) {
  const out = [];
  const last = points.length - 1;
  for (let i = 0; i < last; i++) {
    const [p, q] = [points[i], points[i + 1]];
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(q.x - p.x), Math.abs(q.y - p.y))));
    for (let j = 0; j <= n; j++) {
      const x = Math.round(lerp(p.x, q.x, j / n));
      const y = Math.round(lerp(p.y, q.y, j / n));
      const prev = out.at(-1);
      if (!prev || prev.x !== x || prev.y !== y) out.push({ x, y, k: (i + j / n) / last });
    }
  }
  return out;
}

/** Một bước lò xo có cản: trả về [vị trí, vận tốc]. */
export function spring(x, v, target, stiffness, damping, dt) {
  const nv = v + ((target - x) * stiffness - v * damping) * dt;
  return [x + nv * dt, nv];
}
