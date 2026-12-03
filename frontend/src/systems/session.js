// Điều hướng sau khi có token: chưa có nhân vật -> màn tạo nhân vật, có rồi -> vào thế giới.
import { api } from '../api/client.js';

/**
 * @param {Phaser.Scene} scene scene hiện tại
 * @param {string} [welcome] lời chào hiển thị khi vào thế giới
 */
export async function enterGame(scene, welcome) {
  try {
    const res = await api.myCharacter();
    scene.registry.set('character', res.character);
    scene.scene.start('World', { welcome });
  } catch (err) {
    if (err.code === 'NO_CHARACTER') {
      scene.scene.start('CreateCharacter');
      return;
    }
    throw err;
  }
}
