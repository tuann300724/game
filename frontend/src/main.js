// Điểm vào của client: khởi tạo Phaser, các scene, theo dõi kết nối và phiên đăng nhập.
import { api, clearToken, netEvents } from './api/client.js';
import { BootScene } from './scenes/BootScene.js';
import { CreateCharacterScene } from './scenes/CreateCharacterScene.js';
import { HouseScene } from './scenes/HouseScene.js';
import { IslandViewScene } from './scenes/IslandViewScene.js';
import { LoginScene } from './scenes/LoginScene.js';
import { RideScene } from './scenes/RideScene.js';
import { TowerScene } from './scenes/TowerScene.js';
import { ShopScene } from './scenes/ShopScene.js';
import { WorldScene } from './scenes/WorldScene.js';
import { audio } from './systems/audio.js';
import { connection } from './systems/connection.js';
import { music } from './systems/music.js';
import { realtime } from './systems/net.js';
import { stopScenes } from './systems/scenes.js';
import { comeAshore } from './systems/seaTrip.js';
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
  scene: [BootScene, LoginScene, CreateCharacterScene, WorldScene, HouseScene, IslandViewScene, ShopScene, RideScene, TowerScene],
});

// Nhân vật ngất: server đã chuyển chỗ, dựng lại thế giới ở nơi tỉnh dậy
vitals.addEventListener('faint', async (e) => {
  const { character } = await api.myCharacter().catch(() => ({}));
  if (!character) return;
  game.registry.set('character', character);
  stopScenes(game);
  game.scene.start('World', { welcome: e.detail.message });
});

// Chuyến ra khơi bị khép lại (hết giờ, bão): server đã đưa về cảng
realtime.addEventListener('trip_ended', (e) => comeAshore(game, e.detail.message));

// Quản trị viên vừa chỉnh xu hoặc cấp của mình: tải lại nhân vật, đang ở cảnh nào cũng được
realtime.addEventListener('profile', async () => {
  const { character } = await api.myCharacter().catch(() => ({}));
  if (!character) return;
  const world = game.scene.getScene('World');
  if (world.scene.isActive() || world.scene.isPaused()) world.setCharacter(character);
  else game.registry.set('character', { held: game.registry.get('character')?.held, ...character });
});

// Hết phiên / token sai: quay về màn đăng nhập (chỉ xử lý một lần mỗi lượt)
let handlingUnauthorized = false;
netEvents.addEventListener('unauthorized', (e) => {
  if (handlingUnauthorized) return;
  handlingUnauthorized = true;
  realtime.disconnect();
  clearToken();
  stopScenes(game);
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
