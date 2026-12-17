// Bên trong cửa hàng ở Sảnh chính: đi lại, gặp chủ quán ở quầy để mua bán.
// Chạy chồng lên Sảnh (Sảnh tạm dừng). Với server, nhân vật vẫn đứng trước cửa tiệm nên luật giao dịch không đổi.
import { api } from '../api/client.js';
import { audio } from '../systems/audio.js';
import { CHIBI_ORIGIN_Y, CHIBI_SCALE, TAG_Y, breathe, ensureChibiTexture, idleFrame, lookOf } from '../systems/chibi.js';
import { boothTexture, mirrorTexture, rackTexture, standTexture } from '../systems/cityArt.js';
import { itemTexture } from '../systems/effects.js';
import { furnitureTexture } from '../systems/furnitureArt.js';
import { MoveInput } from '../systems/input.js';
import { isTouchDevice } from '../systems/joystick.js';
import { pixTexture } from '../systems/pixelKit.js';
import { floorPix, framePix, wallpaperPix } from '../systems/roomArt.js';
import { catTexture, counterTexture, forgeTexture, glyphTexture, shelfTexture, tankTexture } from '../systems/shopArt.js';
import { ROOM_H, ROOM_W, SHOP_ROOMS } from '../systems/shopRooms.js';
import { attachTeleport } from '../systems/teleport.js';
import { vitals } from '../systems/vitals.js';
import { createActionButton } from '../ui/actionButton.js';
import { BUILDING_ICONS } from '../ui/buildingPanels.js';
import { h, mountForScene } from '../ui/dom.js';
import { closePanel, isPanelOpen, openPanel } from '../ui/panel.js';

const T = 32;
const WALL = 84;
const W = ROOM_W * T;
const H = WALL + ROOM_H * T;
const DOOR_W = 48;
const DOOR_X = (W - DOOR_W) / 2;
const KEEPER_Y = WALL + 34;
const COUNTER_Y = WALL + 62; // chân quầy
const SPEED = 120;
const FONT = 'Quicksand, "Segoe UI", sans-serif';

export class ShopScene extends Phaser.Scene {
  constructor() {
    super('Shop');
  }

  /** @param {{building: object, shop?: object, trade: () => void, sell?: () => void, onClose: () => void}} data sell: tiệm còn thu mua đồ */
  init(data) {
    this.building = data.building;
    this.shop = data.shop;
    this.trade = data.trade;
    this.sell = data.sell;
    this.onClose = data.onClose;
    this.warpOpts = { delivery: data.delivery, onJobCancelled: data.onJobCancelled };
    this.room = SHOP_ROOMS[data.building.name];
    // Phaser dùng lại cùng một đối tượng cảnh: đặt lại trạng thái lần trước
    this.closing = false;
    this.lineIndex = 0;
    this.advice = null;
    this.actionAt = 0;
    this.booth = null;
    this.bubbleTimer = null;
    this.solids = [];
    this.mannequins = [];
  }

  create() {
    this.cameras.main.setBackgroundColor('#f3e6ef').setRoundPixels(true);
    this.buildRoom();
    this.buildPeople();

    const { name } = this.building;
    const exit = h('button', { type: 'button', class: 'btn btn-primary btn-small' }, '🚪 Ra ngoài');
    exit.addEventListener('click', () => this.close());
    const title = h('span', { class: 'shop-bar-name' }, `${BUILDING_ICONS[name] ?? '🛍️'} ${name}`);
    const ui = mountForScene(this, h('div', { class: 'world-ui' }, h('div', { class: 'shop-bar' }, title, h('span', { class: 'shop-bar-side' }, exit))));
    attachTeleport(this, { ...this.warpOpts, mount: (el) => exit.before(el), blocked: () => this.closing && 'Đang ra ngoài, đợi chút nhé.' });
    this.moveInput = new MoveInput(this, ui);
    this.actionButton = createActionButton({ onPress: () => this.doAction(), keyHint: !isTouchDevice() });
    ui.append(this.actionButton.el);
    const press = (e) => {
      if (!e.repeat) this.doAction();
    };
    this.input.keyboard.on('keydown-E', press);
    this.input.keyboard.on('keydown-SPACE', press);

    this.fitCamera();
    this.scale.on('resize', this.fitCamera, this);
    const onVitals = () => this.refreshPlayer();
    vitals.addEventListener('change', onVitals);
    this.events.once('shutdown', () => {
      vitals.removeEventListener('change', onVitals);
      this.scale.off('resize', this.fitCamera, this);
      closePanel();
    });
    audio.pop();
    this.say();
    if (this.shop?.fitting_room && !this.shop.salon) this.showToday();
  }

  /** Hàng bày hôm nay: mặc lên ma-nơ-canh, và chủ quán nhắc món hợp thời tiết. */
  async showToday() {
    const token = this.bubble;
    const today = await api.shop(this.shop.id).catch(() => null);
    if (!today || this.closing || this.bubble !== token) return;
    const bySlot = {};
    for (const { code } of today.items) {
      const [slot, id] = code.split(':');
      if (id) (bySlot[slot] ??= []).push(id);
    }
    this.mannequins.forEach((sprite, i) => {
      const look = { ...sprite.look };
      for (const [slot, ids] of Object.entries(bySlot)) if (ids[i]) look[slot] = ids[i];
      sprite.setTexture(ensureChibiTexture(this, look), idleFrame('down'));
    });
    if (!today.advice) return;
    this.advice = today.advice.text;
    this.bubbleTimer?.remove();
    this.bubble.setText(this.advice).setVisible(true);
    this.bubbleTimer = this.time.delayedCall(6500, () => this.bubble.setVisible(false));
  }

  fitCamera() {
    const { width, height } = this.scale;
    let zoom = Phaser.Math.Clamp(Math.min(width / (W + 40), (height - 130) / (H + 40)), 0.6, 3);
    if (zoom >= 1) zoom = Math.floor(zoom * 4) / 4;
    this.cameras.main.setZoom(zoom).centerOn(W / 2, H / 2);
  }

  /* ---------------- Dựng phòng ---------------- */

  /** Vật đứng trên sàn, neo giữa cạnh dưới. */
  stand(key, x, bottom) {
    return this.add.image(Math.round(x), Math.round(bottom), key).setOrigin(0.5, 1).setDepth(bottom);
  }

  solid(x, y, w, height) {
    this.solids.push({ x, y, w, h: height });
  }

  buildRoom() {
    const { room, building } = this;
    const { name } = building;
    this.add.image(0, WALL, pixTexture(this, `shopfloor_${name}`, () => floorPix(room.floor, W, ROOM_H * T))).setOrigin(0, 0).setDepth(-200);
    this.add.image(0, 0, pixTexture(this, `shopwall_${name}`, () => wallpaperPix(room.wall, W, WALL))).setOrigin(0, 0).setDepth(-200);
    this.add.image(-12, -12, pixTexture(this, 'shop_frame', () => framePix(W, H, DOOR_X, DOOR_W))).setOrigin(0, 0).setDepth(-150);
    const mat = Phaser.Display.Color.HexStringToColor(building.roof).color;
    this.add.rectangle(W / 2, H - 9, DOOR_W - 6, 12, mat).setStrokeStyle(2, 0xffffff).setDepth(-120);

    // Biển hiệu hai bên chủ quán
    for (const x of [W / 2 - 44, W / 2 + 44]) {
      this.add.circle(x, 34, 13, 0xfffaf0).setStrokeStyle(2, 0xc98f62).setDepth(-140);
      this.add.image(x, 34, glyphTexture(this, name)).setScale(2).setDepth(-139);
    }

    // Quầy: chặn luôn lối vào phía trong
    this.stand(counterTexture(this, name, building.roof), W / 2, COUNTER_Y);
    this.solid(W / 2 - 68, WALL, 136, COUNTER_Y - WALL);

    this.sideStand(46, false);
    this.sideStand(W - 46, true);
    for (const item of room.items) this.furnish(...item);
    if (room.fashion) this.furnishFashion();
    if (room.cats) ['#f6e3d0', '#b9b2c8', '#f2b27a'].forEach((color, i) => this.addCat(color, 50 + i * 86, WALL + 112 + i * 34));
  }

  /** Phòng thử đồ bên phải và ba ma-nơ-canh. */
  furnishFashion() {
    const { roof } = this.building;
    this.booth = { x: W - 34, y: WALL + 138 };
    this.stand(boothTexture(this, roof), this.booth.x, this.booth.y);
    this.solid(this.booth.x - 28, this.booth.y - 26, 56, 26);
    [[38, WALL + 108], [38, WALL + 186], [W - 38, WALL + 206]].forEach(([x, y], i) => {
      const look = { mannequin: true, gender: 'neutral', shirt: ['#a0c4ff', '#ffb3c7', '#fdffb6'][i], outfit: 'tee', bottom: 'track_black', shoes: 'white', hairStyle: 'short' };
      this.add.image(x, y + 1, standTexture(this)).setDepth(y - 1);
      const sprite = this.add.sprite(x, y, ensureChibiTexture(this, look), idleFrame('down')).setOrigin(0.5, CHIBI_ORIGIN_Y).setDepth(y);
      sprite.look = look;
      this.mannequins.push(sprite);
      this.solid(x - 12, y - 8, 24, 10);
    });
  }

  /** Kệ hàng sát tường (hoặc lò rèn, bể cá ở bên phải). */
  sideStand(x, right) {
    const { room } = this;
    const bottom = WALL + 22;
    this.solid(x - 44, WALL, 88, bottom - WALL);
    if (room.fashion) {
      this.stand(rackTexture(this, room.fashion), x, bottom);
      return;
    }
    if (room.salon) {
      this.stand(mirrorTexture(this), x, bottom + 26);
      this.solid(x - 18, bottom, 36, 26);
      return;
    }
    if (room.forge && right) {
      this.stand(forgeTexture(this), x, bottom);
      const glow = this.add.circle(x, bottom - 14, 26, 0xffa040, 1).setAlpha(0.15).setDepth(bottom + 1).setBlendMode(Phaser.BlendModes.ADD);
      this.tweens.add({ targets: glow, alpha: 0.35, duration: 420, yoyo: true, repeat: -1 });
      return;
    }
    if (room.tanks && right) {
      this.stand(tankTexture(this), x, bottom);
      return;
    }
    if (room.shelf === 'books') {
      this.stand(furnitureTexture(this, this.furniture('ke_sach_cao')), x, bottom);
      return;
    }
    this.stand(shelfTexture(this, this.building.name, !room.shelf), x, bottom);
    if (!room.shelf) return;
    // Bày đúng những món tiệm đang mua bán
    const gameData = this.registry.get('gameData');
    const fish = room.shelf === 'fish';
    const prefix = { fish: 'fish_', medicine: 'med_' }[room.shelf] ?? 'crop_';
    const goods = Object.keys(gameData.items).filter((code) => code.startsWith(prefix) && !code.includes('__'));
    const perRow = fish ? 2 : 3;
    for (let i = 0; i < perRow * 2; i++) {
      const code = goods[(i + (right ? 3 : 0)) % goods.length];
      const gx = x - 39 + (78 / perRow) * ((i % perRow) + 0.5);
      this.add.image(gx, bottom - (i < perRow ? 46 : 18), itemTexture(this, code, gameData)).setScale(0.5).setDepth(bottom + 0.5);
    }
  }

  furniture(id) {
    return this.registry.get('gameData').furniture.items.find((f) => f.id === id);
  }

  furnish(id, tx, ty) {
    const def = this.furniture(id);
    const [w, d] = def.size;
    const onTable = def.placement === 'tabletop';
    const bottom = WALL + (ty + d) * T - 2;
    const img = this.stand(furnitureTexture(this, def), (tx + w / 2) * T, bottom - (onTable ? 8 : 0));
    if (def.placement === 'rug') img.setDepth(-110);
    else if (onTable) img.setDepth(WALL + (ty + 2) * T);
    else this.solid(tx * T + 4, bottom - d * T + 12, w * T - 8, d * T - 14);
  }

  addCat(color, x, y) {
    const cat = this.stand(catTexture(this, color), x, y).setFlipX(true);
    this.tweens.add({
      targets: cat,
      x: x + 46,
      duration: 2600 + y * 6,
      yoyo: true,
      hold: 900,
      repeat: -1,
      repeatDelay: 1200,
      onYoyo: () => cat.setFlipX(false),
      onRepeat: () => cat.setFlipX(true),
    });
  }

  /* ---------------- Chủ quán và người chơi ---------------- */

  buildPeople() {
    const { keeper } = this.room;
    const sprite = (look, x, y, dir) =>
      breathe(this.add.sprite(x, y, ensureChibiTexture(this, look), idleFrame(dir)).setOrigin(0.5, CHIBI_ORIGIN_Y).setScale(CHIBI_SCALE).setDepth(y));
    sprite(keeper, W / 2, KEEPER_Y, 'down');
    const text = (y, style) =>
      this.add.text(W / 2, y, '', { fontFamily: FONT, fontSize: '10px', fontStyle: 'bold', ...style }).setOrigin(0.5, 1).setDepth(1e6).setResolution(3);
    text(KEEPER_Y - TAG_Y, { color: '#ffffff', stroke: '#7fb069', strokeThickness: 4 }).setText(keeper.name);
    this.bubble = text(KEEPER_Y - TAG_Y - 16, {
      color: '#5b4a68',
      backgroundColor: '#ffffff',
      padding: { x: 7, y: 4 },
      align: 'center',
      wordWrap: { width: 200 },
    });
    this.pos = { x: W / 2, y: H - 22 };
    this.facing = 'up';
    this.player = sprite(lookOf(this.registry.get('character'), vitals.mood, vitals.heavy), this.pos.x, this.pos.y, 'up');
  }

  /** Diện mạo hoặc giỏ trên tay vừa đổi: thay spritesheet, giữ hướng đang nhìn. */
  refreshPlayer() {
    const key = ensureChibiTexture(this, lookOf(this.registry.get('character'), vitals.mood, vitals.heavy));
    if (key === this.player.texture.key) return;
    this.player.stop();
    this.player.setTexture(key, idleFrame(this.facing));
  }

  nextLine() {
    const lines = this.advice ? [this.advice, ...this.room.lines] : this.room.lines;
    return lines[this.lineIndex++ % lines.length];
  }

  /** Chủ quán chào bằng bong bóng thoại. */
  say() {
    this.bubble.setText(this.nextLine()).setVisible(true);
    this.bubbleTimer = this.time.delayedCall(4500, () => this.bubble.setVisible(false));
  }

  talk() {
    this.bubble.setVisible(false);
    const speech = h('p', {}, this.nextLine());
    const button = (cls, label, fn) => {
      const b = h('button', { type: 'button', class: `btn btn-small ${cls}` }, label);
      b.addEventListener('click', () => {
        audio.click();
        fn();
      });
      return b;
    };
    openPanel({
      title: `💬 ${this.room.keeper.name}`,
      content: h('div', { class: 'bld-body' },
        h('div', { class: 'npc-speech' }, speech),
        h('div', { class: 'bld-actions' },
          button('btn-primary', this.room.offer, () => this.trade()),
          this.sell ? button('', this.shop.services ? '🐟 Bán cá cho bếp' : '🥕 Bán nông sản', () => this.sell()) : null,
          button('', '💭 Trò chuyện', () => {
            speech.textContent = this.nextLine();
          }),
          button('', '👋 Tạm biệt', closePanel))),
    });
  }

  /* ---------------- Vòng lặp ---------------- */

  blocked(x, y) {
    const inDoor = x > DOOR_X + 8 && x < DOOR_X + DOOR_W - 8;
    if (x < 9 || x > W - 9 || y < WALL + 6 || (y > H - 5 && !inDoor)) return true;
    return this.solids.some((s) => x + 7 > s.x && x - 7 < s.x + s.w && y + 3 > s.y && y - 3 < s.y + s.h);
  }

  update(time, delta) {
    if (this.closing) return;
    const v = isPanelOpen() ? { x: 0, y: 0 } : this.moveInput.vector();
    const step = (SPEED * vitals.speed * Math.min(delta, 50)) / 1000;
    if (v.x || v.y) {
      if (!this.blocked(this.pos.x + v.x * step, this.pos.y)) this.pos.x += v.x * step;
      if (!this.blocked(this.pos.x, this.pos.y + v.y * step)) this.pos.y += v.y * step;
      this.facing = Math.abs(v.x) > Math.abs(v.y) ? (v.x > 0 ? 'right' : 'left') : v.y > 0 ? 'down' : 'up';
      this.player.play(`${this.player.texture.key}_walk_${this.facing}`, true);
    } else if (this.player.anims.isPlaying) {
      this.player.stop();
      this.player.setFrame(idleFrame(this.facing));
    }
    this.player.setPosition(this.pos.x, this.pos.y).setDepth(this.pos.y);
    // Bước qua ngưỡng cửa là ra ngoài
    if (this.pos.y > H + 4) {
      this.close();
      return;
    }
    if (time > this.actionAt) {
      this.actionAt = time + 120;
      this.actionButton.set(isPanelOpen() ? null : this.findAction());
    }
  }

  findAction() {
    const dx = Math.abs(this.pos.x - W / 2);
    if (dx < 84 && this.pos.y < COUNTER_Y + 44) return { kind: 'talk', icon: '💬', label: `Nói chuyện với ${this.room.keeper.name}` };
    if (this.booth && Math.abs(this.pos.x - this.booth.x) < 44 && Math.abs(this.pos.y - this.booth.y) < 34) return { kind: 'fitting', icon: '👗', label: 'Phòng thử đồ' };
    if (dx < 40 && this.pos.y > H - 36) return { kind: 'exit', icon: '🚪', label: 'Ra ngoài' };
    return null;
  }

  doAction() {
    if (this.closing || isPanelOpen()) return;
    const a = this.findAction();
    if (a?.kind === 'talk') this.talk();
    else if (a?.kind === 'fitting') this.trade();
    else if (a?.kind === 'exit') this.close();
  }

  close() {
    if (this.closing) return;
    this.closing = true;
    audio.pop();
    // Đánh thức Sảnh sau khi cảnh này dọn xong giao diện
    this.events.once('shutdown', () => this.onClose?.());
    this.scene.stop();
  }
}
