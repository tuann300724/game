// Cử chỉ trên canvas cho cả chuột lẫn cảm ứng: chạm, kéo, nhấn giữ, kéo nền, chụm hai ngón, lăn chuột.
// Dùng Pointer Events có "bắt" con trỏ nên thả tay ngoài canvas vẫn nhận được; tọa độ đã quy về điểm ảnh canvas.

const HOLD_MS = 400;
const SLOP = { mouse: 4, touch: 9, pen: 6 }; // lệch quá mức này (px) mới tính là kéo

/**
 * on: press(p), tap(p), hold(p) → có nhấc được đồ không, dragStart(p) → true: kéo đồ, false: kéo nền,
 *     drag(p), drop(p), pan(dx, dy), zoom(tỉ lệ, tâm, dx, dy), zoomEnd(), hover(p), cancel()
 */
export class CanvasGestures {
  constructor(canvas, on) {
    this.canvas = canvas;
    this.on = on;
    this.points = new Map();
    this.mode = 'idle'; // idle | press | drag | pan | pinch
    this.abort = new AbortController();
    const listen = (type, fn) => canvas.addEventListener(type, fn, { signal: this.abort.signal, passive: false });
    listen('pointerdown', (e) => this.down(e));
    listen('pointermove', (e) => this.move(e));
    listen('pointerup', (e) => this.up(e));
    listen('pointercancel', (e) => this.up(e, true));
    listen('wheel', (e) => {
      e.preventDefault();
      on.zoom(e.deltaY < 0 ? 1.25 : 0.8, this.at(e), 0, 0);
    });
  }

  at(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * this.canvas.width) / r.width, y: ((e.clientY - r.top) * this.canvas.height) / r.height };
  }

  down(e) {
    if (e.button > 0 || this.points.size >= 2) return;
    document.activeElement?.blur?.(); // đóng bàn phím ảo khi chạm vào phòng
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // con trỏ đã nhả: vẫn xử lý bình thường
    }
    const p = this.at(e);
    this.points.set(e.pointerId, p);
    clearTimeout(this.timer);
    if (this.points.size === 2) {
      if (this.mode === 'drag') this.on.cancel();
      this.mode = 'pinch';
      this.span = this.measure();
      return;
    }
    this.mode = 'press';
    this.start = p;
    this.slop = SLOP[e.pointerType] ?? SLOP.touch;
    this.on.press(p);
    this.timer = setTimeout(() => {
      if (this.mode === 'press' && this.on.hold(this.start)) this.mode = 'drag';
    }, HOLD_MS);
  }

  move(e) {
    const p = this.at(e);
    const last = this.points.get(e.pointerId);
    if (!last) {
      if (e.pointerType === 'mouse') this.on.hover(p);
      return;
    }
    this.points.set(e.pointerId, p);
    if (this.mode === 'pinch') {
      const now = this.measure();
      this.on.zoom(now.d / this.span.d, now, now.x - this.span.x, now.y - this.span.y);
      this.span = now;
      return;
    }
    if (this.mode === 'press' && Math.hypot(p.x - this.start.x, p.y - this.start.y) > this.slop) {
      clearTimeout(this.timer);
      this.mode = this.on.dragStart(this.start) ? 'drag' : 'pan';
    }
    if (this.mode === 'drag') this.on.drag(p);
    else if (this.mode === 'pan') this.on.pan(p.x - last.x, p.y - last.y);
  }

  up(e, cancelled = false) {
    if (!this.points.delete(e.pointerId)) return;
    clearTimeout(this.timer);
    const mode = this.mode;
    this.mode = 'idle'; // sau khi chụm, ngón còn lại không làm gì cho tới khi nhấc hết
    if (mode === 'pinch') this.on.zoomEnd();
    else if (cancelled) this.on.cancel();
    else if (mode === 'drag') this.on.drop(this.at(e));
    else if (mode === 'press') this.on.tap(this.at(e));
  }

  measure() {
    const [a, b] = [...this.points.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) };
  }

  destroy() {
    clearTimeout(this.timer);
    this.abort.abort();
  }
}
