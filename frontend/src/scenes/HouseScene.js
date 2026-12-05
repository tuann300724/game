// Cảnh bên trong nhà: đi lại, ngồi ghế/nằm giường, ánh sáng, chế độ trang trí (chủ nhà) và tham quan (khách).
import { api } from '../api/client.js';
import { audio } from '../systems/audio.js';
import { CHIBI_H, CHIBI_SCALE, ensureChibiTexture, idleFrame, shade } from '../systems/chibi.js';
import { sparkle } from '../systems/effects.js';
import { EnvironmentClock } from '../systems/environment.js';
import { FURN_SCALE, furnitureTexture, isTopDown } from '../systems/furnitureArt.js';
import { cellsOf, doorCell, footprint, validateLayout } from '../systems/houseRules.js';
import { MoveInput } from '../systems/input.js';
import { realtime } from '../systems/net.js';
import { RemotePlayers } from '../systems/remotePlayers.js';
import { getSettings } from '../systems/settings.js';
import { isTouchDevice } from '../systems/joystick.js';
import { createActionButton } from '../ui/actionButton.js';
import { createChat } from '../ui/chat.js';
import { createDecorToolbar, createStorageDrawer, openLayoutsPanel, openStylePanel } from '../ui/decorUI.js';
import { h, mountForScene } from '../ui/dom.js';
import { openGuestbook } from '../ui/housePanels.js';
import { closePanel, isPanelOpen } from '../ui/panel.js';
import { toast } from '../ui/toast.js';

const T = 32;
const SPEED = 120;
const BODY_HW = 7;
const BODY_HH = 4;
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
    this.dragCandidate = null;
    this.dragging = false;
    this.toolbar = null;
    this.drawer = null;
    this.pose = null;
    this.saving = false;
    this.blockedSet = null;
    this.layouts = null;
    this.serverStorage = null;
    this.floorBtn = null;
    this.likeBtn = null;
    this.decorBtn = null;
    this.info = null;
    this.lastPointer = null;
  }

  create() {
    this.gameData = this.registry.get('gameData');
    this.catalog = Object.fromEntries(this.gameData.furniture.items.map((f) => [f.id, f]));
    this.wallRows = this.gameData.housing.rules.wall_rows;
    this.WALL_PX = 8 + this.wallRows * T + 12;
    this.ready = false;
    this.cameras.main.setBackgroundColor('#f3e6ef');
    this.loading = this.add.text(0, 0, 'Đang mở cửa…', { fontFamily: 'Quicksand, sans-serif', fontSize: '18px', color: '#c06c8c' });
    this.ui = mountForScene(this, h('div', { class: 'world-ui house-ui' }));
    this.env = new EnvironmentClock(this.gameData.environment);
    this.env.start();
    this.events.once('shutdown', () => {
      for (const [type, fn] of this.netListeners ?? []) realtime.removeEventListener(type, fn);
      this.chat?.destroy();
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
    this.buildStatic();
    this.buildPlayer();
    this.buildUI();
    this.renderAll();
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
      storage: { ...(this.serverStorage ?? {}) },
    };
    this.work = structuredClone(this.saved);
    this.undoStack = [];
    this.redoStack = [];
    this.newCounter = 0;
    this.floor = Math.min(this.floor ?? 0, this.template.floors - 1);
  }

  get dirty() {
    return JSON.stringify(this.work) !== JSON.stringify(this.saved);
  }

  /* ================= Dựng cảnh ================= */
  buildStatic() {
    const [W, H] = this.template.room;
    this.roomW = W * T;
    this.roomH = this.WALL_PX + H * T;
    this.wallImg = this.add.image(0, 0, '__DEFAULT').setOrigin(0, 0).setDepth(-200);
    this.floorImg = this.add.image(0, this.WALL_PX, '__DEFAULT').setOrigin(0, 0).setDepth(-200);

    // Khung tường hai bên + chân tường + cửa
    const frame = this.add.graphics().setDepth(-150);
    frame.fillStyle(0xe8d5c4, 1);
    frame.fillRoundedRect(-12, -10, 12, this.roomH + 22, 4);
    frame.fillRoundedRect(this.roomW, -10, 12, this.roomH + 22, 4);
    frame.fillRect(-12, -10, this.roomW + 24, 10);
    const [dx] = doorCell(this.template);
    frame.fillRect(-12, this.roomH, dx * T + 12, 12);
    frame.fillRect((dx + 1) * T, this.roomH, this.roomW - (dx + 1) * T + 12, 12);
    frame.fillStyle(0xffffff, 0.6);
    frame.fillRect(0, this.WALL_PX - 4, this.roomW, 4);
    this.doormat = this.add.graphics().setDepth(-120);

    this.grid = this.add.graphics().setDepth(-100).setVisible(false);
    this.highlight = this.add.graphics().setDepth(9e5);
    this.ghost = this.add.image(0, 0, '__DEFAULT').setVisible(false).setDepth(9e5 + 1).setAlpha(0.85);
    this.lightOverlay = this.add.rectangle(-20, -20, this.roomW + 40, this.roomH + 40, 0x000000, 0).setOrigin(0, 0).setDepth(8e5);
    this.sprites = new Map();
    this.glows = [];

    this.fitCamera();
    this.scale.on('resize', this.fitCamera, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.fitCamera, this));
  }

  fitCamera() {
    const { width, height } = this.scale;
    // Chừa chỗ cho thanh trên (~120px) và thanh công cụ dưới (~100px)
    const topUI = 120;
    const bottomUI = 100;
    const zoom = Phaser.Math.Clamp(Math.min(width / (this.roomW + 60), (height - topUI - bottomUI) / (this.roomH + 30)), 0.6, 2.4);
    this.cameras.main.setZoom(zoom);
    this.cameras.main.removeBounds();
    this.cameras.main.centerOn(this.roomW / 2, this.roomH / 2 - (topUI - bottomUI) / 2 / zoom);
  }

  buildPlayer() {
    const ch = this.registry.get('character');
    this.textureKey = ensureChibiTexture(this, ch.hair_color, ch.shirt_color, ch.gender, ch.body_type, ch.hair_style, ch.outfit);
    const [dx, dy] = doorCell(this.template);
    this.pos = { x: dx * T + T / 2, y: this.WALL_PX + dy * T + T / 2 };
    this.facing = 'up';
    this.pose = null;
    this.player = this.add.sprite(this.pos.x, this.pos.y, this.textureKey, idleFrame('up')).setOrigin(0.5, 47 / CHIBI_H).setScale(CHIBI_SCALE);
    this.zzz = null;
  }

  /* ================= Vẽ phòng & đồ ================= */
  roomTextures() {
    const hs = this.gameData.housing;
    const [W, H] = this.template.room;
    const fs = hs.floor_styles.find((s) => s.id === this.work.interior.floor_style) ?? hs.floor_styles[0];
    const wp = hs.wallpapers.find((s) => s.id === this.work.interior.wallpaper) ?? hs.wallpapers[0];
    const fKey = `rf_${fs.id}_${W}_${H}`;
    if (!this.textures.exists(fKey)) {
      const tex = this.textures.createCanvas(fKey, W * T, H * T);
      const ctx = tex.getContext();
      ctx.fillStyle = fs.color;
      ctx.fillRect(0, 0, W * T, H * T);
      ctx.strokeStyle = fs.accent;
      ctx.fillStyle = fs.accent;
      ctx.lineWidth = 1.5;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const px = x * T;
          const py = y * T;
          if (fs.pattern === 'wood') {
            ctx.strokeRect(px + 0.5, py + 0.5, T, T / 2);
            ctx.beginPath();
            ctx.moveTo(px + ((x + y) % 2 ? T / 2 : 0), py + T / 2);
            ctx.lineTo(px + ((x + y) % 2 ? T / 2 : 0), py + T);
            ctx.stroke();
          } else if (fs.pattern === 'checker') {
            if ((x + y) % 2) ctx.fillRect(px, py, T, T);
          } else if (fs.pattern === 'tile') {
            ctx.strokeRect(px + 1, py + 1, T - 2, T - 2);
          } else if ((x * 7 + y * 3) % 5 === 0) {
            ctx.beginPath();
            ctx.arc(px + 16, py + 16, 1.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      tex.refresh();
    }
    const wKey = `rw_${wp.id}_${W}`;
    if (!this.textures.exists(wKey)) {
      const tex = this.textures.createCanvas(wKey, W * T, this.WALL_PX);
      const ctx = tex.getContext();
      ctx.fillStyle = wp.color;
      ctx.fillRect(0, 0, W * T, this.WALL_PX);
      ctx.fillStyle = wp.accent;
      ctx.strokeStyle = wp.accent;
      for (let x = 0; x < W * T; x += 8) {
        for (let y = 0; y < this.WALL_PX - 12; y += 8) {
          if (wp.pattern === 'stripes' && x % 16 === 0) ctx.fillRect(x, y, 6, 8);
          else if (wp.pattern === 'dots' && (x + y) % 16 === 0) {
            ctx.beginPath();
            ctx.arc(x + 4, y + 4, 2, 0, Math.PI * 2);
            ctx.fill();
          } else if (wp.pattern === 'flowers' && x % 24 === 0 && y % 24 === 8) {
            for (let k = 0; k < 5; k++) {
              ctx.beginPath();
              ctx.arc(x + 6 + Math.cos(k * 1.26) * 2.5, y + 6 + Math.sin(k * 1.26) * 2.5, 1.6, 0, Math.PI * 2);
              ctx.fill();
            }
          } else if (wp.pattern === 'planks' && y === 0) ctx.fillRect(x * 2 % (W * T), 0, 1.5, this.WALL_PX);
          else if (wp.pattern === 'stars' && (x * 13 + y * 7) % 37 === 0) {
            ctx.beginPath();
            ctx.arc(x + 3, y + 3, 1.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.fillStyle = shade(wp.color, -0.18);
      ctx.fillRect(0, this.WALL_PX - 12, W * T, 12);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, this.WALL_PX - 13, W * T, 2);
      tex.refresh();
    }
    this.floorImg.setTexture(fKey);
    this.wallImg.setTexture(wKey);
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
    // Thảm chùi chân ở cửa (tầng trệt) / cầu thang (tầng trên)
    const [dx, dy] = doorCell(this.template);
    this.doormat.clear();
    this.doormat.fillStyle(this.floor === 0 ? 0xffb3c7 : 0xc9a77c, 0.9);
    this.doormat.fillRoundedRect(dx * T + 3, this.WALL_PX + dy * T + 8, T - 6, T - 12, 5);
    this.updateLighting();
    this.refreshUI();
  }

  /** Tọa độ pixel của một spec (gốc + depth). */
  placement(spec, def) {
    const [fw, fh] = footprint(def, spec.rotation);
    if (spec.layer === 'wall') return { x: spec.x * T, y: 8 + spec.y * T, ox: 0, oy: 0, depth: -50, angle: 0 };
    const left = spec.x * T;
    const top = this.WALL_PX + spec.y * T;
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
    let color = Phaser.Display.Color.HexStringToColor(preset.tint).color;
    let alpha = preset.alpha;
    if (!interior.lights_on) {
      color = 0x1d2257;
      alpha = Math.max(hs.lights_off_alpha * (0.4 + phase.alpha), 0.2);
    }
    this.lightOverlay.setFillStyle(color, 1).setAlpha(alpha);
    const glowAlpha = interior.lights_on ? 0.06 + phase.alpha * 0.6 : 0;
    for (const g of this.glows) g.setFillStyle(0xffd98a, glowAlpha);
  }

  /* ================= Giao diện DOM ================= */
  buildUI() {
    const owner = this.house.owner_name;
    this.info = h('div', { class: 'house-info' });
    const exit = h('button', { type: 'button', class: 'btn btn-small' }, '🚪 Ra ngoài');
    exit.addEventListener('click', () => this.tryExit());
    const top = h('div', { class: 'house-top' }, this.info, h('div', { class: 'hud-actions-inline' }));
    const actions = top.querySelector('.hud-actions-inline');

    if (this.template.floors > 1) {
      this.floorBtn = h('button', { type: 'button', class: 'btn btn-small' });
      this.floorBtn.addEventListener('click', () => {
        audio.click();
        this.switchFloor((this.floor + 1) % this.template.floors);
      });
      actions.append(this.floorBtn);
    }
    if (this.own) {
      this.decorBtn = h('button', { type: 'button', class: 'btn btn-primary btn-small' }, '✏️ Trang trí');
      this.decorBtn.addEventListener('click', () => (this.decorMode ? this.leaveDecor() : this.enterDecor()));
      const lightBtn = h('button', { type: 'button', class: 'btn btn-round', 'aria-label': 'Bật/tắt đèn', title: 'Bật/tắt đèn' }, '💡');
      lightBtn.addEventListener('click', () => this.toggleLights());
      actions.append(this.decorBtn, lightBtn);
    } else {
      this.likeBtn = h('button', { type: 'button', class: 'btn btn-small' });
      this.likeBtn.addEventListener('click', () => this.toggleLike());
      actions.append(this.likeBtn);
    }
    const gb = h('button', { type: 'button', class: 'btn btn-round', 'aria-label': 'Sổ lưu bút', title: 'Sổ lưu bút' }, '📖');
    gb.addEventListener('click', () => openGuestbook(this.house.id, true));
    actions.append(gb, exit);
    this.ui.append(top);

    this.moveInput = new MoveInput(this, this.ui);
    this.actionButton = createActionButton({ onPress: () => this.doAction(), keyHint: !isTouchDevice() });
    this.ui.append(this.actionButton.el);
    this.chat = createChat({
      maxLength: this.gameData.realtime.chat.max_length,
      isTouch: isTouchDevice(),
      onSend: (text) => {
        if (!realtime.send({ type: 'chat', text })) this.chat.system('Chưa kết nối được máy chủ chat.');
      },
    });
    this.ui.append(this.chat.el);

    const kb = this.input.keyboard;
    const typing = () => /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '');
    kb.on('keydown-E', () => !typing() && this.doAction());
    kb.on('keydown-SPACE', () => !typing() && this.doAction());
    kb.on('keydown-R', () => this.decorMode && this.rotateCurrent());
    kb.on('keydown-DELETE', () => this.decorMode && this.storeSelected());
    kb.on('keydown-ESC', () => this.decorMode && this.cancelHolding());
    kb.on('keydown-Z', (e) => this.decorMode && (e.ctrlKey || e.metaKey) && (e.shiftKey ? this.redo() : this.undo()));
    kb.on('keydown-Y', (e) => this.decorMode && (e.ctrlKey || e.metaKey) && this.redo());

    this.input.on('pointermove', (p) => this.onPointerMove(p));
    this.input.on('pointerdown', (p) => this.onPointerDown(p));
    this.input.on('pointerup', (p) => this.onPointerUp(p));
    this.input.mouse?.disableContextMenu();
  }

  refreshUI() {
    if (!this.info) return;
    const title = this.house.exterior.sign_text || `Nhà của ${this.house.owner_name}`;
    this.info.replaceChildren(...[
      h('b', {}, title),
      h('span', {}, `✨ ${fmt.format(this.house.beauty_score)}`),
      h('span', {}, `❤️ ${this.house.likes}`),
      this.decorMode ? h('span', {}, `Đồ: ${Object.values(this.work.placed).length}/${this.template.furniture_limit}`) : null,
    ].filter(Boolean));
    if (this.floorBtn) this.floorBtn.textContent = `⇅ Tầng ${this.floor + 1}/${this.template.floors}`;
    if (this.likeBtn) this.likeBtn.textContent = this.house.liked_by_me ? '💖 Đã thích' : '🤍 Thích';
    this.toolbar?.update({
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
      hasSelection: Boolean(this.holding || this.selected),
      dirty: this.dirty,
      saving: this.saving,
    });
    this.drawer?.render();
  }

  switchFloor(f) {
    this.floor = f;
    this.cancelHolding();
    this.selected = null;
    this.renderAll();
    this.drawGrid();
    toast(`Tầng ${f + 1}`, 'info', 1200);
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

  canStand(x, y, blocked) {
    const [W, H] = this.template.room;
    const pts = [[x - BODY_HW, y - BODY_HH], [x + BODY_HW, y - BODY_HH], [x - BODY_HW, y + BODY_HH], [x + BODY_HW, y + BODY_HH]];
    return pts.every(([px, py]) => {
      const cx = Math.floor(px / T);
      const cy = Math.floor((py - this.WALL_PX) / T);
      return cx >= 0 && cy >= 0 && cx < W && cy < H && !blocked.has(`${cx},${cy}`);
    });
  }

  update(time, delta) {
    if (!this.ready) return;
    if (time > (this.lightAt ?? 0)) {
      this.lightAt = time + 1000;
      this.updateLighting();
    }
    this.remotes?.update();
    if (time > (this.sendAt ?? 0)) {
      this.sendAt = time + 1000 / this.gameData.realtime.client_send_hz;
      this.sendState();
    }
    if (this.decorMode) return;
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '');
    const v = isPanelOpen() || typing ? { x: 0, y: 0 } : this.moveInput.vector();
    const moving = v.x !== 0 || v.y !== 0;
    if (moving && this.pose) this.standUp();
    const dt = Math.min(delta, 50) / 1000;
    if (moving) {
      const blocked = this.blockedSet ?? (this.blockedSet = this.blockedCells());
      const nx = this.pos.x + v.x * SPEED * dt;
      const ny = this.pos.y + v.y * SPEED * dt;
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
    if (time > (this.actionAt ?? 0)) {
      this.actionAt = time + 150;
      this.currentAction = this.findAction();
      this.actionButton.set(isPanelOpen() ? null : this.currentAction);
    }
  }

  findAction() {
    if (this.pose) return { kind: 'stand', icon: '🧍', label: 'Đứng dậy' };
    const [dx, dy] = doorCell(this.template);
    const cx = Math.floor(this.pos.x / T);
    const cy = Math.floor((this.pos.y - this.WALL_PX) / T);
    if (this.floor === 0 && cx === dx && cy === dy) return { kind: 'exit', icon: '🚪', label: 'Ra ngoài' };
    let best = null;
    for (const spec of Object.values(this.work.placed)) {
      if (spec.floor !== this.floor) continue;
      const def = this.catalog[spec.furniture_id];
      if (!def.interact) continue;
      const p = this.placement(spec, def);
      const [fw, fh] = footprint(def, spec.rotation);
      const cxp = spec.x * T + (fw * T) / 2;
      const cyp = this.WALL_PX + spec.y * T + (fh * T) / 2;
      const d = Math.hypot(this.pos.x - cxp, this.pos.y - cyp) - Math.max(fw, fh) * 12;
      if (d < 26 && (!best || d < best.d)) best = { d, spec, def, p };
    }
    if (best) {
      return best.def.interact === 'sit'
        ? { kind: 'sit', icon: '🪑', label: `Ngồi ${best.def.name.toLowerCase()}`, spec: best.spec }
        : { kind: 'sleep', icon: '😴', label: `Nằm ${best.def.name.toLowerCase()}`, spec: best.spec };
    }
    return null;
  }

  doAction() {
    if (!this.ready || this.decorMode || isPanelOpen()) return;
    const a = this.findAction();
    if (!a) return;
    if (a.kind === 'exit') this.tryExit();
    else if (a.kind === 'stand') this.standUp();
    else if (a.kind === 'sit' || a.kind === 'sleep') this.useFurniture(a.kind, a.spec);
  }

  useFurniture(kind, spec) {
    const def = this.catalog[spec.furniture_id];
    const [fw, fh] = footprint(def, spec.rotation);
    this.standPos = { ...this.pos };
    this.player.stop();
    this.player.setFrame(idleFrame('down'));
    if (kind === 'sit') {
      // Ngồi: ẩn phần chân, hạ người xuống mặt ghế
      const seatX = Math.min(Math.max(this.pos.x, spec.x * T + 14), (spec.x + fw) * T - 14);
      const seatY = this.WALL_PX + (spec.y + fh) * T - 10;
      this.player.setCrop(0, 0, this.player.frame.width, this.player.frame.height * 0.74);
      this.player.setPosition(seatX, seatY - 2).setDepth(seatY + 20);
      this.pose = 'sit';
      audio.pop();
    } else {
      // Nằm: xoay ngang trên giường, gối đầu phía trên
      const bx = spec.x * T + (fw * T) / 2;
      const by = this.WALL_PX + spec.y * T + (fh * T) / 2;
      this.player.setAngle(-90).setPosition(bx - 6, by).setDepth(by + fh * T);
      this.pose = 'sleep';
      this.zzz = this.add.text(bx + 4, by - 26, 'Z z z', { fontFamily: 'Quicksand, sans-serif', fontSize: '12px', fontStyle: 'bold', color: '#8a76c4' })
        .setDepth(1e6).setResolution(2);
      this.tweens.add({ targets: this.zzz, y: by - 38, alpha: { from: 1, to: 0.2 }, duration: 1400, repeat: -1 });
      audio.tone(392, 0.4, { type: 'sine', volume: 0.15, slideTo: 262 });
    }
    api.rest(kind).then((res) => {
      if (res.character) this.registry.set('character', res.character);
      if (res.gained > 0) toast(res.message, 'success', 2400);
    }).catch(() => {});
  }

  standUp() {
    this.player.setCrop().setAngle(0);
    this.pose = null;
    this.zzz?.destroy();
    this.zzz = null;
    if (this.standPos) this.pos = { ...this.standPos };
    this.player.setPosition(this.pos.x, this.pos.y).setDepth(this.pos.y);
  }

  tryExit() {
    if (this.decorMode && this.dirty && !window.confirm('Bạn có thay đổi chưa lưu. Vẫn ra ngoài?')) return;
    this.exit();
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
    const me = this.registry.get('character');
    on('snapshot', (m) => this.remotes.onSnapshot(m));
    on('gone', (m) => m.ids.forEach((id) => this.remotes.remove(id)));
    on('room', (m) => this.chat.setRoom(m.room_name, m.history));
    on('chat', (m) => {
      this.chat.add(m.name, m.text);
      this.remotes.bubble(m.from, m.text, m.from === me.id ? this.player : undefined);
    });
    on('chat_error', (m) => this.chat.system(m.message));
    on('welcome', () => this.enterRoom());
    this.chat.setRoom('Trong nhà');
    this.enterRoom();
  }

  /** Báo server mình đang ở trong căn nhà này (khách cùng nhà thấy nhau, chat chung phòng). */
  enterRoom() {
    realtime.send({ type: 'scene', scene: `house:${this.house.id}`, x: this.pos.x, y: this.pos.y });
    this.lastSent = null;
  }

  sendState() {
    if (!this.player) return;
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
    this.player.setVisible(false);
    this.actionButton.set(null);
    this.decorBtn.textContent = '👀 Xem nhà';
    this.toolbar = createDecorToolbar({
      storage: () => this.toggleDrawer(),
      styles: () => openStylePanel(this.gameData, this.work.interior, (interior) => {
        this.pushUndo();
        this.work.interior = interior;
        this.renderAll();
      }),
      layouts: () => openLayoutsPanel(this.gameData, this.layouts ?? [], {
        dirty: this.dirty,
        save: (slot, name) => this.saveLayout(slot, name),
        load: (slot) => this.loadLayout(slot),
      }),
      rotate: () => this.rotateCurrent(),
      store: () => this.storeSelected(),
      undo: () => this.undo(),
      redo: () => this.redo(),
      cancel: () => this.cancelChanges(),
      save: () => this.save(),
    });
    this.ui.append(this.toolbar.el);
    this.drawer = createStorageDrawer(this.gameData, () => this.work.storage, (fid) => this.pickFromStorage(fid), () => this.toggleDrawer(false));
    this.ui.append(this.drawer.el);
    this.drawGrid();
    this.refreshUI();
    toast('Chế độ trang trí: chọn đồ trong kho, bấm vào phòng để đặt. R để xoay.', 'info', 3500);
  }

  leaveDecor() {
    if (this.dirty && !window.confirm('Bỏ các thay đổi chưa lưu?')) return;
    this.work = structuredClone(this.saved);
    this.exitDecorUI();
    this.renderAll();
  }

  exitDecorUI() {
    this.decorMode = false;
    this.cancelHolding();
    this.selected = null;
    this.highlight.clear();
    this.grid.setVisible(false);
    this.toolbar?.el.remove();
    this.drawer?.el.remove();
    this.toolbar = null;
    this.drawer = null;
    this.player.setVisible(true);
    this.decorBtn.textContent = '✏️ Trang trí';
    this.blockedSet = null;
    this.refreshUI();
  }

  toggleDrawer(force) {
    if (!this.drawer) return;
    const show = force ?? this.drawer.el.classList.contains('hidden');
    this.drawer.el.classList.toggle('hidden', !show);
  }

  drawGrid() {
    const g = this.grid;
    g.clear();
    if (!this.decorMode) return;
    const [W, H] = this.template.room;
    g.lineStyle(1, 0xc06c8c, 0.25);
    for (let x = 0; x <= W; x++) {
      g.lineBetween(x * T, this.WALL_PX, x * T, this.WALL_PX + H * T);
      g.lineBetween(x * T, 8, x * T, 8 + this.wallRows * T);
    }
    for (let y = 0; y <= H; y++) g.lineBetween(0, this.WALL_PX + y * T, W * T, this.WALL_PX + y * T);
    for (let y = 0; y <= this.wallRows; y++) g.lineBetween(0, 8 + y * T, W * T, 8 + y * T);
    const [dx, dy] = doorCell(this.template);
    if (this.floor === 0) {
      g.fillStyle(0xff8a8a, 0.18);
      g.fillRect(dx * T, this.WALL_PX + dy * T, T, T);
    }
    g.setVisible(true);
  }

  pushUndo() {
    this.undoStack.push(structuredClone(this.work));
    if (this.undoStack.length > 60) this.undoStack.shift();
    this.redoStack = [];
  }

  undo() {
    if (!this.undoStack.length) return;
    this.cancelHolding();
    this.redoStack.push(structuredClone(this.work));
    this.work = this.undoStack.pop();
    this.selected = null;
    this.renderAll();
    audio.click();
  }

  redo() {
    if (!this.redoStack.length) return;
    this.cancelHolding();
    this.undoStack.push(structuredClone(this.work));
    this.work = this.redoStack.pop();
    this.selected = null;
    this.renderAll();
    audio.click();
  }

  cancelChanges() {
    if (this.dirty && !window.confirm('Hủy toàn bộ thay đổi chưa lưu?')) return;
    this.work = structuredClone(this.saved);
    this.undoStack = [];
    this.redoStack = [];
    this.exitDecorUI();
    this.renderAll();
  }

  /** Chuyển tọa độ con trỏ sang ô + lớp phù hợp cho món đồ đang cầm. */
  cellAt(pointer, def, rotation) {
    const [W, H] = this.template.room;
    const [fw, fh] = footprint(def, rotation);
    const wx = pointer.worldX;
    const wy = pointer.worldY;
    if (def.placement === 'wall') {
      const x = Phaser.Math.Clamp(Math.floor(wx / T - fw / 2 + 0.5), 0, W - fw);
      const y = Phaser.Math.Clamp(Math.floor((wy - 8) / T - fh / 2 + 0.5), 0, this.wallRows - fh);
      return { x, y, layer: 'wall' };
    }
    const x = Math.floor(wx / T - fw / 2 + 0.5);
    const y = Math.floor((wy - this.WALL_PX) / T - fh / 2 + 0.5);
    let layer = def.placement === 'rug' ? 'rug' : 'floor';
    if (def.placement === 'tabletop' && this.surfaceAt(x, y)) layer = 'top';
    return { x: Phaser.Math.Clamp(x, -fw + 1, W - 1), y: Phaser.Math.Clamp(y, -fh + 1, H - 1), layer };
  }

  surfaceAt(x, y) {
    return Object.values(this.work.placed).some((s) => {
      if (s.floor !== this.floor || s.layer !== 'floor' || s.key === this.holding?.key) return false;
      const def = this.catalog[s.furniture_id];
      return def.surface && cellsOf(s, def).some(([cx, cy]) => cx === x && cy === y);
    });
  }

  candidateSpec(pointer) {
    const hold = this.holding;
    const def = this.catalog[hold.furniture_id];
    const c = this.cellAt(pointer, def, hold.rotation);
    return { key: hold.key ?? '__ghost', furniture_id: hold.furniture_id, floor: this.floor, layer: c.layer, x: c.x, y: c.y, rotation: hold.rotation };
  }

  validate(spec) {
    const others = Object.values(this.work.placed).filter((s) => s.key !== spec.key);
    return validateLayout([...others, spec], this.template, this.catalog, this.wallRows);
  }

  pickFromStorage(fid) {
    if ((this.work.storage[fid] ?? 0) < 1) return;
    this.cancelHolding();
    this.selected = null;
    this.holding = { key: null, furniture_id: fid, rotation: 0 };
    this.showGhost();
    if (window.matchMedia('(max-width: 760px)').matches) this.toggleDrawer(false);
  }

  pickPlaced(key) {
    const spec = this.work.placed[key];
    this.holding = { key, furniture_id: spec.furniture_id, rotation: spec.rotation, original: { ...spec } };
    const spr = this.sprites.get(String(key));
    spr?.setAlpha(0.25);
    this.showGhost();
  }

  showGhost() {
    const def = this.catalog[this.holding.furniture_id];
    this.ghost.setTexture(furnitureTexture(this, def)).setScale(FURN_SCALE).setVisible(true);
    if (this.lastPointer) this.updateGhost(this.lastPointer);
    this.refreshUI();
  }

  updateGhost(pointer) {
    if (!this.holding) return;
    const spec = this.candidateSpec(pointer);
    const def = this.catalog[spec.furniture_id];
    const p = this.placement(spec, def);
    const valid = this.validate(spec);
    this.ghost.setPosition(p.x, p.y).setOrigin(p.ox, p.oy).setAngle(p.angle).setTint(valid.ok ? GREEN : RED);
    this.ghostValid = valid;
    this.ghostSpec = spec;
    const [fw, fh] = footprint(def, spec.rotation);
    const top = spec.layer === 'wall' ? 8 + spec.y * T : this.WALL_PX + spec.y * T;
    this.highlight.clear();
    this.highlight.fillStyle(valid.ok ? GREEN : RED, 0.28);
    this.highlight.lineStyle(2, valid.ok ? GREEN : RED, 0.9);
    this.highlight.fillRect(spec.x * T, top, fw * T, fh * T);
    this.highlight.strokeRect(spec.x * T, top, fw * T, fh * T);
  }

  cancelHolding() {
    if (this.holding?.key != null) this.sprites.get(String(this.holding.key))?.setAlpha(1);
    this.holding = null;
    this.ghost?.setVisible(false);
    this.highlight?.clear();
    this.refreshUI();
  }

  hitTest(pointer) {
    const hits = [...this.sprites.values()]
      .filter((s) => s.getBounds().contains(pointer.worldX, pointer.worldY))
      .sort((a, b) => b.depth - a.depth);
    return hits[0]?.getData('key') ?? null;
  }

  onPointerMove(pointer) {
    if (!this.decorMode) return;
    this.lastPointer = pointer;
    if (this.holding) {
      this.updateGhost(pointer);
      return;
    }
    // Kéo món đang chọn để di chuyển
    if (this.dragCandidate && pointer.isDown && Phaser.Math.Distance.Between(pointer.downX, pointer.downY, pointer.x, pointer.y) > 6) {
      this.pickPlaced(this.dragCandidate);
      this.dragCandidate = null;
      this.dragging = true;
    }
  }

  onPointerDown(pointer) {
    if (!this.decorMode || isPanelOpen()) return;
    this.lastPointer = pointer;
    if (this.holding) {
      this.updateGhost(pointer);
      return;
    }
    const key = this.hitTest(pointer);
    this.selected = key;
    this.dragCandidate = key;
    this.drawSelection();
    this.refreshUI();
  }

  onPointerUp(pointer) {
    if (!this.decorMode || isPanelOpen()) return;
    this.dragCandidate = null;
    if (!this.holding) return;
    this.dragging = false;
    this.updateGhost(pointer);
    this.placeHolding();
  }

  placeHolding() {
    const spec = this.ghostSpec;
    if (!spec) return;
    if (!this.ghostValid.ok) {
      audio.error();
      toast(this.ghostValid.message, 'error', 1800);
      if (this.holding.key != null) this.cancelHolding(); // kéo đồ cũ vào chỗ sai: trả về chỗ cũ
      return;
    }
    this.pushUndo();
    const hold = this.holding;
    let key = hold.key;
    if (key == null) {
      key = `n${++this.newCounter}`;
      this.work.storage[hold.furniture_id] -= 1;
    }
    // Đồ để bàn nằm trên mặt bàn/kệ được kéo theo khi di chuyển bàn
    if (hold.original && this.catalog[hold.furniture_id].surface) {
      const dx = spec.x - hold.original.x;
      const dy = spec.y - hold.original.y;
      const origCells = new Set(cellsOf(hold.original, this.catalog[hold.furniture_id]).map(([x, y]) => `${x},${y}`));
      for (const s of Object.values(this.work.placed)) {
        if (s.layer === 'top' && s.floor === hold.original.floor && origCells.has(`${s.x},${s.y}`) && hold.rotation === hold.original.rotation) {
          s.x += dx;
          s.y += dy;
        }
      }
    }
    this.work.placed[key] = { ...spec, key };
    const fid = hold.furniture_id;
    this.holding = null;
    this.ghost.setVisible(false);
    this.highlight.clear();
    this.selected = key;
    this.renderAll();
    const spr = this.sprites.get(String(key));
    if (spr) {
      const sy = spr.scaleY;
      this.tweens.add({ targets: spr, scaleY: { from: sy * 0.75, to: sy }, scaleX: { from: spr.scaleX * 1.15, to: spr.scaleX }, duration: 260, ease: 'Back.easeOut' });
    }
    audio.place();
    this.drawSelection();
    // Đặt liên tiếp cùng loại nếu kho còn
    if (hold.key == null && (this.work.storage[fid] ?? 0) > 0 && !isTouchDevice()) {
      this.holding = { key: null, furniture_id: fid, rotation: hold.rotation };
      this.showGhost();
    }
  }

  drawSelection() {
    if (this.holding) return;
    this.highlight.clear();
    const spec = this.selected != null ? this.work.placed[this.selected] : null;
    if (!spec) return;
    const def = this.catalog[spec.furniture_id];
    const [fw, fh] = footprint(def, spec.rotation);
    const top = spec.layer === 'wall' ? 8 + spec.y * T : this.WALL_PX + spec.y * T;
    this.highlight.lineStyle(2, 0xf082a5, 1);
    this.highlight.strokeRoundedRect(spec.x * T - 2, top - 2, fw * T + 4, fh * T + 4, 6);
  }

  rotateCurrent() {
    if (this.holding) {
      const def = this.catalog[this.holding.furniture_id];
      if (!def.rotatable) return toast(`${def.name} không xoay được.`, 'info', 1500);
      this.holding.rotation = (this.holding.rotation + 1) % 4;
      if (this.lastPointer) this.updateGhost(this.lastPointer);
      audio.click();
      return undefined;
    }
    if (this.selected == null) return undefined;
    const spec = this.work.placed[this.selected];
    const def = this.catalog[spec.furniture_id];
    if (!def.rotatable) return toast(`${def.name} không xoay được.`, 'info', 1500);
    const next = { ...spec, rotation: (spec.rotation + 1) % 4 };
    const v = this.validate(next);
    if (!v.ok) {
      audio.error();
      return toast(v.message, 'error', 1800);
    }
    this.pushUndo();
    this.work.placed[this.selected] = next;
    this.renderAll();
    this.drawSelection();
    audio.place();
    return undefined;
  }

  storeSelected() {
    if (this.holding) {
      this.cancelHolding();
      return;
    }
    if (this.selected == null) return;
    const spec = this.work.placed[this.selected];
    const def = this.catalog[spec.furniture_id];
    // Cất bàn/kệ thì đồ để bàn trên nó cũng vào kho
    const toStore = [spec];
    if (def.surface) {
      const cells = new Set(cellsOf(spec, def).map(([x, y]) => `${x},${y}`));
      for (const s of Object.values(this.work.placed)) {
        if (s.layer === 'top' && s.floor === spec.floor && cells.has(`${s.x},${s.y}`)) toStore.push(s);
      }
    }
    this.pushUndo();
    for (const s of toStore) {
      delete this.work.placed[s.key];
      this.work.storage[s.furniture_id] = (this.work.storage[s.furniture_id] ?? 0) + 1;
    }
    this.selected = null;
    this.highlight.clear();
    this.renderAll();
    audio.pop();
  }

  /** Tính danh sách thao tác (cất → di chuyển → đặt mới) từ bản gốc tới bản nháp. */
  diffOps() {
    const ops = [];
    const work = this.work.placed;
    for (const [id, orig] of Object.entries(this.saved.placed)) {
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
    return ops;
  }

  async save() {
    if (!this.dirty || this.saving) return;
    this.saving = true;
    this.refreshUI();
    try {
      const res = await api.saveInterior({ ops: this.diffOps(), ...this.work.interior });
      this.applyServer(res);
      this.exitDecorUI();
      this.renderAll();
      audio.success();
      sparkle(this, this.roomW / 2, this.roomH / 2);
      toast(`${res.message} Độ đẹp: ${fmt.format(res.house.beauty_score)}`, 'success', 3000);
    } catch (err) {
      audio.error();
      // Server đã hoàn tác toàn bộ: bản nháp giữ nguyên để người chơi sửa tiếp
      toast(`Chưa lưu được: ${err.message}`, 'error', 4000);
    } finally {
      this.saving = false;
      this.refreshUI();
    }
  }

  async saveLayout(slot, name) {
    try {
      const res = await api.saveLayout(slot, name);
      toast(res.message, 'success');
      this.layouts = (await api.myHouse()).layouts;
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async loadLayout(slot) {
    try {
      const res = await api.loadLayout(slot);
      const fresh = await api.myHouse();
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
