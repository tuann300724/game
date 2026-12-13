// Tiện ích dựng DOM gọn gàng cho lớp giao diện phủ trên canvas.

/**
 * Tạo phần tử: h('button', {class: 'btn', onclick: fn}, 'Chữ', childEl)
 * @param {string} tag
 * @param {Record<string, any>} [attrs]
 * @param {...(Node|string|null|undefined|false)} children
 */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key === 'class') {
      el.className = value;
    } else if (key === 'style' && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        if (k.startsWith('--')) el.style.setProperty(k, v);
        else el.style[k] = v;
      }
    } else if (key === 'dataset') {
      Object.assign(el.dataset, value);
    } else if (value === true) {
      el.setAttribute(key, '');
    } else {
      el.setAttribute(key, String(value));
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

export function uiRoot() {
  return document.getElementById('ui-root');
}

/** Gắn một khối UI vào #ui-root và tự gỡ khi scene Phaser tắt. */
export function mountForScene(scene, el) {
  uiRoot().append(el);
  scene.events.once('shutdown', () => el.remove());
  return el;
}
