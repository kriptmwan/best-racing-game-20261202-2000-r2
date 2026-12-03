// Ember Ridge GP — synthesised sound. No audio files: every sound is generated
// with WebAudio, so the game stays a static bundle with no network requests.
let ctx = null;
let engineOsc = null, engineGain = null, engineFilter = null;
let skidSrc = null, skidGain = null;
let muted = false;

export function isMuted() { return muted; }
export function toggleMute() {
  muted = !muted;
  if (engineGain) engineGain.gain.value = 0;
  if (skidGain) skidGain.gain.value = 0;
  return muted;
}

export function initAudio() {
  if (ctx || typeof window === 'undefined') return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 700;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOsc.connect(engineFilter).connect(engineGain).connect(ctx.destination);
    engineOsc.start();
    // Skid: looped noise through a bandpass.
    const len = ctx.sampleRate * 1;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    skidSrc = ctx.createBufferSource();
    skidSrc.buffer = buf;
    skidSrc.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    skidGain = ctx.createGain();
    skidGain.gain.value = 0;
    skidSrc.connect(bp).connect(skidGain).connect(ctx.destination);
    skidSrc.start();
  } catch { ctx = null; }
}

function resume() {
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
}

export function engine(speedNorm, sliding, racing) {
  if (!ctx || muted) return;
  resume();
  const t = ctx.currentTime;
  engineGain.gain.setTargetAtTime(racing ? 0.045 + speedNorm * 0.05 : 0.0, t, 0.08);
  engineOsc.frequency.setTargetAtTime(70 + speedNorm * 260, t, 0.06);
  engineFilter.frequency.setTargetAtTime(500 + speedNorm * 1800, t, 0.1);
  skidGain.gain.setTargetAtTime(sliding && racing ? 0.05 : 0, t, 0.05);
}

function blip(freq, dur, type = 'sine', vol = 0.12) {
  if (!ctx || muted) return;
  resume();
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
  o.connect(g).connect(ctx.destination);
  o.start();
  o.stop(ctx.currentTime + dur);
}

export function beepCount() { blip(440, 0.14, 'square', 0.1); }
export function beepGo() { blip(880, 0.35, 'square', 0.14); blip(1320, 0.2, 'sine', 0.08); }
export function beepLap() { blip(660, 0.1, 'sine', 0.1); blip(990, 0.16, 'sine', 0.1); }
export function jingle() {
  if (!ctx || muted) return;
  [523, 659, 784, 1047].forEach((f, i) => {
    setTimeout(() => blip(f, 0.22, 'triangle', 0.12), i * 130);
  });
}
