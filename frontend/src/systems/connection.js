// Theo dõi kết nối tới máy chủ: hiện banner khi mất kết nối, tự thử lại, báo khi có lại.
import { api, netEvents } from '../api/client.js';
import { showBanner, hideBanner } from '../ui/banner.js';
import { toast } from '../ui/toast.js';

const HEARTBEAT_ONLINE_MS = 10000; // khi đang ổn: kiểm tra nhẹ mỗi 10 giây
const RETRY_OFFLINE_MS = 3000; // khi mất kết nối: thử lại mỗi 3 giây

class ConnectionMonitor extends EventTarget {
  constructor() {
    super();
    this.online = true;
    this.timer = null;
    this.checking = false;

    netEvents.addEventListener('offline', () => this.setOnline(false));
    netEvents.addEventListener('online', () => this.setOnline(true));
    window.addEventListener('offline', () => this.setOnline(false));
    window.addEventListener('online', () => this.check());
  }

  start() {
    this.schedule();
  }

  setOnline(value) {
    if (value === this.online) return;
    this.online = value;
    if (value) {
      hideBanner();
      toast('Đã kết nối lại với máy chủ!', 'success');
    } else {
      showBanner('Mất kết nối với máy chủ. Đang thử kết nối lại…');
    }
    this.dispatchEvent(new CustomEvent('change', { detail: { online: value } }));
    this.schedule();
  }

  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.check(), this.online ? HEARTBEAT_ONLINE_MS : RETRY_OFFLINE_MS);
  }

  async check() {
    if (this.checking) return;
    this.checking = true;
    try {
      await api.health(); // request() tự phát online/offline
    } catch {
      // Lỗi đã được xử lý qua netEvents
    } finally {
      this.checking = false;
      this.schedule();
    }
  }
}

export const connection = new ConnectionMonitor();
