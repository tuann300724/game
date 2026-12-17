// Khung chat khu vực (góc dưới trái): thu gọn / mở rộng được, nhớ trạng thái, đếm tin mới khi đang thu gọn.
// Enter để mở và gõ, Esc để thoát ô nhập.
import { audio } from '../systems/audio.js';
import { h } from './dom.js';

const COLLAPSE_KEY = 'dkb_chat_collapsed';

/**
 * @param {{maxLength: number, onSend: (text: string) => void, isTouch: boolean}} opts
 */
export function createChat({ maxLength, onSend, isTouch }) {
  const log = h('div', { class: 'chat-log', role: 'log', 'aria-live': 'polite' });
  const room = h('span', { class: 'chat-room' }, 'Khu vực');
  const status = h('span', { class: 'chat-status' });
  const minimize = h('button', { type: 'button', class: 'chat-min', 'aria-label': 'Thu nhỏ khung chat', title: 'Thu nhỏ' }, '–');
  const input = h('input', {
    type: 'text',
    class: 'chat-input',
    maxlength: maxLength,
    placeholder: isTouch ? 'Nhắn gì đó…' : 'Nhấn Enter để chat…',
    'aria-label': 'Tin nhắn',
  });
  const send = h('button', { type: 'button', class: 'btn btn-small chat-send' }, 'Gửi');
  const box = h('div', { class: 'chat-box', role: 'region', 'aria-label': 'Chat khu vực' },
    h('div', { class: 'chat-head' }, room, h('span', { class: 'chat-head-right' }, status, minimize)),
    log,
    h('div', { class: 'chat-form' }, input, send));

  // Dạng thu gọn: một viên nhỏ hiện tên khu + số tin chưa đọc
  const pillRoom = h('span', {}, 'Chat');
  const badge = h('span', { class: 'chat-badge', hidden: true });
  const pill = h('button', { type: 'button', class: 'chat-pill', 'aria-label': 'Mở khung chat', title: 'Mở chat (Enter)' },
    h('span', { 'aria-hidden': 'true' }, '💬'), pillRoom, badge);
  const el = h('div', { class: 'chat-wrap' }, box, pill);

  let unread = 0;
  let news = []; // thông báo đang ghim, cũ trước mới sau; đổi phòng chat vẫn còn
  let roomName = 'Khu vực';
  const stored = localStorage.getItem(COLLAPSE_KEY);
  // Lần đầu: điện thoại thu gọn sẵn (màn nhỏ), máy tính mở sẵn
  let collapsed = stored === null ? isTouch : stored === '1';

  const render = () => {
    box.hidden = collapsed;
    pill.hidden = !collapsed;
    document.body.classList.toggle('chat-open', !collapsed); // CSS nhường chỗ giữa khung chat và nút hành động
    pillRoom.textContent = roomName;
    badge.hidden = unread === 0;
    badge.textContent = unread > 9 ? '9+' : String(unread);
  };

  const setCollapsed = (value, focus = false) => {
    collapsed = value;
    localStorage.setItem(COLLAPSE_KEY, value ? '1' : '0');
    if (!value) {
      unread = 0;
      log.scrollTop = log.scrollHeight;
      if (focus) setTimeout(() => input.focus(), 0);
    } else {
      input.blur();
    }
    render();
  };

  const submit = () => {
    const text = input.value.trim();
    if (!text) {
      input.blur();
      return;
    }
    onSend(text);
    input.value = '';
    audio.pop();
  };
  send.addEventListener('click', submit);
  input.addEventListener('keydown', (e) => {
    e.stopPropagation(); // không để phím gõ chat điều khiển nhân vật
    if (e.key === 'Enter') submit();
    if (e.key === 'Escape') input.blur();
  });
  input.addEventListener('keyup', (e) => e.stopPropagation());
  minimize.addEventListener('click', () => {
    audio.click();
    setCollapsed(true);
  });
  pill.addEventListener('click', () => {
    audio.click();
    setCollapsed(false, true);
  });

  const onGlobalKey = (e) => {
    if (e.key !== 'Enter' || el.hidden || document.activeElement === input) return;
    if (/INPUT|TEXTAREA|SELECT|BUTTON/.test(document.activeElement?.tagName ?? '')) return;
    e.preventDefault();
    if (collapsed) setCollapsed(false, true);
    else input.focus();
  };
  window.addEventListener('keydown', onGlobalKey);

  const add = (who, text, kind = 'msg') => {
    const line = h('div', { class: `chat-line chat-${kind}` }, who ? h('b', {}, `${who}: `) : null, text);
    log.append(line);
    while (log.children.length > 60) log.firstElementChild.remove();
    log.scrollTop = log.scrollHeight;
    if (collapsed && kind === 'msg') {
      unread += 1;
      render();
    }
    return line;
  };

  const addNews = (a) => {
    add(null, `${a.icon} ${a.title}${a.body ? `: ${a.body}` : ''}`, 'news').dataset.id = a.id;
  };
  /** Thông báo của quản trị viên: thêm tin mới, rút tin đã gỡ. live = vừa đăng, tính là tin chưa đọc. */
  const setNews = (list, live = false) => {
    for (const line of log.querySelectorAll('.chat-news')) if (!list.some((a) => String(a.id) === line.dataset.id)) line.remove();
    const fresh = list.filter((a) => !news.some((n) => n.id === a.id));
    news = list;
    fresh.forEach(addNews);
    if (live && collapsed && fresh.length) {
      unread += fresh.length;
      render();
    }
  };

  render();

  return {
    el,
    get focused() {
      return document.activeElement === input;
    },
    add,
    setNews,
    system: (text) => add(null, text, 'system'),
    setRoom: (name, history = []) => {
      roomName = name;
      room.textContent = `💬 ${name}`;
      log.replaceChildren();
      for (const m of history) add(m.name, m.text, 'history');
      news.forEach(addNews);
      render();
    },
    setStatus: (text) => {
      status.textContent = text;
    },
    destroy: () => {
      window.removeEventListener('keydown', onGlobalKey);
      document.body.classList.remove('chat-open');
    },
  };
}
