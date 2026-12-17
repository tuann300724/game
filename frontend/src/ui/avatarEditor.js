// Ảnh đại diện: hiện ảnh đã tải lên (hoặc gương mặt nhân vật), và khung chọn – kéo – phóng to để cắt ảnh vuông.
// Ảnh được thu nhỏ và nén lại ngay trên máy người chơi; server kiểm tra lại rồi mới lưu.
import { api } from '../api/client.js';
import { audio } from '../systems/audio.js';
import { drawChibiPreview, lookOf } from '../systems/chibi.js';
import { h } from './dom.js';
import { toast } from './toast.js';

export const AVATAR_SIZE = 256; // khớp SIZE ở avatar_service.py
const MAX_FILE_MB = 15;
const MAX_ZOOM = 4;
const FACE = { x: 6, y: 4, w: 36, h: 36 };

export const avatarUrl = (token) => `/api/v1/avatars/${token}`;

/** Ảnh tròn của một người: ảnh đã tải lên, chưa có hoặc ảnh lỗi thì vẽ gương mặt nhân vật. */
export function avatarFace(character, cls = '') {
  const face = () => {
    const canvas = h('canvas', { class: `avatar ${cls}`, width: 108, height: 108, role: 'img', 'aria-label': `Ảnh đại diện của ${character.name}` });
    drawChibiPreview(canvas, lookOf(character), 'down', FACE);
    return canvas;
  };
  if (!character.avatar) return face();
  const img = h('img', { class: `avatar photo ${cls}`, src: avatarUrl(character.avatar), alt: `Ảnh đại diện của ${character.name}` });
  img.addEventListener('error', () => img.replaceWith(face()), { once: true });
  return img;
}

/** Mở hộp chọn file. @returns {Promise<File|null>} */
export function pickImage() {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true });
    input.addEventListener('change', () => resolve(input.files[0] ?? null));
    input.addEventListener('cancel', () => resolve(null));
    document.body.append(input);
    input.click();
    setTimeout(() => input.remove(), 60000);
  });
}

async function decode(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Chỉ nhận ảnh JPG, PNG hoặc WebP nhé.');
  if (file.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`Ảnh nặng quá ${MAX_FILE_MB} MB, chọn ảnh nhẹ hơn nhé.`);
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Không mở được ảnh này. Thử ảnh khác nhé.');
  }
}

/**
 * Khung cắt ảnh.
 * @param {File} file
 * @param {{onDone: (token: string) => void, onCancel: () => void}} opts
 * @returns {Promise<HTMLElement>}
 */
export async function createAvatarEditor(file, { onDone, onCancel }) {
  const image = await decode(file);
  const canvas = h('canvas', { class: 'avatar-crop', width: AVATAR_SIZE, height: AVATAR_SIZE, tabindex: 0, role: 'img', 'aria-label': 'Khung cắt ảnh. Kéo hoặc dùng phím mũi tên để dời ảnh' });
  const ctx = canvas.getContext('2d');
  const base = AVATAR_SIZE / Math.min(image.width, image.height); // vừa khít cạnh ngắn
  const view = { zoom: 1, x: image.width / 2, y: image.height / 2 }; // tâm khung, tính theo điểm ảnh của ảnh gốc

  const draw = () => {
    const k = base * view.zoom;
    const half = AVATAR_SIZE / 2 / k;
    view.x = Math.max(half, Math.min(image.width - half, view.x));
    view.y = Math.max(half, Math.min(image.height - half, view.y));
    ctx.fillStyle = '#ffffff'; // ảnh PNG trong suốt thì có nền trắng
    ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, view.x - half, view.y - half, half * 2, half * 2, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  };
  /** Dời ảnh theo điểm ảnh trên màn hình. */
  const pan = (dx, dy) => {
    const k = base * view.zoom * (canvas.clientWidth / AVATAR_SIZE || 1);
    view.x -= dx / k;
    view.y -= dy / k;
    draw();
  };
  const zoomBar = h('input', { type: 'range', min: 1, max: MAX_ZOOM, step: 0.01, value: 1, 'aria-label': 'Phóng to' });
  const setZoom = (z) => {
    view.zoom = Math.max(1, Math.min(MAX_ZOOM, z));
    zoomBar.value = view.zoom;
    draw();
  };
  zoomBar.addEventListener('input', () => setZoom(Number(zoomBar.value)));

  // Một ngón kéo để dời, hai ngón chụm để phóng
  const touches = new Map();
  const spread = () => {
    const [a, b] = [...touches.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = touches.get(e.pointerId);
    if (!p) return;
    const before = touches.size === 2 ? spread() : 0;
    const [dx, dy] = [e.clientX - p.x, e.clientY - p.y];
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (before) setZoom((view.zoom * spread()) / before);
    else pan(dx, dy);
  });
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, (e) => touches.delete(e.pointerId));
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    setZoom(view.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
  }, { passive: false });
  canvas.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: [10, 0], ArrowRight: [-10, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] }[e.key];
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    pan(...step);
  });

  const error = h('p', { class: 'form-error', role: 'alert' });
  const save = h('button', { type: 'button', class: 'btn btn-primary' }, 'Dùng ảnh này');
  save.addEventListener('click', async () => {
    save.disabled = true;
    error.textContent = '';
    try {
      const res = await api.uploadAvatar(canvas.toDataURL('image/jpeg', 0.88).split(',')[1]);
      audio.success();
      toast(res.message, 'success');
      onDone(res.avatar);
    } catch (err) {
      audio.error();
      error.textContent = err.message;
      save.disabled = false;
    }
  });
  draw();
  return h('div', { class: 'avatar-editor' },
    h('div', { class: 'section-title' }, 'Cắt ảnh đại diện'),
    h('div', { class: 'avatar-frame' }, canvas),
    h('label', { class: 'avatar-zoom' }, h('span', { 'aria-hidden': 'true' }, '➖'), zoomBar, h('span', { 'aria-hidden': 'true' }, '➕')),
    h('p', { class: 'shop-desc' }, 'Kéo ảnh để chọn phần muốn hiện. Mọi người chơi đều thấy ảnh này, nên đừng dùng ảnh riêng tư hay ảnh của người khác nhé.'),
    error,
    h('div', { class: 'pf-actions' }, h('button', { type: 'button', class: 'btn', onclick: onCancel }, 'Thôi'), save));
}
