/** Tắt mọi cảnh, gồm cả cảnh đang tạm dừng (Sảnh khi người chơi ở trong tiệm / ngắm đảo). */
export function stopScenes(game) {
  // Dừng ngay qua SceneManager: scene.scene.stop() chỉ xếp hàng, sẽ tắt luôn cảnh vừa khởi động lại
  for (const { scene } of game.scene.getScenes(false)) {
    if (scene.isActive() || scene.isPaused() || scene.isSleeping()) game.scene.stop(scene.key);
  }
}
