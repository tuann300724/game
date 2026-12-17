// Người chơi khác: tạo sprite chibi theo màu, nội suy giữa các snapshot (trễ vài trăm ms cho mượt),
// tư thế ngồi/nằm/câu, bong bóng chat trên đầu.
import { BUBBLE_Y, CHIBI_ORIGIN_Y, CHIBI_SCALE, EMOTES, REST_FACING, SLEEP_FRAME, TAG_Y, breathe, ensureChibiTexture, ensureEmoteAnim, idleFrame, lookOf, sitFrame } from './chibi.js';
import { serverNow } from './serverTime.js';
import { appear, vanish } from './warpFx.js';
import { BoatSprite } from './zoneArt.js';

const BUFFER_MAX = 30;

/** Biểu tượng nhỏ bay lên khi biểu cảm (tim, giọt nước, dấu giận…). */
export function emoteSymbol(scene, emote, x, y) {
  if (!emote.symbol) return;
  const t = scene.add.text(x + 16, y - 40, emote.symbol, { fontSize: '16px' }).setOrigin(0.5).setDepth(1e6 + 3).setResolution(2);
  scene.tweens.add({ targets: t, y: y - 62, alpha: { from: 1, to: 0 }, duration: 1600, ease: 'Sine.easeOut', onComplete: () => t.destroy() });
}

/** Bong bóng thoại bật lên; gốc tọa độ ở đầu nhọn phía dưới. */
export function speechBubble(scene, text) {
  const txt = scene.add
    .text(0, 0, text, {
      fontFamily: 'Quicksand, "Segoe UI", sans-serif',
      fontSize: '11px',
      fontStyle: 'bold',
      color: '#5b4a68',
      wordWrap: { width: 156, useAdvancedWrap: true },
      align: 'center',
    })
    .setOrigin(0.5, 0.5)
    .setResolution(2);

  const padX = 10;
  const padY = 6;
  const bw = Math.max(32, Math.ceil(txt.width + padX * 2));
  const bh = Math.max(22, Math.ceil(txt.height + padY * 2));
  const r = Math.min(11, bh / 2);

  const bg = scene.add.graphics();
  // Bóng đổ pastel nhẹ
  bg.fillStyle(0xc06c8c, 0.18);
  bg.fillRoundedRect(-bw / 2, -bh - 5 + 2, bw, bh, r);
  // Thân bong bóng kem ấm + viền hồng pastel
  bg.fillStyle(0xfffaf2, 0.97);
  bg.lineStyle(1.6, 0xf4a6b7, 1);
  bg.fillRoundedRect(-bw / 2, -bh - 5, bw, bh, r);
  bg.strokeRoundedRect(-bw / 2, -bh - 5, bw, bh, r);
  // Đuôi nhọn chỉ xuống đầu nhân vật
  bg.fillStyle(0xfffaf2, 0.97);
  bg.fillTriangle(-5, -6, 5, -6, 0, 0);
  bg.lineStyle(1.6, 0xf4a6b7, 1);
  bg.beginPath();
  bg.moveTo(-5, -5.5);
  bg.lineTo(0, 0);
  bg.lineTo(5, -5.5);
  bg.strokePath();

  txt.setPosition(0, -bh / 2 - 5);

  const container = scene.add
    .container(0, 0, [bg, txt])
    .setDepth(1e6 + 2)
    .setScale(0.75)
    .setAlpha(0);

  scene.tweens.add({
    targets: container,
    scale: 1,
    alpha: 1,
    duration: 160,
    ease: 'Back.easeOut',
  });
  return container;
}

export class RemotePlayers {
  /**
   * @param {Phaser.Scene} scene
   * @param {{delayMs: number, bubbleSeconds: number, showBubbles: () => boolean}} opts
   */
  constructor(scene, opts) {
    this.scene = scene;
    this.opts = opts;
    this.players = new Map();
  }

  get count() {
    return this.players.size;
  }

  /** Gói snapshot từ server: trạng thái mới của người chơi trong tầm nhìn + danh sách đã ra khỏi tầm. */
  onSnapshot(msg) {
    for (const p of msg.players) this.upsert(p, msg.t);
    for (const id of msg.gone ?? []) this.remove(id);
  }

  upsert(p, t) {
    let rp = this.players.get(p.id);
    if (!rp) {
      const key = ensureChibiTexture(this.scene, lookOf(p, p.m));
      const sprite = breathe(this.scene.add.sprite(p.x, p.y, key, idleFrame(p.f)).setOrigin(0.5, CHIBI_ORIGIN_Y).setScale(CHIBI_SCALE));
      const tag = this.scene.add
        .text(p.x, p.y - TAG_Y, p.name, {
          fontFamily: 'Quicksand, "Segoe UI", sans-serif',
          fontSize: '11px',
          fontStyle: 'bold',
          color: '#ffffff',
          stroke: '#7a8fc4',
          strokeThickness: 4,
        })
        .setOrigin(0.5, 1)
        .setDepth(1e6)
        .setResolution(2);
      rp = { id: p.id, name: p.name, key, sprite, tag, bubble: null, buffer: [], pose: null };
      this.players.set(p.id, rp);
      // Trên biển: người đứng lái giữa hai lớp thuyền, nhấp nhô theo sóng
      if (p.b) rp.boat = new BoatSprite(this.scene, p.b, p.x, p.y);
      if (p.n) {
        appear(this.scene, sprite, tag); // vừa dịch chuyển tới
      } else {
        sprite.setAlpha(0);
        this.scene.tweens.add({ targets: sprite, alpha: 1, duration: 250 });
      }
    }
    // Người chơi vừa thay đồ: đổi sang spritesheet mới, giữ nguyên khung đang hiển thị
    rp.look = lookOf(p, p.m);
    const lookKey = ensureChibiTexture(this.scene, rp.look);
    if (lookKey !== rp.key) {
      rp.key = lookKey;
      rp.sprite.anims.stop();
      rp.sprite.setTexture(lookKey, idleFrame(p.f));
    }
    rp.buffer.push({ t, x: p.x, y: p.y, f: p.f, a: p.a });
    if (rp.buffer.length > BUFFER_MAX) rp.buffer.shift();
  }

  remove(id) {
    const rp = this.players.get(id);
    if (!rp) return;
    rp.sprite.destroy();
    rp.boat?.destroy();
    rp.tag.destroy();
    rp.bubble?.destroy();
    this.players.delete(id);
  }

  /** Người này vừa dịch chuyển đi: tách hình ra cho tan dần. Nếu chỗ mới vẫn trong tầm nhìn thì snapshot sau tạo hình mới. */
  warpOut(id) {
    const rp = this.players.get(id);
    if (!rp) return;
    this.players.delete(id);
    rp.bubble?.destroy();
    rp.boat?.destroy();
    vanish(this.scene, rp.sprite, rp.tag).then(() => {
      rp.sprite.destroy();
      rp.tag.destroy();
    });
  }

  clear() {
    for (const id of [...this.players.keys()]) this.remove(id);
  }

  /** Bong bóng chat bo tròn phong cách pastel trên đầu người nói (kể cả chính mình nếu truyền sprite). */
  bubble(id, text, ownSprite) {
    if (!this.opts.showBubbles()) return;
    if (ownSprite) {
      this.ownBubble?.bubble?.destroy();
      this.ownBubble = null;
    }
    const target = ownSprite ? { sprite: ownSprite } : this.players.get(id);
    if (!target) return;
    target.bubble?.destroy();

    const container = speechBubble(this.scene, text).setPosition(target.sprite.x, target.sprite.y - BUBBLE_Y);
    target.bubble = container;
    if (ownSprite) this.ownBubble = { bubble: container, sprite: ownSprite };

    const fadeAt = Math.max(200, (this.opts.bubbleSeconds - 0.25) * 1000);
    this.scene.time.delayedCall(fadeAt, () => {
      if (!container.scene) return;
      this.scene.tweens.add({
        targets: container,
        alpha: 0,
        y: container.y - 4,
        duration: 220,
        onComplete: () => {
          if (target.bubble === container) target.bubble = null;
          if (this.ownBubble?.bubble === container) this.ownBubble = null;
          container.destroy();
        },
      });
    });
  }

  update() {
    const renderT = serverNow() - this.opts.delayMs;
    for (const rp of this.players.values()) {
      const buf = rp.buffer;
      if (!buf.length) continue;
      // Tìm hai mốc bao quanh thời điểm vẽ rồi nội suy; nếu trễ nhẹ thì tiến mượt tới mốc mới nhất
      let a = buf[0];
      let b = buf[buf.length - 1];
      for (let i = 0; i < buf.length - 1; i++) {
        if (buf[i].t <= renderT && buf[i + 1].t >= renderT) {
          a = buf[i];
          b = buf[i + 1];
          break;
        }
      }
      let x;
      let y;
      if (renderT >= b.t || a === b) {
        // Tiến mượt từ vị trí hiện tại tới gói mới nhất để giảm cảm giác khựng/trễ
        const curX = rp.sprite.x;
        const curY = rp.sprite.y - (rp.lift ?? 0);
        const dist = Math.hypot(b.x - curX, b.y - curY);
        if (dist > 64) {
          ({ x, y } = b);
        } else {
          x = curX + (b.x - curX) * 0.45;
          y = curY + (b.y - curY) * 0.45;
        }
      } else if (renderT <= a.t) {
        ({ x, y } = a);
      } else {
        const k = (renderT - a.t) / (b.t - a.t);
        x = a.x + (b.x - a.x) * k;
        y = a.y + (b.y - a.y) * k;
      }
      while (buf.length > 2 && buf[1].t < renderT) buf.shift();
      const state = renderT >= b.t ? b : a;
      this.applyPose(rp, state, x, y);
    }
    if (this.ownBubble) this.ownBubble.bubble.setPosition(this.ownBubble.sprite.x, this.ownBubble.sprite.y - BUBBLE_Y);
  }

  applyPose(rp, st, x, y) {
    const s = rp.sprite;
    s.setPosition(x, y).setDepth(y);
    if (st.a !== rp.pose) {
      s.setAngle(st.a === 'sleep' ? REST_FACING.indexOf(st.f) * 90 : 0);
      const emote = st.a.startsWith('e_') ? EMOTES[st.a.slice(2)] : null;
      if (emote) emoteSymbol(this.scene, emote, x, y);
      rp.pose = st.a;
    }
    if (st.a.startsWith('e_') && EMOTES[st.a.slice(2)]) {
      const anim = ensureEmoteAnim(this.scene, rp.look, st.a.slice(2));
      if (s.anims.currentAnim?.key !== anim || !s.anims.isPlaying) s.play(anim);
    } else if (st.a === 'walk' && !rp.boat) {
      const anim = `${rp.key}_walk_${st.f}`;
      if (s.anims.currentAnim?.key !== anim || !s.anims.isPlaying) s.play(anim);
    } else {
      if (s.anims.isPlaying) s.stop();
      s.setTexture(rp.key, st.a === 'sit' ? sitFrame(st.f) : st.a === 'sleep' ? SLEEP_FRAME : idleFrame(st.f));
    }
    if (rp.boat) {
      rp.boat.place(x, y, st.f, this.opts.wave?.() ?? 0);
      rp.lift = rp.boat.bob - 2;
      s.setY(y + rp.lift);
    }
    rp.tag.setPosition(x, y - TAG_Y).setVisible(this.opts.showNames());
    rp.bubble?.setPosition(x, y - BUBBLE_Y);
  }
}
