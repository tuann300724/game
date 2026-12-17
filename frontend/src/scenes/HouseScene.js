// Cảnh bên trong nhà: đi lại, ngồi ghế/nằm giường, ánh sáng, chế độ trang trí (chủ nhà) và tham quan (khách).
import { api } from '../api/client.js';
import { audio } from '../systems/audio.js';
import { CHIBI_ORIGIN_Y, CHIBI_SCALE, REST_FACING, SLEEP_FRAME, breathe, ensureChibiTexture, idleFrame, lookOf, sitFrame } from '../systems/chibi.js';
import { sparkle } from '../systems/effects.js';
import { EnvironmentClock } from '../systems/environment.js';
import { FURN_SCALE, blanketTexture, fixtureDef, furnitureTexture, isTopDown } from '../systems/furnitureArt.js';
import { CanvasGestures } from '../systems/gestures.js';
import { cellsOf, floorPlan, footprint, roomAllows, roomName, validateLayout } from '../systems/houseRules.js';
import { MoveInput } from '../systems/input.js';
import { worldZoom } from '../systems/camera.js';
import { realtime } from '../systems/net.js';
import { vitals } from '../systems/vitals.js';
import { createVitalsChip } from '../ui/vitalsHud.js';
import { pixTexture } from '../systems/pixelKit.js';
import { RemotePlayers } from '../systems/remotePlayers.js';
import { MARGIN, doorPix, housePlanCanvas, lintelPix, railPix } from '../systems/roomArt.js';
import { music } from '../systems/music.js';
import { getSettings } from '../systems/settings.js';
import { isTouchDevice } from '../systems/joystick.js';
import { attachTeleport } from '../systems/teleport.js';
import { uiIcon } from '../systems/uiIcons.js';
import { createActionButton } from '../ui/actionButton.js';
import { createChat } from '../ui/chat.js';
import { createDecorDock, createLayoutSheet, createStorageSheet, createStyleSheet, iconButton } from '../ui/decorUI.js';
import { h, mountForScene } from '../ui/dom.js';
import { openCookPanel, openGuestbook } from '../ui/housePanels.js';
import { drawMinimap, openRoomPicker } from '../ui/housePlan.js';
import { closePanel, confirmPanel, isPanelOpen } from '../ui/panel.js';
import { openStoragePanel } from '../ui/storagePanel.js';
import { toast } from '../ui/toast.js';
import { openWardrobePanel } from '../ui/wardrobePanel.js';

const T = 32;
const SPEED = 120;
const BODY_HW = 7;
const BODY_HH = 4;
const WALK_ZOOM = 0.7; // thu cả tầng vừa màn hình mà nhỏ hơn mức này (so với cỡ nhân vật ngoài trời) thì lúc đi lại camera bám theo người
const LANDSCAPE_PHONE = '(orientation: landscape) and (max-height: 500px)'; // khớp với styles.css
const GREEN = 0x7fd8b9;
const RED = 0xff8a8a;
const fmt = new Intl.NumberFormat('vi-VN');

export class HouseScene extends Phaser.Scene {
  constructor() {
    super('House');
  }

  init(data) {
    this.houseId = data.houseId;
    this.own = Boolean(data.own);
    // Phaser dùng lại cùng một đối tượng scene mỗi lần vào nhà: reset mọi trạng thái của lần trước
    this.floor = 0;
    this.decorMode = false;
    this.holding = null;
    this.selected = null;
    this.outline = [];
    this.dock = null;
    this.sheet = null;
    this.saveState = null;
    this.topBar = null;
    this.pose = null;
    this.saving = false;
    this.blockedSet = null;
    this.layouts = null;
    this.serverStorage = null;
    this.floorBtn = null;
    this.likeBtn = null;
    this.decorBtn = null;
    this.info = null;
    this.lastPoint = null;
    this.fixed = null; // id thiết bị cố định đang chọn
    this.room = null;
    this.focus = null;
    this.overview = false;
    this.changing = false;
    this.warping = false;
    this.climbed = false;
    this.mapBtn = null;
    this.mapCell = null;
    this.remotes = null;
    this.hadGuests = false;
    this.planKeys = {};
  }

  create() {
    this.gameData = this.registry.get('gameData');
    this.catalog = Object.fromEntries(this.gameData.furniture.items.map((f) => [f.id, f]));
    this.housing = this.gameData.housing;
    this.ready = false;
    this.cameras.main.setBackgroundColor('#f3e6ef').setRoundPixels(true);
    this.loading = this.add.text(0, 0, 'Đang mở cửa…', { fontFamily: 'Quicksand, sans-serif', fontSize: '18px', color: '#c06c8c' });
    this.ui = mountForScene(this, h('div', { class: 'world-ui house-ui' }));
    this.env = new EnvironmentClock(this.gameData.environment);
    this.env.start();
    this.events.once('shutdown', () => {
      for (const [type, fn] of this.netListeners ?? []) realtime.removeEventListener(type, fn);
      this.env.stop();
      closePanel();
    });
    this.loadHouse().catch((err) => {
      toast(err.message || 'Không vào được nhà.', 'error');
      this.exit();
    });
  }

  /* ================= Tải dữ liệu ================= */
  async loadHouse() {
    const res = this.own ? await api.myHouse() : await api.viewHouse(this.houseId);
    if (!res.house) throw new Error('Bạn chưa có nhà.');
    this.loading.destroy();
    this.applyServer(res);
    for (const n of res.notifications ?? []) toast(n.message, 'success', 3500);
    this.buildStatic();
    this.buildPlayer();
    this.buildUI();
    this.renderAll();
    this.trackRoom();
    this.ready = true;
    this.bindRealtime();
  }

  /** Nhận trạng thái từ server làm bản gốc; bản nháp (work) là bản sao để chỉnh. */
  applyServer(res) {
    this.house = res.house;
    if (res.storage) this.serverStorage = { ...res.storage };
    if (res.layouts) this.layouts = res.layouts;
    this.template = this.gameData.housing.templates.find((t) => t.id === this.house.template_id);
    this.saved = {
      placed: Object.fromEntries(this.house.placed.filter((p) => p.layer !== 'garden').map((p) => [p.id, { ...p, key: p.id }])),
      interior: { ...this.house.interior },
      fixtures: { ...this.house.fixtures },
      storage: { ...(this.serverStorage ?? {}) },
      sold: {},
    };
    this.work = structuredClone(this.saved);
    this.undoStack = [];
    this.redoStack = [];
    this.newCounter = 0;
    this.floor = Math.min(this.floor ?? 0, this.template.floors.length - 1);
  }

  get plan() {
    return floorPlan(this.housing, this.template, this.floor);
  }

  get dirty() {
    return JSON.stringify(this.work) !== JSON.stringify(this.saved);
  }

  /* ================= Dựng cảnh ================= */
  buildStatic() {
    this.planImg = this.add.image(-MARGIN, -MARGIN, '__DEFAULT').setOrigin(0, 0).setDepth(-200);
    this.doormat = this.add.graphics().setDepth(-120);
    this.rain = this.add.graphics().setDepth(8e5 + 2);
    this.parts = []; // cửa, lan can, trời đêm ngoài ban công của tầng đang xem
    this.doors = [];
    this.grid = this.add.graphics().setDepth(-100).setVisible(false);
    this.highlight = this.add.graphics().setDepth(9e5);
    this.ghost = this.add.image(0, 0, '__DEFAULT').setVisible(false).setDepth(9e5 + 1).setAlpha(0.85);
    this.sizeTag = this.add.text(0, 0, '', { fontFamily: 'Quicksand, sans-serif', fontSize: '12px', fontStyle: 'bold', color: '#ffffff', backgroundColor: '#c06c8c', padding: { x: 4, y: 1 } })
      .setOrigin(1, 1).setDepth(9e5 + 2).setVisible(false);
    this.lightOverlay = this.add.rectangle(-20, -20, 10, 10, 0x000000, 0).setOrigin(0, 0).setDepth(8e5);
    this.sprites = new Map();
    this.fixtures = new Map();
    this.glows = [];
    this.buildFloor();

    this.fitCamera();
    this.scale.on('resize', this.fitCamera, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.fitCamera, this));
  }

  /** Dựng phần cố định của tầng đang xem: cỡ tầng, cửa phòng, lan can. */
  buildFloor() {
    const plan = this.plan;
    [this.roomW, this.roomH] = plan.grid.map((n) => n * T);
    this.lightOverlay.setSize(this.roomW + 40, this.roomH + 40);
    for (const p of this.parts) p.destroy();
    this.parts = [];
    const add = (x, y, key, build, depth) => {
      const img = this.add.image(x, y, pixTexture(this, key, build)).setOrigin(0, 0).setDepth(depth);
      this.parts.push(img);
      return img;
    };
    this.doors = plan.doors.map((d) => {
      const x = d.x * T;
      const y = d.y * T;
      for (const open of [false, true]) pixTexture(this, `rdoor_${d.dir}_${open}`, () => doorPix(d.dir, open));
      const door = { ...d, open: false, img: this.add.image(0, 0, `rdoor_${d.dir}_false`).setOrigin(0, 0) };
      this.parts.push(door.img);
      if (d.dir === 'h') {
        door.at = { x: x + T / 2, y: y - T };
        door.img.setPosition(x + 4, y - 50).setDepth(y - 1);
        door.lintel = add(x, y - plan.wallRows * T, 'rlintel', lintelPix, y);
      } else {
        door.at = { x, y: y + T / 2 };
        door.img.setPosition(x - 3, y).setDepth(y + T);
      }
      return door;
    });
    for (const r of plan.rooms.filter((x) => x.type === 'balcony')) {
      const [x, y, w, rh] = r.rect.map((n) => n * T);
      // Cửa ra vào ở hiên: lan can chừa một ô
      const gap = this.floor === 0 && plan.ownerAt(...this.template.exit) === r ? this.template.exit[0] * T : null;
      for (const [a, b] of gap === null ? [[x, x + w]] : [[x, gap], [gap + T, x + w]]) {
        if (b > a) add(a, y + rh - 14, `rrail_${b - a}`, () => railPix(b - a), y + rh + 1);
      }
      const sky = this.add.rectangle(x, y, w, rh, 0x1d2257, 1).setOrigin(0, 0).setDepth(8e5 + 1).setAlpha(0);
      sky.setData('sky', true);
      this.parts.push(sky);
    }
  }

  /** Canh phòng vừa khoảng trống giữa các thanh giao diện, phóng theo số nguyên (dư nhiều thì nấc 0,5) để pixel nét. */
  fitCamera() {
    const { width, height } = this.scale;
    const box = { left: 0, top: 120, right: width, bottom: height - 100 };
    const top = this.topBar?.getBoundingClientRect();
    if (top?.width) {
      const dock = this.dock?.el.getBoundingClientRect();
      if (window.matchMedia(LANDSCAPE_PHONE).matches) {
        // Điện thoại nằm ngang: thanh công cụ ở hai bên, phòng dùng trọn chiều cao
        Object.assign(box, { left: top.right, top: 0, right: dock ? dock.left : width - 110, bottom: height });
      } else {
        box.top = top.bottom + 4;
        box.bottom = dock ? dock.top - 4 : height - (document.body.classList.contains('has-joystick') ? 128 : 100);
      }
    }
    let zoom = Math.min((box.right - box.left) / (this.roomW + 24), (box.bottom - box.top) / (this.roomH + 24), 4);
    zoom = zoom >= 0.95 ? Math.max(1, Math.floor((zoom + 0.02) * 2) / 2) : Math.max(zoom, 0.3);
    const walk = worldZoom(width, height);
    this.fit = { box, zoom, walk };
    this.view = {
      zoom,
      x: (box.left + box.right - this.roomW * zoom) / 2,
      y: (box.top + box.bottom - this.roomH * zoom) / 2,
    };
    this.focus = null;
    this.following = !this.decorMode && !this.overview && zoom < walk * WALK_ZOOM;
    if (this.following) this.follow(walk);
    else this.applyView(false);
  }

  /** Nhà lớn hơn màn hình: giữ nhân vật ở giữa khung nhìn. */
  follow(zoom = this.view.zoom) {
    const { box } = this.fit;
    const c = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
    const at = this.pos ?? { x: this.roomW / 2, y: this.roomH / 2 };
    this.view = { zoom, x: c.x - at.x * zoom, y: c.y - at.y * zoom };
    this.moveView(1, c, 0, 0);
  }

  /** Phóng vừa một phòng. */
  zoomRoom(room) {
    const { box } = this.fit;
    const [x, y, w, rh] = room.rect;
    const top = y - this.plan.wallRows;
    const zoom = Math.min((box.right - box.left) / (w * T + 24), (box.bottom - box.top) / ((y + rh - top) * T + 24), 4);
    const snapped = Math.max(this.fit.zoom, zoom >= 1 ? Math.floor(zoom * 2) / 2 : zoom);
    const c = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
    this.view = { zoom: snapped, x: c.x - (x + w / 2) * T * snapped, y: c.y - ((top + y + rh) / 2) * T * snapped };
    this.moveView(1, c, 0, 0);
    this.focus = room;
    this.following = false;
    this.refreshMap();
  }

  async pickRoom(floor, room) {
    if (floor !== this.floor) {
      if (this.decorMode) this.switchFloor(floor);
      else await this.climb(floor);
    }
    if (floor === this.floor) this.zoomRoom(room);
  }

  /** Phóng theo tỉ lệ quanh điểm at rồi dời (dx, dy) px màn hình. */
  moveView(ratio, at, dx, dy) {
    const v = this.view;
    const zoom = Phaser.Math.Clamp(v.zoom * ratio, this.fit.zoom, Math.max(4, this.fit.zoom));
    const k = zoom / v.zoom;
    const { box } = this.fit;
    // Giữ phòng phủ khung nhìn; chiều nào phòng nhỏ hơn khung thì canh giữa
    const keep = (pos, size, lo, hi) => (size <= hi - lo ? (lo + hi - size) / 2 : Phaser.Math.Clamp(pos, hi - size - 12 * zoom, lo + 12 * zoom));
    this.view = {
      zoom,
      x: keep(at.x - (at.x - v.x) * k + dx, this.roomW * zoom, box.left, box.right),
      y: keep(at.y - (at.y - v.y) * k + dy, this.roomH * zoom, box.top, box.bottom),
    };
    this.applyView(zoom > this.fit.zoom + 0.01);
  }

  applyView(moved) {
    const v = this.view;
    v.x = Math.round(v.x);
    v.y = Math.round(v.y);
    const { width, height } = this.scale;
    this.cameras.main.setZoom(v.zoom).centerOn((width / 2 - v.x) / v.zoom, (height / 2 - v.y) / v.zoom);
    this.sizeTag.setScale(1 / v.zoom);
    this.ui.classList.toggle('zoomed', moved);
  }

  buildPlayer() {
    const ch = this.registry.get('character');
    this.textureKey = ensureChibiTexture(this, lookOf(ch, vitals.mood, vitals.heavy));
    const [dx, dy] = this.template.exit;
    this.pos = { x: dx * T + T / 2, y: dy * T + T / 2 };
    this.facing = 'up';
    this.pose = null;
    this.player = breathe(this.add.sprite(this.pos.x, this.pos.y, this.textureKey, idleFrame('up')).setOrigin(0.5, CHIBI_ORIGIN_Y).setScale(CHIBI_SCALE));
    this.zzz = null;
    const onVitals = () => this.refreshLook();
    vitals.addEventListener('change', onVitals);
    this.events.once('shutdown', () => vitals.removeEventListener('change', onVitals));
  }

  /** Túi nặng/nhẹ hay tình trạng sức khỏe vừa đổi: thay dáng đi và nét mặt. */
  refreshLook() {
    const key = ensureChibiTexture(this, lookOf(this.registry.get('character'), vitals.mood, vitals.heavy));
    if (key === this.textureKey) return;
    this.textureKey = key;
    this.player.stop();
    this.player.setTexture(key, this.poseFrame());
  }

  /* ================= Vẽ phòng & đồ ================= */
  roomTextures() {
    const hs = this.housing;
    const fs = hs.floor_styles.find((s) => s.id === this.work.interior.floor_style) ?? hs.floor_styles[0];
    const wp = hs.wallpapers.find((s) => s.id === this.work.interior.wallpaper) ?? hs.wallpapers[0];
    const key = `plan_${this.template.id}_${this.floor}_${fs.id}_${wp.id}`;
    if (!this.textures.exists(key)) {
      const styles = (r) => ({ floor: hs.room_types[r.type].floor ?? fs, wall: hs.room_types[r.type].wall ?? wp });
      this.textures.addCanvas(key, housePlanCanvas(this.plan, styles)).setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
    // Ảnh cả tầng khá to: chỉ giữ ảnh đang dùng của mỗi tầng
    const old = this.planKeys[this.floor];
    this.planImg.setTexture(key);
    if (old && old !== key && this.textures.exists(old)) this.textures.remove(old);
    this.planKeys[this.floor] = key;
  }

  renderAll() {
    this.blockedSet = null; // vị trí đồ đổi -> tính lại ô bị chặn
    this.roomTextures();
    for (const s of this.sprites.values()) s.destroy();
    this.sprites.clear();
    for (const g of this.glows) g.destroy();
    this.glows = [];
    for (const spec of Object.values(this.work.placed)) {
      if (spec.floor !== this.floor) continue;
      const spr = this.makeSprite(spec);
      this.sprites.set(String(spec.key), spr);
    }
    for (const s of this.fixtures.values()) s.destroy();
    this.fixtures.clear();
    for (const f of this.plan.fixtures) {
      const def = fixtureDef(this.housing, f, this.work.fixtures[f.id], this.floor);
      const [w, d] = def.size;
      const flat = f.type === 'stairs';
      this.fixtures.set(f.id, this.add.image((f.x + w / 2) * T, (f.y + d) * T - (flat ? 0 : 2), furnitureTexture(this, def))
        .setOrigin(0.5, 1).setDepth(flat ? -95 : (f.y + d) * T).setData('fixture', f));
    }
    // Thảm chùi chân và ngưỡng cửa ra vào
    const [dx, dy] = this.template.exit;
    this.doormat.clear();
    if (this.floor === 0) {
      this.doormat.fillStyle(0xe8c9a0, 1).fillRect(dx * T, (dy + 1) * T, T, MARGIN);
      this.doormat.fillStyle(0xffb3c7, 0.9).fillRoundedRect(dx * T + 3, dy * T + 8, T - 6, T - 12, 5);
    }
    this.updateLighting();
    this.drawSelection();
    this.refreshUI();
  }

  /** Tọa độ pixel của một spec (gốc + depth). */
  placement(spec, def) {
    const [fw, fh] = footprint(def, spec.rotation);
    if (spec.layer === 'wall') return { x: spec.x * T, y: spec.y * T, ox: 0, oy: 0, depth: -50, angle: 0 };
    const left = spec.x * T;
    const top = spec.y * T;
    if (isTopDown(def)) {
      return {
        x: left + (fw * T) / 2,
        y: top + (fh * T) / 2,
        ox: 0.5,
        oy: 0.5,
        depth: spec.layer === 'rug' ? -90 + spec.y * 0.01 : top + fh * T - 2,
        angle: spec.rotation * 90,
      };
    }
    const lift = spec.layer === 'top' ? 12 : 0;
    return { x: left + (fw * T) / 2, y: top + fh * T - 2 - lift, ox: 0.5, oy: 1, depth: top + fh * T + (spec.layer === 'top' ? 1 : 0), angle: 0 };
  }

  makeSprite(spec) {
    const def = this.catalog[spec.furniture_id];
    const p = this.placement(spec, def);
    const img = this.add.image(p.x, p.y, furnitureTexture(this, def)).setOrigin(p.ox, p.oy).setScale(FURN_SCALE).setAngle(p.angle).setDepth(p.depth);
    img.setData('key', spec.key);
    if (def.light) {
      const glow = this.add.circle(p.x + (spec.layer === 'wall' ? 16 : 0), spec.layer === 'wall' ? p.y + 16 : p.y - 20, 34, 0xffd98a, 0.0).setDepth(8e5 + 1).setBlendMode(Phaser.BlendModes.ADD);
      this.glows.push(glow);
    }
    return img;
  }

  updateLighting() {
    const hs = this.gameData.housing;
    const interior = this.work.interior;
    const preset = hs.lighting.find((l) => l.id === interior.lighting) ?? hs.lighting[0];
    const phase = this.env.ready ? this.env.phase() : { alpha: 0 };
    if (this.env.ready) music.setPhase(phase.id);
    let color = Phaser.Display.Color.HexStringToColor(preset.tint).color;
    let alpha = preset.alpha;
    if (!interior.lights_on) {
      color = 0x1d2257;
      alpha = Math.max(hs.lights_off_alpha * (0.4 + phase.alpha), 0.2);
    }
    this.lightOverlay.setFillStyle(color, 1).setAlpha(alpha);
    const glowAlpha = interior.lights_on ? 0.06 + phase.alpha * 0.6 : 0;
    for (const g of this.glows) g.setFillStyle(0xffd98a, glowAlpha);
    for (const p of this.parts) if (p.getData('sky')) p.setAlpha(phase.alpha * 0.8);
  }

  /* ================= Giao diện DOM ================= */
  buildUI() {
    this.info = h('div', { class: 'house-info' });
    const tool = (icon, label, fn, title) => iconButton(icon, label, fn, { cls: 'house-btn', title });
    this.undoBtn = tool('undo', 'Hoàn tác', () => this.undo(), 'Hoàn tác (Ctrl+Z)');
    this.redoBtn = tool('redo', 'Làm lại', () => this.redo(), 'Làm lại (Ctrl+Y)');
    this.history = h('div', { class: 'house-history' }, this.undoBtn, this.redoBtn);
    const actions = h('div', { class: 'house-actions' });
    const floors = this.template.floors.length;
    this.mapBtn = tool('fit', 'Phòng', () => openRoomPicker(this.housing, this.template, this.floor, this.focus ?? this.room, (f, r) => this.pickRoom(f, r)), 'Sơ đồ phòng');
    this.mapBtn.firstChild.replaceWith(h('canvas', { class: 'house-map', width: 36, height: 36, 'aria-hidden': 'true' }));
    actions.append(this.mapBtn);
    if (floors > 1) {
      this.floorBtn = tool('stairs', 'Tầng', () => {
        const next = (this.floor + 1) % floors;
        if (this.decorMode) this.switchFloor(next);
        else this.climb(next);
      }, 'Đổi tầng');
      actions.append(this.floorBtn);
    }
    if (this.own) {
      this.decorBtn = tool('edit', 'Trang trí', () => (this.decorMode ? this.leaveDecor() : this.enterDecor()));
      actions.append(this.decorBtn, tool('lamp', 'Đèn', () => this.toggleLights(), 'Bật/tắt đèn'));
    } else {
      this.likeBtn = tool('like', 'Thích', () => this.toggleLike());
      actions.append(this.likeBtn);
    }
    this.bookBtn = tool('book', 'Sổ', () => openGuestbook(this.house.id, true), 'Sổ lưu bút');
    actions.append(this.bookBtn,
      tool('door', 'Ra ngoài', () => this.tryExit()));
    this.topBar = h('div', { class: 'house-top' },
      h('div', { class: 'house-title' }, this.info, createVitalsChip(this.gameData)), this.history, actions);
    this.fitBtn = iconButton('fit', 'Vừa khung', () => {
      this.overview = true; // người chơi muốn nhìn cả tầng: giữ vậy tới khi ra khỏi nhà
      this.fitCamera();
    }, { cls: 'house-btn house-fit' });
    attachTeleport(this, {
      mount: (el) => actions.prepend(el),
      blocked: () => (this.decorMode && 'Đang trang trí nhà, lưu hoặc hủy xong rồi đi nhé.') || ((this.changing || !this.ready) && 'Đang đi cầu thang, đợi chút nhé.'),
      onStart: () => {
        if (this.pose) this.standUp();
        this.warping = true;
      },
      onFail: () => {
        this.warping = false;
      },
    });
    this.ui.append(this.topBar, this.fitBtn);

    this.moveInput = new MoveInput(this, this.ui);
    this.actionButton = createActionButton({ onPress: () => this.doAction(), keyHint: !isTouchDevice() });
    this.ui.append(this.actionButton.el);
    this.chat = createChat({
      maxLength: this.gameData.realtime.chat.max_length,
      isTouch: isTouchDevice(),
      onSend: (text) => {
        if (!realtime.send({ type: 'chat', text })) this.chat.system('Chưa kết nối được máy chủ chat, thử lại sau nhé.');
      },
    });
    this.chat.setRoom('Trong nhà');
    this.chat.el.hidden = this.own; // nhà mình: chỉ hiện khi có khách
    this.ui.append(this.chat.el);
    this.events.once('shutdown', () => this.chat.destroy());

    const typing = () => isPanelOpen() || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '');
    const key = (name, fn) => this.input.keyboard.on(`keydown-${name}`, (e) => !typing() && fn(e));
    const decorKey = (name, fn) => key(name, (e) => this.decorMode && !this.saving && fn(e));
    key('E', () => this.doAction());
    key('SPACE', () => this.doAction());
    decorKey('R', () => this.rotateCurrent());
    decorKey('DELETE', () => this.storeSelected());
    decorKey('ESC', () => this.deselect());
    decorKey('Z', (e) => (e.ctrlKey || e.metaKey) && (e.shiftKey ? this.redo() : this.undo()));
    decorKey('Y', (e) => (e.ctrlKey || e.metaKey) && this.redo());
    this.input.mouse?.disableContextMenu();

    this.gestures = new CanvasGestures(this.game.canvas, this.gestureHandlers());
    // Thanh trên/dưới đổi cỡ (xuống dòng, đổi chế độ, xoay máy) thì canh lại phòng vào khoảng trống còn lại
    this.uiWatch = new ResizeObserver(() => this.fitCamera());
    this.uiWatch.observe(this.topBar);
    // Đóng/tải lại trang khi còn thay đổi chưa lưu: trình duyệt hỏi lại
    const guard = (e) => this.decorMode && this.dirty && e.preventDefault();
    window.addEventListener('beforeunload', guard);
    document.body.classList.add('in-house');
    this.events.once('shutdown', () => {
      this.gestures.destroy();
      this.uiWatch.disconnect();
      window.removeEventListener('beforeunload', guard);
      document.body.classList.remove('in-house');
    });
  }

  refreshUI() {
    if (!this.info) return;
    const title = this.house.exterior.sign_text || `Nhà của ${this.house.owner_name}`;
    const place = this.template.floors.length > 1 ? this.template.floors[this.floor].name : 'Trong nhà';
    const count = `${Object.keys(this.work.placed).length}/${this.template.furniture_limit} món`;
    const save = { saving: 'Đang lưu…', saved: 'Đã lưu ✓', error: 'Lỗi, chưa lưu được' }[this.saveState];
    const idle = this.decorMode
      ? `${place} · ${count}${this.dirty ? ' · chưa lưu' : ''}`
      : `${this.room ? roomName(this.housing, this.room) : 'Trong nhà'}${this.template.floors.length > 1 ? ` · ${place}` : ''} · ✨${fmt.format(this.house.beauty_score)} ❤️${this.house.likes}`;
    this.info.replaceChildren(h('b', {}, title), h('span', { role: 'status', dataset: { state: this.saveState ?? '' } }, save ?? idle));
    this.floorBtn?.setLabel(`Tầng ${this.floor + 1}`, `Đổi tầng (đang ở tầng ${this.floor + 1}/${this.template.floors.length})`);
    this.bookBtn.hidden = this.decorMode; // nhường chỗ cho hoàn tác/làm lại
    this.likeBtn?.setLabel(this.house.liked_by_me ? 'Đã thích' : 'Thích');
    this.history.hidden = !this.decorMode;
    this.undoBtn.disabled = !this.undoStack.length;
    this.redoBtn.disabled = !this.redoStack.length;
    this.ui.classList.toggle('decorating', this.decorMode);
    this.ui.classList.toggle('is-saving', this.saving);
    this.ui.classList.toggle('sheet-open', Boolean(this.sheet));
    const held = this.holding ?? this.work.placed[this.selected];
    const def = held && this.catalog[held.furniture_id];
    this.dock?.update({
      item: this.fixed ? { fixed: true } : def ? {
        placed: !this.holding,
        rotatable: def.rotatable,
        spare: (this.work.storage[def.id] ?? 0) > 0,
        price: this.sellPrice(def),
      } : null,
      dirty: this.dirty,
      saving: this.saving,
      sheet: this.sheet?.kind,
    });
    this.sheet?.render();
  }

  switchFloor(f) {
    this.floor = f;
    this.deselect();
    this.buildFloor();
    this.renderAll();
    this.drawGrid();
    this.fitCamera();
    this.trackRoom();
    toast(this.template.floors[f].name, 'info', 1200);
  }

  /** Lên/xuống cầu thang: mờ màn hình, server đặt nhân vật ở chân thang tầng kia. */
  async climb(f) {
    if (this.changing || f === this.floor) return;
    if (this.pose) this.standUp();
    this.changing = true;
    this.climbed = true;
    this.player.stop();
    this.cameras.main.fadeOut(160, 58, 33, 72);
    [196, 247, 294].forEach((hz, i) => audio.tone(f > this.floor ? hz : 490 - hz, 0.08, { type: 'triangle', volume: 0.12, delay: i * 0.07 }));
    try {
      const [res] = await Promise.all([api.changeFloor(f), new Promise((done) => { setTimeout(done, 170); })]);
      if (!this.scene.isActive()) return;
      this.pos = { x: res.x, y: res.y };
      this.facing = 'down';
      this.player.setFrame(idleFrame('down')).setPosition(this.pos.x, this.pos.y);
      this.lastSent = null;
      this.switchFloor(f);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      this.changing = false;
      if (this.scene.isActive()) this.cameras.main.fadeIn(200, 58, 33, 72);
    }
  }

  /** Phòng đang đứng + chấm vị trí trên minimap. */
  trackRoom() {
    const room = this.plan.ownerAt(Math.floor(this.pos.x / T), Math.floor(this.pos.y / T));
    const cell = `${this.floor}|${Math.floor(this.pos.x / T)},${Math.floor(this.pos.y / T)}`;
    if (cell !== this.mapCell) {
      this.mapCell = cell;
      this.refreshMap();
    }
    if (room === this.room) return;
    this.room = room;
    this.refreshUI();
  }

  refreshMap() {
    const map = this.mapBtn?.querySelector('canvas');
    if (map) drawMinimap(map, this.plan, { me: this.decorMode ? null : { x: this.pos.x / T, y: this.pos.y / T }, active: this.focus });
  }

  /** Cửa phòng tự mở khi có người lại gần; thanh trên cửa mờ đi khi người ở dưới. */
  updateDoors() {
    for (const d of this.doors) {
      const dx = Math.abs(this.pos.x - d.at.x);
      const dy = Math.abs(this.pos.y - d.at.y);
      const open = this.decorMode || (d.dir === 'h' ? dx < 22 && dy < 56 : dx < 34 && dy < 26);
      if (open !== d.open) {
        d.open = open;
        d.img.setTexture(`rdoor_${d.dir}_${open}`);
        if (!this.decorMode) audio.tone(open ? 330 : 220, 0.05, { type: 'triangle', volume: 0.06 });
      }
      d.lintel?.setAlpha(!this.decorMode && dx < 16 && dy < 40 ? 0.35 : 1);
    }
  }

  /** Mưa rơi ngoài ban công. */
  drawRain(time) {
    this.rain.clear();
    if (!this.env.ready || this.env.weather().id !== 'rain') return;
    this.rain.lineStyle(1, 0xbfe3ff, 0.8);
    for (const r of this.plan.rooms) {
      if (r.type !== 'balcony') continue;
      const [x, y, w, rh] = r.rect.map((n) => n * T);
      const n = Math.round((w * rh) / 700);
      for (let i = 0; i < n; i++) {
        const px = x + ((i * 71) % w);
        const py = y + ((time * 0.35 + i * 137) % rh);
        this.rain.lineBetween(px, py, px - 2, Math.min(py + 8, y + rh));
      }
    }
  }

  async toggleLike() {
    try {
      const res = await api.like(this.house.id, !this.house.liked_by_me);
      this.house.liked_by_me = res.liked;
      this.house.likes = res.likes;
      if (res.liked) {
        audio.success();
        sparkle(this, this.pos.x, this.pos.y - 30);
      }
      this.refreshUI();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async toggleLights() {
    if (this.decorMode) {
      this.pushUndo();
      this.work.interior.lights_on = !this.work.interior.lights_on;
      this.updateLighting();
      this.refreshUI();
      return;
    }
    try {
      const next = !this.saved.interior.lights_on;
      const res = await api.saveInterior({ ops: [], lights_on: next });
      this.applyServer(res);
      this.renderAll();
      audio.click();
      toast(next ? 'Đã bật đèn 💡' : 'Đã tắt đèn 🌙', 'info', 1500);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  /* ================= Đi lại, ngồi, nằm ================= */
  blockedCells() {
    const set = new Set();
    for (const spec of Object.values(this.work.placed)) {
      if (spec.floor !== this.floor || spec.layer !== 'floor') continue;
      const def = this.catalog[spec.furniture_id];
      if (def.placement === 'tabletop') continue; // đồ nhỏ để dưới sàn: đi qua được
      for (const [cx, cy] of cellsOf(spec, def)) set.add(`${cx},${cy}`);
    }
    return set;
  }

  /** Cả bốn góc chân phải ở ô đi được, và không vắt qua vách giữa hai phòng (trừ ngay cửa). */
  canStand(x, y, blocked) {
    const plan = this.plan;
    const cell = (px, py) => [Math.floor(px / T), Math.floor(py / T)];
    const ok = ([cx, cy]) => (plan.floor.has(`${cx},${cy}`) || plan.passage.has(`${cx},${cy}`)) && !plan.fixed.has(`${cx},${cy}`) && !blocked.has(`${cx},${cy}`);
    return [y - BODY_HH, y + BODY_HH].every((py) => {
      const a = cell(x - BODY_HW, py);
      const b = cell(x + BODY_HW, py);
      if (!ok(a) || !ok(b)) return false;
      const [ra, rb] = [plan.ownerAt(...a), plan.ownerAt(...b)];
      return ra === rb || plan.joined(ra, rb) || plan.doors.some((d) => d.dir === 'v' && d.x === b[0] && d.y === b[1]);
    });
  }

  update(time, delta) {
    if (!this.ready) return;
    if (time > (this.lightAt ?? 0)) {
      this.lightAt = time + 1000;
      this.updateLighting();
    }
    this.updateGuests();
    this.drawRain(time);
    this.updateDoors();
    if (time > (this.sendAt ?? 0)) {
      this.sendAt = time + 1000 / this.gameData.realtime.client_send_hz;
      this.sendState();
    }
    if (this.decorMode || this.changing) return;
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '');
    const v = isPanelOpen() || typing ? { x: 0, y: 0 } : this.moveInput.vector();
    const moving = v.x !== 0 || v.y !== 0;
    if (moving && this.pose) this.standUp();
    const dt = Math.min(delta, 50) / 1000;
    if (moving) {
      const blocked = this.blockedSet ?? (this.blockedSet = this.blockedCells());
      const nx = this.pos.x + v.x * SPEED * vitals.speed * dt;
      const ny = this.pos.y + v.y * SPEED * vitals.speed * dt;
      if (this.canStand(nx, this.pos.y, blocked)) this.pos.x = nx;
      if (this.canStand(this.pos.x, ny, blocked)) this.pos.y = ny;
      this.facing = Math.abs(v.x) > Math.abs(v.y) ? (v.x > 0 ? 'right' : 'left') : v.y > 0 ? 'down' : 'up';
      const anim = `${this.textureKey}_walk_${this.facing}`;
      if (this.player.anims.currentAnim?.key !== anim || !this.player.anims.isPlaying) this.player.play(anim);
    } else if (this.player.anims.isPlaying) {
      this.player.stop();
      this.player.setFrame(idleFrame(this.facing));
    }
    if (!this.pose) this.player.setPosition(this.pos.x, this.pos.y).setDepth(this.pos.y);
    if (moving) {
      this.trackRoom();
      if (this.fit.zoom < this.fit.walk * WALK_ZOOM || this.focus) {
        this.focus = null;
        this.follow();
      }
    }
    // Bước vào cầu thang; phải thả hướng lên rồi mới đi thang lần nữa để không chạy qua chạy lại
    if (v.y > -0.3) this.climbed = false;
    else if (!this.climbed) {
      const step = this.stairsHere();
      if (step && this.pos.y - (step.y + 2) * T < BODY_HH + 4) this.climb(step.to);
    }
    if (time > (this.actionAt ?? 0)) {
      this.actionAt = time + 150;
      this.currentAction = this.findAction();
      this.actionButton.set(isPanelOpen() ? null : this.currentAction);
    }
  }

  findAction() {
    if (this.pose) return { kind: 'stand', icon: '🧍', label: 'Đứng dậy' };
    const [dx, dy] = this.template.exit;
    const cx = Math.floor(this.pos.x / T);
    const cy = Math.floor(this.pos.y / T);
    if (this.floor === 0 && cx === dx && cy === dy) return { kind: 'exit', icon: '🚪', label: 'Ra ngoài' };
    const step = this.stairsHere();
    if (step) return this.stairsAction(step);
    let best = this.deviceNear();
    for (const spec of Object.values(this.work.placed)) {
      if (spec.floor !== this.floor) continue;
      const def = this.catalog[spec.furniture_id];
      if (!def.interact || (['storage', 'wardrobe'].includes(def.interact) && !this.own)) continue; // kho, tủ quần áo chỉ chủ nhà mở được
      const p = this.placement(spec, def);
      const [fw, fh] = footprint(def, spec.rotation);
      const cxp = spec.x * T + (fw * T) / 2;
      const cyp = spec.y * T + (fh * T) / 2;
      const d = Math.hypot(this.pos.x - cxp, this.pos.y - cyp) - Math.max(fw, fh) * 12;
      if (d < 26 && (!best || d < best.d)) best = { d, spec, def, p };
    }
    if (best?.fixture) return { kind: 'device', icon: best.type.icon, label: best.type.label, fixture: best.fixture, type: best.type };
    if (best) {
      if (best.def.interact === 'storage') return { kind: 'storage', icon: '📦', label: `Mở ${best.def.name.toLowerCase()}`, spec: best.spec };
      if (best.def.interact === 'wardrobe') return { kind: 'wardrobe', icon: '👕', label: 'Thay đồ', spec: best.spec };
      return best.def.interact === 'sit'
        ? { kind: 'sit', icon: '🪑', label: `Ngồi ${best.def.name.toLowerCase()}`, spec: best.spec }
        : { kind: 'sleep', icon: '😴', label: `Nằm ${best.def.name.toLowerCase()}`, spec: best.spec };
    }
    return null;
  }

  /** Cầu thang có chân thang đúng ô đang đứng. */
  stairsHere() {
    const [cx, cy] = [Math.floor(this.pos.x / T), Math.floor(this.pos.y / T)];
    return this.plan.fixtures.find((f) => f.type === 'stairs' && f.x === cx && f.y + 2 === cy) ?? null;
  }

  stairsAction(f) {
    return { kind: 'stairs', icon: f.to > this.floor ? '⬆️' : '⬇️', label: `${f.to > this.floor ? 'Lên' : 'Xuống'} ${this.template.floors[f.to].name.toLowerCase()}`, fixture: f };
  }

  /** Thiết bị dùng được gần nhất (chỉ chủ nhà). */
  deviceNear() {
    let best = null;
    for (const f of this.own ? this.plan.fixtures : []) {
      const type = this.housing.fixture_types[f.type];
      if (!type.use) continue;
      const [w, d] = type.size;
      const away = Math.hypot(this.pos.x - (f.x + w / 2) * T, this.pos.y - (f.y + d / 2) * T) - w * 12;
      if (away < 26 && (!best || away < best.d)) best = { d: away, fixture: f, type };
    }
    return best;
  }

  async useDevice({ fixture, type }, itemCode = null) {
    if (type.use.cooks && !itemCode) {
      openCookPanel(this.gameData, (code) => this.useDevice({ fixture, type }, code));
      return;
    }
    try {
      this.sendState(); // server tính khoảng cách theo vị trí mới nhất
      const res = await api.useFixture(fixture.id, itemCode);
      vitals.set(res.vitals);
      audio.success();
      if (this.scene.isActive()) this.steam(fixture, type);
      toast(res.message, 'success', 3200);
    } catch (err) {
      toast(err.message, err.code === 'DEVICE_COOLDOWN' ? 'info' : 'error', 2600);
    }
  }

  /** Hơi nước bốc lên từ thiết bị vừa dùng. */
  steam(f, type) {
    for (let i = 0; i < 9; i++) {
      const puff = this.add.circle((f.x + Math.random() * type.size[0]) * T, f.y * T + 6, 4 + Math.random() * 4, 0xffffff, 0.75).setDepth(9e4);
      this.tweens.add({ targets: puff, y: puff.y - 34 - Math.random() * 18, alpha: 0, scale: 1.8, delay: i * 110, duration: 900, onComplete: () => puff.destroy() });
    }
  }

  doAction() {
    if (!this.ready || this.decorMode || this.changing || isPanelOpen()) return;
    const a = this.findAction();
    if (!a) return;
    if (a.kind === 'exit') this.tryExit();
    else if (a.kind === 'stand') this.standUp();
    else if (a.kind === 'stairs') this.climb(a.fixture.to);
    else if (a.kind === 'device') this.useDevice(a);
    else if (a.kind === 'storage') openStoragePanel(this.gameData, a.spec.id);
    else if (a.kind === 'wardrobe') {
      openWardrobePanel(this.gameData, this.catalog[a.spec.furniture_id].name, {
        character: () => this.registry.get('character'),
        onWorn: (ch) => {
          this.registry.set('character', { held: this.registry.get('character').held, ...ch });
          vitals.set(ch.vitals);
          this.refreshLook();
        },
      });
    } else if (a.kind === 'sit' || a.kind === 'sleep') this.useFurniture(a.kind, a.spec);
  }

  useFurniture(kind, spec) {
    const def = this.catalog[spec.furniture_id];
    const [fw, fh] = footprint(def, spec.rotation);
    const left = spec.x * T;
    const top = spec.y * T;
    this.standPos = { ...this.pos };
    this.facing = REST_FACING[spec.rotation];
    this.pose = kind;
    this.player.stop();
    this.player.setFrame(this.poseFrame());
    if (kind === 'sit') {
      // Ngồi giữa chỗ gần mình nhất; ghế dài xoay dọc thì các chỗ xếp theo chiều dọc
      const slot = (n, at) => 10 + (Math.min(Math.max(Math.floor(at / T), 0), n - 1) + 0.5) * ((n * T - 20) / n); // tay vịn 10px mỗi bên
      const x = left + slot(fw, this.pos.x - left) + { down: 0, up: 0, left: 1, right: -1 }[this.facing];
      const y = top + slot(fh, this.pos.y - top) + (this.facing === 'up' ? 8 : 10);
      this.player.setPosition(x, y).setDepth(top + fh * T + 1);
      audio.pop();
    } else {
      // Nằm: đầu trên gối, vai chạm mép chăn, chăn phồng lên theo người; xoay cùng chiều với giường
      const bx = left + (fw * T) / 2;
      const by = top + (fh * T) / 2;
      const angle = spec.rotation * 90;
      const depth = top + fh * T;
      const at = (dy) => [bx - Math.round(Math.sin(Phaser.Math.DegToRad(angle))) * dy, by + Math.round(Math.cos(Phaser.Math.DegToRad(angle))) * dy];
      this.player.setAngle(angle).setPosition(...at(2)).setDepth(depth);
      this.blanket = this.add.image(...at(14), blanketTexture(this, def)).setAngle(angle).setDepth(depth + 1);
      const [hx, hy] = at(-27);
      this.zzz = this.add.text(hx + 14, hy - 12, 'Z z z', { fontFamily: 'Quicksand, sans-serif', fontSize: '12px', fontStyle: 'bold', color: '#8a76c4' })
        .setDepth(1e6).setResolution(2);
      this.tweens.add({ targets: this.zzz, y: hy - 24, alpha: { from: 1, to: 0.2 }, duration: 1400, repeat: -1 });
      audio.tone(392, 0.4, { type: 'sine', volume: 0.15, slideTo: 262 });
    }
    vitals.rest(kind).then((res) => toast(res.message, 'success', 2400)).catch((err) => toast(err.message, 'error'));
  }

  /** Khung hình đứng yên theo tư thế hiện tại. */
  poseFrame() {
    if (this.pose === 'sleep') return SLEEP_FRAME;
    return this.pose === 'sit' ? sitFrame(this.facing) : idleFrame(this.facing);
  }

  standUp() {
    this.pose = null;
    this.player.setAngle(0).setFrame(this.poseFrame());
    this.blanket?.destroy();
    this.blanket = null;
    this.zzz?.destroy();
    this.zzz = null;
    if (this.standPos) this.pos = { ...this.standPos };
    vitals.rest('idle').catch(() => {});
    this.player.setPosition(this.pos.x, this.pos.y).setDepth(this.pos.y);
  }

  async tryExit() {
    if (await this.confirmDiscard()) this.exit();
  }

  /* ================= Realtime trong nhà ================= */
  bindRealtime() {
    this.remotes = new RemotePlayers(this, {
      delayMs: this.gameData.realtime.interpolation_delay_ms,
      bubbleSeconds: this.gameData.realtime.chat.bubble_seconds,
      showBubbles: () => getSettings().showBubbles,
      showNames: () => getSettings().showNames,
    });
    this.netListeners = [];
    const on = (type, fn) => {
      const handler = (e) => fn(e.detail);
      realtime.addEventListener(type, handler);
      this.netListeners.push([type, handler]);
    };
    on('snapshot', (m) => this.remotes.onSnapshot(m));
    on('warp', (m) => this.remotes.warpOut(m.id));
    on('gone', (m) => m.ids.forEach((id) => this.remotes.remove(id)));
    on('welcome', () => {
      this.remotes.clear();
      this.enterRoom();
    });
    on('chat', (m) => {
      this.hadGuests = true; // khách ở tầng khác vẫn nói chuyện được
      this.chat.add(m.name, m.text);
      this.remotes.bubble(m.from, m.text, m.from === this.registry.get('character').id ? this.player : undefined);
    });
    on('chat_error', (m) => this.chat.system(m.message));
    on('visitor', (m) => toast(`🏠 ${m.name} đang ghé thăm nhà bạn!`, 'info', 4000));
    on('house_closed', (m) => {
      if (this.own) return;
      toast(m.message, 'info', 3500);
      this.exit();
    });
    on('house_changed', (m) => !this.own && m.house_id === this.house.id && this.reloadHouse());
    this.enterRoom();
  }

  /** Khách đang xem mà chủ nhà vừa đổi đồ: vẽ lại. Đổi hẳn mẫu nhà thì vào lại từ cửa. */
  async reloadHouse() {
    let res;
    try {
      res = await api.viewHouse(this.house.id);
    } catch {
      return; // vừa bị đóng cửa thì gói house_closed lo phần đưa ra ngoài
    }
    if (!this.scene.isActive()) return;
    if (res.house.template_id !== this.house.template_id) {
      this.scene.restart({ houseId: this.house.id, own: false });
      return;
    }
    const moved = JSON.stringify(res.house.placed) !== JSON.stringify(this.house.placed);
    if (moved && this.pose) this.standUp();
    this.applyServer(res);
    this.renderAll();
    if (moved && !this.canStand(this.pos.x, this.pos.y, this.blockedCells())) this.leaveBlockedSpot();
  }

  /** Món đồ vừa đặt đè lên chỗ đang đứng: dời sang ô trống gần nhất. */
  leaveBlockedSpot() {
    const blocked = this.blockedCells();
    const free = [...this.plan.floor.keys()].map((c) => {
      const [x, y] = c.split(',').map((n) => (Number(n) + 0.5) * T);
      return { x, y, d: Math.hypot(x - this.pos.x, y - this.pos.y) };
    }).filter((c) => this.canStand(c.x, c.y, blocked)).sort((a, b) => a.d - b.d)[0];
    if (free) this.pos = { x: free.x, y: free.y };
  }

  /** Người khác trong nhà; lúc trang trí tầng khác thì ẩn họ đi vì họ không đứng ở tầng đó. */
  updateGuests() {
    if (!this.remotes) return;
    this.remotes.update();
    const here = !this.decorMode || this.floor === this.playerFloor;
    for (const rp of this.remotes.players.values()) {
      rp.sprite.setVisible(here);
      if (!here) rp.tag.setVisible(false);
      rp.bubble?.setVisible(here);
    }
    if (this.remotes.count) this.hadGuests = true;
    this.chat.el.hidden = this.decorMode || (this.own && !this.hadGuests);
  }

  /** Báo server mình đang ở trong căn nhà này (khách cùng nhà thấy nhau, chat chung phòng). */
  enterRoom() {
    realtime.send({ type: 'scene', scene: `house:${this.house.id}`, floor: this.floor, x: this.pos.x, y: this.pos.y });
    this.lastSent = null;
  }

  sendState() {
    if (!this.player || this.changing || this.warping) return;
    let anim = 'idle';
    if (this.pose) anim = this.pose;
    else if (this.player.anims.isPlaying) anim = 'walk';
    const x = Math.round((this.pose ? this.player.x : this.pos.x) * 10) / 10;
    const y = Math.round((this.pose ? this.player.y : this.pos.y) * 10) / 10;
    const st = { x, y, f: this.facing, a: anim };
    const last = this.lastSent;
    if (last && last.x === st.x && last.y === st.y && last.f === st.f && last.a === st.a) return;
    if (realtime.send({ type: 'move', ...st })) this.lastSent = st;
  }

  exit() {
    audio.pop();
    this.scene.start('World', {}); // truyền {} để Phaser không dùng lại lời chào cũ của lần vào trước
  }

  /* ================= Chế độ trang trí ================= */
  enterDecor() {
    if (this.pose) this.standUp();
    this.decorMode = true;
    this.playerFloor = this.floor;
    this.saveState = null;
    this.player.setVisible(false).stop();
    this.actionButton.set(null);
    this.moveInput.setEnabled(false); // vùng joystick phủ nửa dưới màn hình sẽ nuốt cú chạm vào đồ
    this.decorBtn.setLabel('Xem nhà');
    this.decorBtn.firstChild.replaceWith(uiIcon('eye'));
    this.dock = createDecorDock({
      storage: () => this.toggleSheet('storage'),
      styles: () => this.toggleSheet('styles'),
      layouts: () => this.toggleSheet('layouts'),
      rotate: () => this.rotateCurrent(),
      move: () => this.startMove(),
      store: () => this.storeSelected(),
      sell: () => this.sellSelected(),
      copy: () => this.duplicateSelected(),
      deselect: () => this.deselect(),
      skin: () => this.nextSkin(),
      cancel: () => this.leaveDecor(),
      save: () => this.save(),
    });
    this.ui.append(this.dock.el);
    this.drawGrid();
    this.refreshUI();
    this.fitCamera();
    toast('Chạm để chọn, kéo để di chuyển đồ. Mở Kho đồ để bày thêm.', 'info', 2600);
  }

  /** Hủy / Xem nhà: rời chế độ trang trí, bỏ bản nháp (hỏi lại nếu còn thay đổi chưa lưu). */
  async leaveDecor() {
    if (!(await this.confirmDiscard())) return;
    this.work = structuredClone(this.saved);
    this.undoStack = [];
    this.redoStack = [];
    this.exitDecorUI();
    this.renderAll();
  }

  /** true nếu được phép bỏ bản nháp. */
  async confirmDiscard() {
    if (!this.decorMode || !this.dirty) return true;
    if (this.saving) return false;
    return confirmPanel({
      title: 'Còn thay đổi chưa lưu',
      text: 'Rời đi bây giờ thì cách bày đồ vừa sửa sẽ mất.',
      ok: 'Bỏ thay đổi',
      cancel: 'Ở lại',
    });
  }

  exitDecorUI() {
    this.decorMode = false;
    this.toggleSheet(null);
    this.deselect();
    this.grid.setVisible(false);
    this.dock?.el.remove();
    this.dock = null;
    this.player.setVisible(true);
    this.moveInput.setEnabled(true);
    this.decorBtn.setLabel('Trang trí');
    this.decorBtn.firstChild.replaceWith(uiIcon('edit'));
    this.blockedSet = null;
    this.backToPlayer();
    this.refreshUI();
    this.fitCamera();
  }

  /** Hết trang trí: quay lại tầng mình đứng; lỡ đặt đồ vào chỗ đứng thì bước sang lối đi gần nhất. */
  backToPlayer() {
    if (this.floor !== this.playerFloor) {
      this.floor = this.playerFloor;
      this.buildFloor();
    }
    if (this.canStand(this.pos.x, this.pos.y, this.blockedCells())) return;
    const away = (c) => Math.hypot(c.x - this.pos.x, c.y - this.pos.y);
    [this.pos] = [...this.plan.clear].map((k) => {
      const [x, y] = k.split(',').map(Number);
      return { x: (x + 0.5) * T, y: (y + 0.5) * T };
    }).sort((a, b) => away(a) - away(b));
  }

  /** Mở ngăn kéo kind ('storage' | 'styles' | 'layouts'); bấm lại hoặc truyền null thì đóng. */
  toggleSheet(kind) {
    const same = this.sheet?.kind === kind;
    this.sheet?.el.remove();
    this.sheet = null;
    if (kind && !same) {
      this.cancelHolding();
      const close = () => this.toggleSheet(null);
      const make = {
        storage: () => createStorageSheet(this.gameData, () => this.work.storage, (fid, e) => this.pickFromStorage(fid, e), close),
        styles: () => createStyleSheet(this.gameData, () => this.work.interior, (interior) => {
          this.pushUndo();
          this.work.interior = interior;
          this.renderAll();
        }, close),
        layouts: () => createLayoutSheet(this.gameData, () => this.layouts ?? [], {
          dirty: () => this.dirty,
          save: (slot, name) => this.saveLayout(slot, name),
          load: (slot) => this.loadLayout(slot),
        }, close),
      }[kind];
      this.sheet = { kind, ...make() };
      this.ui.append(this.sheet.el);
    }
    this.refreshUI();
  }

  drawGrid() {
    const g = this.grid;
    g.clear();
    if (!this.decorMode) return;
    const plan = this.plan;
    g.lineStyle(1, 0xc06c8c, 0.25);
    for (const k of [...plan.floor.keys(), ...plan.wall.keys()]) {
      const [x, y] = k.split(',').map((n) => n * T);
      g.strokeRect(x, y, T, T);
    }
    // Ô phải chừa lối đi: trước cửa, chân cầu thang
    g.fillStyle(0xff8a8a, 0.18);
    for (const k of plan.clear) {
      const [x, y] = k.split(',').map((n) => n * T);
      g.fillRect(x, y, T, T);
    }
    g.setVisible(true);
  }

  /* ---------- Hoàn tác ---------- */
  pushUndo() {
    this.undoStack.push(structuredClone(this.work));
    if (this.undoStack.length > 60) this.undoStack.shift();
    this.redoStack = [];
    this.saveState = null;
  }

  undo() {
    this.timeTravel(this.undoStack, this.redoStack);
  }

  redo() {
    this.timeTravel(this.redoStack, this.undoStack);
  }

  timeTravel(from, to) {
    if (!from.length) return;
    this.deselect();
    to.push(structuredClone(this.work));
    this.work = from.pop();
    this.renderAll();
    audio.click();
  }

  /* ---------- Cử chỉ ---------- */
  gestureHandlers() {
    const active = () => this.decorMode && !this.saving;
    return {
      press: (p) => {
        if (active() && this.holding) this.updateGhost(p);
      },
      tap: (p) => {
        if (!this.decorMode) {
          this.tapHouse(p);
          return;
        }
        if (!active()) return;
        if (this.holding) this.dropAt(p);
        else {
          const key = this.pickAt(p);
          if (key == null && this.fixtureAt(p)) this.selectFixture(this.fixtureAt(p));
          else this.select(key);
        }
      },
      hold: (p) => {
        if (!active() || !this.grabAt(p)) return false;
        navigator.vibrate?.(15);
        return true;
      },
      dragStart: (p) => active() && this.grabAt(p),
      drag: (p) => this.updateGhost(p),
      drop: (p) => this.dropAt(p),
      hover: (p) => {
        this.lastPoint = p;
        if (this.holding) this.updateGhost(p);
      },
      cancel: () => this.cancelHolding(),
      pan: (dx, dy) => this.moveView(1, { x: 0, y: 0 }, dx, dy),
      zoom: (ratio, at, dx, dy) => this.moveView(ratio, at, dx, dy),
      zoomEnd: () => {
        // Gần mức nguyên thì hít vào cho điểm ảnh đều, nét
        const near = Math.round(this.view.zoom);
        if (near >= 1 && Math.abs(this.view.zoom - near) < 0.2) {
          this.moveView(near / this.view.zoom, { x: this.scale.width / 2, y: this.scale.height / 2 }, 0, 0);
        }
      },
    };
  }

  toWorld(p) {
    return { x: (p.x - this.view.x) / this.view.zoom, y: (p.y - this.view.y) / this.view.zoom };
  }

  /** Nhấc món dưới ngón tay (hoặc tiếp tục món đang cầm). */
  grabAt(p) {
    if (this.holding) return true;
    const key = this.pickAt(p);
    if (key == null) return false;
    this.select(key);
    this.pickPlaced(key, p);
    return true;
  }

  /** Chạm khi đang xem nhà: cầu thang thì đổi tầng, thiết bị ở gần thì dùng. */
  tapHouse(p) {
    const f = this.ready && !isPanelOpen() && this.fixtureAt(p);
    if (!f) return;
    if (f.type === 'stairs') this.climb(f.to);
    else if (this.deviceNear()?.fixture === f) this.useDevice(this.deviceNear());
  }

  /** Thiết bị cố định ngay dưới điểm chạm. */
  fixtureAt(p) {
    const { x, y } = this.toWorld(p);
    return [...this.fixtures.values()].find((s) => s.getBounds().contains(x, y))?.getData('fixture') ?? null;
  }

  /** Món đồ ở điểm chạm; chạm trúng thiết bị cố định thì không lấy nhầm món đứng gần. */
  pickAt(p) {
    const key = this.hitTest(p);
    return this.fixtureAt(p) && this.hitRank < 2 ? null : key;
  }

  selectFixture(f) {
    this.deselect();
    this.fixed = f.id;
    if (this.sheet) this.toggleSheet(null);
    this.drawSelection();
    this.refreshUI();
    toast(`🔒 ${this.housing.fixture_types[f.type].name} là thiết bị cố định, chỉ đổi được kiểu.`, 'info', 2000);
  }

  nextSkin() {
    const f = this.plan.fixtures.find((x) => x.id === this.fixed);
    if (!f) return;
    const { skins } = this.housing.fixture_types[f.type];
    const at = Math.max(0, skins.findIndex((s) => s.id === this.work.fixtures[f.id]));
    const skin = skins[(at + 1) % skins.length];
    this.pushUndo();
    this.work.fixtures[f.id] = skin.id;
    this.renderAll();
    toast(`Kiểu: ${skin.name}`, 'info', 1200);
  }

  dropAt(p) {
    if (!this.holding) return;
    this.updateGhost(p);
    this.placeHolding();
  }

  /**
   * Món đồ ở điểm chạm: ưu tiên trúng hình vẽ, rồi trúng khung/ô chiếm chỗ, cuối cùng là món nhỏ ở gần
   * (vùng bấm tối thiểu 44px dù phòng đang thu nhỏ). Cùng mức thì món nằm trên được chọn.
   */
  hitTest(p) {
    const { x, y } = this.toWorld(p);
    const min = 22 / this.view.zoom;
    let best = null;
    for (const spr of this.sprites.values()) {
      const b = spr.getBounds();
      const spec = this.work.placed[spr.getData('key')];
      const cells = this.cellRect(spec);
      const off = Math.max(Math.abs(x - b.centerX) / Math.max(b.width / 2, min), Math.abs(y - b.centerY) / Math.max(b.height / 2, min));
      let rank;
      if (b.contains(x, y) && this.solidAt(spr, x, y)) rank = 3;
      else if (b.contains(x, y) || Phaser.Geom.Rectangle.Contains(cells, x, y)) rank = spec.layer === 'rug' ? 1 : 2;
      else if (off <= 1) rank = 0;
      else continue;
      if (!best || rank > best.rank || (rank === best.rank && (rank ? spr.depth > best.depth : off < best.off))) {
        best = { rank, off, depth: spr.depth, key: spec.key };
      }
    }
    this.hitRank = best?.rank ?? -1;
    return best?.key ?? null;
  }

  solidAt(spr, x, y) {
    const local = Phaser.Math.Rotate({ x: x - spr.x, y: y - spr.y }, -spr.rotation);
    return this.textures.getPixelAlpha(Math.floor(local.x + spr.displayOriginX), Math.floor(local.y + spr.displayOriginY), spr.texture.key) > 60;
  }

  /** Khung các ô món đồ chiếm (tọa độ phòng). */
  cellRect(spec) {
    const [fw, fh] = footprint(this.catalog[spec.furniture_id], spec.rotation);
    return new Phaser.Geom.Rectangle(spec.x * T, spec.y * T, fw * T, fh * T);
  }

  /* ---------- Luật đặt ---------- */
  /** Ô + lớp phù hợp khi tâm món đồ nằm ở (wx, wy): đồ treo chỉ bám tường, đồ để bàn bám mặt bàn/kệ. */
  cellAt(wx, wy, def, rotation) {
    const { grid: [W, H], wall } = this.plan;
    const [fw, fh] = footprint(def, rotation);
    const clamp = Phaser.Math.Clamp;
    if (def.placement === 'wall') {
      // Chỗ trên tường gần nhất mà cả món nằm gọn trong một phòng hợp với nó
      let best = null;
      for (const [k, room] of wall) {
        const [x, y] = k.split(',').map(Number);
        const fits = cellsOf({ x, y, rotation }, def).every((c) => wall.get(c.join(',')) === room);
        const d = fits ? Math.hypot((x + fw / 2) * T - wx, (y + fh / 2) * T - wy) + (roomAllows(def, room) ? 0 : 48) : Infinity;
        if (d < (best?.d ?? Infinity)) best = { d, x, y };
      }
      return { x: best?.x ?? 0, y: best?.y ?? 0, layer: 'wall' };
    }
    if (def.placement === 'tabletop') {
      const top = this.surfaceNear(wx, wy);
      if (top) return { ...top, layer: 'top' };
    }
    return {
      x: clamp(Math.round(wx / T - fw / 2), 1 - fw, W - 1),
      y: clamp(Math.round(wy / T - fh / 2), 1 - fh, H - 1),
      layer: def.placement === 'rug' ? 'rug' : 'floor',
    };
  }

  /** Ô mặt bàn/kệ gần điểm (wx, wy) nhất, tính cả phần thân kệ cao hơn ô; ưu tiên ô còn trống. */
  surfaceNear(wx, wy) {
    const here = Object.values(this.work.placed).filter((s) => s.floor === this.floor && s.key !== this.holding?.key);
    const taken = new Set(here.filter((s) => s.layer === 'top').map((s) => `${s.x},${s.y}`));
    let best = null;
    for (const s of here) {
      const def = this.catalog[s.furniture_id];
      if (s.layer !== 'floor' || !def.surface) continue;
      if (!this.sprites.get(String(s.key))?.getBounds().contains(wx, wy) && !this.cellRect(s).contains(wx, wy)) continue;
      for (const [x, y] of cellsOf(s, def)) {
        const d = Math.hypot((x + 0.5) * T - wx, (y + 0.5) * T - wy) + (taken.has(`${x},${y}`) ? 1000 : 0);
        if (!best || d < best.d) best = { d, x, y };
      }
    }
    return best && { x: best.x, y: best.y };
  }

  /** Đồ để bàn đang nằm trên một cái bàn/kệ. */
  ridersOf(spec) {
    const def = this.catalog[spec.furniture_id];
    if (!def.surface || spec.layer !== 'floor') return [];
    const cells = new Set(cellsOf(spec, def).map(([x, y]) => `${x},${y}`));
    return Object.values(this.work.placed).filter((s) => s.layer === 'top' && s.floor === spec.floor && cells.has(`${s.x},${s.y}`));
  }

  /** Món đồ ở chỗ mới, kèm những món để trên nó (dời và xoay theo). */
  relocated(spec) {
    const from = this.work.placed[spec.key];
    if (!from) return [spec];
    const turns = (spec.rotation - from.rotation + 4) % 4;
    return [spec, ...this.ridersOf(from).map((r) => {
      let [dx, dy] = [r.x - from.x, r.y - from.y];
      let [w, d] = footprint(this.catalog[from.furniture_id], from.rotation);
      for (let i = 0; i < turns; i++) [dx, dy, w, d] = [d - 1 - dy, dx, d, w];
      return { ...r, x: spec.x + dx, y: spec.y + dy };
    })];
  }

  validate(spec) {
    const moved = this.relocated(spec);
    const keys = new Set(moved.map((s) => s.key));
    const others = Object.values(this.work.placed).filter((s) => !keys.has(s.key));
    return validateLayout([...others, ...moved], this.template, this.catalog, this.housing);
  }

  /** Chỗ hợp lệ gần spec nhất trong bán kính r ô, hoặc null. */
  findSpot(spec, r) {
    const tries = [];
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) tries.push([dx, dy]);
    tries.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
    for (const [dx, dy] of tries) {
      const next = { ...spec, x: spec.x + dx, y: spec.y + dy };
      if (this.validate(next).ok) return next;
    }
    return null;
  }

  /* ---------- Cầm & đặt ---------- */
  pickFromStorage(fid, event) {
    if ((this.work.storage[fid] ?? 0) < 1) return;
    this.deselect();
    const touch = event?.pointerType ? event.pointerType !== 'mouse' : isTouchDevice();
    this.toggleSheet(null); // nhường chỗ nhìn phòng
    if (touch) {
      this.addNear(fid, null);
      return;
    }
    // Chuột: cầm món đồ trên con trỏ, bấm để đặt
    this.lastPoint = null;
    this.hold({ key: '__ghost', furniture_id: fid, rotation: 0 }, this.startSpec(fid));
  }

  /** Vị trí khởi đầu của món mới: giữa phòng đang xem, hoặc phòng hợp với món đó ở gần giữa màn hình nhất. */
  startSpec(fid) {
    const def = this.catalog[fid];
    const { box } = this.fit;
    const c = this.focus ? null : this.toWorld({ x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 });
    const middle = (r) => ({ x: (r.rect[0] + r.rect[2] / 2) * T, y: (r.rect[1] + r.rect[3] / 2) * T });
    const away = (r) => (r === this.focus ? 0 : 1 + (c ? Math.hypot(middle(r).x - c.x, middle(r).y - c.y) : 0)) + (roomAllows(def, r) ? 0 : 1e6);
    const room = [...this.plan.rooms].sort((a, b) => away(a) - away(b))[0];
    const at = middle(room);
    return { key: '__ghost', furniture_id: fid, floor: this.floor, ...this.cellAt(at.x, def.placement === 'wall' ? (room.rect[1] - 1) * T : at.y, def, 0), rotation: 0 };
  }

  /** Lấy một món từ kho, tự đặt vào chỗ trống gần near nhất (mặc định giữa phòng) rồi chọn nó. */
  addNear(fid, near) {
    const base = near ? { ...near, key: '__ghost' } : this.startSpec(fid);
    const first = this.catalog[fid].placement === 'tabletop' ? this.findSpot({ ...base, layer: 'top' }, 14) : null;
    const spot = first ?? this.findSpot(base.layer === 'top' ? { ...base, layer: 'floor' } : base, 14);
    if (!spot) {
      audio.error();
      const why = this.validate(base);
      toast(['FURNITURE_LIMIT', 'WRONG_ROOM'].includes(why.code) ? why.message : `Tầng này hết chỗ cho ${this.catalog[fid].name}.`, 'error', 2200);
      return;
    }
    this.commit(spot);
  }

  pickPlaced(key, p) {
    const spec = this.work.placed[key];
    const c = this.cellRect(spec);
    const w = p && this.toWorld(p);
    // Nhớ chỗ ngón tay nắm vào món đồ để nó không nhảy khỏi ngón khi bắt đầu kéo
    this.hold({ key, furniture_id: spec.furniture_id, rotation: spec.rotation, grab: w && { x: w.x - c.centerX, y: w.y - c.centerY } }, spec);
    for (const s of [spec, ...this.ridersOf(spec)]) this.sprites.get(String(s.key))?.setAlpha(0.25);
  }

  /** Nút "Di chuyển": cầm món đang chọn, chạm vào ô mới để đặt. */
  startMove() {
    if (this.selected == null) return;
    this.lastPoint = null;
    this.pickPlaced(this.selected, null);
    toast('Chạm hoặc kéo tới chỗ mới để đặt.', 'info', 1800);
  }

  hold(item, spec) {
    this.clearOutline();
    this.holding = item;
    this.ghost.setTexture(furnitureTexture(this, this.catalog[item.furniture_id])).setScale(FURN_SCALE).setVisible(true);
    this.setGhost(spec);
    this.refreshUI();
  }

  updateGhost(p) {
    this.lastPoint = p;
    const hold = this.holding;
    if (!hold) return;
    const w = this.toWorld(p);
    const c = this.cellAt(w.x - (hold.grab?.x ?? 0), w.y - (hold.grab?.y ?? 0), this.catalog[hold.furniture_id], hold.rotation);
    this.setGhost({ ...this.ghostSpec, ...c, rotation: hold.rotation });
  }

  setGhost(spec) {
    const p = this.placement(spec, this.catalog[spec.furniture_id]);
    this.ghostSpec = spec;
    this.ghostValid = this.validate(spec);
    const color = this.ghostValid.ok ? GREEN : RED;
    this.ghost.setPosition(p.x, p.y).setOrigin(p.ox, p.oy).setAngle(p.angle).setTint(color);
    this.drawCells(spec, color);
  }

  /** Bỏ món đang cầm: đồ cũ về chỗ cũ, đồ mới về kho. */
  cancelHolding() {
    if (!this.holding) return;
    this.holding = null;
    this.ghost.setVisible(false);
    for (const s of this.sprites.values()) s.setAlpha(1);
    this.drawSelection();
    this.refreshUI();
  }

  placeHolding() {
    const spec = this.ghostSpec;
    const old = this.work.placed[this.holding.key];
    if (!this.ghostValid.ok) {
      audio.error();
      toast(this.ghostValid.message, 'error', 1800);
      if (old) this.cancelHolding(); // kéo đồ cũ vào chỗ sai: trả về chỗ cũ
      return;
    }
    if (old && ['x', 'y', 'layer', 'rotation'].every((k) => old[k] === spec[k])) {
      this.cancelHolding();
      return;
    }
    this.commit(spec);
    // Chuột: còn trong kho thì cầm tiếp món cùng loại để đặt liên tiếp
    if (!old && this.work.storage[spec.furniture_id] > 0) this.hold({ key: '__ghost', furniture_id: spec.furniture_id, rotation: spec.rotation }, { ...spec, key: '__ghost' });
  }

  /** Ghi một món (mới lấy từ kho hoặc vừa dời) vào bản nháp và chọn nó. */
  commit(spec) {
    this.pushUndo();
    for (const s of this.relocated(spec)) {
      if (s.key === '__ghost') {
        s.key = `n${++this.newCounter}`;
        this.work.storage[s.furniture_id] -= 1;
      }
      this.work.placed[s.key] = { ...s };
    }
    this.holding = null;
    this.ghost.setVisible(false);
    this.selected = spec.key;
    this.renderAll();
    const spr = this.sprites.get(String(spec.key));
    this.tweens.add({ targets: spr, scaleY: { from: 0.75, to: FURN_SCALE }, scaleX: { from: 1.15, to: FURN_SCALE }, duration: 260, ease: 'Back.easeOut' });
    audio.place();
  }

  /* ---------- Món đang chọn ---------- */
  select(key) {
    this.selected = key;
    this.fixed = null;
    if (key != null) {
      audio.click();
      if (this.sheet) this.toggleSheet(null);
    }
    this.drawSelection();
    this.refreshUI();
  }

  deselect() {
    this.selected = null;
    this.fixed = null;
    this.cancelHolding();
    this.drawSelection();
    this.refreshUI();
  }

  clearOutline() {
    for (const o of this.outline ?? []) o.destroy();
    this.outline = [];
  }

  /** Viền sáng 1px quanh món đang chọn + khung ô chiếm chỗ. */
  drawSelection() {
    this.clearOutline();
    const spec = this.work.placed[this.selected];
    const fixed = this.fixtures.get(this.fixed)?.getData('fixture');
    if (fixed && !this.holding) {
      const [w, d] = this.housing.fixture_types[fixed.type].size;
      const r = new Phaser.Geom.Rectangle(fixed.x * T, fixed.y * T, w * T, d * T);
      this.highlight.clear().lineStyle(2, 0x8f88a3, 1).strokeRectShape(r);
      this.sizeTag.setText('🔒 Cố định').setPosition(r.right, r.y).setScale(1 / this.view.zoom).setVisible(true);
      return;
    }
    if (!spec || this.holding) {
      if (!this.holding) this.drawCells(null);
      return;
    }
    const p = this.placement(spec, this.catalog[spec.furniture_id]);
    const tex = furnitureTexture(this, this.catalog[spec.furniture_id]);
    this.outline = [[2, 0], [-2, 0], [0, 2], [0, -2]].map(([dx, dy]) => this.add.image(p.x + dx, p.y + dy, tex)
      .setOrigin(p.ox, p.oy).setAngle(p.angle).setTintFill(0xfff06a).setDepth(p.depth - 0.001));
    this.drawCells(spec, 0xf082a5);
  }

  /** Khung các ô bị chiếm, mũi tên chỉ mặt trước và nhãn kích thước (vd. 2×3). */
  drawCells(spec, color) {
    const g = this.highlight.clear();
    this.sizeTag.setVisible(Boolean(spec));
    if (!spec) return;
    const def = this.catalog[spec.furniture_id];
    const r = this.cellRect(spec);
    g.fillStyle(color, 0.24).fillRectShape(r);
    g.lineStyle(1, color, 0.6);
    for (let x = r.x + T; x < r.right; x += T) g.lineBetween(x, r.y, x, r.bottom);
    for (let y = r.y + T; y < r.bottom; y += T) g.lineBetween(r.x, y, r.right, y);
    g.lineStyle(2, color, 1).strokeRectShape(r);
    if (def.rotatable) {
      const [ux, uy] = { down: [0, 1], left: [-1, 0], up: [0, -1], right: [1, 0] }[REST_FACING[spec.rotation]];
      const tx = r.centerX + ux * (r.width / 2 + 9);
      const ty = r.centerY + uy * (r.height / 2 + 9);
      g.fillStyle(color, 1).fillTriangle(tx, ty, tx - ux * 6 - uy * 5, ty - uy * 6 - ux * 5, tx - ux * 6 + uy * 5, ty - uy * 6 + ux * 5);
    }
    const [fw, fh] = footprint(def, spec.rotation);
    this.sizeTag.setText(`${fw}×${fh}`).setPosition(r.right, r.y).setScale(1 / this.view.zoom);
  }

  rotateCurrent() {
    const spec = this.holding ? this.ghostSpec : this.work.placed[this.selected];
    if (!spec) return;
    const def = this.catalog[spec.furniture_id];
    if (!def.rotatable) {
      toast(`${def.name} không xoay được.`, 'info', 1500);
      return;
    }
    const next = { ...spec, rotation: (spec.rotation + 1) % 4 };
    if (this.holding) {
      this.holding.rotation = next.rotation;
      this.holding.grab = null; // món dài xoay rồi thì chỗ nắm cũ không còn đúng
      if (this.lastPoint) this.updateGhost(this.lastPoint);
      else this.setGhost(next);
      audio.click();
      return;
    }
    const spot = this.findSpot(next, 2); // vướng thì thử nhích sang ô bên cạnh
    if (!spot) {
      audio.error();
      toast(`Không đủ chỗ để xoay: ${this.validate(next).message}`, 'error', 2200);
      return;
    }
    this.commit(spot);
  }

  duplicateSelected() {
    const spec = this.work.placed[this.selected];
    if (spec && this.work.storage[spec.furniture_id] > 0) this.addNear(spec.furniture_id, spec);
  }

  /** Cất món đang chọn (cùng đồ để trên nó) vào kho của bản nháp; trả về món vừa cất. */
  storeSelected() {
    if (this.holding) {
      this.cancelHolding();
      return null;
    }
    const spec = this.work.placed[this.selected];
    if (!spec) return null;
    this.pushUndo();
    for (const s of [spec, ...this.ridersOf(spec)]) {
      delete this.work.placed[s.key];
      this.work.storage[s.furniture_id] = (this.work.storage[s.furniture_id] ?? 0) + 1;
    }
    this.selected = null;
    this.renderAll();
    audio.pop();
    return spec;
  }

  sellPrice(def) {
    return Math.floor(def.price * this.gameData.housing.rules.furniture_sell_ratio);
  }

  /** Bán cũng nằm trong bản nháp: hoàn tác được, tới khi Lưu server mới trừ đồ và cộng xu. */
  sellSelected() {
    const spec = this.storeSelected();
    if (!spec) return;
    const def = this.catalog[spec.furniture_id];
    this.work.storage[def.id] -= 1;
    this.work.sold[def.id] = (this.work.sold[def.id] ?? 0) + 1;
    this.refreshUI();
    toast(`Bán ${def.name}: +${fmt.format(this.sellPrice(def))} xu khi bấm Lưu.`, 'info', 2400);
  }

  /* ---------- Lưu ---------- */
  /** Danh sách thao tác (cất → di chuyển → đặt mới → bán) từ bản gốc tới bản nháp. */
  diffOps() {
    const ops = [];
    const work = this.work.placed;
    for (const id of Object.keys(this.saved.placed)) {
      if (!(id in work)) ops.push({ op: 'store', id: Number(id) });
    }
    for (const [id, orig] of Object.entries(this.saved.placed)) {
      const cur = work[id];
      if (cur && (cur.x !== orig.x || cur.y !== orig.y || cur.rotation !== orig.rotation || cur.layer !== orig.layer || cur.floor !== orig.floor)) {
        ops.push({ op: 'move', id: Number(id), floor: cur.floor, layer: cur.layer, x: cur.x, y: cur.y, rotation: cur.rotation });
      }
    }
    for (const [key, cur] of Object.entries(work)) {
      if (!(key in this.saved.placed)) {
        ops.push({ op: 'place', temp_id: key, furniture_id: cur.furniture_id, floor: cur.floor, layer: cur.layer, x: cur.x, y: cur.y, rotation: cur.rotation });
      }
    }
    for (const [fid, n] of Object.entries(this.work.sold)) {
      for (let i = 0; i < n; i++) ops.push({ op: 'sell', furniture_id: fid });
    }
    return ops;
  }

  async save() {
    if (!this.dirty || this.saving) return;
    this.deselect();
    this.saving = true;
    this.saveState = 'saving';
    this.refreshUI();
    try {
      const res = await api.saveInterior({ ops: this.diffOps(), ...this.work.interior, fixtures: this.work.fixtures });
      this.saving = false;
      this.saveState = 'saved';
      if (res.character) this.registry.set('character', { ...this.registry.get('character'), coins: res.character.coins });
      if (!this.scene.isActive()) return;
      this.applyServer(res);
      this.exitDecorUI();
      this.renderAll();
      audio.success();
      sparkle(this, this.roomW / 2, this.roomH / 2);
      toast(`${res.message} Độ đẹp: ${fmt.format(res.house.beauty_score)}`, 'success', 3000);
      this.time.delayedCall(3000, () => {
        if (this.saveState === 'saved') this.saveState = null;
        this.refreshUI();
      });
    } catch (err) {
      // Server đã hoàn tác toàn bộ: bản nháp giữ nguyên để người chơi sửa tiếp
      this.saving = false;
      this.saveState = 'error';
      this.refreshUI();
      audio.error();
      toast(`Chưa lưu được: ${err.message}`, 'error', 4000);
    }
  }

  async saveLayout(slot, name) {
    try {
      const res = await api.saveLayout(slot, name);
      toast(res.message, 'success');
      this.layouts = (await api.myHouse()).layouts;
      this.refreshUI();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async loadLayout(slot) {
    try {
      const res = await api.loadLayout(slot);
      const fresh = await api.myHouse();
      this.deselect();
      this.applyServer({ ...fresh, house: res.house, storage: res.storage });
      this.renderAll();
      this.drawGrid();
      audio.success();
      toast(res.message, res.skipped ? 'info' : 'success', 3500);
    } catch (err) {
      toast(err.message, 'error');
    }
  }
}
