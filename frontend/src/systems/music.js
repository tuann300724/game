// Nhạc nền: phát các bản nhạc trong songs.js bằng Web Audio, tự đổi bài ngày/đêm ở đầu ô nhịp.
// Lên lịch trước từng ô nhịp theo đồng hồ âm thanh nên không lệch nhịp khi game khựng hình.
import { audio } from './audio.js';
import { getSettings } from './settings.js';
import { SONGS, barNotes } from './songs.js';

const TICK_MS = 200;
const LOOKAHEAD = 1.2; // giây
const LEVEL = 0.75; // mức nhạc khi thanh trượt 100%, vẫn nhỏ hơn tiếng hiệu ứng
const FADE = 0.35;

const freq = (note) => 440 * 2 ** ((note - 69) / 12);

/** Nút âm lượng xuất phát từ 0: mặc định là 1 nên mẫu đầu tiên có thể lọt ra thành tiếng "tách". */
function silent(ctx) {
  const gain = ctx.createGain();
  gain.gain.value = 0;
  return gain;
}

/** Một dao động có biên độ lên nhanh rồi tắt dần (tiếng gảy, gõ). */
function pluck(ctx, out, type, hz, t, volume, decay) {
  const osc = ctx.createOscillator();
  const gain = silent(ctx);
  osc.type = type;
  osc.frequency.value = hz;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(volume, t + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  osc.connect(gain).connect(out);
  osc.start(t);
  osc.stop(t + decay + 0.02);
  return osc;
}

/** Nốt ngân: vào êm, giữ, rồi nhả. */
function sustain(ctx, out, type, hz, t, volume, len, attack, release) {
  const osc = ctx.createOscillator();
  const gain = silent(ctx);
  osc.type = type;
  osc.frequency.value = hz;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(volume, t + attack);
  gain.gain.setValueAtTime(volume, Math.max(t + attack, t + len - release * 0.4));
  gain.gain.linearRampToValueAtTime(0, Math.max(t + attack, t + len - release * 0.4) + release);
  osc.connect(gain).connect(out);
  osc.start(t);
  osc.stop(t + attack + len + release);
  return osc;
}

const VOICES = {
  kalimba(ctx, rig, hz, t, vel) {
    pluck(ctx, rig.wet, 'sine', hz, t, 0.2 * vel, 1.3);
    pluck(ctx, rig.wet, 'triangle', hz * 2, t, 0.035 * vel, 0.45);
    pluck(ctx, rig.wet, 'sine', hz * 5.4, t, 0.018 * vel, 0.09);
  },
  musicbox(ctx, rig, hz, t, vel) {
    pluck(ctx, rig.wet, 'sine', hz, t, 0.15 * vel, 2.2);
    pluck(ctx, rig.wet, 'sine', hz * 4, t, 0.022 * vel, 0.7);
  },
  flute(ctx, rig, hz, t, vel, len) {
    const osc = sustain(ctx, rig.wet, 'triangle', hz, t, 0.13 * vel, len, 0.07, 0.18);
    // Rung nhẹ khi nốt đã ngân
    const lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    lfo.frequency.value = 5;
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(7, t + 0.5);
    lfo.connect(depth).connect(osc.detune);
    lfo.start(t);
    lfo.stop(t + len + 0.4);
  },
  guitar: (ctx, rig, hz, t, vel) => pluck(ctx, rig.soft, 'triangle', hz, t, 0.075 * vel, 0.75),
  harp: (ctx, rig, hz, t, vel) => pluck(ctx, rig.wet, 'sine', hz, t, 0.055 * vel, 1.4),
  pad: (ctx, rig, hz, t, vel, len) => sustain(ctx, rig.soft, 'triangle', hz, t, 0.026 * vel, len, 0.6, 0.9),
  bass: (ctx, rig, hz, t, vel, len) => {
    sustain(ctx, rig.dry, 'sine', hz, t, 0.2 * vel, len, 0.02, 0.15);
    // Họa âm để loa điện thoại vẫn nghe được bè trầm
    sustain(ctx, rig.soft, 'triangle', hz * 2, t, 0.03 * vel, len, 0.02, 0.15);
  },
  shaker(ctx, rig, _hz, t, vel) {
    const src = ctx.createBufferSource();
    const gain = silent(ctx);
    src.buffer = rig.noise;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.03 * vel, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    src.connect(gain).connect(rig.hiss);
    src.start(t, Math.random() * 0.4);
    src.stop(t + 0.09);
  },
};

/** Bàn trộn: dry, soft (lọc ấm), wet (có tiếng vọng), hiss (lắc) cùng đổ vào out. */
export function createRig(ctx, destination) {
  const out = ctx.createGain();
  out.connect(destination);
  const filter = (type, hz) => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    return f;
  };
  const soft = filter('lowpass', 1500);
  soft.connect(out);
  const hiss = filter('highpass', 6000);
  hiss.connect(out);
  const wet = ctx.createGain();
  wet.connect(out);
  const echo = ctx.createDelay(1);
  echo.delayTime.value = 0.34;
  const damp = filter('lowpass', 2200);
  const feedback = ctx.createGain();
  feedback.gain.value = 0.32;
  wet.connect(echo).connect(damp).connect(feedback);
  feedback.connect(echo);
  feedback.connect(out);
  const noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate / 2), ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return { out, dry: out, soft, wet, hiss, noise };
}

/** Lên lịch một ô nhịp bắt đầu ở giây `t`. Trả về độ dài ô nhịp (giây). */
export function playBar(ctx, rig, song, index, t) {
  const beat = 60 / song.bpm;
  for (const n of barNotes(song, index)) {
    const late = n.beat % 1 === 0.5 ? song.swing : 0;
    VOICES[n.voice](ctx, rig, freq(n.note), t + (n.beat + late) * beat, n.vel, n.len * beat);
  }
  return song.beats * beat;
}

class Music {
  constructor() {
    this.mood = 'day';
    this.playing = null; // {rig, song, bar, next}
  }

  start() {
    setInterval(() => this.tick(), TICK_MS);
    // Chuyển tab hoặc khóa máy thì im ngay, quay lại thì chơi tiếp
    document.addEventListener('visibilitychange', () => this.tick());
  }

  /** Chọn bài theo buổi trong game (id trong environment.phases). */
  setPhase(phaseId) {
    this.mood = phaseId === 'night' || phaseId === 'dusk' ? 'night' : 'day';
  }

  get wanted() {
    const s = getSettings();
    return s.music && s.musicVolume > 0 && s.volume > 0 && !audio.muted && !document.hidden && audio.ctx?.state === 'running';
  }

  tick() {
    const { ctx } = audio;
    if (!this.wanted) {
      this.stop();
      return;
    }
    const now = ctx.currentTime;
    if (!this.playing) {
      const rig = createRig(ctx, audio.master);
      rig.out.gain.value = 0;
      const resume = this.last?.song === this.mood ? this.last.bar : 0;
      this.playing = { rig, song: this.mood, bar: resume, next: now + 0.1 };
    }
    const p = this.playing;
    p.rig.out.gain.setTargetAtTime(LEVEL * getSettings().musicVolume, now, FADE);
    if (p.next < now) p.next = now + 0.1; // máy khựng lâu: chơi tiếp từ bây giờ
    while (p.next < now + LOOKAHEAD) {
      if (p.song !== this.mood) {
        // Để bài cũ ngân hết rồi mới vào bài mới
        Object.assign(p, { song: this.mood, bar: 0, next: p.next + 2 });
        continue;
      }
      p.next += playBar(ctx, p.rig, SONGS[p.song], p.bar, p.next);
      p.bar += 1;
    }
  }

  stop() {
    const p = this.playing;
    if (!p) return;
    this.playing = null;
    this.last = { song: p.song, bar: Math.max(0, p.bar - 1) };
    const { out } = p.rig;
    out.gain.cancelScheduledValues(audio.ctx.currentTime);
    out.gain.setTargetAtTime(0, audio.ctx.currentTime, 0.08);
    setTimeout(() => out.disconnect(), 600); // nốt đã lên lịch sẽ tự tắt trong im lặng
  }
}

export const music = new Music();
