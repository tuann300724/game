// Bản đồ khoảng cách cho sóng vỗ bờ: node --test frontend/tests/shoreWaves.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BEACH, LAKE_PX, LAND, SEA_PX, WATER_REACH, shoreField } from '../src/systems/shoreWaves.js';

const W = 120;
const H = 8;
/** Dải ngang: cỏ | hồ | cát | biển rộng. */
const at = (x) => (x < 10 ? LAND : x < 20 ? LAKE_PX : x < 40 ? BEACH : SEA_PX);
const field = shoreField(Uint8Array.from({ length: W * H }, (_, i) => at(i % W)), W, H);
const px = (x, y = 3) => {
  const v = field[y * W + x];
  return { d: ((v & 255) - 128) / 2, drawn: (v & 255) > 0, sea: ((v >> 8) & 255) === 255 };
};

test('nước có khoảng cách dương tăng dần ra khơi và dừng ở giới hạn', () => {
  assert.equal(px(40).d, 0.5);
  assert.equal(px(50).d, 10.5);
  assert.equal(px(W - 1).d, WATER_REACH);
});

test('cát có khoảng cách âm, bờ cứng không có sóng tràn', () => {
  assert.equal(px(39).d, -0.5);
  assert.equal(px(35).d, -4.5);
  assert.equal(px(5).drawn, false);
});

test('cát nhớ nước gần nhất là biển hay hồ', () => {
  assert.equal(px(22).sea, false);
  assert.equal(px(38).sea, true);
  assert.equal(px(15).sea, false);
});
