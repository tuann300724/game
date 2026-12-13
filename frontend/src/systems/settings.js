// Cài đặt người chơi lưu trên máy (localStorage): âm lượng, bong bóng chat, tên người chơi, joystick.

const KEY = 'dkb_settings';
const DEFAULTS = {
  volume: 0.8, // âm lượng tổng 0..1
  rainVolume: 0.6, // tiếng mưa nền 0..1
  music: true, // bật nhạc nền
  musicVolume: 0.6, // nhạc nền 0..1
  showBubbles: true,
  showNames: true,
  nature: true, // cây cối, sinh vật, mây chuyển động theo gió
  joystick: 'auto', // 'auto' (cảm ứng hoặc màn hẹp) | 'on' | 'off'
};

let current = { ...DEFAULTS };
try {
  current = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
} catch {
  current = { ...DEFAULTS };
}

export const settingsEvents = new EventTarget();

export function getSettings() {
  return { ...current };
}

export function updateSettings(patch) {
  current = { ...current, ...patch };
  localStorage.setItem(KEY, JSON.stringify(current));
  settingsEvents.dispatchEvent(new CustomEvent('change', { detail: getSettings() }));
}
