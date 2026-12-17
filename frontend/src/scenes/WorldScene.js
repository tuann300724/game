// Thế giới ngoài trời — mỗi lần một bản đồ:
// - Đảo riêng (home): nhà to của mình, vườn rau, ao cá, bến thuyền. Không ai khác ở đây.
// - Sảnh chính (hub): gặp mọi người, chat, tiệm mua/bán, NPC nhiệm vụ, "ngắm đảo" người đứng gần.
// - Thành phố Mây Xanh (city): đi xe từ làng, phố mua sắm, salon, nhà thuốc; gặp mọi người và chat như ở Sảnh.
// - Đầm Sương Lam (marsh), Cảng Hải Đăng (harbor): khu câu cá mới, đi bằng vé. Có người chơi khác như ở Sảnh.
// - Vùng biển (sea_*): lái thuyền, thả neo để câu; phần riêng của chuyến ra khơi ở systems/seaTrip.js.
// Chung: nhân vật di chuyển, camera, HUD, tự lưu vị trí, ngày/đêm, thời tiết, câu cá, thành tựu, cài đặt.
import { api, clearToken } from '../api/client.js';
import { audio } from '../systems/audio.js';
import { PositionAutosave } from '../systems/autosave.js';
import { worldZoom } from '../systems/camera.js';
import { CHIBI_ORIGIN_Y, CHIBI_SCALE, EMOTES, MOODS, TAG_Y, breathe, ensureChibiTexture, ensureEmoteAnim, idleFrame, lookOf, sitFrame } from '../systems/chibi.js';
import { CityView } from '../systems/cityView.js';
import { WalkGrid } from '../systems/collision.js';
import { toolTextures } from '../systems/cropTextures.js';
import { DayNight } from '../systems/dayNight.js';
import { Puddles } from '../systems/puddles.js';
import { KINDS } from '../systems/weatherFx.js';
import { dust, floatText, itemPop, itemTexture, levelRing, sparkle, splash, swingTool } from '../systems/effects.js';
import { reducedMotion, waterFx } from '../systems/waterFx.js';
import { EnvironmentClock } from '../systems/environment.js';
import { FarmView } from '../systems/farmView.js';
import { FishingController } from '../systems/fishing.js';
import { HousesView } from '../systems/housesView.js';
import { MoveInput } from '../systems/input.js';
import { realtime } from '../systems/net.js';
import { KIND_ICONS, news } from '../systems/news.js';
import { NpcLayer } from '../systems/npcs.js';
import { RemotePlayers, emoteSymbol } from '../systems/remotePlayers.js';
import { FishSpots, SeaTrip } from '../systems/seaTrip.js';
import { getSettings } from '../systems/settings.js';
import { InteractionFinder } from '../systems/interactions.js';
import { isTouchDevice } from '../systems/joystick.js';
import { PondView } from '../systems/pondView.js';
import { findPath } from '../systems/pathfinder.js';
import { arrive, attachTeleport } from '../systems/teleport.js';
import { vitals } from '../systems/vitals.js';
import { buildWorld } from '../systems/worldRenderer.js';
import { createActionButton } from '../ui/actionButton.js';
import { createGearSlot, openGearPanel } from '../ui/gearSlot.js';
import { BUILDING_ICONS, openBuildingPanel } from '../ui/buildingPanels.js';
import { showCatchPopup } from '../ui/catchPopup.js';
import { h, mountForScene } from '../ui/dom.js';
import { music } from '../systems/music.js';
import { serverNow } from '../systems/serverTime.js';
import { openStorePanel } from '../ui/storePanel.js';
import { expGains, showLevelUp } from '../ui/expTracks.js';
import { openFishBook } from '../ui/fishBook.js';
import { mutationsOf, openGardenPanel, openPlantPanel } from '../ui/gardenPanel.js';
import { bagView, openInventoryPanel, openSeedPicker, openShopPanel } from '../ui/gamePanels.js';
import { createChat } from '../ui/chat.js';
import { openNewsPanel } from '../ui/newsPanel.js';
import { createHud } from '../ui/hud.js';
import { closeFullMap, createMinimap, isFullMapOpen, openFullMap } from '../ui/mapUI.js';
import { openPharmacyPanel } from '../ui/pharmacyPanel.js';
import { openStationPanel } from '../ui/stationPanel.js';
import { openSeaForecast, openSeaPanel } from '../ui/seaPanel.js';
import { openSettings, showTutorial } from '../ui/settingsPanel.js';
import { openProfilePanel } from '../ui/profilePanel.js';
import { openLeaderboard, openNpcDialog, openOnlinePanel, openQuestPanel } from '../ui/socialPanels.js';
import {
  openExteriorEditor,
  openFriendsPanel,
  openFurnitureShop,
  openHouseMenu,
  openLotPanel,
  openUpgradePanel,
} from '../ui/housePanels.js';
import { openFishCard, openPondPanel } from '../ui/pondPanel.js';
import { createJobChip, openJobPanel, secondsLeft } from '../ui/jobPanel.js';
import { openTeaCounter } from '../ui/teaCounter.js';
import { closePanel, confirmPanel, isPanelOpen } from '../ui/panel.js';
import { toast } from '../ui/toast.js';

// Hộp va chạm quanh bàn chân (tâm hộp = tọa độ lưu trên server)
const BODY_HALF_W = 7;
const BODY_HALF_H = 4;
const BOAT_HALF_W = 16;
const BOAT_HALF_H = 7;
const WADE_PX = 8; // lội nước thì chìm bấy nhiêu điểm ảnh
const STEP_SOUND_MS = 300;
// Đang lạnh/ốm/mệt: đứng yên một lúc thì nhân vật tự run, ho, thở dốc rồi nghỉ
const MOOD_CLIP_MS = 2400;
const MOOD_REST_MS = 5000;

const num = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

export class WorldScene extends Phaser.Scene {
  constructor() {
    super('World');
  }

  init(data) {
    this.welcome = data?.welcome;
    this.notices = data?.notices;
    this.insideShop = null;
    this.arriving = Boolean(data?.arrive);
  }

  create() {
    const gameData = this.registry.get('gameData');
    this.gameData = gameData;
    this.character = { ...this.registry.get('character'), held: '' };
    const character = this.character;
    this.speed = gameData.movement.speed_px_per_sec;
    // Bản đồ hiện tại do server quyết định (character.map_id)
    this.isHub = character.map_id === 'hub';
    const zone = gameData.zones.zones.find((z) => z.id === character.map_id);
    this.zone = zone; // khu câu cá mới (data/zones.json), undefined ở bản đồ cũ
    this.isSea = zone?.kind === 'sea';
    this.isHome = !this.isHub && !zone && character.map_id !== 'city';
    this.world = this.isHub ? gameData.world : this.isHome ? gameData.home : zone ? gameData.maps[zone.id] : gameData.city;
    this.world.spots = gameData.zones.fishing_spots.filter((s) => s.map === this.world.map_id);
    this.wading = false;
    this.sea = null;
    this.traveling = false;
    this.delivery = null;
    this.emote = null;
    this.sitting = false;
    this.moodClipAt = 0;
    vitals.set(character.vitals, true);
    this.grid = new WalkGrid(this.world);
    this.items = [];
    this.busy = false;

    const size = buildWorld(this, this.world);
    this.lampGlows = size.glows ?? [];
    toolTextures(this);

    // Nhân vật
    this.textureKey = ensureChibiTexture(this, lookOf(character, vitals.mood, vitals.heavy));
    this.pos = { x: character.x, y: character.y };
    this.facing = 'down';
    this.player = this.add
      .sprite(this.pos.x, this.pos.y, this.textureKey, idleFrame('down'))
      .setOrigin(0.5, CHIBI_ORIGIN_Y)
      .setScale(CHIBI_SCALE);
    breathe(this.player);
    this.nameTag = this.add
      .text(0, 0, character.name, {
        fontFamily: 'Quicksand, "Segoe UI", sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#c06c8c',
        strokeThickness: 4,
      })
      .setOrigin(0.5, 1)
      .setDepth(1e6)
      .setResolution(2);
    if (this.isSea) this.sea = new SeaTrip(this, { onError: (err) => this.handleActionError(err) });
    this.spots = this.world.spots.length ? new FishSpots(this, this.world, this.world.spots, this.isSea) : null;
    if (this.spots && !this.isSea) api.zones().then((res) => this.spots.set(res.zones.find((z) => z.here)?.spots)).catch(() => {});
    this.syncSprite();

    // Camera bám theo
    const cam = this.cameras.main;
    cam.setBackgroundColor('#9ad7f0');
    cam.setBounds(0, 0, size.width, size.height);
    cam.startFollow(this.player, false, 0.12, 0.12);
    this.applyZoom();
    this.scale.on('resize', this.applyZoom, this);

    // Ruộng, môi trường, câu cá
    this.farm = new FarmView(this, gameData, this.world, { auto: this.isHome, breeze: size.breeze });
    if (this.isHome) this.farm.refresh();
    this.finder = new InteractionFinder(gameData, this.farm, this.world);
    this.env = new EnvironmentClock(gameData.environment, character.map_id);
    this.env.addEventListener('update', (e) => this.onEnvironment(e.detail));
    this.env.start();
    this.dayNight = new DayNight(this, size, this.env);
    this.puddles = new Puddles(this, this.world, size.breeze);
    this.city = size.facades.length ? new CityView(this, this.world, gameData.city_life, size, { env: this.env, bubbles: () => getSettings().showBubbles }) : null;
    this.houses = new HousesView(this, gameData, this.grid, this.env, this.world, { breeze: size.breeze });
    this.houses.refresh();
    this.finder.setHouses(this.houses);
    this.fishing = new FishingController(this, {
      onResult: (res) => this.onFishingResult(res),
      gear: () => this.fishingGear,
      look: () => lookOf(this.character, vitals.mood, vitals.heavy),
      canFish: (x, y) => this.finder.canFishAt(x, y),
      onCast: (res) => this.onCast(res),
      onError: (err) => this.handleActionError(err),
    });

    // Ao cá (chỉ đảo nhà có)
    this.pond = null;
    this.nearPond = false;
    if (this.isHome) {
      this.pond = new PondView(this, gameData, this.world, {
        night: () => this.env.ready && this.env.phase().id === 'night',
        rain: () => this.env.ready && this.env.raining,
      });
      api.pond().then((res) => this.pond?.set(res.pond)).catch(() => {});
      this.input.on('pointerdown', (p) => this.onPondPointer(p));
    }

    // Giai đoạn 5: người chơi khác + NPC
    this.remotes = new RemotePlayers(this, {
      delayMs: gameData.realtime.interpolation_delay_ms,
      bubbleSeconds: gameData.realtime.chat.bubble_seconds,
      showBubbles: () => getSettings().showBubbles,
      showNames: () => getSettings().showNames,
      wave: () => this.sea?.wave ?? 0,
    });
    // NPC giao nhiệm vụ ở Sảnh chính và Đầm Sương Lam
    this.npcs = gameData.npcs.npcs.some((n) => (n.map ?? 'hub') === this.world.map_id) ? new NpcLayer(this, gameData, this.world.map_id) : null;
    this.refreshQuests();
    this.questTimer = this.time.addEvent({ delay: 60000, loop: true, callback: () => this.refreshQuests() });

    // Trang cá nhân: của mình, hoặc của người vừa chạm vào / chọn trong danh sách
    this.showProfile = (id, back) => openProfilePanel({
      gameData,
      myId: character.id,
      canViewIsland: (other) => this.isHub && this.distanceTo(other) <= this.viewReach,
      viewIsland: (player) => this.viewIsland(player),
      visitHouse: (houseId) => this.visitHouse(houseId),
      onAvatar: (avatar) => this.setCharacter({ ...this.character, avatar }),
    }, id, back);
    this.input.on('pointerup', (p) => this.onPlayerTap(p));

    // Giao diện DOM
    const ui = mountForScene(this, h('div', { class: 'world-ui' }));
    this.ui = ui;
    const warp = attachTeleport(this, {
      mount: (el) => {
        this.warpButton = el;
      },
      ...this.teleportOpts(),
    });
    this.openTeleport = warp.open;
    this.hud = createHud({
      character,
      gameData,
      onSit: () => this.toggleSit(),
      onBag: () => this.openBag(),
      onLevels: () => this.openBag('levels'),
      onBook: () => this.openBook(),
      onEmote: (id) => this.playEmote(id),
      onFriends: () => this.openFriends(),
      onQuests: () => this.openQuests(),
      onLeaderboard: () => openLeaderboard(gameData, this.showProfile),
      onNews: () => this.openNews(),
      onOnline: () => openOnlinePanel(this.showProfile),
      onProfile: () => this.showProfile(),
      onSettings: () => openSettings({ onLogout: () => this.logout(), onTutorial: () => showTutorial(character.id, true) }),
    });
    this.hud.el.querySelector('.hud-actions').prepend(this.warpButton);
    ui.append(this.hud.el);
    // Tài khoản admin: hiện nút 🛡️ mở trang quản trị
    api.me().then((me) => this.hud?.setAdmin(Boolean(me.is_admin))).catch(() => {});
    this.moveInput = new MoveInput(this, ui);
    this.actionButton = createActionButton({
      onPress: () => this.doAction(),
      onHold: () => this.holdAction(),
      onRelease: () => this.fishing.release(),
      onCancel: () => this.fishing.cancelCharge(),
      keyHint: !isTouchDevice(),
    });
    ui.append(this.actionButton.el);
    this.gearSlot = createGearSlot({ gameData, onOpen: () => this.openGear() });
    this.actionButton.el.prepend(this.gearSlot.el);
    this.chat = createChat({
      maxLength: gameData.realtime.chat.max_length,
      isTouch: isTouchDevice(),
      onSend: (text) => {
        if (!realtime.send({ type: 'chat', text })) this.chat.system('Chưa kết nối được máy chủ chat, thử lại sau nhé.');
      },
    });
    ui.append(this.chat.el);
    if (this.sea) ui.append(this.sea.el);
    this.navGraphics = this.add.graphics().setDepth(50);
    this.navRoute = null;
    // Bưu kiện đang giao dở (kể cả sau khi tải lại trang)
    this.parcel = null;
    this.jobChip = createJobChip(() => this.parcel && this.navigateTo(this.parcel.goal));
    ui.append(this.jobChip.el);
    api.jobs().then((res) => res.active?.job === 'delivery' && this.setParcel(res.active)).catch(() => {});
    this.minimap = createMinimap({
      world: this.world,
      onOpenFull: () => this.toggleMap(),
      onCancelNav: () => this.clearNavigation(),
    });
    ui.append(this.minimap.el);
    this.currentAction = null;
    this.actionCheckAt = 0;

    // Phím tắt: E / Space = hành động, I = túi đồ, B = sổ cá, Q = nhiệm vụ, P = trang cá nhân, M = bản đồ
    const kb = this.input.keyboard;
    const onKey = (fn) => (event) => {
      if (event.repeat || this.isTyping()) return;
      fn();
    };
    const press = () => this.holdAction() || this.doAction();
    const release = () => this.fishing.release();
    kb.on('keydown-E', onKey(press));
    kb.on('keyup-E', release);
    kb.on('keyup-SPACE', release);
    kb.on('keydown-ESC', () => this.fishing.cancelCharge());
    kb.on('keydown-SPACE', onKey(() => {
      if (this.fishing.state !== 'playing') press();
    }));
    kb.on('keydown-I', onKey(() => (isPanelOpen() ? closePanel() : this.openBag())));
    kb.on('keydown-B', onKey(() => (isPanelOpen() ? closePanel() : this.openBook())));
    kb.on('keydown-Q', onKey(() => (isPanelOpen() ? closePanel() : this.openQuests())));
    kb.on('keydown-N', onKey(() => (isPanelOpen() ? closePanel() : this.openNews())));
    kb.on('keydown-P', onKey(() => (isPanelOpen() ? closePanel() : this.frozenByAction || this.showProfile())));
    kb.on('keydown-F', onKey(() => {
      if (isPanelOpen()) return;
      if (this.sea) this.sea.toggleAnchor();
      else if (this.nearPond) this.openPond();
    }));
    kb.on('keydown-M', onKey(() => this.toggleMap()));
    kb.on('keydown-R', onKey(() => this.toggleSit()));
    kb.on('keydown-G', onKey(() => this.hud.toggleEmotes()));

    // Tự lưu vị trí
    this.autosave = new PositionAutosave({
      getPosition: () => ({ ...this.pos }),
      readyAt: () => this.registry.get('character')?.teleport_ready_at ?? null,
      onCorrected: (x, y) => {
        this.pos = { x, y };
        this.syncSprite();
      },
      intervalSeconds: gameData.movement.autosave_interval_seconds,
      minDistance: gameData.movement.autosave_min_distance_px,
      initial: { x: character.x, y: character.y },
      shouldSkip: () => realtime.online || this.traveling,
    });
    this.autosave.start();
    this.bindRealtime();
    // Biểu cảm theo sức khỏe (server tính)
    const onVitals = () => {
      this.hud.update(this.character);
      this.refreshLook();
    };
    vitals.addEventListener('change', onVitals);
    this.bindNews();
    if (vitals.current && vitals.current.resting !== 'idle') vitals.rest('idle').catch(() => {});
    setTimeout(() => showTutorial(character.id), 800); // DOM thuần: không phụ thuộc đồng hồ Phaser

    this.currentZone = null;
    this.zoneCheckAt = 0;
    this.envLabelAt = 0;
    this.nextStepSound = 0;

    this.events.once('shutdown', () => {
      vitals.removeEventListener('change', onVitals);
      clearTimeout(this.basketTimer);
      for (const [type, fn] of this.netListeners) realtime.removeEventListener(type, fn);
      this.sea?.destroy();
      this.chat.destroy();
      this.autosave.stop();
      this.env.stop();
      closePanel();
      closeFullMap();
      this.scale.off('resize', this.applyZoom, this);
    });

    if (this.arriving) {
      this.busy = true;
      cam.centerOn(this.pos.x, this.pos.y);
      arrive(this, () => {
        this.busy = false;
      });
    }
    if (this.welcome) toast(this.welcome, 'success', 3200);
    if (this.notices?.length) this.showNotices(this.notices);
    this.time.delayedCall(400, () => this.hud.showZone(!this.isHome ? this.world.name : `Đảo nhà của ${character.name}`));
  }

  applyZoom() {
    const { width, height } = this.scale;
    this.cameras.main.setZoom(worldZoom(width, height)).setRoundPixels(true);
  }

  syncSprite() {
    const sunk = this.wading ? WADE_PX : this.sea ? -2 + (this.sea.boat?.bob ?? 0) : 0;
    this.player.setPosition(this.pos.x, this.pos.y + sunk);
    this.player.setDepth(this.pos.y);
    this.nameTag.setPosition(this.pos.x, this.pos.y - TAG_Y);
  }

  /** Đang gõ vào ô nhập liệu (chat, tìm kiếm...) thì không nhận phím tắt/di chuyển. */
  isTyping() {
    return /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '');
  }

  /* ---------------- Realtime ---------------- */
  bindRealtime() {
    this.netListeners = [];
    const on = (type, fn) => {
      const handler = (e) => fn(e.detail);
      realtime.addEventListener(type, handler);
      this.netListeners.push([type, handler]);
    };
    this.onlineCount = 1;
    this.lastSent = null;
    this.sendAt = 0;
    on('welcome', (m) => {
      this.onlineCount = m.online;
      this.remotes.clear();
      this.chat.setRoom(m.room_name, m.history);
      this.homeChatNote();
      this.sendState(true);
      // Nối lại khi đang trong tiệm thì giữ giỏ; tải lại trang (đứng ngoài tiệm) thì server hủy giỏ
      realtime.send({ type: 'scene', scene: this.insideShop ? `shop:${this.insideShop}` : 'island' });
    });
    on('snapshot', (m) => this.remotes.onSnapshot(m));
    on('warp', (m) => this.remotes.warpOut(m.id));
    on('gone', (m) => m.ids.forEach((id) => this.remotes.remove(id)));
    on('online', (m) => {
      this.onlineCount = m.count;
      this.hud.setOnline(realtime.status, m.count);
    });
    on('room', (m) => {
      this.chat.setRoom(m.room_name, m.history);
      this.homeChatNote();
    });
    on('chat', (m) => {
      this.chat.add(m.name, m.text);
      if (m.from === this.character.id) this.remotes.bubble(m.from, m.text, this.player);
      else this.remotes.bubble(m.from, m.text);
    });
    on('chat_error', (m) => this.chat.system(m.message));
    on('notify', (m) => this.showNotices(m.notifications));
    on('visitor', (m) => toast(`🏠 ${m.name} đang ghé thăm nhà bạn!`, 'info', 4000));
    on('correct', (m) => {
      if (this.traveling) return; // sắp dựng lại cảnh ở chỗ mới
      // Server không chấp nhận bước đi: kéo về vị trí hợp lệ
      this.pos = { x: m.x, y: m.y };
      this.syncSprite();
      this.lastSent = { ...this.pos };
      const now = Date.now();
      if (!this.lastCorrectToast || now - this.lastCorrectToast > 5000) {
        this.lastCorrectToast = now;
        toast(`Máy chủ đã đưa bạn về vị trí hợp lệ (${m.reason})`, 'error', 2500);
      }
    });
    on('error', (m) => toast(m.message, 'error', 4000));
    on('status', ({ status }) => {
      this.hud.setOnline(status, this.onlineCount);
      let label = 'mất kết nối';
      if (status === 'online') label = '';
      else if (status === 'connecting') label = 'đang kết nối…';
      this.chat.setStatus(label);
      if (status !== 'online') this.remotes.clear();
    });
    this.hud.setOnline(realtime.status, this.onlineCount);
    if (realtime.online) {
      // Quay lại từ trong nhà / vừa đi thuyền: báo server mình đang ở ngoài trời
      realtime.send({ type: 'scene', scene: 'island', fresh: true });
      this.chat.setRoom(this.isHub ? 'Sảnh chính' : this.isHome ? 'Đảo nhà' : this.zone?.name ?? 'Mây Xanh');
      this.homeChatNote();
      this.sendState(true);
    } else {
      realtime.connect();
    }
  }

  /** Thông báo và quà: số trên nút, dấu ! trên bảng ở Sảnh, hai tin mới nhất trong khung chat. */
  bindNews() {
    const board = this.finder.board;
    const mark = board && this.add.text(board.x, board.y - 62, '!', {
      fontFamily: 'Quicksand, "Segoe UI", sans-serif', fontSize: '18px', fontStyle: 'bold', color: '#ffffff', backgroundColor: '#e2627f', padding: { x: 7, y: 1 },
    }).setOrigin(0.5, 1).setDepth(board.y + 1).setResolution(2);
    if (mark) this.tweens.add({ targets: mark, y: mark.y - 5, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    let loaded = false;
    const onNews = () => {
      const { waiting } = news;
      this.hud.setNews(waiting);
      mark?.setVisible(waiting > 0);
      this.chat.setNews(news.active('in_chat').slice(0, 2).reverse().map((a) => ({ ...a, icon: KIND_ICONS[a.kind] ?? '📢' })), loaded);
    };
    onNews();
    news.load().then(() => {
      loaded = true;
    });
    news.addEventListener('change', onNews);
    this.events.once('shutdown', () => news.removeEventListener('change', onNews));
  }

  openNews() {
    if (this.fishing.active) return;
    openNewsPanel({
      gameData: this.gameData,
      onClaim: async (gift) => {
        try {
          const res = await api.claimGift(gift.id);
          this.setCharacter(res.character);
          this.mergeItems(res.inventory);
          news.set(res);
          audio.success();
          toast(res.message, 'success', 4500);
        } catch (err) {
          this.handleActionError(err);
          news.load();
        }
      },
    });
  }

  homeChatNote() {
    if (this.isHome) this.chat.system('🏝️ Đảo riêng chỉ có mình bạn. Ra bến thuyền đi tới Sảnh chính để trò chuyện nhé!');
  }

  /** Gửi vị trí/hướng/động tác khi có thay đổi, tối đa client_send_hz lần mỗi giây. */
  sendState(force = false) {
    let anim = 'idle';
    if (this.fishing?.active) anim = 'fish';
    else if (this.sitting) anim = 'sit';
    else if (this.emote) anim = `e_${this.emote.id}`;
    else if (this.player.anims.isPlaying) anim = 'walk';
    const st = { x: Math.round(this.pos.x * 10) / 10, y: Math.round(this.pos.y * 10) / 10, f: this.facing, a: anim };
    const last = this.lastSent;
    if (!force && last && last.x === st.x && last.y === st.y && last.f === st.f && last.a === st.a) return;
    if (realtime.send({ type: 'move', ...st })) this.lastSent = st;
  }

  async refreshQuests() {
    if (!this.npcs) return;
    try {
      const res = await api.quests();
      this.npcs.setQuests(res.quests);
    } catch {
      // không quan trọng: thử lại ở lần sau
    }
  }

  /** Thông báo nhiệm vụ hoàn thành / thành tựu mở khóa. */
  showNotices(list) {
    for (const n of list ?? []) {
      if (n.type === 'achievement') {
        audio.levelUp();
        sparkle(this, this.pos.x, this.pos.y - 30);
        toast(`${n.icon} ${n.message}`, 'success', 4500);
      } else {
        audio.success();
        toast(`📜 ${n.message}`, 'success', 4000);
      }
    }
    if ((list ?? []).length) this.refreshQuests();
  }

  /** Thêm thể lực sẽ tốn vào nhãn nút, vd. "Cuốc đất ⚡2,3". Số do server tính. */
  withCost(action) {
    const work = !this.fishing.active && vitals.current?.work[action?.kind];
    return work ? { ...action, label: `${action.label} ⚡${num.format(work.cost)}` } : action;
  }

  /** Hành động khả dụng: NPC trước, sau đó tới ruộng/nhà/tiệm/nước. */
  findAction() {
    if (this.sea) return this.sea.trip ? this.sea.action(this.pos) : null;
    // Đứng sát cửa tiệm thì ưu tiên vào tiệm, kể cả khi có NPC đi ngang
    if (this.parcel && Math.hypot(this.pos.x - this.parcel.goal.x, this.pos.y - this.parcel.goal.y) <= this.gameData.jobs.reach_px - 6) {
      return { kind: 'deliver', icon: '📦', label: `Giao ${this.parcel.shift.task.parcel}` };
    }
    const door = this.finder.doorTarget(this.pos, 34);
    if (door) return door;
    // Tương tự với bảng thông báo
    const nearBoard = this.finder.boardTarget(this.pos, 34);
    if (nearBoard) return nearBoard;
    const npc = this.npcs?.nearest(this.pos);
    if (npc) return { kind: 'npc', icon: '💬', label: `Nói chuyện với ${npc.name}`, npc };
    const board = this.finder.boardTarget(this.pos);
    if (board) return board;
    const dock = this.finder.dockTarget(this.pos);
    if (dock) return dock;
    const near = this.finder.find(this.pos, this.facing);
    if (near) return near;
    const other = this.isHub ? this.nearestPlayer() : null;
    if (other) return { kind: 'view_island', icon: '🏝️', label: `Ngắm đảo của ${other.name}`, player: other };
    return null;
  }

  /** Tầm "ngắm đảo" (px), chặt hơn server một chút. */
  get viewReach() {
    return (this.gameData.home.rules?.view_reach_px ?? 120) - 10;
  }

  distanceTo(id) {
    const rp = this.remotes.players.get(id);
    return rp ? Math.hypot(rp.sprite.x - this.pos.x, rp.sprite.y - this.pos.y) : Infinity;
  }

  /** Chạm (không kéo) trúng người chơi khác thì mở trang cá nhân; chồng nhau thì lấy người đứng trước. */
  onPlayerTap(pointer) {
    if (isPanelOpen() || this.frozenByAction || pointer.getDistance() > 10) return;
    const { x, y } = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    const hit = [...this.remotes.players.values()]
      .filter(({ sprite: s }) => Math.abs(x - s.x) <= 15 && y >= s.y - 46 && y <= s.y + 4)
      .sort((a, b) => b.sprite.y - a.sprite.y)[0];
    if (hit) this.showProfile(hit.id);
  }

  /** Người chơi khác gần nhất trong tầm "ngắm đảo" (chỉ ở Sảnh). */
  nearestPlayer() {
    const reach = this.viewReach;
    let best = null;
    for (const rp of this.remotes.players.values()) {
      const d = Math.hypot(rp.sprite.x - this.pos.x, rp.sprite.y - this.pos.y);
      if (d <= reach && (!best || d < best.d)) best = { id: rp.id, name: rp.name, d };
    }
    return best;
  }

  async talkTo(npc) {
    const act = async (fn, id) => {
      try {
        const res = await fn(this.posPayload(), id);
        this.applyResult(res, this.posPayload());
        audio.success();
        toast(res.message, 'success', 3000);
        this.refreshQuests();
      } catch (err) {
        this.handleActionError(err);
      }
    };
    openNpcDialog(
      npc,
      {
        accept: (id) => act(api.acceptQuest, id),
        claim: (id) => act(api.claimQuest, id),
      },
      this.questContext(),
    );
  }

  async logout() {
    realtime.disconnect();
    this.fishing.cleanup();
    await Promise.race([this.autosave.save(), new Promise((r) => setTimeout(r, 1500))]);
    // Thu hồi phiên trên server (mọi thiết bị); lỗi mạng thì vẫn xóa token trên máy
    await api.logout().catch(() => undefined);
    clearToken();
    this.registry.remove('character');
    this.scene.start('Login', { message: 'Bạn đã đăng xuất. Hẹn gặp lại!' });
  }

  /** Biểu cảm vài giây: người xung quanh cũng thấy. Đi chuyển hoặc làm việc khác thì dừng. */
  playEmote(id) {
    if (this.frozenByAction || !EMOTES[id]) return;
    if (vitals.ill) {
      toast('Bạn đang ốm nên chưa biểu cảm được, nghỉ cho khỏe đã nhé.', 'info', 2400);
      return;
    }
    this.standUp();
    this.startClip(id, 2600);
    emoteSymbol(this, EMOTES[id], this.pos.x, this.pos.y);
    audio.pop();
  }

  /** Chạy một clip biểu cảm (người chơi chọn, hoặc tự động theo sức khỏe). */
  startClip(id, ms) {
    this.emote = { id, until: Date.now() + ms };
    this.facing = 'down';
    this.player.play(ensureEmoteAnim(this, lookOf(this.character, vitals.mood, vitals.heavy), id));
  }

  /** Ngồi nghỉ tại chỗ để hồi thể lực; đi lại hoặc làm việc thì đứng dậy. */
  toggleSit() {
    if (this.sitting) {
      this.standUp();
      return;
    }
    if (this.frozen || this.traveling) return;
    this.emote = null;
    this.sitting = true;
    this.facing = 'down';
    this.player.anims.stop();
    this.player.setTexture(this.textureKey, sitFrame('down'));
    this.sendState();
    audio.pop();
    vitals.rest('sit').then((res) => toast(res.message, 'success', 2200)).catch((err) => {
      this.standUp();
      this.handleActionError(err);
    });
  }

  standUp() {
    if (!this.sitting) return;
    this.sitting = false;
    this.player.setFrame(idleFrame('down'));
    vitals.rest('idle').catch(() => {});
  }

  stopEmote() {
    this.emote = null;
    this.player.anims.stop();
    this.player.setTexture(this.textureKey, idleFrame(this.facing));
  }

  get frozenByAction() {
    return this.fishing.active || this.busy;
  }

  /** Nhân vật có đang bị khoá di chuyển không (đang câu, mở cửa sổ, đang làm việc). */
  get frozen() {
    return this.fishing.active || isPanelOpen() || this.busy || this.isTyping();
  }

  update(time, delta) {
    const dt = Math.min(delta, 50) / 1000;
    let v = this.frozen ? { x: 0, y: 0 } : this.moveInput.vector();
    if (this.sea?.anchored && (v.x || v.y)) {
      if (time > (this.anchorHintAt ?? 0)) toast('Đang thả neo. Kéo neo lên rồi mới chạy thuyền được nhé.', 'info', 1800);
      this.anchorHintAt = time + 2500;
      v = { x: 0, y: 0 };
    }
    const moving = v.x !== 0 || v.y !== 0;

    if (moving) {
      this.emote = null;
      this.standUp();
      this.moodClipAt = time + 1500;
      const spd = this.speed * vitals.speed * (this.sea ? this.sea.speed : this.grid.tileAt(this.pos.x, this.pos.y)?.speed ?? 1);
      const body = this.sea ? [BOAT_HALF_W, BOAT_HALF_H] : [BODY_HALF_W, BODY_HALF_H];
      const next = this.grid.move(this.pos.x, this.pos.y, v.x * spd * dt, v.y * spd * dt, ...body);
      const actuallyMoved = next.x !== this.pos.x || next.y !== this.pos.y;
      this.pos = next;
      this.facing = Math.abs(v.x) > Math.abs(v.y) ? (v.x > 0 ? 'right' : 'left') : v.y > 0 ? 'down' : 'up';
      const anim = `${this.textureKey}_walk_${this.facing}`;
      if (this.sea) this.player.setFrame(idleFrame(this.facing)); // đứng lái thuyền, chân không bước
      else if (this.player.anims.currentAnim?.key !== anim || !this.player.anims.isPlaying) this.player.play(anim);
      if (actuallyMoved && !this.sea && time > this.nextStepSound) {
        if (this.wading) {
          audio.puddle();
          waterFx(this).ring(this.pos.x, this.pos.y + 2, 13, 0.7);
        } else if (this.puddles.step(this.pos.x, this.pos.y)) audio.puddle();
        else audio.step();
        this.nextStepSound = time + STEP_SOUND_MS;
      }
    } else if (this.emote && this.emote.until > Date.now() && !this.frozenByAction) {
      // đang biểu cảm: giữ nguyên animation
    } else if (this.emote) {
      this.stopEmote();
    } else if (this.player.anims.isPlaying) {
      this.player.stop();
      this.player.setFrame(idleFrame(this.facing));
    } else if (vitals.mood && !this.sitting && !this.frozenByAction && time > this.moodClipAt) {
      this.startClip(MOODS[vitals.mood].clip, MOOD_CLIP_MS);
      // Kiệt sức thì thở dốc liên tục
      this.moodClipAt = time + MOOD_CLIP_MS + (vitals.current.exhausted ? 0 : MOOD_REST_MS);
    }
    if (this.fishing.state === 'charging') {
      // Đang giữ nút: đứng yên, nhưng xoay được hướng quăng
      const turn = this.moveInput.vector();
      if (isPanelOpen()) this.fishing.cancelCharge();
      else if (!turn.x && !turn.y) this.turnFree = true;
      else if (this.turnFree) {
        this.facing = Math.abs(turn.x) > Math.abs(turn.y) ? (turn.x > 0 ? 'right' : 'left') : turn.y > 0 ? 'down' : 'up';
        this.player.setFrame(idleFrame(this.facing));
        if (this.facing !== this.fishing.facing) this.fishing.turnTo(this.facing);
      }
    }
    this.wade();
    this.sea?.update(time, this.pos, this.facing, moving);
    this.spots?.update(dt);
    this.ambience(time);
    this.syncSprite();
    this.updateNavigation(time);
    this.updateParcel(time);
    this.minimap?.update(this.mapOverlayState());
    this.fishing.update(dt);
    this.dayNight.update(delta);
    if (this.isHome) this.farm.fadeFor(this.pos);
    this.puddles.update(delta, this.env.wetness(), KINDS[this.env.weather().variant]?.rain ?? 0);
    this.city?.update(time, dt, [this.pos, ...[...this.remotes.players.values()].map((r) => r.sprite)]);
    this.pond?.update(dt, { x: this.pos.x, y: this.pos.y, running: moving });
    this.remotes.update();
    this.npcs?.update();
    if (time > this.sendAt && !this.traveling) {
      this.sendAt = time + 1000 / this.gameData.realtime.client_send_hz;
      this.sendState();
    }

    if (time > this.zoneCheckAt) {
      this.zoneCheckAt = time + 300;
      this.checkZone();
    }
    if (time > this.actionCheckAt) {
      this.actionCheckAt = time + 120;
      this.currentAction = this.fishing.active
        ? this.fishingLabel()
        : this.findAction();
      if (this.fishing.active) this.hud.useSkill('fishing');
      this.actionButton.set(isPanelOpen() ? null : this.withCost(this.currentAction));
      this.nearPond = this.currentAction?.kind === 'pond';
      const kit = !isPanelOpen() && (this.currentAction?.kind === 'fish' || this.fishing.active) ? this.fishingGear : null;
      this.gearSlot.set(kit, this.character.gear.baits[kit?.bait?.id]);
    }
    if (time > this.envLabelAt && this.env.ready) {
      this.envLabelAt = time + 1000;
      this.hud.setEnv(this.env.label());
      this.houses.update();
      const phaseId = this.env.phase().id;
      music.setPhase(phaseId);
      const level = { night: 0.7, dusk: 0.45, dawn: 0.2 }[phaseId] ?? 0;
      for (const g of this.lampGlows) g.setAlpha(level);
    }
  }

  /** Lội xuống chỗ nước nông: nửa chân chìm dưới nước. */
  wade() {
    const wet = !this.sea && Boolean(this.grid.tileAt(this.pos.x, this.pos.y)?.soak);
    if (wet === this.wading) return;
    this.wading = wet;
    if (wet) {
      this.player.setCrop(0, 0, this.player.frame.width, Math.round(CHIBI_ORIGIN_Y * this.player.frame.height) - WADE_PX);
      audio.splash();
      splash(this, this.pos.x, this.pos.y);
      if (!this.wadeHint) toast('Nước mát quá! Lội ở đây đi chậm và ướt người, coi chừng lạnh nhé.', 'info', 3200);
      this.wadeHint = true;
    } else this.player.setCrop();
  }

  /** Tiếng của khu: ếch và côn trùng ngoài đầm, hải âu ngoài biển. */
  ambience(time) {
    const sounds = this.zone?.ambience;
    if (!sounds?.length || !this.env.ready || time < (this.soundAt ?? 0)) return;
    this.soundAt = time + 2200 + Math.random() * 5200;
    const dark = ['night', 'dusk', 'dawn'].includes(this.env.phase().id);
    const pick = sounds[Math.floor(Math.random() * sounds.length)];
    if (pick === 'frogs' && (dark || this.env.raining || Math.random() < 0.3)) audio.frog(dark ? 0.1 : 0.05);
    if (pick === 'insects') audio.cricket(dark ? 0.03 : 0.015);
    if (pick === 'gulls' && !dark && Math.random() < 0.5) audio.gull();
  }

  fishingLabel() {
    const { state } = this.fishing;
    const label = { charging: 'Thả ra để quăng!', waiting: 'Thu cần' }[state];
    return { kind: 'cancel', icon: '🎣', label: label ?? 'Đang câu…', disabled: !label };
  }

  checkZone() {
    const s = this.world.tile_size;
    const tx = this.pos.x / s;
    const ty = this.pos.y / s;
    const zone = this.world.zones.find((z) => tx >= z.x && tx < z.x + z.w && ty >= z.y && ty < z.y + z.h) ?? null;
    if (zone && zone.id !== this.currentZone) {
      this.hud.showZone(zone.name);
      audio.pop();
    }
    this.currentZone = zone?.id ?? null;
  }

  questContext() {
    return {
      world: this.world,
      getNpcPos: (npcId) => {
        const hit = (this.npcs?.npcs ?? []).find((n) => n.npc?.id === npcId);
        return hit ? { x: hit.sprite.x, y: hit.sprite.y } : null;
      },
      onNavigate: (loc) => this.navigateTo(loc),
    };
  }

  openQuests() {
    openQuestPanel(this.questContext());
  }

  openBuilding(building) {
    openBuildingPanel(building, {
      gameData: this.gameData,
      character: () => this.character,
      openQuests: () => this.openQuests(),
      openBook: () => this.openBook(),
      openLeaderboard: () => openLeaderboard(this.gameData, this.showProfile),
      openTutorial: () => showTutorial(this.character.id, true),
      openFriends: () => this.openFriends(),
      openOnline: () => openOnlinePanel(this.showProfile),
      useService: async (buildingName, actionId) => {
        try {
          const res = await api.visitBuilding(this.posPayload(), buildingName, actionId);
          this.applyResult(res, this.posPayload());
          audio.success();
          toast(res.message, 'success', 2600);
        } catch (err) {
          this.handleActionError(err);
          throw err;
        }
      },
    });
  }

  mapOverlayState() {
    const remotes = [];
    for (const rp of this.remotes?.players?.values() ?? []) {
      remotes.push({ x: rp.sprite.x, y: rp.sprite.y });
    }
    const npcs = (this.npcs?.npcs ?? []).map((n) => ({ x: n.sprite.x, y: n.sprite.y }));
    return { pos: this.pos, navRoute: this.navRoute, remotes, npcs };
  }

  toggleMap() {
    if (isFullMapOpen()) {
      closeFullMap();
      return;
    }
    if (isPanelOpen()) closePanel();
    openFullMap({
      world: this.world,
      getState: () => this.mapOverlayState(),
      onNavigate: (loc) => this.navigateTo(loc),
      onCancelNav: () => this.clearNavigation(),
      onTeleport: () => this.openTeleport(),
    });
  }

  navigateTo(loc, quiet = false) {
    const points = findPath(this.grid, this.pos.x, this.pos.y, loc.x, loc.y);
    if (!points || points.length === 0) {
      toast('Không tìm được đường đi tới vị trí này.', 'err', 2200);
      return;
    }
    this.navRoute = { name: loc.name || 'Điểm đến', points };
    this.minimap?.update(this.mapOverlayState(), true);
    if (!quiet) toast(`🧭 Đang chỉ đường tới ${this.navRoute.name}`, 'info', 2200);
  }

  clearNavigation() {
    this.navRoute = null;
    this.navGraphics?.clear();
    this.minimap?.update(this.mapOverlayState(), true);
  }

  updateNavigation(time) {
    this.navGraphics.clear();
    if (!this.navRoute?.points?.length) return;

    const pts = this.navRoute.points;
    while (pts.length > 1 && Math.hypot(pts[0].x - this.pos.x, pts[0].y - this.pos.y) < 22) {
      pts.shift();
    }
    const goal = pts[pts.length - 1];
    if (Math.hypot(goal.x - this.pos.x, goal.y - this.pos.y) < 30) {
      const destName = this.navRoute.name;
      this.clearNavigation();
      audio.pop();
      toast(`🎉 Đã tới ${destName}!`, 'ok', 2000);
      return;
    }

    // Vẽ đường dẫn nét đứt màu hồng trên mặt đất
    const g = this.navGraphics;
    const chain = [{ x: this.pos.x, y: this.pos.y }, ...pts];
    g.lineStyle(4, 0xffffff, 0.7);
    g.beginPath();
    g.moveTo(chain[0].x, chain[0].y);
    for (let i = 1; i < chain.length; i++) g.lineTo(chain[i].x, chain[i].y);
    g.strokePath();

    g.lineStyle(2.5, 0xff5c8a, 0.9);
    for (let i = 0; i < chain.length - 1; i++) {
      const a = chain[i];
      const b = chain[i + 1];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const steps = Math.max(1, Math.floor(dist / 14));
      for (let s = 0; s < steps; s += 2) {
        const t0 = s / steps;
        const t1 = Math.min(1, (s + 1) / steps);
        g.beginPath();
        g.moveTo(a.x + (b.x - a.x) * t0, a.y + (b.y - a.y) * t0);
        g.lineTo(a.x + (b.x - a.x) * t1, a.y + (b.y - a.y) * t1);
        g.strokePath();
      }
    }

    // Chấm đích nhấp nhô
    const pulse = 7 + Math.sin(time * 0.008) * 2;
    g.fillStyle(0xff5c8a, 0.25);
    g.fillCircle(goal.x, goal.y, pulse + 4);
    g.fillStyle(0xff5c8a, 0.95);
    g.lineStyle(2, 0xffffff, 1);
    g.fillCircle(goal.x, goal.y, 5);
    g.strokeCircle(goal.x, goal.y, 5);
  }

  onEnvironment({ weatherChanged }) {
    if (!weatherChanged || !this.env.ready) return;
    const { icon, variant } = this.env.weather();
    const farm = this.isHome ? 'ruộng' : 'ruộng ở đảo nhà';
    const note = {
      stars: 'Trời quang, đầy sao!',
      cloudy: 'Mây kéo về che bớt nắng.',
      breezy: 'Gió mát thổi về, cây cối rì rào.',
      fog: 'Sương mù giăng khắp đảo.',
      heat: 'Nắng gắt quá! Mặc đồ thoáng mát nhé.',
      petals: 'Mưa hoa rơi khắp đảo, đẹp quá!',
      leaves: 'Lá vàng bay theo gió thu.',
      starfall: 'Sao băng kìa, ước một điều đi!',
      rain: `Trời đổ mưa rồi — ${farm} được tưới tự nhiên!`,
      drizzle: `Mưa phùn lất phất — ${farm} được tưới tự nhiên!`,
      storm: `Giông bão tới, dễ ướt lắm — ${farm} được tưới tự nhiên!`,
      sunshower: `Vừa mưa vừa nắng, có cầu vồng kìa — ${farm} được tưới tự nhiên!`,
      snow: 'Tuyết rơi rồi! Mặc áo ấm vào nhé.',
      blizzard: 'Bão tuyết tới rồi, vào nhà hoặc mặc thật ấm nhé!',
      cold_wind: 'Gió lạnh đang thổi, nhớ giữ ấm nhé.',
    }[variant] ?? 'Trời nắng đẹp rồi!';
    toast(`${icon} ${note}`, 'info', 3000);
    if (this.isHome) this.farm.refresh();
  }

  /* ---------------- Hành động ---------------- */

  posPayload() {
    return { x: Math.round(this.pos.x * 100) / 100, y: Math.round(this.pos.y * 100) / 100 };
  }

  faceTowards(x, y) {
    const dx = x - this.pos.x;
    const dy = y - this.pos.y;
    this.facing = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
    this.player.setFrame(idleFrame(this.facing));
  }

  /** Cần và mồi đang dùng; bait là undefined khi hết sạch mồi. */
  get fishingGear() {
    const { rods, baits } = this.gameData.fish;
    const { gear } = this.character;
    const has = (id) => gear.baits[id] > 0;
    return {
      rod: rods[gear.rod_level - 1],
      durability: gear.rods.find((r) => r.level === gear.rod_level)?.durability ?? 0,
      bait: baits.find((b) => b.id === gear.bait && has(b.id)) ?? baits.find((b) => has(b.id)),
    };
  }

  /** Đổi nhanh cần và mồi. */
  openGear() {
    if (this.busy || isPanelOpen() || (this.fishing.active && this.fishing.state !== 'waiting')) return;
    openGearPanel(this.gameData, {
      character: () => this.character,
      openContest: () => (this.fishing.active ? toast('Thu cần rồi hãy xem bảng giải nhé.', 'info', 2000) : this.openBook('contest')),
      equip: async (gear) => {
        try {
          this.applyResult(await api.equipGear(gear), this.posPayload());
          audio.success();
        } catch (err) {
          this.handleActionError(err);
        }
      },
    });
  }

  /** Nhấn giữ nút hành động. Trả về true nếu đang ở chỗ câu cá (giữ–thả), false thì xử lý như bấm thường. */
  holdAction() {
    if (this.busy || isPanelOpen() || this.fishing.active || this.findAction()?.kind !== 'fish') return false;
    audio.ensure();
    const { rod, durability, bait } = this.fishingGear;
    const refuse = (message) => {
      audio.error();
      toast(message, 'error', 2800);
      return true;
    };
    if (durability <= 0) return refuse(`${rod.name} gãy mất rồi. Mang tới Tiệm Cá, Chợ Nổi hoặc Cảng sửa, hoặc đổi cần khác nhé.`);
    if (!bait) return refuse('Hết mồi rồi! Ghé Tiệm Cá, Chợ Nổi hoặc Cảng mua thêm nhé.');
    const facing = this.finder.castFacing(this.pos, this.facing, rod.range_tiles * this.world.tile_size);
    if (!facing) return refuse('Mặt nước ở chéo quá, bước thêm cho thẳng hướng nước nhé.');
    if (this.emote) this.stopEmote();
    this.standUp();
    this.facing = facing;
    this.player.stop();
    this.player.setFrame(idleFrame(facing));
    this.turnFree = false; // đang giữ sẵn phím đi thì chưa xoay, nhả ra đã
    this.fishing.charge(this.posPayload(), facing);
    return true;
  }

  /** Server đã nhận cú quăng: trừ mồi và độ bền trên màn hình, báo khi sắp hết. */
  onCast(res) {
    if (!res.landed) return;
    const before = this.fishingGear;
    this.applyResult(res, this.posPayload());
    if (res.notice) toast(res.notice, 'info', 3500);
    const { rod, durability } = this.fishingGear;
    const low = rod.durability * this.gameData.fish.casting.low_durability;
    if (durability > 0 && durability < low && before.durability >= low) toast(`${rod.name} sắp gãy (${durability}/${rod.durability}). Nhớ ghé tiệm đồ câu sửa nhé!`, 'error', 3500);
  }

  async doAction() {
    if (this.busy || isPanelOpen()) return;
    if (this.emote) this.stopEmote();
    this.standUp();
    audio.ensure();
    if (this.fishing.active) {
      this.fishing.cancel();
      return;
    }
    // Luôn tính lại theo vị trí hiện tại (người chơi có thể vừa đi vừa bấm)
    const a = this.findAction();
    if (!a || a.disabled) return;
    switch (a.kind) {
      case 'npc':
        return this.talkTo(a.npc);
      case 'till':
      case 'water':
      case 'harvest':
        return this.runFarm(a.kind, a.tile);
      case 'plant':
        return this.choosePlant(a.tile);
      case 'care':
        return this.careFor(a.tile);
      case 'expand':
        return this.expandGarden();
      case 'garden':
        return this.openGarden();
      case 'fish':
        return toast('Giữ nút để lấy lực, thả ra để quăng cần.', 'info', 2200);
      case 'pond':
        return this.openPond();
      case 'news':
        return this.openNews();
      case 'deliver':
        return this.deliver();
      case 'enter_shop':
        return this.enterShop(a);
      case 'tower':
        return this.enterInside('Tower', a.building, { env: this.env });
      case 'anchor':
        return this.sea.toggleAnchor();
      case 'sea_office':
        return this.openSeaOffice();
      case 'sea_board':
        return openSeaForecast(this.gameData);
      case 'station':
        return this.openStation(a.building);
      case 'lot':
        return this.openLot(a.lot);
      case 'house_menu':
        return this.openMyHouse(a.lot);
      case 'visit':
        return this.enterHouse(a.lot.house.id, false);
      case 'travel':
        return this.travel(a.to);
      case 'view_island':
        return this.viewIsland(a.player);
      default:
        return undefined;
    }
  }

  /** Điều kiện của nút dịch chuyển khi đứng ngoài trời. */
  teleportOpts() {
    return {
      blocked: () => (this.sea && 'Đang ở giữa biển, quay về bến trước nhé.')
        || (this.fishing.active && 'Đang câu cá, thu cần xong rồi đi nhé.')
        || (this.traveling && 'Đang đi rồi, tới nơi đã nhé.')
        || (this.busy && 'Đợi việc đang làm xong đã nhé.'),
      delivery: () => this.delivery,
      onStart: () => {
        this.emote = null;
        this.standUp();
        this.busy = true;
        this.traveling = true;
      },
      onFail: () => {
        this.busy = false;
        this.traveling = false;
      },
      onJobCancelled: () => this.dropParcel(),
    };
  }

  dropParcel() {
    this.setParcel(null);
    this.clearNavigation();
  }

  /** Đi thuyền: server kiểm tra đứng ở bến, đổi bản đồ; client dựng lại cảnh ở bản đồ mới. */
  async travel(to) {
    this.busy = true;
    this.traveling = true;
    this.player.stop();
    audio.pop();
    try {
      const res = await api.travel(this.posPayload(), to);
      this.fishing.cleanup();
      this.registry.set('character', res.character);
      this.scene.restart({ welcome: res.message });
    } catch (err) {
      this.traveling = false;
      this.busy = false;
      this.handleActionError(err);
    }
  }

  /** Bến Thuê Thuyền: chọn vùng biển, thuyền, thùng đá rồi nhổ neo. */
  openSeaOffice() {
    this.player.stop();
    this.player.setFrame(idleFrame(this.facing));
    openSeaPanel(this.gameData, {
      character: () => this.character,
      pos: () => this.posPayload(),
      setCharacter: (ch) => this.setCharacter(ch),
      onResult: (res) => this.applyResult(res, this.posPayload()),
      onError: (err) => this.handleActionError(err),
      onDepart: (res) => {
        this.busy = true;
        this.traveling = true;
        this.fishing.cleanup();
        audio.anchor(false);
        this.registry.set('character', res.character);
        this.cameras.main.fadeOut(420, 174, 224, 244);
        this.time.delayedCall(440, () => this.scene.restart({ welcome: res.message }));
      },
    });
  }

  /** Trạm xe: mua vé rồi đi qua màn chuyển cảnh tới bản đồ bên kia. */
  openStation(building) {
    this.player.stop();
    this.player.setFrame(idleFrame(this.facing));
    openStationPanel(building.name, {
      character: () => this.character,
      pos: () => this.posPayload(),
      setCharacter: (ch) => this.setCharacter(ch),
      onError: (err) => this.handleActionError(err),
      onRide: (res, to) => {
        this.busy = true;
        this.traveling = true;
        this.fishing.cleanup();
        closePanel();
        this.registry.set('character', res.character);
        this.scene.start('Ride', { line: res.line, seconds: res.ride_seconds, to, welcome: res.message });
      },
    });
  }

  /** Ngắm đảo người chơi đứng gần (chỉ xem): mở cảnh IslandView chồng lên, tạm dừng Sảnh. */
  async viewIsland(other) {
    this.busy = true;
    let res;
    try {
      res = await api.viewIsland(other.id);
    } catch (err) {
      this.busy = false;
      this.handleActionError(err);
      return;
    }
    if (res.notifications?.length) this.showNotices(res.notifications);
    closePanel();
    this.player.stop();
    this.ui.hidden = true;
    this.scene.pause();
    this.scene.launch('IslandView', {
      view: res,
      onClose: () => {
        this.ui.hidden = false;
        this.busy = false;
        this.scene.resume();
      },
    });
  }

  /** Bước vào cửa hàng: mua bán vẫn qua các hàm của cảnh này. */
  enterShop({ building, shop }) {
    this.enterInside('Shop', building, {
      shop,
      trade: () => {
        if (this.jobAt(building)) this.openJob(this.jobAt(building));
        else if (!shop) this.openBuilding(building);
        else if (shop.sells_furniture) this.openFurniture();
        else if (shop.sells_medicine) this.openPharmacy(shop);
        else if (shop.services) this.openBuilding(building);
        else if (shop.catalog?.length && !shop.sells_rods) this.openStore(shop);
        else this.openShop(shop);
      },
      sell: shop?.buys_categories?.length && (shop.services || (shop.catalog?.length && !shop.sells_rods)) ? () => this.openShop(shop) : undefined,
    });
  }

  /** Vào trong một tòa nhà: cảnh này tạm dừng, server thấy mình đứng ở cửa. */
  enterInside(scene, building, data) {
    this.busy = true;
    this.player.stop();
    this.player.setFrame(idleFrame(this.facing));
    this.sendState();
    this.input.keyboard.resetKeys();
    // Server tính là đang trong nhà: ấm và khô
    this.insideShop = building.name;
    realtime.send({ type: 'scene', scene: `shop:${building.name}` });
    this.ui.hidden = true;
    this.scene.pause();
    this.scene.launch(scene, {
      building,
      delivery: () => this.delivery,
      onJobCancelled: () => this.dropParcel(),
      ...data,
      onClose: () => {
        this.insideShop = null;
        clearTimeout(this.basketTimer);
        if (!this.scene.isPaused()) return; // Sảnh đã bị dựng lại (ngất, đăng xuất)
        if (this.character.held) {
          this.setCharacter({ ...this.character, held: '' });
          toast('Bạn rời tiệm khi chưa thanh toán nên giỏ đã được trả lại kệ.', 'info', 3200);
        }
        realtime.send({ type: 'scene', scene: 'island' });
        this.ui.hidden = false;
        this.busy = false;
        this.facing = 'down';
        this.player.setFrame(idleFrame('down'));
        this.moveInput.syncJoystick(); // cảnh tiệm vừa gỡ lớp CSS joystick
        this.dayNight.fx.variant = null; // sân thượng có tiếng mưa riêng: bật lại của ngoài phố
        this.scene.resume();
      },
    });
  }

  /* ---------------- Việc làm ---------------- */

  /** Nghề nhận ở tòa nhà này (data/jobs.json), hoặc undefined. */
  jobAt(building) {
    return Object.entries(this.gameData.jobs).find(([, j]) => j.building === building.name)?.[0];
  }

  openJob(job) {
    openJobPanel(this.gameData, job, {
      pos: () => this.posPayload(),
      onError: (err) => this.handleActionError(err),
      onCancel: () => this.dropParcel(),
      onStart: (shift, message) => {
        closePanel();
        if (job === 'milk_tea') return this.brewTea(shift);
        toast(`📦 ${message}`, 'success', 4000);
        this.setParcel(shift);
        this.scene.get('Shop').close();
        this.navigateTo(this.parcel.goal, true);
      },
    });
  }

  brewTea(shift) {
    const back = () => this.insideShop && this.openJob('milk_tea');
    openTeaCounter(this.gameData, shift, {
      submit: async (drinks) => {
        try {
          this.jobDone(await api.finishJob(shift.id, this.posPayload(), drinks));
          closePanel();
        } catch (err) {
          this.handleActionError(err);
        }
        back();
      },
      onLate: () => {
        toast('Hết giờ mất rồi! Lượt này không có lương, lần sau nhanh tay hơn nhé.', 'error', 3500);
        back();
      },
    });
  }

  /** Nhận (hoặc xong) bưu kiện: thẻ trên màn hình và hộp quà nhún nhảy trước cửa nơi nhận. */
  setParcel(shift) {
    this.parcel?.marker.destroy();
    this.parcel = null;
    this.delivery = shift; // ra khỏi thành phố thì việc vẫn còn tính giờ
    if (!this.city) return;
    this.jobChip.set(shift);
    if (!shift) return;
    const b = [...this.world.buildings, ...this.world.towers].find((x) => x.name === shift.task.to);
    const s = this.world.tile_size;
    const goal = { name: b.name, x: (b.x + b.w / 2) * s, y: (b.y + b.h) * s + s / 2 };
    const marker = this.add.text(goal.x, goal.y - 70, '📦', { fontSize: '26px' }).setOrigin(0.5, 1).setDepth(1e6).setResolution(2);
    if (!reducedMotion()) this.tweens.add({ targets: marker, y: goal.y - 80, duration: 500, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    this.parcel = { shift, goal, marker };
  }

  updateParcel() {
    if (!this.parcel) return;
    this.jobChip.tick(this.parcel.shift);
    if (secondsLeft(this.parcel.shift) > 0 || this.busy) return;
    toast('Trễ giờ mất rồi! Lượt này không có lương, lần sau nhanh chân hơn nhé.', 'error', 3500);
    this.setParcel(null);
    this.clearNavigation();
  }

  async deliver() {
    this.busy = true;
    this.player.stop();
    this.player.setFrame(idleFrame('up'));
    const { shift } = this.parcel;
    try {
      const res = await api.finishJob(shift.id, this.posPayload());
      this.setParcel(null);
      this.clearNavigation();
      this.jobDone(res);
    } catch (err) {
      this.handleActionError(err);
      if (['SHIFT_CLOSED', 'SHIFT_NOT_FOUND'].includes(err.code)) this.setParcel(null);
    } finally {
      this.busy = false;
    }
  }

  /** Kết quả một lượt làm: tiền bay lên, báo lên bậc và đồng phục mới. */
  jobDone(res) {
    this.applyResult(res, this.posPayload());
    toast(res.message, res.done ? 'success' : 'error', 3500);
    if (!res.done) return;
    audio.coin();
    sparkle(this, this.pos.x, this.pos.y - 30);
    if (!res.rank_up) return;
    audio.levelUp();
    const { rank, uniform } = res.rank_up;
    toast(`🎉 Lên bậc ${rank}!${uniform ? ` Tặng bạn ${uniform}, về nhà mở tủ đồ là mặc được.` : ''}`, 'success', 6000);
  }

  /** Tiệm bán theo giỏ (data/shops.json → catalog). Giỏ nằm trên server; ở đây chỉ hiện vật cầm trên tay. */
  openStore(shop) {
    const refresh = (character) => {
      this.setCharacter(character);
      if (this.insideShop) this.scene.get('Shop').refreshPlayer();
    };
    const setHeld = (held) => {
      if (this.insideShop && (this.character.held || '') !== held) refresh({ ...this.character, held });
    };
    openStorePanel(this.gameData, shop, {
      character: () => this.character,
      pos: () => this.posPayload(),
      setBasket: (basket) => {
        setHeld(basket?.held ?? '');
        clearTimeout(this.basketTimer);
        // Đã đóng bảng mà giỏ hết hạn thì vẫn phải bỏ giỏ khỏi tay
        if (basket) this.basketTimer = setTimeout(() => setHeld(''), Date.parse(basket.expires_at) - serverNow());
      },
      setCharacter: refresh,
      onPaid: (res) => {
        this.applyResult(res, this.posPayload());
        setHeld('');
      },
      onError: (err) => this.handleActionError(err),
    });
  }

  tileCenter(tile) {
    const s = this.world.tile_size;
    return { x: tile.x * s + s / 2, y: tile.y * s + s / 2 };
  }

  async runFarm(kind, tile, cropId) {
    this.busy = true;
    this.hud.useSkill('farming');
    const c = this.tileCenter(tile);
    // Server gửi sẵn thao tác này mất bao lâu: hoạt ảnh và thời gian chờ cùng theo số đó
    const ms = vitals.current.work[kind].seconds * 1000;
    const readyAt = performance.now() + ms;
    this.faceTowards(c.x, c.y);
    const pos = this.posPayload();
    // Hiệu ứng chạy ngay để cảm giác nhạy; kết quả thật đến từ server
    if (kind === 'till') {
      swingTool(this, this.pos.x, this.pos.y, this.facing, 'tool_hoe', ms);
      this.time.delayedCall(ms / 2, () => {
        audio.hoe();
        dust(this, c.x, c.y + 6);
      });
    } else if (kind === 'water') {
      swingTool(this, this.pos.x, this.pos.y, this.facing, 'tool_can', ms);
      this.time.delayedCall(ms * 0.4, () => {
        audio.water();
        splash(this, c.x, c.y + 4);
      });
    } else if (kind === 'plant') {
      audio.plant();
      dust(this, c.x, c.y + 6);
    }
    try {
      const send = {
        till: () => api.farmTill(pos, tile),
        water: () => api.farmWater(pos, tile),
        plant: () => api.farmPlant(pos, tile, cropId),
        harvest: () => api.farmHarvest(pos, tile),
      }[kind];
      const res = await send().catch(async (err) => {
        if (err.code !== 'COOLDOWN') throw err;
        // Mạng lúc nhanh lúc chậm nên gói tới sớm hơn chút: đợi nốt rồi gửi lại, người chơi không thấy gì
        await new Promise((r) => setTimeout(r, err.details.retry_after * 1000 + 20));
        return send();
      });
      this.applyResult(res, pos);
      this.farm.apply(res.plot);
      if (kind === 'harvest') {
        const code = res.inventory[0].item_code;
        itemPop(this, c.x, c.y, this.pos, itemTexture(this, code, this.gameData));
        floatText(this, this.pos.x, this.pos.y - 46, `+${res.harvested.amount} ${res.harvested.name}`);
        audio.harvest();
        sparkle(this, c.x, c.y);
        const lucky = mutationsOf(this.gameData, res.harvested.mutations);
        if (lucky.length || res.harvested.size === 'giant') {
          // Hái được cây đột biến hoặc trái khổng lồ: khoe cho đáng
          audio.fanfare();
          toast(`${lucky.map((m) => m.icon).join('') || '🏆'} ${res.harvested.name}! Bán được ${res.harvested.value.toLocaleString('vi-VN')} xu.`, 'success', 4500);
          this.startClip('cheer', 1400);
        }
      } else if (kind === 'plant') {
        floatText(this, c.x, c.y - 10, 'Đã gieo!', '#ffffff', '#6fbf73');
      }
    } catch (err) {
      this.handleActionError(err);
    } finally {
      this.hud.useSkill('farming');
      this.time.delayedCall(Math.max(0, readyAt - performance.now()), () => {
        this.busy = false;
      });
    }
  }

  async loadInventory() {
    const res = await api.inventory();
    this.items = res.items;
    this.setCharacter(res.character);
    return this.items;
  }

  async choosePlant(tile) {
    try {
      await this.loadInventory();
    } catch (err) {
      this.handleActionError(err);
      return;
    }
    openSeedPicker(this.gameData, this.items, this.character, (cropId) => this.runFarm('plant', tile, cropId), (gear) => this.useGear(tile, gear));
  }

  /** Cây đang lớn: xem còn bao lâu, có đột biến gì, tưới hoặc dùng dụng cụ. */
  async careFor(tile) {
    try {
      await this.loadInventory();
    } catch (err) {
      this.handleActionError(err);
      return;
    }
    const plot = this.farm.get(tile.x, tile.y);
    if (plot?.state !== 'planted') return;
    openPlantPanel(this.gameData, plot, { items: () => this.items, water: () => this.runFarm('water', tile), use: (gear) => this.useGear(tile, gear) });
  }

  async useGear(tile, gear) {
    if (this.busy) return;
    this.busy = true;
    const c = this.tileCenter(tile);
    this.faceTowards(c.x, c.y);
    const pos = this.posPayload();
    try {
      const res = await api.gardenUse(pos, tile, gear);
      this.applyResult(res, pos);
      res.plots.forEach((p) => this.farm.apply(p));
      this.farm.setDevices(res.devices);
      sparkle(this, c.x, c.y);
      audio.success();
      toast(res.message, 'success', 2600);
    } catch (err) {
      this.handleActionError(err);
    } finally {
      this.time.delayedCall(450, () => {
        this.busy = false;
      });
    }
  }

  async expandGarden() {
    const bed = this.gameData.garden.beds[this.farm.beds];
    if (!bed || !(await confirmPanel({ title: `🌾 Mở ${bed.name.toLowerCase()}`, text: `Hết ${bed.price.toLocaleString('vi-VN')} xu, bạn có thêm ${bed.to - bed.from + 1} ô đất trồng.`, ok: 'Mở đất', cancel: 'Để sau' }))) return undefined;
    return this.gardenAct(() => api.gardenExpand(this.posPayload()));
  }

  /** Gọi một thao tác ở vườn. Trả về kết quả, hoặc undefined nếu server từ chối (đã báo lỗi). */
  async gardenAct(send) {
    try {
      const res = await send();
      this.applyResult(res, this.posPayload());
      if (res.beds !== undefined) {
        this.farm.setBeds(res.beds);
        audio.levelUp();
      } else audio.coin();
      toast(res.message, 'success', 2400);
      return res;
    } catch (err) {
      this.handleActionError(err);
      return undefined;
    }
  }

  async openGarden() {
    this.player.stop();
    this.player.setFrame(idleFrame(this.facing));
    try {
      await this.loadInventory();
    } catch (err) {
      this.handleActionError(err);
      return;
    }
    openGardenPanel(this.gameData, {
      character: () => this.character,
      items: () => this.items,
      weather: () => this.env.weather().variant,
      garden: () => api.garden(),
      buy: (code, qty) => this.gardenAct(() => api.gardenBuy(this.posPayload(), code, qty)),
      sell: (items) => this.gardenAct(() => api.gardenSell(this.posPayload(), items)),
      expand: () => this.gardenAct(() => api.gardenExpand(this.posPayload())),
    });
  }

  async openBag(tab) {
    if (this.fishing.active) return;
    if (tab) bagView.tab = tab;
    try {
      await this.loadInventory();
      const onUse = async (itemCode) => {
        try {
          const medicine = this.gameData.items[itemCode].category === 'medicine';
          const res = await (medicine ? api.useMedicine : api.eat)(itemCode);
          this.applyResult(res, this.posPayload());
          audio.pop();
          toast(res.message, res.effective === false ? 'error' : 'success', 2600);
          openInventoryPanel(this.gameData, this.character, this.items, onUse, (ch) => this.setCharacter(ch));
        } catch (err) {
          this.handleActionError(err);
        }
      };
      openInventoryPanel(this.gameData, this.character, this.items, onUse, (ch) => this.setCharacter(ch));
    } catch (err) {
      this.handleActionError(err);
    }
  }

  async openBook(tab) {
    if (this.fishing.active) return;
    try {
      openFishBook(this.gameData, await api.fishingCollection(), { character: () => this.character, setCharacter: (ch) => this.setCharacter(ch) }, tab);
    } catch (err) {
      this.handleActionError(err);
    }
  }

  async openPharmacy(shop) {
    const attempt = async (fn) => {
      try {
        const res = await fn();
        this.applyResult(res, this.posPayload());
        audio.coin();
        toast(res.message, 'success', 2200);
        return res;
      } catch (err) {
        this.handleActionError(err);
        return undefined;
      }
    };
    try {
      await this.loadInventory();
    } catch (err) {
      this.handleActionError(err);
      return;
    }
    openPharmacyPanel(this.gameData, {
      character: () => this.character,
      items: () => this.items,
      buy: (code, qty, deliver) => attempt(() => api.shopBuy(this.posPayload(), shop.id, code, qty, deliver)),
      examine: async () => (await attempt(() => api.examine(this.posPayload())))?.diagnosis,
    });
  }

  async openShop(shop) {
    let shelf;
    try {
      [shelf] = await Promise.all([api.shelf(shop.id), this.loadInventory()]);
    } catch (err) {
      this.handleActionError(err);
      return;
    }
    const wrap = (fn) => async (...args) => {
      try {
        const res = await fn(...args);
        this.applyResult(res, this.posPayload());
        audio.coin();
        toast(res.message, 'success', 2000);
        // Cá đổi độ tươi, kệ đổi hàng còn lại: lấy lại cả hai cho khỏi lệch giá
        [shelf] = await Promise.all([api.shelf(shop.id), this.loadInventory()]);
      } catch (err) {
        this.handleActionError(err);
      }
    };
    openShopPanel(this.gameData, shop, {
      character: () => this.character,
      items: () => this.items,
      shelf: () => shelf,
      buy: wrap((code, qty) => api.shopBuy(this.posPayload(), shop.id, code, qty)),
      sell: wrap((items) => api.shopSell(this.posPayload(), shop.id, items)),
      buyRod: wrap((level) => api.buyRod(this.posPayload(), level)),
      craftRod: wrap((level) => api.craftRod(this.posPayload(), level)),
      buyTackle: wrap((id) => api.buyTackle(this.posPayload(), id)),
      repairRod: wrap((level) => api.repairRod(this.posPayload(), level)),
      freeBait: wrap(() => api.freeBait(this.posPayload())),
      equip: wrap((gear) => api.equipGear(gear)),
    });
  }

  /* ---------------- Ao cá ---------------- */

  /** Gọi một thao tác ao cá, cập nhật túi + đàn cá theo kết quả. Trả về kết quả, hoặc undefined nếu server từ chối. */
  async pondAct(send, { at } = {}) {
    try {
      const res = await send();
      if (res.character) this.applyResult(res, this.posPayload());
      if (!at) this.pond?.set(res.pond);
      toast(res.message, 'success', 2200);
      return res;
    } catch (err) {
      this.handleActionError(err);
      return undefined;
    }
  }

  get pondActions() {
    return {
      pond: () => this.pond.state,
      bag: () => this.items,
      character: () => this.character,
      release: (code) => this.releaseFish(code),
      take: async (id) => {
        const res = await this.pondAct(() => api.pondTake(this.posPayload(), id));
        if (res) {
          const p = this.pond.waterNear(this.pos.x, this.pos.y);
          this.pond.splash(p.x, p.y, 0.6);
        }
        return res;
      },
      feed: async () => {
        const res = await this.pondAct(() => api.pondFeed(this.posPayload()));
        if (!res) return;
        closePanel();
        this.pond.scatterFood(this.pos);
      },
      upgrade: async (level) => {
        const res = await this.pondAct(() => api.pondUpgrade(this.posPayload(), level));
        if (res) audio.levelUp();
      },
      rename: (id, name) => this.pondAct(() => api.pondRename(id, name)),
    };
  }

  async openPond() {
    if (!this.nearPond || this.busy || this.fishing.active) return;
    this.standUp();
    this.player.stop();
    try {
      const [res] = await Promise.all([api.pond(), this.loadInventory()]);
      this.pond.set(res.pond);
    } catch (err) {
      this.handleActionError(err);
      return;
    }
    openPondPanel(this.gameData, this.pondActions);
  }

  /** Thả một con cá trong túi vào ao. Đang ở cạnh ao thì thấy cá bay xuống nước. */
  async releaseFish(code) {
    const res = await this.pondAct(() => api.pondRelease(this.posPayload(), code), { at: true });
    if (!res) return undefined;
    if (!this.pond) {
      audio.plunge(0.6);
      return res;
    }
    // Ao hiện thêm cá khi nó đã chạm nước; server đã ghi nhận rồi nên không cần chờ
    this.pond.state = res.pond;
    const near = this.finder.waterPoint(this.pos);
    if (near && this.pond.water.dist(near.x, near.y) > 0) {
      this.pond.dropIn(this.pos, code).then((at) => this.pond.set(this.pond.state, { id: res.fish_added, ...at }));
    } else this.pond.set(res.pond);
    return res;
  }

  /** Chạm vào ao: trúng cá thì mở thẻ, trúng nước thì gợn sóng. */
  onPondPointer(pointer) {
    if (isPanelOpen() || this.busy || this.fishing.active) return;
    const { x, y } = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    const info = this.pond.fishAt(x, y);
    if (info) {
      const near = this.nearPond;
      openFishCard(this.gameData, info, { rename: this.pondActions.rename, take: near ? this.pondActions.take : undefined });
    } else if (this.pond.water.contains(x, y)) this.pond.poke(x, y);
  }

  /* ---------------- Nhà ở ---------------- */

  openLot(lot) {
    const hasHouse = Boolean(this.houses.myLot());
    openLotPanel(this.gameData, lot, this.character, hasHouse, async (templateId) => {
      try {
        const res = await api.buyHouse(this.posPayload(), lot.index, templateId);
        this.applyResult(res, this.posPayload());
        audio.levelUp();
        toast(res.message, 'success', 3500);
        closePanel();
        await this.houses.refresh();
      } catch (err) {
        this.handleActionError(err);
      }
    });
  }

  openMyHouse(lot) {
    openHouseMenu(this.gameData, lot, {
      enter: () => this.enterHouse(lot.house.id, true),
      exterior: () => this.openExterior(lot),
      upgrade: () => openUpgradePanel(this.gameData, lot, this.character, async (templateId) => {
        try {
          const res = await api.upgradeHouse(this.posPayload(), templateId);
          this.applyResult(res, this.posPayload());
          audio.levelUp();
          toast(res.message, 'success', 4000);
          closePanel();
          await this.houses.refresh();
        } catch (err) {
          this.handleActionError(err);
        }
      }),
      setAccess: async (access) => {
        try {
          toast((await api.setAccess(access)).message, 'success');
          this.houses.refresh();
          return true;
        } catch (err) {
          this.handleActionError(err);
          return false;
        }
      },
      friends: () => this.openFriends(),
    });
  }

  async openExterior(lot) {
    let storage;
    try {
      storage = (await api.myHouse()).storage;
    } catch (err) {
      this.handleActionError(err);
      return;
    }
    openExteriorEditor(this.gameData, lot, storage, {
      preview: (house) => this.houses.preview(lot.index, house),
      cancel: () => this.houses.preview(lot.index, null),
      save: async (state) => {
        try {
          const res = await api.saveExterior(this.posPayload(), state);
          this.houses.preview(lot.index, null);
          await this.houses.refresh();
          audio.success();
          toast(res.message, 'success');
          return true;
        } catch (err) {
          this.handleActionError(err);
          return false;
        }
      },
    });
  }

  async openFurniture() {
    let storage = {};
    try {
      storage = (await api.myHouse()).storage;
    } catch (err) {
      this.handleActionError(err);
      return;
    }
    openFurnitureShop(this.gameData, {
      character: () => this.character,
      storage: () => storage,
      buy: async (furnitureId) => {
        try {
          const res = await api.buyFurniture(this.posPayload(), furnitureId, 1);
          storage = res.storage;
          this.applyResult(res, this.posPayload());
          audio.coin();
          toast(res.message, 'success', 2200);
        } catch (err) {
          this.handleActionError(err);
        }
      },
    });
  }

  openFriends() {
    openFriendsPanel(this.showProfile, (houseId) => this.visitHouse(houseId));
  }

  /** Sang nhà người khác từ danh sách bạn hoặc trang cá nhân; lúc về đứng lại đúng chỗ này. */
  visitHouse(houseId) {
    const why = this.teleportOpts().blocked();
    if (why) {
      toast(why, 'info', 2400);
      return;
    }
    closePanel();
    this.enterHouse(houseId, false);
  }

  /** Vào nhà: ghi lại vị trí trước cửa để lúc ra đứng đúng chỗ, rồi chuyển sang cảnh trong nhà. */
  enterHouse(houseId, own) {
    this.registry.set('character', { ...this.character, x: this.pos.x, y: this.pos.y });
    audio.pop();
    this.scene.start('House', { houseId, own });
  }

  onFishingResult(res) {
    this.applyResult(res, this.posPayload());
    if (res.caught) {
      audio.fanfare();
      sparkle(this, this.pos.x, this.pos.y - 20);
      floatText(this, this.pos.x, this.pos.y - 46, res.released ? 'Túi đầy, thả về nước' : `+1 ${(res.fish ?? res.treasure).name}`);
      if (res.hold) this.sea?.setHold(res.hold);
      if (res.school) this.spots?.take(res.school);
      showCatchPopup(res, this.gameData, res.fish && ((code) => this.releaseFish(code)));
    } else {
      audio.fail();
      toast(res.message, 'error', 2600);
      this.startClip('sad', 1800);
    }
  }

  setCharacter(character) {
    if (!character) return;
    // Server không gửi vật cầm tay trong hồ sơ nhân vật: giữ cái đang cầm
    character = { held: this.character?.held, ...character };
    const gains = expGains(this.gameData, this.character, character);
    this.character = character;
    this.registry.set('character', character);
    vitals.set(character.vitals);
    this.hud.update(character);
    this.refreshLook();
    if (gains.length) this.showGains(gains);
  }

  /** Exp vừa nhận: mỗi loại một số bay lên đúng màu; lên cấp thì thêm vòng sáng và băng báo. */
  showGains(gains) {
    const { x, y } = this.pos;
    const shown = gains.filter((g) => g.gained > 0);
    shown.forEach(({ track, gained }, i) => {
      const side = (i - (shown.length - 1) / 2) * 52;
      floatText(this, x + side, y - 66, `+${Math.round(gained)} ${track.icon}`, track.color, '#fffdf5');
    });
    const ups = gains.filter((g) => g.leveledUp);
    if (!ups.length) return;
    const big = ups.some((g) => g.code === 'total');
    if (big) audio.levelUp();
    else audio.skillUp();
    for (const g of ups) {
      levelRing(this, x, y, g.track.color, g.code === 'total');
      showLevelUp(g);
    }
  }

  /** Đổi spritesheet của nhân vật mình khi diện mạo thay đổi (tủ đồ). */
  refreshLook() {
    const c = this.character;
    if (!this.player) return;
    const key = ensureChibiTexture(this, lookOf(c, vitals.mood, vitals.heavy));
    if (key === this.textureKey) return;
    this.textureKey = key;
    this.emote = null;
    this.player.anims.stop();
    this.player.setTexture(key, idleFrame(this.facing));
    if (this.sitting) this.player.setFrame(sitFrame('down'));
  }

  /** Cập nhật HUD, túi đồ, kỹ năng từ phản hồi server (server là nguồn sự thật). */
  applyResult(res, sentPos) {
    if (res.notifications?.length) this.showNotices(res.notifications);
    this.setCharacter(res.character);
    this.mergeItems(res.inventory);
    // Server đã nhận vị trí gửi kèm hành động: không cần autosave gửi lại
    this.autosave.lastSaved = { ...sentPos };
  }

  mergeItems(changes) {
    for (const change of changes ?? []) {
      const entry = this.items.find((i) => i.item_code === change.item_code);
      if (entry) entry.quantity = change.quantity;
      else if (change.quantity > 0) {
        const item = this.gameData.items[change.item_code];
        this.items.push({ item_code: change.item_code, name: item.name, category: item.category, quantity: change.quantity, sell_price: item.sell_price, color: item.color });
      }
    }
    this.items = this.items.filter((i) => i.quantity > 0);
  }

  handleActionError(err) {
    if (err?.isNetwork) return; // banner mất kết nối đã hiện
    if (err?.code === 'POSITION_REJECTED' && err.details) {
      this.pos = { x: err.details.x, y: err.details.y };
      this.syncSprite();
    }
    if (err?.code === 'FAINTED') {
      vitals.faint({ message: err.message, ...err.details });
      return;
    }
    if (err?.code === 'COOLDOWN') return; // bấm nhanh quá: bỏ qua nhẹ nhàng
    audio.error();
    toast(err?.message ?? 'Có lỗi xảy ra, thử lại nhé.', 'error', 2600);
  }
}
