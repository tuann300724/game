// Âm thanh tổng hợp bằng Web Audio API — không dùng file âm thanh ngoài.
import { getSettings, settingsEvents } from './settings.js';

const MUTE_KEY = 'dkb_muted';

class AudioFX {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = localStorage.getItem(MUTE_KEY) === '1';
  }

  /** Tạo AudioContext ở lần tương tác đầu tiên (trình duyệt chặn tự phát âm thanh). */
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return false;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.masterLevel();
    this.master.connect(this.ctx.destination);
    return true;
  }

  /** Âm lượng tổng theo cài đặt (0 khi tắt tiếng). */
  masterLevel() {
    return this.muted ? 0 : 0.45 * getSettings().volume;
  }

  /** Áp lại âm lượng khi người chơi kéo thanh trượt trong Cài đặt. */
  applySettings() {
    if (this.master) this.master.gain.value = this.masterLevel();
    if (this._rain) this._rain.gain.gain.setTargetAtTime(0.1 * getSettings().rainVolume, this.ctx.currentTime, 0.2);
  }

  setMuted(muted) {
    this.muted = muted;
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    if (this.master) this.master.gain.value = this.masterLevel();
  }

  /** Một nốt đơn có envelope mềm. */
  tone(freq, duration, { type = 'sine', volume = 0.5, delay = 0, slideTo = null } = {}) {
    if (this.muted || !this.ensure()) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + duration);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  click() {
    this.tone(880, 0.08, { type: 'triangle', volume: 0.3, slideTo: 1200 });
  }

  success() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.18, { type: 'triangle', volume: 0.3, delay: i * 0.07 }));
  }

  error() {
    this.tone(330, 0.16, { type: 'square', volume: 0.12, slideTo: 220 });
  }

  step() {
    this.tone(140 + Math.random() * 40, 0.05, { type: 'sine', volume: 0.12, slideTo: 90 });
  }

  pop() {
    this.tone(600, 0.1, { type: 'sine', volume: 0.25, slideTo: 900 });
  }

  /* ---------- Giai đoạn 3 ---------- */

  /** Bộ đệm tiếng ồn trắng dùng cho tiếng đất, nước, mưa. */
  noiseBuffer() {
    if (this._noise) return this._noise;
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this._noise = buf;
    return buf;
  }

  /** Một tiếng "xè" lọc qua bộ lọc — dùng cho cuốc, tưới, quăng cần. */
  noise(duration, { freq = 1000, q = 1, volume = 0.3, type = 'bandpass', delay = 0, sweepTo = null } = {}) {
    if (this.muted || !this.ensure()) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer();
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t0);
    if (sweepTo) filter.frequency.exponentialRampToValueAtTime(sweepTo, t0 + duration);
    filter.Q.value = q;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t0, Math.random());
    src.stop(t0 + duration + 0.05);
  }

  /** Đặt đồ nội thất: tiếng "bịch" mềm + nốt vui. */
  place() {
    this.noise(0.08, { freq: 300, q: 1.5, volume: 0.35, type: 'lowpass' });
    this.tone(784, 0.12, { type: 'triangle', volume: 0.22, delay: 0.05, slideTo: 1046 });
  }

  hoe() {
    this.noise(0.12, { freq: 400, q: 2, volume: 0.5 });
    this.tone(110, 0.12, { type: 'triangle', volume: 0.3, slideTo: 70 });
  }

  water() {
    for (let i = 0; i < 4; i++) this.noise(0.15, { freq: 2500 + i * 300, q: 3, volume: 0.15, delay: i * 0.08 });
  }

  plant() {
    this.noise(0.08, { freq: 700, q: 2, volume: 0.25 });
    this.tone(660, 0.12, { type: 'sine', volume: 0.2, delay: 0.06, slideTo: 880 });
  }

  harvest() {
    [659, 784, 988].forEach((f, i) => this.tone(f, 0.14, { type: 'triangle', volume: 0.28, delay: i * 0.06 }));
  }

  cast() {
    this.noise(0.35, { freq: 3000, q: 1, volume: 0.18, sweepTo: 600 });
  }

  splash() {
    this.noise(0.25, { freq: 900, q: 0.8, volume: 0.3, type: 'lowpass', sweepTo: 300 });
  }

  bite() {
    this.tone(1046, 0.09, { type: 'square', volume: 0.12 });
    this.tone(1318, 0.12, { type: 'square', volume: 0.12, delay: 0.1 });
  }

  reelTick() {
    this.tone(1800, 0.02, { type: 'square', volume: 0.04 });
  }

  fanfare() {
    [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.22, { type: 'triangle', volume: 0.3, delay: i * 0.08 }));
  }

  fail() {
    [392, 330, 262].forEach((f, i) => this.tone(f, 0.18, { type: 'triangle', volume: 0.22, delay: i * 0.1 }));
  }

  coin() {
    this.tone(988, 0.07, { type: 'square', volume: 0.1 });
    this.tone(1318, 0.18, { type: 'square', volume: 0.1, delay: 0.07 });
  }

  levelUp() {
    [523, 659, 784, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.16, { type: 'triangle', volume: 0.3, delay: i * 0.09 }));
  }

  /** Bật/tắt tiếng mưa nền (tiếng ồn lọc thấp, lặp vô hạn). */
  rain(on) {
    if (!on) {
      if (this._rain) {
        const { src, gain } = this._rain;
        gain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.4);
        src.stop(this.ctx.currentTime + 1.5);
        this._rain = null;
      }
      return;
    }
    if (this._rain || !this.ensure()) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer();
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1400;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.0001;
    gain.gain.setTargetAtTime(0.1 * getSettings().rainVolume, this.ctx.currentTime, 0.8);
    src.connect(filter).connect(gain).connect(this.master);
    src.start();
    this._rain = { src, gain };
  }
}

export const audio = new AudioFX();
settingsEvents.addEventListener('change', () => audio.applySettings());
