// Sóng biển/hồ: từng lớp sóng lăn vào, vỡ bọt trắng, tràn lên bãi cát rồi rút ra để lại vệt cát ướt.
// Vẽ bằng shader trên đúng lưới điểm ảnh của bản đồ, đọc khoảng cách tới bờ từ texture "field" tính sẵn một lần.

export const WATER_REACH = 60; // px từ bờ ra khơi được ghi lại
export const SAND_REACH = 20; // px từ mép nước vào bãi cát
const DEPTH = -92; // trên nền đất và cá (-93), dưới vòng sóng (-91) và nhân vật

/** Loại điểm ảnh đưa vào shoreField. */
export const LAND = 0; // bờ cứng: cỏ, đá, đường — sóng vỗ vào rồi dừng
export const BEACH = 1; // cát: sóng tràn lên được
export const SEA_PX = 2;
export const LAKE_PX = 3; // mặt hồ: sóng nhỏ hơn

/**
 * Khoảng cách tới đường bờ cho từng điểm ảnh, đóng gói thành RGBA:
 * R = 128 + khoảng cách×2 (nước dương, cát âm; 0 = không vẽ sóng), G = 255 nếu là biển, 0 nếu là hồ.
 * @param {Uint8Array} cls loại điểm ảnh
 * @returns {Uint32Array}
 */
export function shoreField(cls, w, h) {
  const FAR = 1e4;
  const dist = new Float32Array(w * h).fill(FAR);
  const sea = new Uint8Array(w * h);
  const wet = (i) => cls[i] >= SEA_PX;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const me = wet(i);
      if (me) sea[i] = cls[i] === SEA_PX ? 1 : 0;
      for (const j of [x > 0 ? i - 1 : i, x < w - 1 ? i + 1 : i, y > 0 ? i - w : i, y < h - 1 ? i + w : i]) {
        if (wet(j) === me) continue;
        dist[i] = 0.5;
        if (!me) sea[i] = cls[j] === SEA_PX ? 1 : 0;
      }
    }
  }
  // Lan khoảng cách hai lượt; điểm trên cạn nhớ luôn nước gần nhất là biển hay hồ
  const relax = (i, j, step) => {
    if (dist[j] + step >= dist[i] || wet(i) !== wet(j)) return;
    dist[i] = dist[j] + step;
    if (!wet(i)) sea[i] = sea[j];
  };
  const D = Math.SQRT2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (x) relax(i, i - 1, 1);
      if (!y) continue;
      relax(i, i - w, 1);
      if (x) relax(i, i - w - 1, D);
      if (x < w - 1) relax(i, i - w + 1, D);
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (x < w - 1) relax(i, i + 1, 1);
      if (y === h - 1) continue;
      relax(i, i + w, 1);
      if (x < w - 1) relax(i, i + w + 1, D);
      if (x) relax(i, i + w - 1, D);
    }
  }
  const out = new Uint32Array(w * h);
  for (let i = 0; i < out.length; i++) {
    let r = 0;
    if (wet(i)) r = 128 + Math.round(Math.min(dist[i], WATER_REACH) * 2);
    else if (cls[i] === BEACH && dist[i] <= SAND_REACH) r = 128 - Math.round(dist[i] * 2);
    out[i] = ((255 << 24) | ((sea[i] ? 255 : 0) << 8) | r) >>> 0;
  }
  return out;
}

// Vertex riêng vì bản mặc định của Phaser dùng mediump: điện thoại sẽ lệch điểm ảnh trên bản đồ rộng
const VERT = `
precision highp float;
uniform mat4 uProjectionMatrix;
uniform mat4 uViewMatrix;
attribute vec2 inPosition;
varying vec2 vPos;
void main() {
  gl_Position = uProjectionMatrix * uViewMatrix * vec4(inPosition, 1.0, 1.0);
  vPos = inPosition;
}
`;

const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D iChannel0;
uniform vec2 size;
uniform float clock;
varying vec2 vPos;

float hash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x * 7.13);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// Chồng màu c (độ đục a) lên kết quả đang có
vec4 over(vec4 base, vec3 c, float a) {
  return vec4(c * a + base.rgb * (1.0 - a), a + base.a * (1.0 - a));
}

void main() {
  // Làm tròn về điểm ảnh bản đồ để sóng cùng nét pixel với mặt đất
  vec2 p = floor(vPos);
  vec4 field = texture2D(iChannel0, (p + 0.5) / size);
  if (field.r < 0.01) discard;
  float d = (field.r * 255.0 - 128.0) * 0.5;
  float power = field.g > 0.5 ? 1.0 : 0.5;
  float grain = noise(p / 5.0);
  float ragged = (noise(p / 13.0) - 0.5) * 5.0 * power;
  float coast = noise(p / 85.0) * 0.9;
  vec4 col = vec4(0.0);

  // Ngoài khơi: các gợn dài trôi dần, đỉnh sáng và chân sóng sẫm
  if (d > 14.0) {
    float away = smoothstep(14.0, 34.0, d);
    float bend = noise(vec2(p.x / 42.0, p.y / 60.0)) * 26.0 + noise(p / 15.0) * 5.0;
    float roll = (p.y + bend) / 30.0 - clock * 0.16 * (0.5 + 0.5 * power);
    float row = floor(roll);
    float at = fract(roll) * 30.0;
    float len = noise(vec2(p.x / 24.0 + row * 7.3 + clock * 0.12, row * 3.7));
    float ridge = smoothstep(0.52, 0.8, len) * away;
    if (ridge > 0.02) {
      float thick = 1.0 + ridge * 1.6;
      if (at < thick) col = over(col, vec3(0.86, 0.98, 1.0), 0.3 + 0.4 * ridge);
      else if (at < thick + 3.0) col = over(col, vec3(0.16, 0.5, 0.72), 0.16 * ridge);
      else if (at > 30.0 - 4.0 * ridge) col = over(col, vec3(0.72, 0.95, 0.98), 0.2 * ridge);
    }
  }

  // Gần bờ: hai lớp sóng nối đuôi nhau, lớp này rút thì lớp sau vào
  float start = 34.0 * (0.45 + 0.55 * power);
  float climb = 12.0 * power;
  for (int i = 0; i < 2; i++) {
    float u = fract(clock / 6.4 + coast + float(i) * 0.5);
    float crest;
    float foam;
    if (u < 0.55) {
      float k = u / 0.55;
      crest = start * (1.0 - k * (0.55 + 0.45 * k)); // càng gần bờ càng nhanh
      foam = smoothstep(0.0, 0.5, k);
    } else if (u < 0.7) {
      float k = (u - 0.55) / 0.15;
      crest = -climb * (1.0 - (1.0 - k) * (1.0 - k));
      foam = 1.0;
    } else {
      float k = (u - 0.7) / 0.3;
      crest = -climb * (1.0 - k * k);
      foam = 1.0 - k;
    }
    float s = d - crest + ragged * (u < 0.55 ? 1.0 : 0.6); // > 0: phía sau đầu sóng

    if (d < 0.0) {
      // Cát vừa bị sóng phủ qua còn sẫm màu, khô dần
      if (u > 0.6 && s < 0.0 && d + ragged * 0.6 > -climb) col = over(col, vec3(0.72, 0.55, 0.36), 0.34 * (1.0 - smoothstep(0.82, 1.0, u)));
      if (s < 0.0) continue;
    }
    if (u >= 0.55 && s > 0.0 && d < 4.0) col = over(col, vec3(0.62, 0.92, 0.91), 0.72 * (0.35 + 0.65 * foam));
    if (s > 0.0 && s < 1.0 + 2.2 * foam * power) col = over(col, vec3(1.0), 0.35 + 0.6 * foam);
    else if (s > 0.0 && s < 11.0 * power * foam && grain > 0.42 + s * 0.035 / power) col = over(col, vec3(0.95, 1.0, 1.0), 0.75 * foam);
    else if (u < 0.55 && s < 0.0 && s > -3.0) col = over(col, vec3(0.22, 0.6, 0.74), 0.2 * foam);
    // Lúc sóng vỗ vào bờ: bọt tung dày sát mép
    float hit = 1.0 - smoothstep(0.0, 0.16, abs(u - 0.6));
    if (d > 0.0 && d < 7.0 * power * hit && grain > 0.35) col = over(col, vec3(1.0), 0.85 * hit);
  }
  gl_FragColor = col;
}
`;

/**
 * Thêm lớp sóng động cho cả bản đồ (cần WebGL).
 * @param {string} fieldKey texture dựng từ shoreField()
 */
export function addShoreWaves(scene, fieldKey, width, height) {
  const base = new Phaser.Display.BaseShader('shore_waves', FRAG, VERT, {
    size: { type: '2f', value: { x: width, y: height } },
    clock: { type: '1f', value: 0 },
  });
  // Mặc định của Phaser là lặp + lọc mờ, sai với texture dữ liệu không phải lũy thừa của 2
  const data = { wrapS: 'clamp_to_edge', wrapT: 'clamp_to_edge', magFilter: 'nearest', minFilter: 'nearest' };
  const waves = scene.add.shader(base, 0, 0, width, height, [fieldKey], data).setOrigin(0, 0).setDepth(DEPTH);
  const tick = (time) => waves.setUniform('clock.value', (time / 1000) % 3200); // quay vòng để số không mất độ chính xác
  scene.events.on('update', tick);
  scene.events.once('shutdown', () => scene.events.off('update', tick));
  return waves;
}
