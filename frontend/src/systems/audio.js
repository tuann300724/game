// Âm thanh tổng hợp bằng Web Audio API — không dùng file âm thanh ngoài.
import { getSettings, settingsEvents } from './settings.js';

const MUTE_KEY = 'dkb_muted';

class AudioFX {
  constructor() {
    this.ctx = null;
    this.master = null;
    this._loops = {}; // tiếng nền đang chạy: mưa, gió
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
    for (const { gain, level } of Object.values(this._loops)) gain.gain.setTargetAtTime(level * getSettings().rainVolume, this.ctx.currentTime, 0.2);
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

  /** Dịch chuyển: chuông lấp lánh bay lên lúc đi, rơi nhẹ xuống lúc tới. */
  warp(arriving = false) {
    const notes = [784, 988, 1175, 1568, 1976, 2349];
    if (arriving) notes.reverse();
    notes.forEach((f, i) => this.tone(f, 0.28, { type: 'triangle', volume: 0.13, delay: i * 0.055 }));
    this.noise(0.55, { freq: arriving ? 5200 : 900, q: 1.4, volume: 0.07, sweepTo: arriving ? 900 : 5200 });
  }

  /** Ếch kêu ngoài đầm: hai tiếng ộp trầm. */
  frog(volume = 0.1) {
    const f = 150 + Math.random() * 70;
    for (let i = 0; i < 2 + Math.floor(Math.random() * 2); i++) this.tone(f, 0.11, { type: 'sawtooth', volume, delay: i * 0.17, slideTo: f * 1.5 });
  }

  /** Dế và côn trùng rỉ rả. */
  cricket(volume = 0.03) {
    const f = 3800 + Math.random() * 900;
    for (let i = 0; i < 6; i++) this.tone(f, 0.04, { type: 'square', volume, delay: i * 0.065 });
  }

  /** Hải âu kêu xa xa. */
  gull(volume = 0.06) {
    for (let i = 0; i < 3; i++) this.tone(1250 - i * 60, 0.2, { type: 'triangle', volume: volume * (1 - i * 0.25), delay: i * 0.26, slideTo: 820 });
  }

  /** Chuông báo bão ở cảng. */
  alarm() {
    for (let i = 0; i < 4; i++) this.tone(i % 2 ? 620 : 880, 0.22, { type: 'triangle', volume: 0.28, delay: i * 0.24 });
  }

  /** Thả / kéo neo: xích lạch cạch rồi tõm. */
  anchor(down) {
    for (let i = 0; i < 6; i++) this.noise(0.05, { freq: 2200, q: 6, volume: 0.14, delay: i * 0.07 });
    if (down) this.noise(0.3, { freq: 900, q: 0.8, volume: 0.3, type: 'lowpass', delay: 0.42, sweepTo: 250 });
  }

  /** Giẫm vào vũng nước. */
  puddle() {
    this.noise(0.13, { freq: 1500, q: 0.9, volume: 0.2, type: 'lowpass', sweepTo: 450 });
    this.tone(420 + Math.random() * 160, 0.07, { type: 'sine', volume: 0.07, slideTo: 900, delay: 0.03 });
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

  /** Vung cần: vút một cái. */
  whoosh() {
    this.noise(0.22, { freq: 700, q: 1.2, volume: 0.22, sweepTo: 3200 });
  }

  /** Quăng hoàn hảo: tiếng ngân trong veo. */
  perfect() {
    [1047, 1568, 2093].forEach((f, i) => this.tone(f, 0.35, { type: 'triangle', volume: 0.2, delay: i * 0.07 }));
  }

  /** Cần câu gãy "rắc". */
  crack() {
    this.noise(0.08, { freq: 2200, q: 0.8, volume: 0.4 });
    this.noise(0.18, { freq: 900, q: 0.7, volume: 0.35, type: 'lowpass', sweepTo: 200, delay: 0.06 });
    this.tone(240, 0.2, { type: 'square', volume: 0.15, slideTo: 70, delay: 0.03 });
  }

  /** Giọt nước nhỏ "tõm". */
  plop(volume = 0.22) {
    this.tone(420 + Math.random() * 160, 0.11, { volume, slideTo: 900 });
  }

  /** Cá đớp mồi. */
  munch() {
    this.tone(300 + Math.random() * 80, 0.06, { volume: 0.14, slideTo: 620 });
    this.noise(0.05, { freq: 1600, q: 2, volume: 0.06, delay: 0.03 });
  }

  /** Vật rơi xuống nước "bõm". */
  plunge(power = 1) {
    this.tone(190, 0.22, { volume: 0.3 * power, slideTo: 70 });
    this.noise(0.35, { freq: 1200, q: 0.7, volume: 0.26 * power, type: 'lowpass', sweepTo: 350, delay: 0.02 });
    this.tone(500, 0.1, { volume: 0.12 * power, slideTo: 950, delay: 0.12 });
  }

  /** Cá rỉa mồi. */
  nibble() {
    this.tone(720, 0.05, { type: 'triangle', volume: 0.12, slideTo: 560 });
  }

  /** Dây căng kêu ken két; level 0..1. */
  strain(level) {
    this.tone(150 + level * 130, 0.07, { type: 'sawtooth', volume: 0.025 + level * 0.03, slideTo: 170 + level * 190 });
  }

  /** Giật cần: bật cần + nước nổ tung; power 1 = cá thường .. 2 = huyền thoại. */
  yank(power = 1) {
    this.tone(180, 0.18, { type: 'triangle', volume: 0.3, slideTo: 760 });
    this.noise(0.2, { freq: 900, q: 1, volume: 0.25, sweepTo: 4200 });
    this.noise(0.3 + power * 0.25, { freq: 2600, q: 0.6, volume: 0.28 + power * 0.1, type: 'lowpass', sweepTo: 380, delay: 0.05 });
    this.tone(95, 0.25, { volume: Math.min(0.5, 0.3 * power), slideTo: 48, delay: 0.04 });
    for (let i = 0; i < 5; i++) this.tone(700 + Math.random() * 700, 0.06, { volume: 0.06, slideTo: 1500, delay: 0.3 + i * 0.07 });
  }

  /** Nền phố xá rì rầm; level 0 là tắt, vào công viên thì nhỏ lại. */
  city(level) {
    if (!level) {
      if (this._city) {
        this._city.gain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.4);
        this._city.src.stop(this.ctx.currentTime + 1.5);
        this._city = null;
      }
      return;
    }
    if (!this._city) {
      if (!this.ensure()) return;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer();
      src.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 240;
      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;
      src.connect(filter).connect(gain).connect(this.master);
      src.start();
      this._city = { src, gain };
    }
    this._city.gain.gain.setTargetAtTime(0.09 * level, this.ctx.currentTime, 1.2);
  }

  /** Tiếng phố xa xa: còi xe khẽ hoặc chuông xe đạp. */
  street(level) {
    if (Math.random() < 0.5) [392, 494].forEach((f) => this.tone(f, 0.22, { type: 'triangle', volume: 0.035 * level }));
    else [0, 0.12].forEach((delay) => this.tone(2100, 0.1, { volume: 0.03 * level, delay }));
  }

  /** Pháo hoa nở phía xa. */
  firework() {
    this.noise(0.5, { freq: 320, q: 0.6, volume: 0.1, type: 'lowpass', sweepTo: 90 });
    this.noise(0.35, { freq: 4200, q: 1, volume: 0.025, delay: 0.16 });
  }

  /** Thang máy tới nơi. */
  elevator() {
    [784, 1047].forEach((f, i) => this.tone(f, 0.35, { type: 'triangle', volume: 0.16, delay: i * 0.14 }));
  }

  /** Dây câu đứt. */
  snap() {
    this.tone(1400, 0.09, { type: 'square', volume: 0.12, slideTo: 240 });
    this.noise(0.1, { freq: 3500, q: 2, volume: 0.2 });
  }

  /** Cá hiếm, huyền thoại lên khỏi mặt nước. */
  wonder() {
    [784, 988, 1175, 1568, 1976].forEach((f, i) => this.tone(f, 0.5, { volume: 0.14, delay: i * 0.09 }));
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

  /** Lên cấp kỹ năng: ngắn và nhẹ hơn lên cấp Tổng. */
  skillUp() {
    [659, 880, 1175].forEach((f, i) => this.tone(f, 0.14, { type: 'triangle', volume: 0.2, delay: i * 0.08 }));
  }

  levelUp() {
    [523, 659, 784, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.16, { type: 'triangle', volume: 0.3, delay: i * 0.09 }));
  }

  /** Tiếng nền lặp vô hạn từ tiếng ồn qua bộ lọc; level 0 = tắt dần. */
  ambience(name, level, { type, freq, q = 1, sway = 0 }) {
    const old = this._loops[name];
    if (!level) {
      if (!old) return;
      const t = this.ctx.currentTime;
      old.gain.gain.setTargetAtTime(0.0001, t, 0.4);
      for (const n of old.nodes) n.stop(t + 2);
      delete this._loops[name];
      return;
    }
    if (!this.ensure()) return;
    const now = this.ctx.currentTime;
    const volume = level * getSettings().rainVolume;
    if (old) {
      old.level = level;
      old.gain.gain.setTargetAtTime(volume, now, 0.8);
      return;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer();
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.0001;
    gain.gain.setTargetAtTime(volume, now, 0.8);
    src.connect(filter).connect(gain).connect(this.master);
    const nodes = [src];
    if (sway) {
      // Cao độ lên xuống chậm: nghe như từng đợt gió rít
      const lfo = this.ctx.createOscillator();
      const depth = this.ctx.createGain();
      lfo.frequency.value = 0.17;
      depth.gain.value = sway;
      lfo.connect(depth).connect(filter.frequency);
      nodes.push(lfo);
    }
    for (const n of nodes) n.start();
    this._loops[name] = { nodes, gain, level };
  }

  /** Tiếng mưa nền; 0 = tắt, 1 = mưa thường, lớn hơn = mưa to. */
  rain(level) {
    this.ambience('rain', level * 0.1, { type: 'lowpass', freq: 1400 });
  }

  /** Tiếng gió rít; 0 = tắt. */
  wind(level) {
    this.ambience('wind', level * 0.09, { type: 'bandpass', freq: 420, q: 2.2, sway: 190 });
  }

  /** Sấm ì ầm từ xa. */
  thunder() {
    const v = getSettings().rainVolume;
    if (!v) return;
    this.noise(0.5, { freq: 420, q: 0.6, volume: 0.5 * v, type: 'lowpass', sweepTo: 120 });
    this.noise(1.9, { freq: 190, q: 0.8, volume: 0.8 * v, type: 'lowpass', sweepTo: 55, delay: 0.12 });
    this.noise(1.4, { freq: 130, q: 0.8, volume: 0.45 * v, type: 'lowpass', sweepTo: 50, delay: 0.9 });
  }
}

export const audio = new AudioFX();
settingsEvents.addEventListener('change', () => audio.applySettings());
