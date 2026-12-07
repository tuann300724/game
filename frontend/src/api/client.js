// Lớp gọi API: tự gắn JWT, chuẩn hóa lỗi, phát sự kiện mạng/hết phiên.

const TOKEN_KEY = 'dkb_token';
const API_BASE = '/api/v1';

/** Kênh sự kiện mạng: 'online', 'offline', 'unauthorized'. */
export const netEvents = new EventTarget();

export class ApiError extends Error {
  /**
   * @param {number} status HTTP status (0 = lỗi mạng)
   * @param {string} code mã lỗi từ server
   * @param {string} message thông điệp tiếng Việt
   * @param {object} details
   */
  constructor(status, code, message, details = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }

  get isNetwork() {
    return this.status === 0;
  }
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

/**
 * Gửi request tới API.
 * @param {'GET'|'POST'|'PUT'|'DELETE'} method
 * @param {string} path đường dẫn sau /api/v1
 * @param {object} [body]
 * @param {{keepalive?: boolean, timeoutMs?: number, silent401?: boolean}} [opts]
 */
export async function request(method, path, body, opts = {}) {
  const headers = { Accept: 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 8000);

  let res;
  try {
    res = await fetch(API_BASE + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      keepalive: Boolean(opts.keepalive),
      signal: controller.signal,
    });
  } catch (err) {
    netEvents.dispatchEvent(new Event('offline'));
    throw new ApiError(0, 'NETWORK', 'Không kết nối được tới máy chủ.');
  } finally {
    clearTimeout(timer);
  }

  // Có phản hồi HTTP => máy chủ còn sống
  netEvents.dispatchEvent(new Event('online'));

  let data = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const code = data?.error_code ?? 'HTTP_' + res.status;
    const message = data?.message ?? 'Máy chủ gặp sự cố, thử lại sau nhé.';
    if (res.status === 401 && token && !opts.silent401) {
      netEvents.dispatchEvent(new CustomEvent('unauthorized', { detail: { code, message } }));
    }
    throw new ApiError(res.status, code, message, data?.details ?? {});
  }
  return data;
}

/** Diện mạo phía client → dạng server nhận (nhóm look: xem data/character.json → look_options). */
function lookPayload(l) {
  const look = {};
  for (const k of ['face', 'eyes', 'bottom', 'shoes', 'headwear', 'accessory']) if (l[k]) look[k] = l[k];
  return { hair_color: l.hair, shirt_color: l.shirt, hair_style: l.hairStyle, outfit: l.outfit, look };
}

// Các hàm API cụ thể — client chỉ gửi ý định, server tính kết quả.
export const api = {
  health: () => request('GET', '/health', undefined, { timeoutMs: 4000 }),
  gameData: () => request('GET', '/game-data'),
  register: (username, password) => request('POST', '/auth/register', { username, password }),
  login: (username, password) => request('POST', '/auth/login', { username, password }),
  me: () => request('GET', '/auth/me'),
  logout: () => request('POST', '/auth/logout', undefined, { timeoutMs: 3000, silent401: true }),
  myCharacter: () => request('GET', '/characters/me'),
  // Đảo riêng & Sảnh chính
  travel: (pos, to) => request('POST', '/travel', { ...pos, to }),
  viewIsland: (characterId) => request('GET', `/islands/${characterId}`),
  createCharacter: (name, look) => request('POST', '/characters', { name, gender: look.gender, body_type: look.bodyType, ...lookPayload(look) }),
  updateAppearance: (look) => request('PUT', '/characters/me/appearance', lookPayload(look)),
  savePosition: (x, y, opts) => request('PUT', '/characters/me/position', { x, y }, opts),
  rest: (mode) => request('POST', '/characters/me/rest', { mode }),
  eat: (itemCode) => request('POST', '/characters/me/eat', { item_code: itemCode }),
  visitBuilding: (pos, buildingName, actionId) =>
    request('POST', '/characters/me/visit-building', { ...pos, building_name: buildingName, action_id: actionId }),

  // Giai đoạn 3 — mọi hành động gửi kèm vị trí hiện tại để server kiểm tra
  environment: () => request('GET', '/world/environment', undefined, { timeoutMs: 5000 }),
  inventory: () => request('GET', '/inventory'),
  fishingCast: (pos) => request('POST', '/fishing/cast', pos),
  fishingReel: (sessionId, toggles) => request('POST', '/fishing/reel', { session_id: sessionId, toggles }),
  fishingCollection: () => request('GET', '/fishing/collection'),
  upgradeRod: (pos) => request('POST', '/fishing/rod/upgrade', pos),
  farm: () => request('GET', '/farm'),
  farmTill: (pos, tile) => request('POST', '/farm/till', { ...pos, tile_x: tile.x, tile_y: tile.y }),
  farmPlant: (pos, tile, cropId) => request('POST', '/farm/plant', { ...pos, tile_x: tile.x, tile_y: tile.y, crop_id: cropId }),
  farmWater: (pos, tile) => request('POST', '/farm/water', { ...pos, tile_x: tile.x, tile_y: tile.y }),
  farmHarvest: (pos, tile) => request('POST', '/farm/harvest', { ...pos, tile_x: tile.x, tile_y: tile.y }),
  shopBuy: (pos, shopId, itemCode, quantity) => request('POST', '/shop/buy', { ...pos, shop_id: shopId, item_code: itemCode, quantity }),
  shopSell: (pos, shopId, itemCode, quantity) => request('POST', '/shop/sell', { ...pos, shop_id: shopId, item_code: itemCode, quantity }),

  // Giai đoạn 4 — nhà ở & nội thất
  houseLots: () => request('GET', '/houses/lots'),
  buyHouse: (pos, lotIndex, templateId) => request('POST', '/houses/buy', { ...pos, lot_index: lotIndex, template_id: templateId }),
  upgradeHouse: (pos, templateId) => request('POST', '/houses/me/upgrade', { ...pos, template_id: templateId }),
  myHouse: () => request('GET', '/houses/me'),
  viewHouse: (id) => request('GET', `/houses/${id}`),
  saveInterior: (body) => request('PUT', '/houses/me/interior', body),
  saveExterior: (pos, body) => request('PUT', '/houses/me/exterior', { ...pos, ...body }),
  setAccess: (access) => request('PUT', '/houses/me/access', { access }),
  saveLayout: (slot, name) => request('PUT', `/houses/me/layouts/${slot}`, { name }),
  loadLayout: (slot) => request('POST', `/houses/me/layouts/${slot}/load`),
  buyFurniture: (pos, furnitureId, quantity) => request('POST', '/furniture/buy', { ...pos, furniture_id: furnitureId, quantity }),
  guestbook: (id) => request('GET', `/houses/${id}/guestbook`),
  postGuestbook: (id, message) => request('POST', `/houses/${id}/guestbook`, { message }),
  deleteGuestbook: (entryId) => request('DELETE', `/guestbook/${entryId}`),
  like: (id, on) => request(on ? 'PUT' : 'DELETE', `/houses/${id}/like`),
  friends: () => request('GET', '/friends'),
  requestFriend: (name) => request('POST', '/friends/requests', { name }),
  acceptFriend: (requestId) => request('POST', `/friends/requests/${requestId}/accept`),
  removeFriend: (characterId) => request('DELETE', `/friends/${characterId}`),

  // Giai đoạn 5 — nhiệm vụ, thành tựu, bảng xếp hạng, online
  quests: () => request('GET', '/quests'),
  acceptQuest: (pos, id) => request('POST', `/quests/${id}/accept`, pos),
  claimQuest: (pos, id) => request('POST', `/quests/${id}/claim`, pos),
  achievements: () => request('GET', '/achievements'),
  leaderboard: (kind) => request('GET', `/leaderboards/${kind}`),
  online: () => request('GET', '/online'),
};
