// Chạy: node --test frontend/tests/
// Xe ở thành phố: dừng đèn đỏ, nhường người, không chồng lên nhau, và hai máy mở lệch giờ vẫn thấy giống nhau.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Traffic, signalAt, walkerAt } from '../src/systems/cityTraffic.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../data/${name}.json`, import.meta.url)));
const world = read('city');
const life = read('city_life');
const T0 = 1_765_000_000;

const charAt = (x, y) => world.rows[Math.floor(y / 32)]?.[Math.floor(x / 32)];

test('đèn đỏ đúng một chiều mỗi lúc', () => {
  const { junctions } = new Traffic(life, world);
  assert.equal(junctions.length, 8);
  for (const j of junctions) {
    const seen = new Set();
    for (let t = 0; t < 60; t += 0.5) {
      const s = signalAt(life.signal, j, t);
      assert.ok(s.h === 'red' || s.v === 'red');
      seen.add(`${s.h}/${s.v}`);
    }
    assert.ok(seen.has('green/red') && seen.has('red/green') && seen.has('red/red'));
  }
});

test('xe luôn trên mặt đường, không vượt đèn đỏ, không chồng nhau lâu', () => {
  const tr = new Traffic(life, world);
  tr.start(T0);
  let overlap = 0;
  let moved = 0;
  const before = tr.cars.map((c) => c.s);
  for (let t = T0; t < T0 + 180; t += 0.1) {
    const was = tr.cars.map((c) => c.d + c.spec.length / 2);
    tr.update(t, []);
    tr.cars.forEach((c, i) => {
      const ch = charAt(c.x, c.y);
      assert.ok(ch === undefined || 'azZ'.includes(ch), `${c.kind} ra khỏi đường ở ${c.x},${c.y}`);
      const nose = c.d + c.spec.length / 2;
      for (const st of c.route.stops) {
        if (was[i] < st.d - 1 && nose > st.d + 1 && nose - was[i] < 50) assert.ok([t - 0.1, t].some((x) => signalAt(life.signal, st.j, x)[st.axis] !== 'red'), `${c.route.id} vượt đèn`);
      }
      for (const o of tr.cars) {
        if (o.i <= c.i || o.dx !== c.dx || o.dy !== c.dy) continue;
        const along = Math.abs((o.x - c.x) * c.dx + (o.y - c.y) * c.dy);
        const side = Math.abs((o.x - c.x) * c.dy) + Math.abs((o.y - c.y) * c.dx);
        if (side < 15 && along < (o.spec.length + c.spec.length) / 2 - 4) overlap++;
      }
    });
  }
  tr.cars.forEach((c, i) => (moved += c.s - before[i] > 180 * 15 ? 1 : 0));
  assert.equal(moved, tr.cars.length, 'có xe kẹt lại');
  assert.ok(overlap < 1800 * 0.03 * tr.cars.length, `chồng nhau ${overlap} lượt`);
});

test('nhường người đứng giữa đường rồi chạy tiếp', () => {
  const tr = new Traffic(life, world);
  tr.start(T0);
  const me = { x: 800, y: 424 }; // đứng trên vạch trước ga
  const touching = (c) => Math.abs((me.x - c.x) * c.dx + (me.y - c.y) * c.dy) < c.spec.length / 2 && Math.abs((me.x - c.x) * c.dy) + Math.abs((me.y - c.y) * c.dx) < 15;
  while (tr.cars.some(touching)) tr.update((tr.time += 0) + 0.1, []);
  const t0 = tr.time;
  let waited = 0;
  for (let t = t0; t < t0 + 40; t += 0.1) {
    tr.update(t, [me]);
    assert.ok(!tr.cars.some(touching), 'xe đụng người');
    waited = Math.max(waited, tr.cars.filter((c) => c.v === 0 && Math.abs(c.y - 424) < 1).length);
  }
  assert.ok(waited >= 1, 'phải có xe dừng chờ');
  const stuck = tr.cars.filter((c) => c.v < 1 && Math.abs(c.y - 424) < 1 && c.x < 800);
  for (let t = t0 + 40; t < t0 + 70; t += 0.1) tr.update(t, []);
  assert.ok(stuck.every((c) => c.x > 800 || c.v > 0 || c.dx === 0));
});

test('hai người mở game lệch nhau một phút vẫn thấy xe gần như cùng chỗ', () => {
  const [a, b] = [new Traffic(life, world), new Traffic(life, world)];
  a.start(T0);
  for (let t = T0; t <= T0 + 120; t += 0.1) a.update(t, []);
  b.start(T0 + 60);
  for (let t = T0 + 60; t <= T0 + 120; t += 0.1) b.update(t, []);
  const near = a.cars.filter((c, i) => Math.abs(c.s - b.cars[i].s) < 160).length;
  assert.ok(near >= a.cars.length * 0.8, `${near}/${a.cars.length}`);
});

test('người đi đường: 10-15 người, chỉ bước trên ô đi được, có lúc ngồi và ngắm đồ', () => {
  assert.ok(life.walkers.length >= 10 && life.walkers.length <= 15);
  const acts = new Set();
  for (const w of life.walkers) {
    for (let t = 0; t < 400; t += 0.25) {
      const p = walkerAt(w, t, 32);
      acts.add(p.act);
      assert.ok(world.tiles[charAt(p.x, p.y)]?.walkable, `${w.id} ở ${p.x / 32},${p.y / 32}`);
    }
  }
  assert.deepEqual([...acts].sort(), ['look', 'sit', 'walk']);
});
