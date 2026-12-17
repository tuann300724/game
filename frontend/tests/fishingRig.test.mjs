// Chạy: node --test frontend/tests/fishingRig.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROD_LENGTH, cells, linePoints, restAngle, rodPoints, spring } from '../src/systems/fishingRig.js';

const grip = { x: 100, y: 100 };

test('lúc chờ, ngọn cần không vượt quá phao dù quăng gần hay xa', () => {
  for (const [facing, dx, dy] of [['left', -1, 0], ['right', 1, 0], ['down', 0, 1]]) {
    for (const d of [16, 24, 40, 90, 250]) {
      const spot = { x: grip.x + dx * d, y: grip.y + dy * d };
      const tip = rodPoints(grip, facing, restAngle(facing, grip, spot), 0).at(-1);
      const ahead = dx ? (tip.x - grip.x) * dx : tip.y - grip.y;
      assert.ok(ahead <= d, `${facing} ${d}: ${ahead}`);
    }
  }
});

test('cần cong vẫn giữ nguyên độ dài khi nhìn ngang', () => {
  for (const bend of [-0.8, 0, 1.5]) {
    const pts = rodPoints(grip, 'right', 0.6, bend).slice(1);
    const len = pts.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);
    assert.ok(Math.abs(len - ROD_LENGTH) < 1e-6);
  }
});

test('dây võng nằm trên mặt nước, không chìm xuống dưới; hai đầu giữ nguyên', () => {
  const pts = linePoints({ x: 0, y: -40 }, { x: 50, y: 60 }, { x: 100, y: 0 }, () => 0);
  assert.ok(pts.every((p) => p.y <= 0));
  assert.deepEqual([pts[0], pts.at(-1)], [{ x: 0, y: -40 }, { x: 100, y: 0 }]);
});

test('các ô điểm ảnh nối liền, không hở', () => {
  const list = cells([{ x: 0, y: 0 }, { x: 13.4, y: -7.2 }, { x: 20, y: 30 }]);
  for (let i = 1; i < list.length; i++) {
    assert.equal(Math.max(Math.abs(list[i].x - list[i - 1].x), Math.abs(list[i].y - list[i - 1].y)), 1);
  }
});

test('phao bị nhấn chìm thì nhô lên rồi nằm yên', () => {
  let [x, v] = [5, 70];
  let min = 0;
  for (let i = 0; i < 240; i++) {
    [x, v] = spring(x, v, 0, 120, 6, 1 / 60);
    min = Math.min(min, x);
  }
  assert.ok(min < -1 && Math.abs(x) < 0.1);
});
