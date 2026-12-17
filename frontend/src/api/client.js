// Lớp gọi API: tự gắn JWT, chuẩn hóa lỗi, phát sự kiện mạng/hết phiên.

const TOKEN_KEY = 'dkb_token';
const DEVICE_KEY = 'dkb_devices';
const API_BASE = '/api/v1';
const MAIL_TIMEOUT = 25000; // server chờ máy chủ mail nên lâu hơn thường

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

let writes = 0;
/** Đang có hành động gửi dở chưa thấy server trả lời. */
export const isSending = () => writes > 0;

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

/** Khóa nhớ thiết bị của từng tài khoản: có thì đăng nhập khỏi nhập mã email. */
function devices() {
  try {
    return JSON.parse(localStorage.getItem(DEVICE_KEY)) ?? {};
  } catch {
    return {};
  }
}

/**
 * Gửi request tới API.
 * @param {'GET'|'POST'|'PUT'|'DELETE'} method
 * @param {string} path đường dẫn sau /api/v1
 * @param {object} [body]
 * @param {{keepalive?: boolean, timeoutMs?: number, silent401?: boolean, background?: boolean}} [opts]
 */
export async function request(method, path, body, opts = {}) {
  const headers = { Accept: 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 8000);

  let res;
  const write = method !== 'GET' && !opts.background;
  if (write) writes++;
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
    if (write) writes--;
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

/** Mã riêng cho một lần gửi (crypto.randomUUID chỉ có trên HTTPS/localhost). */
function newRequestId() {
  const part = () => Math.random().toString(36).slice(2, 12).padEnd(10, '0');
  return crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${part()}-${part()}`;
}

/** Diện mạo phía client → dạng server nhận (nhóm look: xem data/character.json → look_options). */
function lookPayload(l) {
  const look = {};
  for (const k of ['face', 'eyes', 'bottom', 'shoes', 'headwear', 'accessory']) if (l[k]) look[k] = l[k];
  if (l.onePiece) delete look.bottom; // đồ một mảnh chiếm luôn chỗ quần
  return { hair_color: l.hair, shirt_color: l.shirt, hair_style: l.hairStyle, outfit: l.outfit, look };
}

// Các hàm API cụ thể — client chỉ gửi ý định, server tính kết quả.
export const api = {
  health: () => request('GET', '/health', undefined, { timeoutMs: 4000 }),
  gameData: () => request('GET', '/game-data'),
  // Đăng ký / đăng nhập trả về access_token, hoặc challenge nếu còn phải nhập mã gửi qua email
  authConfig: () => request('GET', '/auth/config'),
  register: (username, password, email) => request('POST', '/auth/register', { username, password, email }, { timeoutMs: MAIL_TIMEOUT }),
  login: (username, password) => request('POST', '/auth/login', { username, password, device_token: devices()[username.toLowerCase()] }, { timeoutMs: MAIL_TIMEOUT }),
  verifyEmail: (challenge, email) => request('POST', '/auth/verify/email', { challenge, email }, { timeoutMs: MAIL_TIMEOUT }),
  resendCode: (challenge) => request('POST', '/auth/verify/resend', { challenge }, { timeoutMs: MAIL_TIMEOUT }),
  verifyCode: async (challenge, code) => {
    const res = await request('POST', '/auth/verify', { challenge, code });
    if (res.device_token) localStorage.setItem(DEVICE_KEY, JSON.stringify({ ...devices(), [res.user.username]: res.device_token }));
    return res;
  },
  me: () => request('GET', '/auth/me'),
  logout: () => request('POST', '/auth/logout', undefined, { timeoutMs: 3000, silent401: true }),
  myCharacter: () => request('GET', '/characters/me'),
  // Đảo riêng & Sảnh chính
  travel: (pos, to) => request('POST', '/travel', { ...pos, to }),
  // Dịch chuyển: chỉ gửi nơi đến, server tự chọn chỗ đứng
  teleportBoard: () => request('GET', '/teleport'),
  teleport: (to) => request('POST', '/teleport', { to }),
  viewIsland: (characterId) => request('GET', `/islands/${characterId}`),
  createCharacter: (name, look) => request('POST', '/characters', { name, gender: look.gender, body_type: look.bodyType, ...lookPayload(look) }),
  savePosition: (x, y, teleport_ready_at, opts) => request('PUT', '/characters/me/position', { x, y, teleport_ready_at }, { ...opts, background: true }),
  // Giai đoạn 6A — sức khỏe: chỉ số do server tính, client chỉ đọc
  vitals: () => request('GET', '/characters/me/vitals'),
  setRelaxed: (relaxed) => request('PUT', '/characters/me/vitals/settings', { relaxed }),
  rest: (mode) => request('POST', '/characters/me/rest', { mode }, { background: true }),
  useMedicine: (itemCode) => request('POST', '/characters/me/medicine', { item_code: itemCode }),
  examine: (pos) => request('POST', '/characters/me/examine', pos),
  eat: (itemCode) => request('POST', '/characters/me/eat', { item_code: itemCode }),
  visitBuilding: (pos, buildingName, actionId) =>
    request('POST', '/characters/me/visit-building', { ...pos, building_name: buildingName, action_id: actionId }),

  // Giai đoạn 3 — mọi hành động gửi kèm vị trí hiện tại để server kiểm tra
  environment: (mapId = '') => request('GET', `/world/environment${mapId ? `?map=${mapId}` : ''}`, undefined, { timeoutMs: 5000 }),
  inventory: () => request('GET', '/inventory'),
  /** Quăng cần. Mất mạng giữa chừng thì gửi lại đúng request_id cũ: server không trừ mồi hai lần. */
  fishingCast: async (pos, { facing, power, bait }) => {
    const body = { ...pos, facing, power, bait, request_id: newRequestId() };
    try {
      return await request('POST', '/fishing/cast', body);
    } catch (err) {
      if (!err.isNetwork) throw err;
      return request('POST', '/fishing/cast', body);
    }
  },
  fishingReel: (sessionId, toggles) => request('POST', '/fishing/reel', { session_id: sessionId, toggles }),
  fishingCollection: () => request('GET', '/fishing/collection'),
  buyRod: (pos, level) => request('POST', '/fishing/rods/buy', { ...pos, level }),
  repairRod: (pos, level) => request('POST', '/fishing/rods/repair', { ...pos, level }),
  craftRod: (pos, level) => request('POST', '/fishing/rods/craft', { ...pos, level }),
  buyTackle: (pos, tackle) => request('POST', '/fishing/tackle/buy', { ...pos, tackle }),
  contest: () => request('GET', '/fishing/contest'),
  joinContest: () => request('POST', '/fishing/contest/join', {}),
  freeBait: (pos) => request('POST', '/fishing/bait/free', pos),
  equipGear: (gear) => request('POST', '/fishing/equip', gear),
  farm: () => request('GET', '/farm'),
  farmTill: (pos, tile) => request('POST', '/farm/till', { ...pos, tile_x: tile.x, tile_y: tile.y }),
  farmPlant: (pos, tile, cropId) => request('POST', '/farm/plant', { ...pos, tile_x: tile.x, tile_y: tile.y, crop_id: cropId }),
  farmWater: (pos, tile) => request('POST', '/farm/water', { ...pos, tile_x: tile.x, tile_y: tile.y }),
  farmHarvest: (pos, tile) => request('POST', '/farm/harvest', { ...pos, tile_x: tile.x, tile_y: tile.y }),
  // Khu vườn: server quyết hàng nhập, đột biến và tác dụng của dụng cụ
  garden: () => request('GET', '/garden'),
  gardenBuy: (pos, itemCode, quantity) => request('POST', '/garden/buy', { ...pos, item_code: itemCode, quantity }),
  gardenSell: (pos, items) => request('POST', '/garden/sell', { ...pos, items }),
  gardenExpand: (pos) => request('POST', '/garden/expand', pos),
  gardenUse: (pos, tile, gear) => request('POST', '/garden/use', { ...pos, tile_x: tile.x, tile_y: tile.y, gear }),
  shopBuy: (pos, shopId, itemCode, quantity, deliver = false) =>
    request('POST', '/shop/buy', { ...pos, shop_id: shopId, item_code: itemCode, quantity, deliver }),
  shopSell: (pos, shopId, items) => request('POST', '/shop/sell-many', { ...pos, shop_id: shopId, items }),

  // Giai đoạn 6B — cửa hàng theo giỏ và tủ đồ. Giá, tồn kho, quyền sở hữu do server quyết
  shelf: (shopId) => request('GET', `/shops/${shopId}/shelf`),
  shop: (shopId) => request('GET', `/shops/${shopId}`),
  setBasket: (pos, shopId, itemCode, quantity) => request('PUT', `/shops/${shopId}/basket`, { ...pos, item_code: itemCode, quantity }),
  cancelBasket: () => request('DELETE', '/shops/basket'),
  checkout: (pos, shopId, deliver = false) => request('POST', `/shops/${shopId}/checkout`, { ...pos, deliver }),
  tryOn: (pos, shopId, itemCodes) => request('POST', `/shops/${shopId}/try-on`, { ...pos, item_codes: itemCodes }),
  changeHair: (pos, shopId, hair) => request('POST', `/shops/${shopId}/hair`, { ...pos, ...hair }),
  wardrobe: () => request('GET', '/wardrobe'),
  wear: (itemCodes) => request('POST', '/wardrobe/wear', { item_codes: itemCodes }),
  savePreset: (slot, name) => request('PUT', `/wardrobe/presets/${slot}`, { name }),
  wearPreset: (slot) => request('POST', `/wardrobe/presets/${slot}/wear`),
  deletePreset: (slot) => request('DELETE', `/wardrobe/presets/${slot}`),

  // Giai đoạn 7 — trạm xe đi Thành phố Mây Xanh. Giá vé, hạn vé do server quyết
  transport: () => request('GET', '/transport'),
  buyTicket: (pos, line) => request('POST', '/transport/tickets', { ...pos, line }),
  ride: (pos, ticketId) => request('POST', '/transport/ride', { ...pos, ticket_id: ticketId }),

  // Giai đoạn 8A — khu câu cá mới và ra khơi. Thời tiết, giá, vùng đã mở, thể lực, khối lượng do server kiểm tra
  zones: () => request('GET', '/zones'),
  seaBoard: () => request('GET', '/sea'),
  unlockSea: (pos, zone) => request('POST', `/sea/zones/${zone}/unlock`, pos),
  buyBoat: (pos, boat) => request('POST', `/sea/boats/${boat}/buy`, pos),
  startTrip: (pos, zone, boat, iceBox) => request('POST', '/sea/trips', { ...pos, zone, boat, ice_box: iceBox }),
  trip: () => request('GET', '/sea/trip', undefined, { background: true }),
  anchor: (pos, down) => request('POST', '/sea/trip/anchor', { ...pos, down }),
  endTrip: () => request('POST', '/sea/trip/return'),
  claimHold: (pos, how) => request('POST', '/sea/hold/claim', { ...pos, how }),

  // Giai đoạn 6C — balo và kho đồ ở nhà. Khối lượng, số ô, quyền mở kho do server kiểm tra
  upgradeBag: (pos) => request('POST', '/inventory/bag/upgrade', pos),
  storage: () => request('GET', '/storage'),
  storageTransfer: (containerId, direction, itemCode, quantity) =>
    request('POST', `/storage/${containerId}/transfer`, { direction, item_code: itemCode, quantity }),
  storeAll: (containerId) => request('POST', `/storage/${containerId}/store-all`),

  // Ao cá ở đảo nhà. Sức chứa, cá trong túi, độ lớn do server quyết
  jobs: () => request('GET', '/jobs'),
  startJob: (job, pos) => request('POST', `/jobs/${job}/start`, pos),
  finishJob: (shiftId, pos, drinks = []) => request('POST', `/jobs/shifts/${shiftId}/finish`, { ...pos, drinks }),
  cancelJob: (shiftId) => request('POST', `/jobs/shifts/${shiftId}/cancel`),
  pond: () => request('GET', '/pond'),
  pondRelease: (pos, itemCode) => request('POST', '/pond/release', { ...pos, item_code: itemCode }),
  pondTake: (pos, fishId) => request('POST', `/pond/${fishId}/take`, pos),
  pondFeed: (pos) => request('POST', '/pond/feed', pos),
  pondUpgrade: (pos, level) => request('POST', '/pond/upgrade', { ...pos, level }),
  pondRename: (fishId, name) => request('PUT', `/pond/${fishId}/name`, { name }),

  // Giai đoạn 4 — nhà ở & nội thất
  houseLots: () => request('GET', '/houses/lots'),
  buyHouse: (pos, lotIndex, templateId) => request('POST', '/houses/buy', { ...pos, lot_index: lotIndex, template_id: templateId }),
  upgradeHouse: (pos, templateId) => request('POST', '/houses/me/upgrade', { ...pos, template_id: templateId }),
  upgradePreview: (templateId) => request('GET', `/houses/me/upgrade-preview?template_id=${encodeURIComponent(templateId)}`),
  changeFloor: (floor) => request('POST', '/houses/me/floor', { floor }),
  useFixture: (id, itemCode = null) => request('POST', `/houses/me/fixtures/${id}/use`, { item_code: itemCode }),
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
  // Thông báo của quản trị viên và hộp quà
  news: () => request('GET', '/news', undefined, { background: true }),
  claimGift: (id) => request('POST', `/news/gifts/${id}/claim`),
  quests: () => request('GET', '/quests'),
  acceptQuest: (pos, id) => request('POST', `/quests/${id}/accept`, pos),
  claimQuest: (pos, id) => request('POST', `/quests/${id}/claim`, pos),
  achievements: () => request('GET', '/achievements'),
  leaderboard: (kind) => request('GET', `/leaderboards/${kind}`),
  online: () => request('GET', '/online'),

  // Trang cá nhân: người khác chỉ nhận phần công khai
  myProfile: () => request('GET', '/profiles/me'),
  profile: (characterId) => request('GET', `/profiles/${characterId}`),
  uploadAvatar: (image) => request('PUT', '/profiles/me/avatar', { image }, { timeoutMs: 20000 }),
  removeAvatar: () => request('DELETE', '/profiles/me/avatar'),
  saveProfile: (body) => request('PUT', '/profiles/me', body),
};
