/** Web Audio 合成钢琴音色（纯代码生成，无需音频文件） */

import { midiToFreq } from './theory.js';

let ctx = null;
let master = null;

function ensure() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.85;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export function unlock() {
  ensure();
}

export function setVolume(v) {
  if (master) master.gain.value = v;
}

/** 谐波叠加 + 指数衰减，模拟钢琴音头与延音 */
function pluck(midi, t0, duration, gain) {
  const f = midiToFreq(midi);
  const out = ctx.createGain();
  out.gain.setValueAtTime(0.0001, t0);
  out.gain.exponentialRampToValueAtTime(gain, t0 + 0.006);
  out.gain.exponentialRampToValueAtTime(gain * 0.28, t0 + 0.22);
  out.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

  const filt = ctx.createBiquadFilter();
  filt.type = 'lowpass';
  filt.frequency.setValueAtTime(Math.min(9000, f * 9 + 1200), t0);
  filt.frequency.exponentialRampToValueAtTime(Math.max(500, f * 2.2), t0 + duration);

  // 泛音列：幅度递减，高次泛音衰减更快
  const PARTIALS = [
    [1, 1.0, 1.0],
    [2, 0.44, 0.72],
    [3, 0.2, 0.55],
    [4, 0.1, 0.42],
    [5, 0.05, 0.34],
    [6, 0.03, 0.28],
  ];

  for (const [mult, amp, decayScale] of PARTIALS) {
    const osc = ctx.createOscillator();
    osc.type = mult === 1 ? 'triangle' : 'sine';
    // 轻微 inharmonicity，让音色更像真实琴弦
    osc.frequency.value = f * mult * (1 + 0.0004 * mult * mult);

    const g = ctx.createGain();
    const d = duration * decayScale;
    g.gain.setValueAtTime(amp, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);

    osc.connect(g);
    g.connect(filt);
    osc.start(t0);
    osc.stop(t0 + d + 0.05);
  }

  filt.connect(out);
  out.connect(master);
}

export function playNote(midi, { duration = 1.9, gain = 0.22, delay = 0 } = {}) {
  if (!ensure()) return;
  const dur = Math.min(4, Math.max(0.6, duration));
  pluck(midi, ctx.currentTime + delay, dur, gain);
}

/** 和弦：轻微琶音（strum）听起来更自然 */
export function playChord(midis, { strum = 0.028, gain = 0.2 } = {}) {
  if (!ensure()) return;
  [...midis]
    .sort((a, b) => a - b)
    .forEach((m, i) => {
      const dur = 1.9 + (m < 55 ? 0.9 : 0);
      pluck(m, ctx.currentTime + i * strum, dur, gain);
    });
}
