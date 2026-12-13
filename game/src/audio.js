// Fully synthesized WebAudio: water, splashes, reel clicks and little jingles. No audio files.
let ctx = null, master = null, muted = false;

function ensure() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
    startAmbience();
    return true;
  } catch { return false; }
}
export function unlockAudio() { ensure(); }
export function toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.5; return muted; }
export const isMuted = () => muted;

function tone(freq, dur, type = 'sine', vol = 0.2, slideTo = null, delay = 0) {
  if (!ensure()) return;
  const t0 = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(master); o.start(t0); o.stop(t0 + dur + 0.05);
}
function noise(dur, vol, filterFreq, type = 'lowpass', delay = 0) {
  if (!ensure()) return;
  const t0 = ctx.currentTime + delay;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = filterFreq;
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(master); src.start(t0);
}
function startAmbience() {
  // Gentle lapping water: looped filtered noise with a slow swell.
  const len = ctx.sampleRate * 3;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; }
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
  const g = ctx.createGain(); g.gain.value = 0.05;
  const lfo = ctx.createOscillator(), lg = ctx.createGain();
  lfo.frequency.value = 0.13; lg.gain.value = 0.025;
  lfo.connect(lg).connect(g.gain);
  src.connect(f).connect(g).connect(master); src.start(); lfo.start();
}

export const sfx = {
  cast() { noise(0.35, 0.12, 1800, 'bandpass'); tone(620, 0.3, 'sine', 0.05, 240); },
  splash(big = false) { noise(big ? 0.5 : 0.28, big ? 0.3 : 0.18, 900); tone(210, 0.18, 'sine', 0.08, 90); },
  plip() { tone(880, 0.09, 'sine', 0.1, 520); },
  bite() { tone(1320, 0.12, 'triangle', 0.22); tone(1760, 0.16, 'triangle', 0.2, null, 0.09); noise(0.2, 0.14, 1000); },
  hook() { tone(440, 0.14, 'square', 0.08, 880); noise(0.15, 0.16, 1200); },
  reel() { tone(1900 + Math.random() * 500, 0.03, 'square', 0.025); },
  surge() { tone(160, 0.35, 'sawtooth', 0.06, 90); noise(0.3, 0.12, 700); },
  snap() { noise(0.12, 0.3, 3200, 'highpass'); tone(1400, 0.2, 'sine', 0.12, 300, 0.02); },
  escape() { tone(520, 0.4, 'sine', 0.12, 180); noise(0.35, 0.14, 800, 'lowpass', 0.05); },
  catchFish(rare = false) {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, 'triangle', 0.16, null, i * 0.09));
    if (rare) [1319, 1568, 2093].forEach((f, i) => tone(f, 0.3, 'sine', 0.12, null, 0.36 + i * 0.1));
    noise(0.4, 0.16, 900);
  },
  coin() { tone(1568, 0.09, 'square', 0.07); tone(2093, 0.18, 'square', 0.07, null, 0.07); },
  buy() { [784, 988, 1319].forEach((f, i) => tone(f, 0.16, 'triangle', 0.14, null, i * 0.07)); },
  denied() { tone(220, 0.18, 'square', 0.07, 180); },
  dayEnd() { [392, 523, 659, 784].forEach((f, i) => tone(f, 0.5, 'triangle', 0.13, null, i * 0.16)); },
};
