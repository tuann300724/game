// Đồng hồ ngày/đêm + thời tiết phía client: lấy từ server rồi nội suy giữa các lần đồng bộ.
import { api } from '../api/client.js';
import { wetnessAt } from './puddles.js';
import { setServerTime } from './serverTime.js';

const SYNC_MS = 60000;

export class EnvironmentClock extends EventTarget {
  /** @param {{phases: object[]}} envData phần environment trong /game-data */
  constructor(envData, mapId = '') {
    super();
    this.mapId = mapId; // thành phố ấm hơn làng một chút
    this.phases = envData.phases;
    this.base = null;
    this.syncedAt = 0;
    this.timer = null;
    this.changeTimer = null;
  }

  async start() {
    await this.sync();
    this.timer = setInterval(() => this.sync(), SYNC_MS);
  }

  stop() {
    clearInterval(this.timer);
    clearTimeout(this.changeTimer);
  }

  async sync() {
    try {
      const prevWeather = this.base?.weather?.variant;
      this.base = await api.environment(this.mapId);
      this.syncedAt = performance.now();
      setServerTime(this.base.server_time);
      // Hẹn đồng bộ lại ngay khi thời tiết có thể đổi
      clearTimeout(this.changeTimer);
      const ms = new Date(this.base.next_weather_change_at).getTime() - new Date(this.base.server_time).getTime();
      if (ms > 0 && ms < 6 * 3600 * 1000) this.changeTimer = setTimeout(() => this.sync(), ms + 1500);
      this.dispatchEvent(new CustomEvent('update', { detail: { weatherChanged: prevWeather !== this.base.weather.variant } }));
    } catch {
      // Mất mạng: ConnectionMonitor đã hiện banner; tiếp tục nội suy với dữ liệu cũ
    }
  }

  get ready() {
    return this.base !== null;
  }

  /** Giờ trong game hiện tại (số thực 0..24). */
  hour() {
    if (!this.base) return 12;
    const elapsedMin = (performance.now() - this.syncedAt) / 60000;
    const gameMin = (elapsedMin * 1440) / this.base.day_length_minutes;
    return (((this.base.clock.hour_float + gameMin / 60) % 24) + 24) % 24;
  }

  phase() {
    const h = this.hour();
    return this.phases.find((p) => h >= p.start_hour && h < p.end_hour) ?? this.phases[0];
  }

  /** id: loại gốc (sunny, rain, snow, cold_wind) cho luật chơi; variant: kiểu cụ thể để vẽ. */
  weather() {
    const w = this.base?.weather ?? { id: 'sunny', name: 'Nắng' };
    // Server bản cũ chưa gửi variant/icon
    return { variant: w.id === 'sunny' ? 'clear' : w.id, icon: '🌤️', ...w };
  }

  /** Mặt đất đang ướt cỡ nào 0..1 (tạnh mưa rồi vẫn còn ướt một lúc). */
  wetness() {
    if (!this.base) return 0;
    return wetnessAt(this.base.rain, Date.parse(this.base.server_time) + performance.now() - this.syncedAt);
  }

  /** Sương mù riêng của khu đang đứng, 0..1 (data/zones.json). */
  get fog() {
    return this.base?.fog ?? 0;
  }

  get raining() {
    return this.weather().id === 'rain';
  }

  /** Chuỗi hiển thị trên HUD, ví dụ "🌙 20:35 · Đông · 🌨️ Tuyết 3°C". */
  label() {
    const h = this.hour();
    const hh = String(Math.floor(h)).padStart(2, '0');
    const mm = String(Math.floor((h % 1) * 60)).padStart(2, '0');
    const phaseIcon = { night: '🌙', dawn: '🌅', day: '☀️', dusk: '🌇' }[this.phase().id] ?? '🕒';
    const w = this.weather();
    const season = this.base ? ` · ${this.base.season.name}` : '';
    const temp = this.base ? ` ${Math.round(this.base.temperature)}°C` : '';
    return `${phaseIcon} ${hh}:${mm}${season} · ${w.icon} ${w.name}${temp}`;
  }
}
