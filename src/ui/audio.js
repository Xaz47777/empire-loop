// Procedural sound effects (WebAudio). No audio files: everything is synthesized.
let ac = null;
let master = null;
let muted = false;
try { muted = localStorage.getItem('empireloop.mute') === '1'; } catch { /* private mode */ }

function ctx() {
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ac = new AC();
    master = ac.createGain();
    master.gain.value = 0.55;
    const comp = ac.createDynamicsCompressor();
    master.connect(comp).connect(ac.destination);
  }
  if (ac.state === 'suspended') ac.resume();
  return ac;
}
export const isMuted = () => muted;
export function toggleMute() {
  muted = !muted;
  try { localStorage.setItem('empireloop.mute', muted ? '1' : '0'); } catch { /* ignore */ }
  return muted;
}

function tone({ f = 440, type = 'sine', dur = 0.15, vol = 0.2, at = 0, slide = 0, attack = 0.005 }) {
  const a = ctx(); if (!a || muted) return;
  const t = a.currentTime + at;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f * slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur + 0.05);
}
function noise({ dur = 0.3, vol = 0.2, at = 0, from = 3000, to = 200, q = 1 }) {
  const a = ctx(); if (!a || muted) return;
  const t = a.currentTime + at;
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource(); src.buffer = buf;
  const f = a.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q;
  f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = a.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t);
}
const chord = (fs, o = {}) => fs.forEach((f, i) => tone({ f, ...o, at: (o.at || 0) + i * (o.stagger || 0) }));

export const sfx = {
  unlock() { ctx(); },
  click() { tone({ f: 660, type: 'triangle', dur: 0.06, vol: 0.12 }); },
  hover() { tone({ f: 1200, type: 'sine', dur: 0.03, vol: 0.03 }); },
  build() { tone({ f: 330, type: 'triangle', dur: 0.12, vol: 0.25 }); tone({ f: 495, type: 'triangle', dur: 0.16, vol: 0.18, at: 0.05 }); },
  upgrade() { chord([392, 523, 659], { type: 'triangle', dur: 0.22, vol: 0.14, stagger: 0.05 }); },
  capture() { tone({ f: 180, type: 'sawtooth', dur: 0.22, vol: 0.22, slide: 0.5 }); noise({ dur: 0.18, vol: 0.25, from: 1800, to: 300 }); },
  sever() { noise({ dur: 0.5, vol: 0.4, from: 6000, to: 120, q: 0.7 }); tone({ f: 110, type: 'square', dur: 0.4, vol: 0.18, slide: 0.4 }); },
  destroy() { noise({ dur: 0.35, vol: 0.35, from: 900, to: 60, q: 0.5 }); tone({ f: 70, type: 'sine', dur: 0.4, vol: 0.4, slide: 0.5 }); },
  law() { chord([261.6, 329.6, 392, 523.2], { type: 'sawtooth', dur: 0.9, vol: 0.06, attack: 0.08 }); chord([523.2, 659.2], { type: 'sine', dur: 1.1, vol: 0.08, at: 0.1 }); },
  relic() { [1046, 1318, 1568, 2093].forEach((f, i) => tone({ f, type: 'sine', dur: 0.18, vol: 0.09, at: i * 0.05 })); },
  power() { tone({ f: 880, type: 'square', dur: 0.06, vol: 0.05, slide: 1.5 }); },
  restored() { chord([392, 587], { type: 'triangle', dur: 0.3, vol: 0.12, stagger: 0.06 }); },
  chain(n) { const f = 220 * Math.pow(2, Math.min(n, 24) / 12); tone({ f, type: 'square', dur: 0.12, vol: 0.12 }); tone({ f: f * 1.5, type: 'triangle', dur: 0.16, vol: 0.08, at: 0.03 }); },
  turn() { tone({ f: 784, type: 'sine', dur: 0.25, vol: 0.14 }); tone({ f: 1175, type: 'sine', dur: 0.35, vol: 0.1, at: 0.08 }); },
  error() { tone({ f: 140, type: 'square', dur: 0.12, vol: 0.12 }); tone({ f: 110, type: 'square', dur: 0.14, vol: 0.12, at: 0.08 }); },
  card() { noise({ dur: 0.12, vol: 0.12, from: 4000, to: 1500, q: 2 }); },
  rare() { [784, 988, 1175, 1568].forEach((f, i) => tone({ f, type: 'triangle', dur: 0.3, vol: 0.08, at: i * 0.07 })); },
  count() { tone({ f: 523, type: 'square', dur: 0.1, vol: 0.1 }); },
  go() { chord([523, 659, 784, 1046], { type: 'sawtooth', dur: 0.5, vol: 0.06, stagger: 0.02 }); },
  win() { [523, 659, 784, 1046, 1318].forEach((f, i) => tone({ f, type: 'triangle', dur: 0.5, vol: 0.12, at: i * 0.12 })); chord([523, 659, 784], { type: 'sawtooth', dur: 1.4, vol: 0.05, at: 0.6 }); },
  lose() { [392, 349, 311, 262].forEach((f, i) => tone({ f, type: 'triangle', dur: 0.45, vol: 0.12, at: i * 0.18 })); },
  corrupt() { tone({ f: 90, type: 'sawtooth', dur: 1.2, vol: 0.12, slide: 0.6, attack: 0.2 }); noise({ dur: 1, vol: 0.08, from: 300, to: 2000, q: 4 }); },
};
