// Đồng bộ giờ với server: dùng cho NPC (vị trí là hàm của thời gian) và nội suy người chơi khác.

let offsetMs = 0;

/** Cập nhật độ lệch từ một mốc giờ server (ISO, UTC) nhận được. */
export function setServerTime(iso) {
  const t = Date.parse(iso);
  if (!Number.isNaN(t)) offsetMs = t - Date.now();
}

/** Thời điểm hiện tại theo đồng hồ server (ms kể từ 1970). */
export function serverNow() {
  return Date.now() + offsetMs;
}
