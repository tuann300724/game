// Trên biển: con thuyền của mình, thả/kéo neo, thanh thông tin chuyến đi, cảnh báo bão; và các điểm câu có đàn cá (biển lẫn đầm).
// Server quyết hết: thời gian, bão, chỗ câu. Ở đây chỉ hiện lại và gửi ý định.
import { api } from '../api/client.js';
import { h } from '../ui/dom.js';
import { confirmPanel } from '../ui/panel.js';
import { toast } from '../ui/toast.js';
import { audio } from './audio.js';
import { stopScenes } from './scenes.js';
import { serverNow } from './serverTime.js';
import { waterFx } from './waterFx.js';
import { BoatSprite, buoyTexture } from './zoneArt.js';

const SYNC_MS = 20000;
const kgText = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const clockText = (sec) => `${Math.floor(Math.max(0, sec) / 60)}:${String(Math.max(0, Math.floor(sec % 60))).padStart(2, '0')}`;
const left = (iso) => (Date.parse(iso) - serverNow()) / 1000;

let landing = false;
/** Chuyến đi đã khép (hết giờ, bão, về bến): dựng lại thế giới ở chỗ server vừa đưa tới. */
export async function comeAshore(game, message) {
  if (landing) return;
  landing = true;
  try {
    const { character } = await api.myCharacter();
    game.registry.set('character', character);
    stopScenes(game);
    game.scene.start('World', { welcome: message });
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    landing = false;
  }
}

/** Điểm câu: vòng sóng và cá quẫy khi còn đàn cá, vơi rồi thì mặt nước lặng. Ngoài khơi có thêm phao báo. */
export class FishSpots {
  constructor(scene, world, spots, buoys) {
    this.fx = waterFx(scene);
    const s = world.tile_size;
    this.spots = spots.map((spot) => {
      const x = (spot.x + 0.5) * s;
      const y = (spot.y + 0.5) * s;
      const tag = scene.add.text(x, y - (buoys ? 42 : 20), spot.name, {
        fontFamily: 'Quicksand, "Segoe UI", sans-serif', fontSize: '10px', fontStyle: 'bold', color: '#ffffff', stroke: '#3f7f9a', strokeThickness: 4,
      }).setOrigin(0.5, 1).setDepth(y + 2).setResolution(2).setAlpha(0.9);
      const buoy = buoys ? scene.add.image(x, y, buoyTexture(scene)).setOrigin(0.5, 0.85).setDepth(y) : null;
      if (buoy) scene.tweens.add({ targets: buoy, y: y - 3, angle: { from: -4, to: 4 }, duration: 1500 + spot.x * 10, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      return { ...spot, px: x, py: y, reach: spot.radius * s, left: spot.stock, tag, buoy, next: Math.random() * 1500 };
    });
    this.view = scene.cameras.main;
  }

  /** @param {{id: string, stock: number}[]} stocks số cá còn lại từng điểm (server tính) */
  set(stocks = []) {
    for (const { id, stock } of stocks) {
      const spot = this.spots.find((p) => p.id === id);
      if (!spot) continue;
      spot.left = stock;
      spot.tag.setText(stock > 0 ? spot.name : `${spot.name} (vơi cá)`);
      spot.buoy?.setAlpha(stock > 0 ? 1 : 0.55);
    }
  }

  /** Vừa câu được một con ở điểm này. */
  take(id) {
    const spot = this.spots.find((p) => p.id === id);
    if (spot) this.set([{ id, stock: Math.max(0, spot.left - 1) }]);
  }

  nearest(pos) {
    return this.spots.map((p) => ({ ...p, d: Math.hypot(p.px - pos.x, p.py - pos.y) })).filter((p) => p.d <= p.reach).sort((a, b) => a.d - b.d)[0] ?? null;
  }

  update(dt) {
    const seen = this.view.worldView;
    for (const p of this.spots) {
      p.next -= dt * 1000;
      if (p.next > 0 || !seen.contains(p.px, p.py)) continue;
      p.next = p.left > 0 ? 260 + Math.random() * 520 : 2600;
      const a = Math.random() * Math.PI * 2;
      const far = Math.sqrt(Math.random()) * p.reach * 0.8;
      const x = p.px + Math.cos(a) * far;
      const y = p.py + Math.sin(a) * far * 0.7;
      this.fx.ring(x, y, 7 + Math.random() * 8, 0.9, 0.75);
      if (p.left > 0 && Math.random() < 0.22) this.fx.spray(x, y, { count: 5, speed: 60 });
    }
  }
}

export class SeaTrip {
  /**
   * @param {Phaser.Scene} scene WorldScene đang ở một vùng biển
   * @param {{onError: (err: Error) => void}} hooks
   */
  constructor(scene, hooks) {
    this.scene = scene;
    this.hooks = hooks;
    this.data = scene.gameData.sea;
    this.trip = null;
    this.boat = null;
    this.busy = false;
    this.warned = null;
    this.wakeAt = 0;
    const chip = (icon) => {
      const text = h('b', {});
      return { el: h('span', { class: 'trip-chip' }, h('span', { 'aria-hidden': 'true' }, icon), text), text };
    };
    this.time = chip('⏱️');
    this.sea = chip('🌊');
    this.hold = chip('🧊');
    this.alert = h('div', { class: 'trip-alert', role: 'alert', hidden: true });
    this.anchorBtn = h('button', { type: 'button', class: 'btn trip-btn', onclick: () => this.toggleAnchor() }, '⚓ Thả neo');
    this.homeBtn = h('button', { type: 'button', class: 'btn btn-primary trip-btn', onclick: () => this.goHome() }, '🏠 Về bến');
    this.el = h('div', { class: 'trip-bar' },
      h('div', { class: 'trip-info', 'aria-live': 'off' }, this.time.el, this.sea.el, this.hold.el),
      this.alert,
      h('div', { class: 'trip-buttons' }, this.anchorBtn, this.homeBtn));
    this.sync();
    this.timer = setInterval(() => this.sync(), SYNC_MS);
    this.clock = setInterval(() => this.tick(), 500);
  }

  get anchored() {
    return Boolean(this.trip?.anchor);
  }

  get spec() {
    return this.data.boats.find((b) => b.id === this.trip?.boat);
  }

  get speed() {
    return this.spec?.speed_mult ?? 0.6;
  }

  get wave() {
    return this.trip?.sea.wave ?? 0;
  }

  async sync() {
    let res;
    try {
      res = await api.trip();
    } catch {
      return; // mất mạng: lần sau hỏi lại, chuyến đi vẫn tính giờ ở server
    }
    if (this.closed) return;
    if (!res.trip || res.map_id !== this.scene.world.map_id) {
      comeAshore(this.scene.game, 'Chuyến đi đã kết thúc, bạn đang ở Cảng Hải Đăng.');
      return;
    }
    this.set(res.trip);
    this.scene.spots?.set(res.spots);
  }

  set(trip) {
    this.trip = trip;
    if (!this.boat) this.boat = new BoatSprite(this.scene, trip.boat, this.scene.pos.x, this.scene.pos.y);
    this.anchorBtn.textContent = this.anchored ? '⚓ Kéo neo' : '⚓ Thả neo';
    this.sea.el.firstChild.textContent = trip.sea.icon;
    this.sea.text.textContent = trip.sea.name;
    this.setHold(trip.hold);
    this.tick();
  }

  setHold(hold) {
    if (!this.trip) return;
    this.trip.hold = hold;
    this.hold.el.hidden = !hold.max_weight;
    this.hold.text.textContent = `${kgText.format(hold.weight)}/${hold.max_weight} kg`;
  }

  /** Đồng hồ và cảnh báo: sắp bão thì nhắc trước, bão tới thì đếm ngược tới lúc bị kéo về. */
  tick() {
    const { trip } = this;
    if (!trip) return;
    const sec = left(trip.ends_at);
    this.time.text.textContent = clockText(sec);
    this.time.el.classList.toggle('hurry', sec < 60);
    const storm = trip.storm_at ? left(trip.storm_at) : Infinity;
    const tow = trip.tow_at ? left(trip.tow_at) : null;
    let text = '';
    if (tow !== null) text = `⛈️ Bão tới rồi! Quay về bến ngay, ${clockText(tow)} nữa đội cứu hộ sẽ kéo thuyền về.`;
    else if (storm <= 0) text = '⛈️ Bão đang ập tới, quay về bến ngay!';
    else if (storm < this.data.weather.warn_before_minutes * 60) text = `⚠️ Bão tới sau ${clockText(storm)}, chuẩn bị quay về nhé.`;
    this.alert.hidden = !text;
    this.alert.textContent = text;
    this.alert.classList.toggle('danger', tow !== null || storm <= 0);
    const level = tow !== null || storm <= 0 ? 'storm' : text ? 'soon' : null;
    if (level && level !== this.warned) {
      audio.alarm();
      toast(text, 'error', 5000);
    }
    this.warned = level;
    if (((storm <= 0 && tow === null) || (tow !== null && tow <= 0) || sec <= 0) && !this.asked) {
      // Vừa qua mốc: hỏi server ngay thay vì chờ nhịp sau
      this.asked = true;
      setTimeout(() => this.sync().finally(() => { this.asked = false; }), 1500);
    }
  }

  async toggleAnchor() {
    if (this.busy || !this.trip || this.scene.fishing.active) return;
    this.busy = true;
    const down = !this.anchored;
    try {
      const res = await api.anchor(this.scene.posPayload(), down);
      this.set(res.trip);
      audio.anchor(down);
      toast(res.message, 'info', 1800);
    } catch (err) {
      this.hooks.onError(err);
    } finally {
      this.busy = false;
    }
  }

  async goHome() {
    if (this.busy || !this.trip) return;
    if (this.scene.fishing.active) {
      toast('Thu cần xong rồi hãy về nhé.', 'info', 2000);
      return;
    }
    if (left(this.trip.ends_at) > 60 && !this.trip.tow_at) {
      const ok = await confirmPanel({ title: 'Quay về bến?', text: `Chuyến đi còn ${clockText(left(this.trip.ends_at))}. Về bến là kết thúc chuyến, cá vẫn giữ nguyên.`, ok: 'Về bến', cancel: 'Câu tiếp' });
      if (!ok || this.closed) return;
    }
    this.busy = true;
    try {
      const res = await api.endTrip();
      audio.success();
      this.scene.traveling = true;
      this.scene.registry.set('character', res.character);
      this.scene.scene.restart({ welcome: res.message, notices: res.notifications });
    } catch (err) {
      this.hooks.onError(err);
    } finally {
      this.busy = false;
    }
  }

  /** Nút hành động khi chưa có việc gì khác: gần đàn cá thì gợi ý thả neo. */
  action(pos) {
    if (this.anchored) return { kind: 'fish', icon: '🎣', label: 'Giữ để quăng cần' };
    const near = this.scene.spots?.nearest(pos);
    return { kind: 'anchor', icon: '⚓', label: near ? `Thả neo ở ${near.name}` : 'Thả neo' };
  }

  /** @param {boolean} moving thuyền đang chạy thì có vệt sóng phía sau */
  update(time, pos, facing, moving) {
    this.boat?.place(pos.x, pos.y, facing, this.wave);
    if (!moving || time < this.wakeAt) return;
    this.wakeAt = time + 130;
    const [dx, dy] = { left: [1, 0], right: [-1, 0], up: [0, 1], down: [0, -1] }[facing];
    const fx = waterFx(this.scene);
    fx.ring(pos.x + dx * 26 + (Math.random() - 0.5) * 8, pos.y + 8 + dy * 20, 10 + Math.random() * 6, 0.9, 0.7);
    if (this.wave > 1 && Math.random() < 0.4) fx.spray(pos.x - dx * 28, pos.y, { count: 5, speed: 90 });
  }

  destroy() {
    this.closed = true; // cảnh dùng lại cùng một đối tượng: câu trả lời tới muộn của chuyến cũ phải bỏ
    clearInterval(this.timer);
    clearInterval(this.clock);
  }
}
