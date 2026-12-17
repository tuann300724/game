// NPC đi tuần: vị trí tính bằng đúng công thức của server (backend/app/services/npc_service.py)
// dựa trên giờ server, nên server kiểm tra được người chơi có thật sự đứng gần NPC không.
import { CHIBI_ORIGIN_Y, CHIBI_SCALE, TAG_Y, breathe, ensureChibiTexture, idleFrame, lookOf } from './chibi.js';
import { serverNow } from './serverTime.js';

/** Bản sao của npc_position() phía server. */
export function npcPosition(npc, tSeconds, tile) {
  const pts = npc.path.map(([x, y]) => [x * tile + tile / 2, y * tile + tile / 2]);
  const loop = [...pts, pts[0]];
  const segs = [];
  let total = 0;
  for (let i = 0; i < loop.length - 1; i++) {
    const [a, b] = [loop[i], loop[i + 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    segs.push([a, b, len]);
    total += len;
  }
  if (total <= 0) return { x: pts[0][0], y: pts[0][1], facing: 'down' };
  let d = (tSeconds * npc.speed_px_per_sec) % total;
  for (const [a, b, len] of segs) {
    if (d <= len && len > 0) {
      const k = d / len;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const facing = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
      return { x: a[0] + dx * k, y: a[1] + dy * k, facing };
    }
    d -= len;
  }
  return { x: pts[0][0], y: pts[0][1], facing: 'down' };
}

export class NpcLayer {
  /** @param {string} mapId chỉ dựng NPC của bản đồ này */
  constructor(scene, gameData, mapId) {
    this.scene = scene;
    this.data = gameData.npcs;
    this.tile = gameData.world.tile_size;
    this.npcs = this.data.npcs.filter((npc) => (npc.map ?? 'hub') === mapId).map((npc) => {
      const key = ensureChibiTexture(scene, { ...lookOf(npc), ...npc.look });
      const sprite = breathe(scene.add.sprite(0, 0, key, idleFrame('down')).setOrigin(0.5, CHIBI_ORIGIN_Y).setScale(CHIBI_SCALE));
      const tag = scene.add
        .text(0, 0, `${npc.name}\n${npc.title}`, {
          fontFamily: 'Quicksand, "Segoe UI", sans-serif',
          fontSize: '10px',
          fontStyle: 'bold',
          color: '#ffffff',
          stroke: '#7fb069',
          strokeThickness: 4,
          align: 'center',
        })
        .setOrigin(0.5, 1)
        .setDepth(1e6)
        .setResolution(2);
      const mark = scene.add
        .text(0, 0, '', { fontFamily: 'Quicksand, sans-serif', fontSize: '18px', fontStyle: 'bold', color: '#ffb000', stroke: '#ffffff', strokeThickness: 5 })
        .setOrigin(0.5, 1)
        .setDepth(1e6)
        .setResolution(2);
      scene.tweens.add({ targets: mark, scale: { from: 1, to: 1.2 }, yoyo: true, repeat: -1, duration: 500 });
      return { npc, key, sprite, tag, mark, pos: { x: 0, y: 0 } };
    });
  }

  /** Dấu trên đầu: "?" vàng = có nhiệm vụ chờ nhận thưởng, "!" = có nhiệm vụ mới. */
  setQuests(quests) {
    for (const n of this.npcs) {
      const mine = quests.filter((q) => q.npc_id === n.npc.id);
      n.mark.setText(mine.some((q) => q.status === 'completed') ? '?' : mine.some((q) => q.status === 'offered') ? '!' : '');
    }
  }

  update() {
    const t = serverNow() / 1000;
    for (const n of this.npcs) {
      const p = npcPosition(n.npc, t, this.tile);
      const moved = Math.hypot(p.x - n.pos.x, p.y - n.pos.y) > 0.01;
      n.pos = p;
      n.sprite.setPosition(p.x, p.y).setDepth(p.y);
      const anim = `${n.key}_walk_${p.facing}`;
      if (moved && (n.sprite.anims.currentAnim?.key !== anim || !n.sprite.anims.isPlaying)) n.sprite.play(anim);
      n.tag.setPosition(p.x, p.y - TAG_Y);
      n.mark.setPosition(p.x, p.y - TAG_Y - 24);
    }
  }

  /** NPC gần nhất trong tầm nói chuyện (client chặt hơn server một chút). */
  nearest(pos) {
    const reach = this.data.interact_reach_px - 6;
    let best = null;
    for (const n of this.npcs) {
      const d = Math.hypot(pos.x - n.pos.x, pos.y - n.pos.y);
      if (d <= reach && (!best || d < best.d)) best = { d, npc: n.npc };
    }
    return best?.npc ?? null;
  }
}
