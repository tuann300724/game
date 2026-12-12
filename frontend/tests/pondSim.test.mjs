// Chạy: node --test frontend/tests/
// Cho 20 con cá bơi hơn một phút: không con nào lên bờ, xoay giật cục hay đứng hình.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { JOINTS, Swimmer, WaterMap } from '../src/systems/pondSim.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../data/${name}.json`, import.meta.url)));
const world = read('home_island');
const pond = read('pond');

/** Số ngẫu nhiên có hạt giống để lần nào chạy cũng giống nhau. */
function seeded(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeFish(water, rng, count) {
  return Object.entries(pond.species).slice(0, count).map(([, sp], i) =>
    new Swimmer({ id: i, style: pond.styles[sp.style], styleId: sp.style, length: sp.length }, water, { rng }));
}

function swim(fish, ctx, seconds, fps, each) {
  for (let f = 0; f < seconds * fps; f++) {
    ctx.frame?.(f / fps);
    for (const s of fish) {
      const before = { h: s.heading, x: s.x, y: s.y };
      s.update(1 / fps, ctx);
      each?.(s, before, f);
    }
  }
}

const worstJitter = (a) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));

for (const [name, opts] of Object.entries({
  'ngày thường': {},
  'đêm mưa': { night: true, rain: true },
  'bị dọa liên tục và được cho ăn': { scare: true },
  'máy chậm 20 khung/giây': { fps: 20, scare: true },
})) {
  for (let seed = 1; seed <= 5; seed++) {
    test(`70 giây bơi, ${name}, lượt ${seed}`, () => {
      const rng = seeded(seed);
      const water = new WaterMap(world);
      const fish = makeFish(water, rng, 20);
      const fps = opts.fps ?? 60;
      const ctx = { fish, foods: [], curious: null, night: opts.night, rain: opts.rain };
      if (opts.scare) {
        ctx.frame = (t) => {
          if (Math.abs(t % 4) < 0.02) fish.forEach((s) => Math.hypot(s.x - 170, s.y - 500) < 120 && s.startle(170, 500));
          if (Math.abs(t % 9) < 0.02) ctx.foods = Array.from({ length: 8 }, () => ({ ...water.randomPoint(rng) }));
          ctx.curious = t % 13 > 9 ? water.center : null;
        };
      }
      const idle = new Map();
      const last = new Map();
      swim(fish, ctx, 70, fps, (s, b, f) => {
        if (s.still) return;
        assert.ok(Number.isFinite(s.x + s.y + s.heading + s.z), 'tọa độ hỏng');
        for (const p of s.body.points) assert.ok(water.dist(s.x + p.x, s.y + p.y) > 0, `cá ${s.id} (${s.styleId}) lòi lên bờ`);
        // Không xoay giật: tối đa ~5 rad/giây, và không nhảy cóc
        assert.ok(worstJitter(s.heading - b.h) <= 6.2 / fps, `cá ${s.id} xoay giật`);
        assert.ok(Math.hypot(s.x - b.x, s.y - b.y) <= 100 / fps + 1.5, `cá ${s.id} nhảy cóc`);
        // Không đứng hình: thân luôn uốn lượn
        const tail = s.body.points[JOINTS - 1];
        const key = `${(s.x + tail.x).toFixed(2)},${(s.y + tail.y).toFixed(2)}`;
        idle.set(s.id, last.get(s.id) === key ? (idle.get(s.id) ?? 0) + 1 : 0);
        last.set(s.id, key);
        assert.ok(idle.get(s.id) < fps / 2, `cá ${s.id} đứng hình ở giây ${f / fps}`);
      });
    });
  }
}

test('cá đi khắp ao chứ không kẹt một góc', () => {
  const rng = seeded(9);
  const water = new WaterMap(world);
  const fish = makeFish(water, rng, 20);
  const seen = fish.map(() => ({ x0: 1e9, x1: -1e9 }));
  swim(fish, { fish, foods: [], curious: null }, 120, 30, (s) => {
    seen[s.id].x0 = Math.min(seen[s.id].x0, s.x);
    seen[s.id].x1 = Math.max(seen[s.id].x1, s.x);
  });
  for (const s of fish) if (!s.still && s.styleId !== 'hover') assert.ok(seen[s.id].x1 - seen[s.id].x0 > 60, `cá ${s.id} (${s.styleId}) chỉ quanh quẩn một chỗ`);
});

test('rải thức ăn thì cả đàn lao tới ăn hết', () => {
  const rng = seeded(4);
  const water = new WaterMap(world);
  const fish = makeFish(water, rng, 20);
  const foods = Array.from({ length: 10 }, (_, i) => ({ x: water.center.x + i * 3, y: water.center.y }));
  swim(fish, { fish, foods, curious: null }, 8, 60);
  assert.ok(foods.every((f) => f.eaten));
});
