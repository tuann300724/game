// Mô phỏng minigame câu cá TẤT ĐỊNH — phải khớp từng phép tính với backend/app/services/fishing_sim.py.
// Server tự chạy lại mô phỏng từ seed + danh sách nhịp bấm/thả để quyết định thắng/thua.

export const TICK_HZ = 60;
const DT = 1 / TICK_HZ;

/** Bộ sinh số ngẫu nhiên mulberry32 (số nguyên 32-bit, giống hệt bản Python). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a) >>> 0;
    t = (((t + Math.imul(t ^ (t >>> 7), 61 | t)) >>> 0) ^ t) >>> 0;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Trạng thái mô phỏng; gọi step(holding) mỗi tick. */
export function createSim(seed, p) {
  const rng = mulberry32(seed);
  const s = { zonePos: 0.1, zoneVel: 0, fishPos: 0.5, fishTarget: 0.5, retarget: 0, progress: p.start_progress, tick: 0, inside: false, idleTicks: Math.floor(p.slack_seconds * TICK_HZ) + 1, slack: true, result: null };
  // Dây chùng ngay từ đầu: phải giật cần (bấm lần đầu) thì mới bắt đầu tính tiến độ
  s.step = (holding) => {
    if (s.result) return s.result;
    s.zoneVel += (holding ? p.rise_accel : -p.fall_accel) * DT;
    s.zoneVel = Math.max(-p.max_speed, Math.min(p.max_speed, s.zoneVel));
    s.zonePos += s.zoneVel * DT;
    const maxPos = 1 - p.zone_size;
    if (s.zonePos < 0) {
      s.zonePos = 0;
      s.zoneVel = 0;
    } else if (s.zonePos > maxPos) {
      s.zonePos = maxPos;
      s.zoneVel = 0;
    }
    s.retarget -= DT;
    if (s.retarget <= 0) {
      s.fishTarget = 0.05 + rng() * 0.9;
      s.retarget = (0.5 + rng() * 1.1) / p.fish_speed;
    }
    const step = p.fish_speed * 0.6 * DT;
    s.fishPos += Math.max(-step, Math.min(step, s.fishTarget - s.fishPos));
    s.inside = s.zonePos <= s.fishPos && s.fishPos <= s.zonePos + p.zone_size;
    s.idleTicks = holding ? 0 : s.idleTicks + 1;
    s.slack = s.idleTicks > p.slack_seconds * TICK_HZ; // dây chùng: không tính tiến độ
    s.progress += (s.inside && !s.slack ? p.progress_gain : -p.progress_loss) * DT;
    s.tick += 1;
    if (s.progress >= 1) s.result = 'win';
    else if (s.progress <= 0 || s.tick >= p.limit_ticks) s.result = 'lose';
    return s.result;
  };
  return s;
}
