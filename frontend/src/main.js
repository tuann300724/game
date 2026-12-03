// Điểm vào của client: khởi tạo Phaser, các scene, theo dõi kết nối và phiên đăng nhập.
import { clearToken, netEvents } from './api/client.js';
import { BootScene } from './scenes/BootScene.js';
import { CreateCharacterScene } from './scenes/CreateCharacterScene.js';
import { HouseScene } from './scenes/HouseScene.js';
import { IslandViewScene } from './scenes/IslandViewScene.js';
import { LoginScene } from './scenes/LoginScene.js';
import { WorldScene } from './scenes/WorldScene.js';
import { audio } from './systems/audio.js';
import { connection } from './systems/connection.js';
import { realtime } from './systems/net.js';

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
  scene: [BootScene, LoginScene, CreateCharacterScene, WorldScene, HouseScene, IslandViewScene],
});

// Hết phiên / token sai: quay về màn đăng nhập (chỉ xử lý một lần mỗi lượt)
let handlingUnauthorized = false;
netEvents.addEventListener('unauthorized', (e) => {
  if (handlingUnauthorized) return;
  handlingUnauthorized = true;
  realtime.disconnect();
  clearToken();
  for (const scene of game.scene.getScenes(true)) scene.scene.stop();
  game.scene.start('Login', { message: e.detail?.message ?? 'Phiên đăng nhập đã hết hạn.' });
  setTimeout(() => {
    handlingUnauthorized = false;
  }, 1000);
});

// AudioContext chỉ được tạo sau tương tác đầu tiên của người chơi
window.addEventListener('pointerdown', () => audio.ensure(), { once: true });
window.addEventListener('keydown', () => audio.ensure(), { once: true });

connection.start();

// Hỗ trợ debug khi chạy máy local (không lộ ra khi deploy tên miền thật)
if (['localhost', '127.0.0.1'].includes(location.hostname)) window.__game = game;
