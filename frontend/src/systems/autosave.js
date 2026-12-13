// Tự lưu vị trí lên server định kỳ — chỉ gửi khi đã di chuyển, không gửi chồng request.
import { api, ApiError } from '../api/client.js';
import { toast } from '../ui/toast.js';

export class PositionAutosave {
  /**
   * @param {object} opts
   * @param {() => {x: number, y: number}} opts.getPosition
   * @param {(x: number, y: number) => void} opts.onCorrected server từ chối -> kéo nhân vật về vị trí hợp lệ
   * @param {number} opts.intervalSeconds
   * @param {number} opts.minDistance
   * @param {{x: number, y: number}} opts.initial vị trí đã lưu trên server
   */
  constructor({ getPosition, readyAt, onCorrected, intervalSeconds, minDistance, initial, shouldSkip }) {
    // Khi WebSocket đang online, server tự lưu vị trí từ luồng realtime nên REST tạm nghỉ
    this.shouldSkip = shouldSkip ?? (() => false);
    this.getPosition = getPosition;
    this.readyAt = readyAt; // lần dịch chuyển mình đang biết: server bỏ gói gửi từ trước đó mà tới trễ
    this.onCorrected = onCorrected;
    this.intervalMs = intervalSeconds * 1000;
    this.minDistance = minDistance;
    this.lastSaved = { ...initial };
    this.inflight = false;
    this.timer = null;

    this.onHidden = () => {
      if (document.visibilityState === 'hidden') this.save({ keepalive: true });
    };
    this.onPageHide = () => this.save({ keepalive: true });
  }

  start() {
    this.timer = setInterval(() => this.save(), this.intervalMs);
    document.addEventListener('visibilitychange', this.onHidden);
    window.addEventListener('pagehide', this.onPageHide);
  }

  stop() {
    clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.onHidden);
    window.removeEventListener('pagehide', this.onPageHide);
  }

  hasMoved(pos) {
    return Math.hypot(pos.x - this.lastSaved.x, pos.y - this.lastSaved.y) >= this.minDistance;
  }

  /** Gửi vị trí hiện tại nếu đã di chuyển đủ xa. */
  async save({ keepalive = false } = {}) {
    if (this.inflight && !keepalive) return;
    if (this.shouldSkip()) return;
    const pos = this.getPosition();
    if (!this.hasMoved(pos)) return;
    const x = Math.round(pos.x * 100) / 100;
    const y = Math.round(pos.y * 100) / 100;
    this.inflight = true;
    try {
      const res = await api.savePosition(x, y, this.readyAt(), { keepalive });
      this.lastSaved = { x: res.x, y: res.y };
      if (!res.accepted) {
        this.onCorrected(res.x, res.y);
        toast(`Máy chủ đã đưa bạn về chỗ cũ: ${res.reason ?? 'vị trí không hợp lệ'}`, 'error');
      }
    } catch (err) {
      // 429 (cooldown/rate limit): bỏ qua, lần sau gửi lại. Lỗi mạng: banner đã hiện, giữ lastSaved để thử lại.
      if (!(err instanceof ApiError)) throw err;
    } finally {
      this.inflight = false;
    }
  }
}
