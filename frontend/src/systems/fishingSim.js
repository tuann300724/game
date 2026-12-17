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
  const startZone = Math.max(0, Math.min(1 - p.zone_size, 0.5 - p.zone_size / 2));
  const s = {
    zonePos: startZone,
    zoneVel: 0,
    fishPos: 0.5,
    fishVel: 0,
    fishTarget: 0.5,
    retarget: 0,
    progress: p.start_progress,
    tick: 0,
    inside: true,
    hasActed: false,
    idleTicks: 0,
    slack: false,
    tension: 0, // căng dây 0..1, đầy là đứt; chỉ có khi cá lớn (p.hold_surge > 0)
    surging: false, // cá đang vùng mạnh
    phaseLeft: 0,
    result: null,
  };
  const tense = p.hold_surge > 0;
  const surgeRng = mulberry32((seed ^ 0x5bd1e995) >>> 0);
  if (tense) s.phaseLeft = p.calm_min + surgeRng() * (p.calm_max - p.calm_min);
  s.step = (holding) => {
    if (s.result) return s.result;
    if (holding) s.hasActed = true;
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
      s.fishTarget = 0.06 + rng() * 0.88;
      s.retarget = (0.7 + rng() * 1.1) / p.fish_speed;
    }
    const diff = s.fishTarget - s.fishPos;
    s.fishVel += Math.max(-1, Math.min(1, diff * 4)) * p.fish_speed * 1.4 * DT;
    s.fishVel *= 0.92;
    const maxFvel = p.fish_speed * 0.55;
    s.fishVel = Math.max(-maxFvel, Math.min(maxFvel, s.fishVel));
    s.fishPos = Math.max(0.04, Math.min(0.96, s.fishPos + s.fishVel * DT));
    s.inside = s.zonePos <= s.fishPos && s.fishPos <= s.zonePos + p.zone_size;
    s.idleTicks = holding ? 0 : s.idleTicks + 1;
    s.slack = s.idleTicks > p.slack_seconds * TICK_HZ; // dây chùng: không tính tiến độ
    let gain = p.progress_gain;
    let loss = p.progress_loss;
    if (tense && s.hasActed) {
      s.phaseLeft -= DT;
      if (s.phaseLeft <= 0) {
        s.surging = !s.surging;
        const lo = s.surging ? p.surge_min : p.calm_min;
        const hi = s.surging ? p.surge_max : p.calm_max;
        s.phaseLeft = lo + surgeRng() * (hi - lo);
      }
      if (holding) s.tension += (s.surging ? p.hold_surge : p.hold_calm) * DT;
      else s.tension = Math.max(0, s.tension - p.release_drop * DT);
      if (s.surging) {
        gain *= p.surge_gain_mult;
        loss *= p.surge_loss_mult;
      }
    }
    if (!s.hasActed) {
      s.progress -= 0.03 * DT;
    } else {
      s.progress += (s.inside && !s.slack ? gain : -loss) * DT;
    }
    s.tick += 1;
    if (s.tension >= 1) s.result = 'snap';
    else if (s.progress >= 1) s.result = 'win';
    else if (s.progress <= 0 || s.tick >= p.limit_ticks) s.result = 'lose';
    return s.result;
  };
  return s;
}
