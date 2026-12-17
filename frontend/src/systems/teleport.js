// Nút dịch chuyển: có ở mọi cảnh. Server quyết giá, hồi chiêu và chỗ đứng; ở đây lo nút, hiệu ứng và dựng cảnh mới.
import { api, isSending } from '../api/client.js';
import { closePanel, isPanelOpen } from '../ui/panel.js';
import { createTeleportButton, createVeil, openTeleportPanel } from '../ui/teleportPanel.js';
import { secondsLeft } from '../ui/jobPanel.js';
import { toast } from '../ui/toast.js';
import { audio } from './audio.js';
import { stopScenes } from './scenes.js';
import { serverNow } from './serverTime.js';
import { VANISH_MS, appear, vanish } from './warpFx.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const VEIL_IN_MS = 260;

let veil = null; // mây trắng đang phủ, sống qua lúc đổi cảnh
let moving = false;

/** Số giây còn lại của hồi chiêu. */
const cooldownLeft = (character) => (character.teleport_ready_at ? Math.max(0, (Date.parse(character.teleport_ready_at) - serverNow()) / 1000) : 0);

/** Dựng lại thế giới ở nơi server vừa đưa tới. */
function enterWorld(game, character) {
  game.registry.set('character', character);
  stopScenes(game);
  game.scene.start('World', { arrive: Boolean(veil) });
}

/** Gửi yêu cầu. Mất mạng giữa chừng thì hỏi lại xem server đã kịp dịch chuyển chưa. Trả về nhân vật ở chỗ mới. */
async function requestTeleport(game, to) {
  const before = game.registry.get('character').teleport_ready_at;
  try {
    return (await api.teleport(to)).character;
  } catch (err) {
    if (!err.isNetwork) throw err;
    const { character } = await api.myCharacter().catch(() => ({}));
    if (character && character.teleport_ready_at !== before) return character;
    if (!character) catchUp(game, before);
    throw err;
  }
}

/** Vẫn chưa hỏi được: có mạng lại thì kiểm tra lần nữa, lỡ server đã dịch chuyển xong thì theo tới đó. */
async function catchUp(game, before) {
  for (const ms of [3000, 5000, 10000, 20000, 40000]) {
    await wait(ms);
    if (moving || game.registry.get('character')?.teleport_ready_at !== before) return;
    const { character } = await api.myCharacter().catch(() => ({}));
    if (!character) continue;
    if (character.teleport_ready_at !== before) enterWorld(game, character);
    return;
  }
}

/**
 * Gắn nút, phím T và bảng chọn nơi đến vào một cảnh.
 * @param {Phaser.Scene} scene cảnh có player (và nameTag nếu ở ngoài trời)
 * @param {{mount: (el: HTMLElement) => void, blocked?: () => string | null | undefined | false, delivery?: () => object | null,
 *   onStart?: () => void, onFail?: () => void, onJobCancelled?: () => void}} opts blocked: lý do chưa đi được
 */
export function attachTeleport(scene, opts) {
  const { game } = scene;
  const gameData = game.registry.get('gameData');
  const character = () => game.registry.get('character');
  const reason = () => (moving ? 'Đang dịch chuyển rồi, đợi chút nhé.' : opts.blocked?.() || (isSending() ? 'Đợi việc đang làm xong đã nhé.' : null));
  const delivery = () => {
    const shift = opts.delivery?.();
    return shift && secondsLeft(shift) > 0 ? shift : null;
  };
  let panel = null;

  const go = async (to) => {
    const why = reason();
    if (why) {
      toast(why, 'info', 2400);
      return;
    }
    moving = true;
    closePanel();
    audio.warp();
    opts.onStart?.();
    const kb = scene.input.keyboard;
    kb.resetKeys();
    kb.enabled = false;
    scene.moveInput?.setEnabled(false);
    const world = { home: gameData.home, hub: gameData.world, city: gameData.city }[to] ?? gameData.maps[to];
    veil = createVeil(world.name);
    try {
      const gone = scene.player ? vanish(scene, scene.player, scene.nameTag) : null;
      const reply = requestTeleport(game, to);
      reply.catch(() => {}); // lỗi được bắt ở await bên dưới, sau khi hiệu ứng chạy xong
      await wait(VANISH_MS - VEIL_IN_MS + 60);
      veil.show();
      const [next] = await Promise.all([reply, gone, wait(VEIL_IN_MS)]);
      kb.enabled = true;
      enterWorld(game, next);
    } catch (err) {
      veil?.remove();
      veil = null;
      kb.enabled = true;
      // Cảnh có thể đã bị dựng lại trong lúc chờ (ngất, hết phiên)
      if (scene.scene.isActive() && scene.player?.active) {
        scene.moveInput?.setEnabled(true);
        opts.onFail?.();
        appear(scene, scene.player, scene.nameTag);
        if (err.details?.ready_at) {
          character().teleport_ready_at = err.details.ready_at;
        }
        audio.error();
        toast(err.isNetwork ? 'Mất mạng nên cổng chưa mở được, bạn vẫn ở chỗ cũ.' : err.message || 'Chưa dịch chuyển được, thử lại nhé.', 'error', 3200);
      }
    } finally {
      moving = false;
    }
  };

  const open = () => {
    const why = reason();
    if (why) {
      audio.error();
      toast(why, 'info', 2400);
      return;
    }
    panel = openTeleportPanel({
      gameData,
      character,
      cooldown: () => cooldownLeft(character()),
      go,
      onJobCancelled: () => opts.onJobCancelled?.(),
      reopen: open,
      onClose: () => {
        panel = null;
      },
    });
  };

  const button = createTeleportButton({
    seconds: gameData.travel.teleport.cooldown_seconds,
    cooldown: () => cooldownLeft(character()),
    reason: () => reason() ?? (delivery() && 'Đang giao hàng, giao xong hoặc hủy việc rồi đi nhé.'),
    onClick: open,
  });
  opts.mount(button.el);
  scene.input.keyboard.on('keydown-T', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '')) return;
    if (panel) closePanel();
    else if (!isPanelOpen()) open();
  });
  scene.events.once('shutdown', () => button.destroy());
  return { open };
}

/** Cảnh ngoài trời vừa dựng xong sau khi dịch chuyển: mây tan, nhân vật tụ lại. */
export async function arrive(scene, onDone) {
  const cover = veil;
  veil = null;
  scene.player.setVisible(false);
  scene.nameTag.setAlpha(0);
  await wait(60); // để khung hình đầu tiên vẽ xong sau lớp mây
  cover?.hide();
  audio.warp(true);
  await wait(120);
  if (scene.player?.active) await appear(scene, scene.player, scene.nameTag);
  onDone();
}
