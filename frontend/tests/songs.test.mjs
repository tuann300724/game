// Bản nhạc nền viết đúng luật: node --test frontend/tests/songs.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SONGS, barCount, barNotes, chord, midi } from '../src/systems/songs.js';

test('đọc tên nốt và hợp âm', () => {
  assert.equal(midi('A4'), 69);
  assert.equal(midi('Bb4'), 70);
  assert.deepEqual(chord('C7').notes.map((n) => n % 12).sort((a, b) => a - b), [0, 4, 7, 10]);
});

for (const [id, song] of Object.entries(SONGS)) {
  const scale = id === 'day' ? [0, 2, 4, 5, 7, 9, 10] : [0, 2, 4, 5, 7, 9, 11];

  test(`${id}: mỗi ô nhịp đủ phách, nốt không lạc giọng`, () => {
    for (const bar of Object.values(song.sections).flat()) {
      const beats = bar[1].split(' ').reduce((n, t) => n + Number(t.split(':')[1]), 0);
      assert.equal(beats, song.beats, bar[1]);
    }
    for (let i = 0; i < barCount(song); i++) {
      for (const n of barNotes(song, i)) {
        assert.ok(n.beat >= 0 && n.beat < song.beats);
        if (n.voice !== 'shaker') assert.ok(scale.includes(n.note % 12), `ô ${i}: ${n.voice} ${n.note}`);
      }
    }
  });

  test(`${id}: phách đầu của giai điệu nằm trong hợp âm`, () => {
    for (const [symbols, tune] of Object.values(song.sections).flat()) {
      const first = tune.split(' ')[0].split(':')[0];
      if (first === '-') continue;
      const tones = chord(symbols.split(' ')[0]).notes.map((n) => n % 12);
      // Bậc 5 có thể bị lược khỏi thế bấm hợp âm 9
      assert.ok([...tones, (midi(symbols.match(/^[A-G]b?/)[0]) + 7) % 12].includes(midi(first) % 12), `${symbols}: ${first}`);
    }
  });

  test(`${id}: hết bài thì quay về đầu`, () => {
    assert.deepEqual(barNotes(song, barCount(song)), barNotes(song, 0));
  });
}
