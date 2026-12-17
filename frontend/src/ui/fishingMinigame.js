// Minigame câu cá: giữ để kéo vùng xanh lên, giữ con cá nằm trong vùng xanh đến khi đầy thanh.
// Mô phỏng tất định (systems/fishingSim.js) chạy bước cố định 60Hz từ seed của server; client chỉ gửi
// các tick bấm/thả — server chạy lại đúng ván này để tự quyết thắng/thua và chọn loài cá.
import { audio } from '../systems/audio.js';
import { createSim, TICK_HZ } from '../systems/fishingSim.js';
import { fishIcon } from '../systems/icons.js';
import { h, uiRoot } from './dom.js';

const HINTS = { small: 'Cảm giác con này nhỏ thôi.', medium: 'Con này khá nặng đó!', big: 'Cá to lắm! Coi chừng đứt dây.' };
const MAX_CATCHUP_TICKS = 6; // tab bị khựng thì chỉ chạy bù tối đa 0,1 giây/khung hình

/**
 * Mọi thông số (kể cả vật lý, seed, giới hạn tick) đến từ server, gốc ở data/fish.json.
 * @param {object} params minigame trong kết quả /fishing/cast
 * @param {(sim: object, holding: boolean) => void} [onFrame] gọi mỗi khung hình để cảnh chơi vẽ giằng co; chỉ được đọc sim
 * @param {'small'|'medium'|'big'|null} [hint] cần nhạy thì đoán được cỡ cá
 * @returns {Promise<{toggles: number[], result: 'win'|'lose'|'snap'|'giveup'}>}
 */
export function playFishingMinigame(params, onFrame, hint = null) {
  return new Promise((resolve) => {
    const zone = h('div', { class: 'fm-zone', style: { height: `${params.zone_size * 100}%` } });
    const fish = h('img', { class: 'fm-fish', src: fishIcon('', '#8fb8de'), alt: '' });
    const track = h('div', { class: 'fm-track' }, zone, fish);
    const fill = h('div', { class: 'fm-progress-fill' });
    const progressBar = h('div', { class: 'fm-progress', 'aria-hidden': 'true' }, fill);
    // Cá quá sức cần: có thêm thanh căng dây, đầy là đứt
    const heavy = params.hold_surge > 0;
    const strain = h('div', { class: 'fm-tension-fill' });
    const strainBar = heavy && h('div', { class: 'fm-tension' }, h('span', {}, 'Căng dây'), h('div', { class: 'fm-tension-bar' }, strain));
    const timer = h('div', { class: 'fm-timer' });
    const slackNote = h('div', { class: 'fm-slack', 'aria-live': 'polite' });
    const giveUp = h('button', { type: 'button', class: 'btn btn-small' }, 'Thả cá');
    const card = h(
      'div',
      { class: 'panel fm-card', role: 'dialog', 'aria-label': 'Minigame câu cá' },
      h('div', { class: 'fm-title' }, 'Cá cắn câu rồi!'),
      hint && h('div', { class: `fm-size ${hint}` }, HINTS[hint]),
      h('div', { class: 'fm-game' }, track, progressBar),
      strainBar,
      slackNote,
      h('p', { class: 'fm-hint' }, heavy
        ? 'Giữ cá trong vùng xanh. Lúc cá vùng thì NHẢ tay cho dây bớt căng, cá mệt rồi hãy kéo tiếp.'
        : 'Giữ chuột / chạm / Space hoặc ↑ để kéo vùng xanh lên. Giữ cá trong vùng xanh là thắng!'),
      h('div', { class: 'fm-foot' }, timer, giveUp),
    );
    const overlay = h('div', { class: 'fm-overlay' }, card);
    uiRoot().append(overlay);

    const sim = createSim(params.seed >>> 0, params);
    const toggles = [];
    let holding = false; // trạng thái do người chơi điều khiển
    let simHolding = false; // trạng thái đã đưa vào mô phỏng (đổi tại đầu tick)
    let acc = 0;
    let last = performance.now();
    let tickSound = 0;
    let wasSurging = false;
    let done = false;
    let raf = 0;

    const press = (e) => {
      if (e.target === giveUp) return;
      e.preventDefault();
      holding = true;
    };
    const release = () => {
      holding = false;
    };
    const onKey = (e) => {
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        // Phím còn giữ từ trước lúc mở bảng chỉ phát keydown lặp lại: không tính là đang kéo
        if (!e.repeat) holding = e.type === 'keydown';
      }
    };
    overlay.addEventListener('pointerdown', press);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);

    const finish = (result) => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      overlay.classList.add('modal-out');
      setTimeout(() => overlay.remove(), 200);
      resolve({ toggles, result });
    };
    giveUp.addEventListener('click', () => finish('giveup'));

    const tickSec = 1 / TICK_HZ;
    const frame = (now) => {
      acc += Math.min(0.1, (now - last) / 1000);
      last = now;
      let steps = 0;
      while (acc >= tickSec && !sim.result && steps < MAX_CATCHUP_TICKS) {
        if (holding !== simHolding) {
          toggles.push(sim.tick); // ghi lại tick đổi trạng thái — đây là thứ duy nhất gửi lên server
          simHolding = holding;
        }
        sim.step(simHolding);
        acc -= tickSec;
        steps += 1;
      }

      tickSound += steps;
      if (sim.inside && !sim.slack && tickSound > 7) {
        audio.reelTick();
        tickSound = 0;
      }
      const trackH = track.clientHeight || 280;
      const zonePx = sim.zonePos * trackH;
      const fishPx = sim.fishPos * trackH - 14;
      const fishTilt = Math.max(-18, Math.min(18, -sim.fishVel * 28));
      zone.style.transform = `translate3d(0, ${-zonePx}px, 0)`;
      zone.classList.toggle('fm-zone-on', sim.inside && sim.hasActed && !sim.slack);
      fish.style.transform = `translate3d(0, ${-fishPx}px, 0) rotate(${fishTilt.toFixed(1)}deg)`;
      fill.style.height = `${Math.max(0, Math.min(1, sim.progress)) * 100}%`;
      if (heavy) {
        strain.style.width = `${Math.min(1, sim.tension) * 100}%`;
        card.classList.toggle('fm-surge', sim.surging);
        card.classList.toggle('fm-danger', sim.tension > 0.7);
        if (sim.surging && !wasSurging) {
          audio.strain(0.8);
          if (!matchMedia('(prefers-reduced-motion: reduce)').matches) navigator.vibrate?.(40);
        }
        wasSurging = sim.surging;
      }
      timer.textContent = `⏱ ${Math.max(0, Math.ceil((params.limit_ticks - sim.tick) / TICK_HZ))} giây`;
      slackNote.textContent = !sim.hasActed
        ? 'Bấm / giữ Space hoặc chuột để bắt đầu kéo!'
        : sim.surging
          ? '🌊 Cá vùng mạnh, NHẢ dây ra!'
          : sim.tension > 0.7
            ? 'Dây căng quá, nhả tay chút đi!'
            : sim.slack
              ? 'Dây sắp chùng — giữ cần đi!'
              : '';

      if (sim.result) return finish(sim.result);
      onFrame?.(sim, simHolding);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  });
}
