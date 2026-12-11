// Joystick ảo cho điện thoại, dựng bằng DOM để không bị ảnh hưởng bởi zoom camera.
import { h } from '../ui/dom.js';
import { getSettings } from './settings.js';

const RADIUS = 48;
const DEADZONE = 0.15;
const NARROW_SCREEN = 900; // px — màn hẹp (điện thoại xoay ngang, cửa sổ nhỏ) cũng tự bật joystick

/** Thao tác chính bằng ngón tay. Laptop màn cảm ứng vẫn dùng chuột là chính nên không tính (muốn joystick thì bật trong Cài đặt). */
export function isTouchDevice() {
  return window.matchMedia('(pointer: coarse)').matches;
}

/** Có hiện joystick không: theo cài đặt 'on' / 'off' / 'auto'. */
export function wantsJoystick() {
  const mode = getSettings().joystick;
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return isTouchDevice() || window.innerWidth <= NARROW_SCREEN;
}

export class VirtualJoystick {
  /** @param {HTMLElement} parent */
  constructor(parent) {
    this.vector = { x: 0, y: 0 };
    this.pointerId = null;
    this.origin = { x: 0, y: 0 };

    this.knob = h('div', { class: 'joy-knob' });
    this.base = h('div', { class: 'joy-base joy-idle' }, this.knob);
    this.zone = h('div', { class: 'joy-zone', 'aria-hidden': 'true' }, this.base);
    parent.append(this.zone);

    this.onDown = this.onDown.bind(this);
    this.onMove = this.onMove.bind(this);
    this.onUp = this.onUp.bind(this);
    this.zone.addEventListener('pointerdown', this.onDown);
    this.zone.addEventListener('pointermove', this.onMove);
    this.zone.addEventListener('pointerup', this.onUp);
    this.zone.addEventListener('pointercancel', this.onUp);
    this.resetBase();
  }

  /** Đặt joystick về vị trí nghỉ ở góc dưới trái (bằng CSS nên đúng cả khi xoay màn hình/đổi cỡ). */
  resetBase() {
    this.base.style.left = '';
    this.base.style.top = '';
    this.knob.style.transform = 'translate(0px, 0px)';
    this.base.classList.add('joy-idle');
  }

  placeBase(x, y) {
    this.origin = { x, y };
    this.base.style.left = `${x - RADIUS}px`;
    this.base.style.top = `${y - RADIUS}px`;
    this.knob.style.transform = 'translate(0px, 0px)';
  }

  onDown(e) {
    if (this.pointerId !== null) return;
    e.preventDefault();
    this.pointerId = e.pointerId;
    try {
      this.zone.setPointerCapture(e.pointerId);
    } catch {
      // Một số trình duyệt/thiết bị không cho capture: joystick vẫn chạy bằng pointermove trong vùng
    }
    const rect = this.zone.getBoundingClientRect();
    this.placeBase(e.clientX - rect.left, e.clientY - rect.top);
    this.base.classList.remove('joy-idle');
  }

  onMove(e) {
    if (e.pointerId !== this.pointerId) return;
    const rect = this.zone.getBoundingClientRect();
    let dx = e.clientX - rect.left - this.origin.x;
    let dy = e.clientY - rect.top - this.origin.y;
    const dist = Math.hypot(dx, dy);
    if (dist > RADIUS) {
      dx = (dx / dist) * RADIUS;
      dy = (dy / dist) * RADIUS;
    }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    const mag = Math.min(dist, RADIUS) / RADIUS;
    this.vector = mag < DEADZONE ? { x: 0, y: 0 } : { x: dx / RADIUS, y: dy / RADIUS };
  }

  onUp(e) {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    this.vector = { x: 0, y: 0 };
    this.resetBase();
  }

  destroy() {
    this.vector = { x: 0, y: 0 };
    this.zone.remove();
  }
}
