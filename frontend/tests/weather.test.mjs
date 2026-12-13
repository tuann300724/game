// Chạy: node --test frontend/tests/weather.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

globalThis.window = { matchMedia: () => ({ matches: false }) };
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { KINDS, tileNoise } = await import('../src/systems/weatherFx.js');
const { MAX_LEAN, MIN_LEAN, leanAt } = await import('../src/systems/breeze.js');
const { placePuddles, puddleStage, wetnessAt } = await import('../src/systems/puddles.js');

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
      assert.ok(lean >= MIN_LEAN && lean <= MAX_LEAN);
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

test('vũng nước đầy dần khi mưa, khô dần sau khi tạnh', () => {
  const t0 = Date.parse('2026-12-13T10:00:00Z');
  const at = (min, ended) => wetnessAt({ started_at: '2026-12-13T10:00:00Z', ended_at: ended ? '2026-12-13T11:00:00Z' : null, wet: 1, fill_minutes: 6, dry_minutes: 25 }, t0 + min * 60000);
  assert.equal(wetnessAt(null, t0), 0);
  assert.equal(at(0), 0);
  assert.ok(at(3) > 0.4 && at(3) < 0.6);
  assert.equal(at(59), 1);
  assert.equal(at(60, true), 1);
  assert.ok(at(70, true) < 1 && at(70, true) > at(80, true));
  assert.equal(at(86, true), 0);
  assert.equal(puddleStage(0, 0), 0);
  assert.equal(puddleStage(1, 1), 6);
  assert.ok(puddleStage(0.5, 0.1) > puddleStage(0.5, 0.8));
});

test('vũng nước chỉ nằm trên đất phẳng, bản đồ nào cũng có', () => {
  for (const name of ['world', 'home_island', 'city']) {
    const world = JSON.parse(readFileSync(new URL(`../../data/${name}.json`, import.meta.url), 'utf8'));
    const spots = placePuddles(world);
    assert.ok(spots.length > 12 && spots.length < 400, `${name}: ${spots.length}`);
    for (const p of spots) {
      const tile = world.tiles[world.rows[Math.floor(p.y / world.tile_size)][Math.floor(p.x / world.tile_size)]];
      assert.ok(tile.walkable, name);
    }
  }
});
