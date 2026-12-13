// Điểm vào của client: khởi tạo Phaser, các scene, theo dõi kết nối và phiên đăng nhập.
import { api, clearToken, netEvents } from './api/client.js';
import { BootScene } from './scenes/BootScene.js';
import { CreateCharacterScene } from './scenes/CreateCharacterScene.js';
import { HouseScene } from './scenes/HouseScene.js';
import { IslandViewScene } from './scenes/IslandViewScene.js';
import { LoginScene } from './scenes/LoginScene.js';
import { RideScene } from './scenes/RideScene.js';
import { ShopScene } from './scenes/ShopScene.js';
import { WorldScene } from './scenes/WorldScene.js';
import { audio } from './systems/audio.js';
import { connection } from './systems/connection.js';
import { music } from './systems/music.js';
import { realtime } from './systems/net.js';
import { vitals } from './systems/vitals.js';

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#ffe9f2',
  scale: {
    mode: Phaser.Scale.RESIZE,
    width: window.innerWidth,
    height: window.innerHeight,
  },
  render: { antialias: true },
  scene: [BootScene, LoginScene, CreateCharacterScene, WorldScene, HouseScene, IslandViewScene, ShopScene, RideScene],
});

/** Tắt mọi cảnh, gồm cả cảnh đang tạm dừng (Sảnh khi người chơi ở trong tiệm / ngắm đảo). */
function stopScenes() {
  // Dừng ngay qua SceneManager: scene.scene.stop() chỉ xếp hàng, sẽ tắt luôn cảnh vừa khởi động lại
  for (const { scene } of game.scene.getScenes(false)) {
    if (scene.isActive() || scene.isPaused() || scene.isSleeping()) game.scene.stop(scene.key);
  }
}

// Nhân vật ngất: server đã chuyển chỗ, dựng lại thế giới ở nơi tỉnh dậy
vitals.addEventListener('faint', async (e) => {
  const { character } = await api.myCharacter().catch(() => ({}));
  if (!character) return;
  game.registry.set('character', character);
  stopScenes();
  game.scene.start('World', { welcome: e.detail.message });
});

// Hết phiên / token sai: quay về màn đăng nhập (chỉ xử lý một lần mỗi lượt)
let handlingUnauthorized = false;
netEvents.addEventListener('unauthorized', (e) => {
  if (handlingUnauthorized) return;
  handlingUnauthorized = true;
  realtime.disconnect();
  clearToken();
  stopScenes();
  game.scene.start('Login', { message: e.detail?.message ?? 'Phiên đăng nhập đã hết hạn.' });
  setTimeout(() => {
    handlingUnauthorized = false;
  }, 1000);
});

// Chiều cao thật sự nhìn thấy (trừ thanh địa chỉ, bàn phím ảo) cho giao diện trong nhà
const syncHeight = () => document.documentElement.style.setProperty('--app-h', `${Math.round(window.visualViewport?.height ?? window.innerHeight)}px`);
(window.visualViewport ?? window).addEventListener('resize', syncHeight);
syncHeight();

// AudioContext chỉ được tạo sau tương tác đầu tiên của người chơi
window.addEventListener('pointerdown', () => audio.ensure(), { once: true });
window.addEventListener('keydown', () => audio.ensure(), { once: true });
// Trên cảm ứng, trình duyệt chỉ cho phát tiếng sau khi nhấc ngón tay
window.addEventListener('click', () => audio.ensure(), { once: true });
music.start();

connection.start();

// Hỗ trợ debug khi chạy máy local (không lộ ra khi deploy tên miền thật)
if (['localhost', '127.0.0.1'].includes(location.hostname)) window.__game = game;
