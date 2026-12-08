import { G } from '../core/state.js';

/* ------------------------------ 사운드 ------------------------------ */
export let AC = null;
export function ac() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* 무음 */ } } return AC; }
export let lastSnd = 0;
export function beep(f, d, type = 'square', vol = 0.05, slide = 0, x = null) {
  const a = AC; if (!a || a.state !== 'running') return;
  if (x !== null && G.cam && Math.abs(x - G.cam.x) > 30) return;
  try {
    const o = a.createOscillator(), g = a.createGain(), t = a.currentTime;
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), t + d);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + d);
  } catch (e) { /* 무시 */ }
}
export const SND = {
  shoot: (x) => beep(520, 0.09, 'square', 0.035, -300, x), hit: (x) => beep(150, 0.07, 'sawtooth', 0.04, -60, x),
  q: (x) => beep(300, 0.25, 'sawtooth', 0.06, 700, x), dash: (x) => beep(200, 0.18, 'triangle', 0.07, 500, x),
  shield: (x) => beep(500, 0.35, 'sine', 0.07, 400, x), boom: (x) => beep(90, 0.5, 'sawtooth', 0.12, -50, x),
  lvl: () => { beep(520, 0.12, 'triangle', .07); setTimeout(() => beep(780, 0.2, 'triangle', .07), 110); },
  kill: (x) => { beep(200, 0.3, 'sawtooth', 0.08, -120, x); }, win: () => { [520, 660, 780, 1040].forEach((f, i) => setTimeout(() => beep(f, .25, 'triangle', .08), i * 140)); },
  lose: () => { [400, 330, 260, 190].forEach((f, i) => setTimeout(() => beep(f, .3, 'sawtooth', .06), i * 160)); },
  buy: () => beep(900, 0.1, 'triangle', 0.06, 300), recall: () => beep(300, 0.6, 'sine', 0.05, 500),
};
