// Mức phóng camera dùng chung cho ngoài trời và trong nhà.

/** Zoom nguyên lần (1, 2, 3) theo cỡ màn hình, để mọi điểm ảnh to bằng nhau. */
export function worldZoom(width, height) {
  const fit = Math.min(width / 720, height / 480);
  return fit >= 2.75 ? 3 : fit >= 1.25 ? 2 : 1;
}
