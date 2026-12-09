// Sức khỏe nhân vật phía client: chỉ giữ và hiển thị số liệu server gửi (WebSocket mỗi ~10 giây, hoặc kèm REST).
import { api, getToken } from '../api/client.js';
import { toast } from '../ui/toast.js';
import { realtime } from './net.js';

const POLL_MS = 15000; // chỉ dùng khi mất realtime
const WARN_AGAIN_MS = 120000;

class VitalsStore extends EventTarget {
  constructor() {
    super();
    this.current = null;
    this.seen = new WeakSet();
    this.warnedAt = {};
    realtime.addEventListener('vitals', (e) => this.set(e.detail.vitals));
    setInterval(() => {
      if (!realtime.online && this.current && getToken()) this.refresh();
    }, POLL_MS);
  }

  /**
   * Nhận số liệu mới từ server. Cùng một gói chỉ xử lý một lần.
   * @param {object} v
   * @param {boolean} [placed] nhân vật đã được đặt đúng chỗ (vừa vào game): ngất thì chỉ báo, không dựng lại cảnh
   */
  set(v, placed = false) {
    if (!v || this.seen.has(v)) return;
    this.seen.add(v);
    this.current = v;
    this.dispatchEvent(new Event('change'));
    if (v.fainted) {
      if (placed) toast(faintText(v.fainted), 'info', 6000);
      else this.faint(v.fainted);
      return;
    }
    const now = Date.now();
    const active = new Set(v.warnings.map((w) => w.id));
    for (const id of Object.keys(this.warnedAt)) if (!active.has(id)) delete this.warnedAt[id];
    // Mỗi lần nhắc một điều quan trọng nhất, lâu lâu mới nhắc lại
    const next = v.warnings.find((w) => now - (this.warnedAt[w.id] ?? 0) > WARN_AGAIN_MS);
    if (next) {
      this.warnedAt[next.id] = now;
      toast(next.text, 'info', 4500);
    }
  }

  /** Nhân vật ngất: main.js đưa người chơi tới chỗ tỉnh dậy. */
  faint(info) {
    this.dispatchEvent(new CustomEvent('faint', { detail: { message: faintText(info) } }));
  }

  async refresh() {
    try {
      this.set((await api.vitals()).vitals);
    } catch {
      // mất mạng hoặc hết phiên: chỗ khác đã báo
    }
  }

  async rest(mode) {
    const res = await api.rest(mode);
    this.set(res.vitals);
    return res;
  }

  get speed() {
    return this.current?.speed_mult ?? 1;
  }

  get ill() {
    return Boolean(this.current?.illnesses.length);
  }

  /** Túi đang nặng: đi dáng khom. */
  get heavy() {
    return Boolean(this.current?.load?.heavy);
  }

  get mood() {
    return this.current?.emotion ?? null;
  }
}

function faintText({ message, fee }) {
  return `${message ?? 'Bạn vừa ngất đi.'}${fee ? ` Phí chăm sóc: ${fee} xu.` : ''}`;
}

export const vitals = new VitalsStore();
