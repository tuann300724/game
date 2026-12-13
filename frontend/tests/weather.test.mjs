// Chạy: node --test frontend/tests/weather.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

globalThis.window = { matchMedia: () => ({ matches: false }) };
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { KINDS, tileNoise } = await import('../src/systems/weatherFx.js');
const { leanAt } = await import('../src/systems/breeze.js');

test('mọi kiểu thời tiết của server đều có cách vẽ, và ngược lại', () => {
  const env = JSON.parse(readFileSync(new URL('../../data/environment.json', import.meta.url), 'utf8'));
  const ids = env.weather.types.flatMap((t) => t.variants.map((v) => v.id));
  assert.deepEqual([...ids].sort(), Object.keys(KINDS).sort());
  // Kiểu thuộc loại mưa thì phải nghe và thấy mưa (ruộng đang được tưới), kiểu khác thì không
  for (const t of env.weather.types) for (const v of t.variants) assert.equal(Boolean(KINDS[v.id].rain), t.id === 'rain', v.id);
});

test('gió mạnh làm cây nghiêng nhiều hơn và không vượt số khung đã vẽ', () => {
  const reach = (wind) => {
    let most = 0;
    for (let i = 0; i < 2000; i++) {
      const lean = leanAt(i * 0.05, (i * 37) % 2000, (i * 53) % 1500, wind);
      assert.ok(lean >= -4 && lean <= 2);
      most = Math.max(most, Math.abs(lean));
    }
    return most;
  };
  assert.ok(reach(0.25) < reach(0.8) && reach(0.8) < reach(1.9));
});

test('họa tiết mây, sương lặp liền mạch ở mép', () => {
  const n = tileNoise(64, 3, 4);
  for (let y = 0; y < 64; y += 5) assert.ok(Math.abs(n(0, y) - n(63.999, y)) < 0.01 && Math.abs(n(y, 0) - n(y, 63.999)) < 0.01);
});
