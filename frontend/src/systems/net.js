// Kết nối realtime (WebSocket): xác thực JWT ở gói đầu, tự kết nối lại khi rớt mạng, ping giữ kết nối.
import { getToken } from '../api/client.js';
import { setServerTime } from './serverTime.js';

const BACKOFF = [1000, 2000, 4000, 8000, 10000];
const PING_MS = 15000;
// Mã đóng không nên tự kết nối lại: sai xác thực, bị đăng nhập nơi khác, bị ngắt vì gian lận
const NO_RETRY = new Set([4000, 4001, 4003]);

class Realtime extends EventTarget {
  constructor() {
    super();
    this.ws = null;
    this.status = 'offline'; // offline | connecting | online
    this.attempt = 0;
    this.retryTimer = null;
    this.pingTimer = null;
    this.wanted = false;
    this.warp = 0; // số lần server đổi chỗ mình: gói vị trí gửi từ trước đó server sẽ bỏ
  }

  emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  setStatus(status) {
    if (status === this.status) return;
    this.status = status;
    this.emit('status', { status });
  }

  connect() {
    this.wanted = true;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    const token = getToken();
    if (!token) return;
    clearTimeout(this.retryTimer);
    this.setStatus('connecting');
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws = ws;
    ws.addEventListener('open', () => ws.send(JSON.stringify({ type: 'auth', token })));
    ws.addEventListener('message', (e) => {
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      if (msg.type === 'welcome') {
        this.attempt = 0;
        this.setStatus('online');
        this.startPing();
      }
      if (msg.warp !== undefined) this.warp = msg.warp;
      if (msg.server_time) setServerTime(msg.server_time);
      this.emit(msg.type, msg);
    });
    ws.addEventListener('close', (e) => {
      if (this.ws !== ws) return;
      this.ws = null;
      clearInterval(this.pingTimer);
      this.setStatus('offline');
      this.emit('closed', { code: e.code, reason: e.reason });
      if (this.wanted && !NO_RETRY.has(e.code)) this.scheduleRetry();
    });
  }

  scheduleRetry() {
    const delay = BACKOFF[Math.min(this.attempt, BACKOFF.length - 1)];
    this.attempt += 1;
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.connect(), delay);
  }

  startPing() {
    clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => this.send({ type: 'ping', t: Date.now() }), PING_MS);
  }

  send(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.status === 'online') {
      this.ws.send(JSON.stringify(obj.type === 'move' ? { ...obj, w: this.warp } : obj));
      return true;
    }
    return false;
  }

  get online() {
    return this.status === 'online';
  }

  /** Ngắt hẳn (đăng xuất). */
  disconnect() {
    this.wanted = false;
    clearTimeout(this.retryTimer);
    clearInterval(this.pingTimer);
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      ws.close(1000, 'logout');
    }
    this.setStatus('offline');
  }
}

export const realtime = new Realtime();
