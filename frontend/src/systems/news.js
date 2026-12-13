// Thông báo của quản trị viên và hộp quà: tải từ server, nhận tin mới qua realtime ở mọi cảnh.
import { api } from '../api/client.js';
import { toast } from '../ui/toast.js';
import { audio } from './audio.js';
import { realtime } from './net.js';

const SEEN_KEY = 'dkb_news_seen';
export const KIND_ICONS = { info: '📢', event: '🎉', update: '🔧' };

class News extends EventTarget {
  announcements = [];

  gifts = [];

  constructor() {
    super();
    realtime.addEventListener('announce', ({ detail }) => {
      const a = detail.announcement;
      this.set({ announcements: [a, ...this.announcements.filter((x) => x.id !== a.id)] });
      audio.success();
      toast(`${KIND_ICONS[a.kind] ?? '📢'} ${a.title}`, 'info', 6000);
    });
    realtime.addEventListener('unannounce', ({ detail }) => this.set({ announcements: this.announcements.filter((a) => a.id !== detail.id) }));
    realtime.addEventListener('gift', () => {
      this.load();
      audio.success();
      toast('🎁 Bạn có quà mới! Mở Thông báo để nhận.', 'success', 6000);
    });
    realtime.addEventListener('welcome', () => this.load()); // vào game hoặc vừa nối lại: có thể đã lỡ tin
  }

  load() {
    return api.news().then((res) => this.set(res)).catch(() => {});
  }

  set({ announcements = this.announcements, gifts = this.gifts }) {
    this.announcements = announcements;
    this.gifts = gifts;
    this.dispatchEvent(new Event('change'));
  }

  /** Tin chưa hết hạn (trang để mở lâu thì tin cũ tự rút). */
  active(where) {
    return this.announcements.filter((a) => a[where] && (!a.expires_at || Date.parse(a.expires_at) > Date.now()));
  }

  /** Số tin chưa đọc + số quà chưa nhận. */
  get waiting() {
    const seen = Number(localStorage.getItem(SEEN_KEY)) || 0;
    return this.gifts.length + this.active('on_board').filter((a) => a.id > seen).length;
  }

  markSeen() {
    const newest = Math.max(0, ...this.announcements.map((a) => a.id));
    if (newest <= (Number(localStorage.getItem(SEEN_KEY)) || 0)) return;
    localStorage.setItem(SEEN_KEY, String(newest));
    this.dispatchEvent(new Event('change'));
  }
}

export const news = new News();
