// Bản nhạc nền viết riêng cho game, lưu dưới dạng nốt — music.js phát bằng Web Audio, không dùng file ngoài.
// Giai điệu: mỗi ô nhịp là chuỗi "nốt:số phách", "-" là nghỉ; tổng phách phải đủ một ô nhịp (có test kiểm tra).

const CHORDS = {
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  7: [0, 4, 7, 10],
  9: [0, 4, 10, 14],
};
const PITCH = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** 'Bb4' → số MIDI; 'Bb' → bậc 0..11. */
export function midi(name) {
  const [, letter, flat, octave] = /^([A-G])(b?)(\d?)$/.exec(name);
  const pc = PITCH[letter] - (flat ? 1 : 0);
  return octave ? pc + 12 * (Number(octave) + 1) : (pc + 12) % 12;
}

/** Hợp âm 'Gm7' → {bass, notes}: nốt đệm gom về quãng giữa để chuyển hợp âm êm tay. */
export function chord(symbol) {
  const [, root, kind] = /^([A-G]b?)(.+)$/.exec(symbol);
  const pc = midi(root);
  const low = 53; // F3
  return {
    bass: 36 + (pc < 4 ? pc + 12 : pc),
    notes: CHORDS[kind].map((i) => low + ((((pc + i - low) % 12) + 12) % 12)).sort((a, b) => a - b),
  };
}

export const SONGS = {
  // Ban ngày: bossa nova nhẹ, Fa trưởng
  day: {
    bpm: 88,
    beats: 4,
    swing: 0.04,
    style: 'bossa',
    sections: {
      A: [
        ['Fmaj7', 'A4:1.5 C5:.5 D5:1 C5:1'],
        ['Dm7', 'A4:1.5 F4:.5 A4:2'],
        ['Gm7', 'Bb4:1.5 D5:.5 F5:1 D5:1'],
        ['C9', 'C5:1.5 Bb4:.5 G4:2'],
        ['Fmaj7', 'A4:1.5 C5:.5 D5:1 E5:1'],
        ['Dm7', 'F5:1.5 E5:.5 D5:1 A4:1'],
        ['Gm7 C9', 'Bb4:1 D5:1 C5:.5 Bb4:.5 G4:1'],
        ['Fmaj7', 'F4:3 -:1'],
      ],
      B: [
        ['Bbmaj7', 'D5:1 F5:1 A5:1.5 F5:.5'],
        ['C7', 'E5:1.5 G5:.5 E5:1 C5:1'],
        ['Am7', 'C5:1 E5:1 G5:1.5 E5:.5'],
        ['Dm7', 'D5:1.5 F5:.5 A4:2'],
        ['Gm7', 'Bb4:1 D5:1 F5:1 D5:1'],
        ['C7', 'E5:1.5 D5:.5 C5:1 Bb4:1'],
        ['Am7 Dm7', 'A4:1 C5:1 D5:1 F5:1'],
        ['Gm7 C9', 'D5:1 Bb4:1 G4:1 -:1'],
      ],
    },
    // [đoạn, nhạc cụ chơi giai điệu]; null = chỉ có đệm cho tai nghỉ
    form: [['A', null], ['A', 'kalimba'], ['B', 'kalimba'], ['A', 'flute'], ['B', null], ['A', 'kalimba'], ['B', 'flute'], ['A', 'flute']],
  },
  // Chiều tối và đêm: hát ru nhịp 3/4, Đô trưởng
  night: {
    bpm: 72,
    beats: 3,
    swing: 0,
    style: 'lullaby',
    sections: {
      A: [
        ['Cmaj7', 'E5:2 G5:1'],
        ['Em7', 'B4:2 D5:1'],
        ['Fmaj7', 'C5:2 A4:1'],
        ['Cmaj7', 'G4:3'],
        ['Am7', 'C5:2 E5:1'],
        ['Em7', 'D5:2 B4:1'],
        ['Dm7', 'A4:1 C5:1 F5:1'],
        ['G7', 'D5:3'],
      ],
      B: [
        ['Fmaj7', 'A5:2 G5:1'],
        ['G7', 'F5:1 D5:1 B4:1'],
        ['Em7', 'G4:1 B4:1 E5:1'],
        ['Am7', 'C5:3'],
        ['Dm7', 'F5:2 E5:1'],
        ['G7', 'D5:2 B4:1'],
        ['Cmaj7', 'C5:3'],
        ['Cmaj7', '-:3'],
      ],
    },
    form: [['A', null], ['A', 'musicbox'], ['B', 'musicbox'], ['A', null], ['A', 'flute'], ['B', 'musicbox']],
  },
};

export const barCount = (song) => song.form.reduce((n, [s]) => n + song.sections[s].length, 0);

const parsed = new Map();
function melody(text) {
  if (!parsed.has(text)) {
    let beat = 0;
    parsed.set(text, text.split(' ').map((token) => {
      const [name, len] = token.split(':');
      const note = { beat, len: Number(len), note: name === '-' ? null : midi(name) };
      beat += note.len;
      return note;
    }));
  }
  return parsed.get(text);
}

/**
 * Mọi nốt của ô nhịp thứ `index` trong cả bài.
 * @returns {{voice: string, beat: number, len: number, note: number, vel: number}[]}
 */
export function barNotes(song, index) {
  let bar = index % barCount(song);
  const [section, lead] = song.form.find(([s]) => {
    if (bar < song.sections[s].length) return true;
    bar -= song.sections[s].length;
    return false;
  });
  const [symbols, tune] = song.sections[section][bar];
  const chords = symbols.split(' ').map(chord);
  const span = song.beats / chords.length;
  const at = (beat) => chords[Math.min(chords.length - 1, Math.floor(beat / span))];
  const out = [];
  const add = (voice, beat, len, note, vel) => out.push({ voice, beat, len, note, vel });

  if (song.style === 'bossa') {
    const hits = bar % 2 ? [0.5, 2, 3.5] : [0, 1.5, 3];
    // Rải nhẹ các dây như gảy đàn
    for (const b of hits) at(b).notes.forEach((n, i) => add('guitar', b + i * 0.02, 0.9, n, b === hits[0] ? 0.9 : 0.7));
    add('bass', 0, 1.4, at(0).bass, 1);
    add('bass', 1.5, 0.45, at(1.5).bass, 0.6);
    add('bass', 2, 1.4, chords.length > 1 ? at(2).bass : at(2).bass + 7, 0.85);
    for (let b = 0; b < 4; b += 0.5) add('shaker', b, 0.1, 0, b % 2 === 1 ? 1 : b % 1 ? 0.45 : 0.6);
  } else {
    const { bass, notes } = at(0);
    add('bass', 0, 2.8, bass, 0.8);
    for (const n of notes) add('pad', 0, song.beats, n, 1);
    [0, 2, 1, 3, 2, 1].forEach((n, i) => add('harp', i * 0.5, 1.2, notes[n] + 12, i ? 0.6 : 0.8));
  }
  if (lead) for (const m of melody(tune)) if (m.note !== null) add(lead, m.beat, m.len, m.note, m.beat % 1 ? 0.8 : 1);
  return out;
}
