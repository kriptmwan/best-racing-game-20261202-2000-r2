// Ember Ridge GP — game shell: menus, race setup, input, camera, particles,
// the main loop and the ?shot= states used for screenshots.
// Imports the pure simulation from physics.js, so the same race can run headless.
import { TRACKS, buildTrack, approachingZone } from './tracks.js';
import {
  CARS, TYRES, DOWNFORCE, AI_DRIVERS, mulberry32, makeCar, stepCar, aiInput,
  positions, setupStats, fmtTime, fmtGap,
} from './physics.js';
import { buildTrackLayer, drawFrame, drawMenu, drawResults } from './render.js';
import * as audio from './audio.js';

const TOTAL_LAPS = 3;
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot'); // menu | grid | race | results
const SEED = Number(params.get('seed') || 1);
const TRACK_PARAM = params.get('track'); // ember | harbor | storm (deep link)

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

let vw = 0, vh = 0, dpr = 1;
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  vw = window.innerWidth; vh = window.innerHeight;
  canvas.width = Math.round(vw * dpr);
  canvas.height = Math.round(vh * dpr);
  canvas.style.width = vw + 'px';
  canvas.style.height = vh + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

// ---- state ---------------------------------------------------------------

const state = {
  screen: 'menu', // menu | race | results
  trackIdx: 0, carIdx: 0, tyreIdx: 1, dfIdx: 1, showLine: true,
  track: null, layer: null, cars: [], player: null,
  cam: { x: 0, y: 0 }, zoom: 0.6,
  raceTime: 0, countdown: -1, countdownT: 0, goAt: 0,
  paused: false, finished: false, resultsAt: 0,
  skids: [], particles: [], rain: [], puddles: [],
  hotspots: [], bestLap: null, bestLapText: null,
  banner: null, bannerColor: '#fff', subBanner: null,
  corner: null, delta: null, tyreWear: 1,
  keys: {}, mouse: { x: 0, y: 0 },
  rng: mulberry32(SEED),
  results: null,
  raceStartWall: 0,
};

const builtTracks = TRACKS.map((def) => {
  const track = buildTrack(def);
  // Mini-map outline for the menu card, normalised with ONE scale so the
  // track's true shape survives (per-axis normalisation made every track an oval).
  const b = track.bounds;
  const uni = 1 / Math.max(b.w, b.h);
  const mini = track.samples.filter((_, i) => i % 10 === 0).map((s) => [
    (s.x - b.minX) * uni, (s.y - b.minY) * uni,
  ]);
  return { def, track, mini };
});

if (TRACK_PARAM) {
  const ti = TRACKS.findIndex((t) => t.id === TRACK_PARAM);
  if (ti >= 0) state.trackIdx = ti;
}

function currentSetup() {
  const car = CARS[state.carIdx];
  const tyre = TYRES[state.tyreIdx];
  const df = DOWNFORCE[state.dfIdx];
  const def = TRACKS[state.trackIdx];
  return { car, tyre, df, st: setupStats(car, tyre, df, def.grip) };
}

function makePuddles(track) {
  const rng = mulberry32(99);
  const ps = [];
  for (let i = 0; i < 9; i++) {
    const idx = Math.floor(rng() * track.count);
    const s = track.samples[idx];
    const lat = (rng() - 0.5) * s.halfWidth * 1.2;
    ps.push({
      x: s.x + s.ty * lat, y: s.y - s.tx * lat,
      r: 34 + rng() * 30, rot: rng() * Math.PI, sample: idx, lateral: lat,
    });
  }
  return ps;
}

function startRace() {
  const { track } = builtTracks[state.trackIdx];
  state.track = track;
  state.layer = buildTrackLayer(track);
  state.puddles = track.def.weather === 'rain' ? makePuddles(track) : [];
  state.rain = Array.from({ length: 90 }, () => ({
    x: Math.random() * vw, y: Math.random() * vh, v: 500 + Math.random() * 300,
  }));
  const { car, tyre, df, st } = currentSetup();
  state.setup = { car, tyre, df, st };
  state.tyreWear = 1;
  // Grid: player last, AI ahead, staggered two-by-two just behind the line.
  const cars = [];
  const grid = (slot) => {
    const back = 10 + Math.floor(slot / 2) * 26;
    const idx = (track.count - back + track.count) % track.count;
    const lat = (slot % 2 === 0 ? -1 : 1) * 34;
    return { idx, lat };
  };
  AI_DRIVERS.forEach((d, i) => {
    const g = grid(i);
    const c = makeCar(track, CARS[i % CARS.length], {
      name: d.name, color: d.color, startSample: g.idx, lateral: g.lat,
      pace: d.pace, skill: d.skill, lineOffset: (i - 2) * 16,
    });
    c.raceNumber = i + 2;
    c.aiStats = setupStats(CARS[i % CARS.length], TYRES[1], DOWNFORCE[1], track.def.grip);
    cars.push(c);
  });
  const pg = grid(5);
  const player = makeCar(track, car, {
    name: 'YOU', color: car.color, dark: car.dark, isPlayer: true,
    startSample: pg.idx, lateral: pg.lat, lineOffset: 0,
  });
  player.raceNumber = 1;
  cars.push(player);
  state.cars = cars;
  state.player = player;
  state.cam.x = player.x; state.cam.y = player.y;
  state.skids = []; state.particles = [];
  state.raceTime = 0; state.countdown = 3; state.countdownT = 0;
  state.paused = false; state.finished = false; state.results = null;
  state.banner = '3'; state.bannerColor = '#ff5a3c'; state.subBanner = 'Get ready…';
  state.bestLap = null; state.delta = null;
  state.screen = 'race';
  state.rng = mulberry32(SEED);
  audio.initAudio();
  audio.beepCount();
  statusEl.textContent = `Race started on ${track.def.name}. Lap 1 of ${TOTAL_LAPS}.`;
}

// ---- input ----------------------------------------------------------------

const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  Space: 'handbrake',
};
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') e.preventDefault();
  audio.initAudio();
  if (KEYMAP[e.code]) state.keys[KEYMAP[e.code]] = true;
  if (e.code === 'KeyM') { audio.toggleMute(); }
  if (e.code === 'KeyP' && state.screen === 'race') state.paused = !state.paused;
  if (e.code === 'KeyR' && state.screen === 'race') startRace();
  if (e.code === 'Escape' && state.screen !== 'menu') { state.screen = 'menu'; audio.engine(0, false, false); }
  if (e.code === 'Enter') {
    if (state.screen === 'menu') startRace();
    else if (state.screen === 'results') state.screen = 'menu';
  }
  if (e.code === 'KeyL' && state.screen === 'race') state.showLine = !state.showLine;
});
window.addEventListener('keyup', (e) => {
  if (KEYMAP[e.code]) state.keys[KEYMAP[e.code]] = false;
});
canvas.addEventListener('click', (e) => {
  audio.initAudio();
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left, y = e.clientY - rect.top;
  if (state.screen === 'menu') {
    for (const h of state.hotspots) {
      if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) {
        const [kind, val] = h.id.split(':');
        if (kind === 'track') state.trackIdx = Number(val);
        if (kind === 'car') state.carIdx = Number(val);
        if (kind === 'tyre') state.tyreIdx = Number(val);
        if (kind === 'df') state.dfIdx = Number(val);
        if (kind === 'toggle') state.showLine = !state.showLine;
        if (kind === 'start') startRace();
        return;
      }
    }
  } else if (state.screen === 'results') {
    state.screen = 'menu';
  }
});
canvas.addEventListener('mousemove', (e) => {
  const rect = canvas.getBoundingClientRect();
  state.mouse.x = e.clientX - rect.left;
  state.mouse.y = e.clientY - rect.top;
});

// ---- race step --------------------------------------------------------------

function playerInput() {
  const k = state.keys;
  return {
    throttle: (k.up ? 1 : 0),
    brake: (k.down ? 1 : 0),
    steer: (k.left ? -1 : 0) + (k.right ? 1 : 0),
    handbrake: !!k.handbrake,
  };
}

function inPuddle(car) {
  for (const p of state.puddles) {
    const ds = Math.abs(car.sample - p.sample);
    const dd = Math.min(ds, state.track.count - ds);
    if (dd < 5 && Math.abs(car.lateral - p.lateral) < p.r) return true;
  }
  return false;
}

function stepRace(dt) {
  const track = state.track;
  const now = state.raceTime;
  // Countdown: cars hold until GO.
  if (state.countdown >= 0) {
    state.countdownT += dt;
    const step = Math.floor(state.countdownT);
    const label = ['3', '2', '1', 'GO!'][Math.min(3, step)];
    state.banner = label;
    state.bannerColor = label === 'GO!' ? '#3ddc97' : '#ff5a3c';
    state.subBanner = label === 'GO!' ? '' : 'Get ready…';
    if (step === 1 && state.countdownT < 1.1) { /* beeped below */ }
    if (state.countdownT >= 0.9 && state.countdownT - dt < 0.9) audio.beepCount();
    if (state.countdownT >= 1.8 && state.countdownT - dt < 1.8) audio.beepCount();
    if (state.countdownT >= 2.7 && state.countdownT - dt < 2.7) audio.beepCount();
    if (state.countdownT >= 3.6) {
      state.countdown = -1;
      state.banner = 'GO!';
      state.subBanner = '';
      audio.beepGo();
      state.raceStartWall = now;
      state.cars.forEach((c) => { c.lapStart = 0; });
      setTimeout(() => { if (state.banner === 'GO!') state.banner = null; }, 900);
    }
    return;
  }
  state.raceTime += dt;
  const t = state.raceTime;
  // Tyre wear: grip fades with laps on soft tyres.
  const wearRate = state.setup.tyre.wear;
  state.tyreWear = Math.max(0.55, 1 - wearRate * (state.player.lap - 1 + (state.player.progress / track.length) * 0.0));
  const tyreWear = 1 - (1 - state.tyreWear) * 0.5;
  for (const car of state.cars) {
    const input = car.isPlayer
      ? playerInput()
      : aiInput(track, car, car.aiStats, state.rng, t, state.cars.length);
    const grip = car.isPlayer
      ? state.setup.st.grip * track.def.grip
      : car.aiStats.grip * track.def.grip;
    const puddle = state.puddles.length && inPuddle(car) ? 0.72 : 1;
    const st = car.isPlayer ? state.setup.st : car.aiStats;
    const crossBefore = car.crossings;
    stepCar(track, car, input, { ...st, grip }, dt, puddle, car.isPlayer ? tyreWear : 1);
    // Line crossings: the first only starts lap timing (grid sits behind the
    // line); later ones complete timed laps.
    if (car.crossings > crossBefore) {
      if (crossBefore === 0) {
        car.lapStart = t;
      } else {
        const lapTime = t - car.lapStart;
        car.lapStart = t;
        car.lastLap = lapTime;
        car.lapTimes.push(lapTime);
        if (!car.bestLap || lapTime < car.bestLap) car.bestLap = lapTime;
        if (car.isPlayer) {
          audio.beepLap();
          if (state.bestLap && lapTime < state.bestLap) {
            state.delta = `-${(state.bestLap - lapTime).toFixed(3)}`;
          } else if (state.bestLap) {
            state.delta = `+${(lapTime - state.bestLap).toFixed(3)}`;
          }
          if (!state.bestLap || lapTime < state.bestLap) state.bestLap = lapTime;
        }
        if (car.lap > TOTAL_LAPS) {
          car.finished = true;
          car.finishTime = t;
        }
      }
    }
    // Skid marks + tyre smoke on any real slip (not only full slides), so
    // cornering visibly leaves marks; wet spray in the rain.
    const slip = Math.abs(car.latVel);
    if (slip > 30 && Math.abs(car.speed) > 60) {
      state.skids.push({ x: car.x, y: car.y, angle: car.angle, life: 1 });
      if (state.skids.length > 500) state.skids.shift();
      if (state.rng() < (slip > 55 ? 0.7 : 0.3)) {
        const bx = car.x - Math.cos(car.angle) * 22, by = car.y - Math.sin(car.angle) * 22;
        state.particles.push({
          x: bx + (state.rng() - 0.5) * 18, y: by + (state.rng() - 0.5) * 18,
          vx: (state.rng() - 0.5) * 36, vy: (state.rng() - 0.5) * 36,
          life: 0.9, max: 0.9, color: '#d5dde6', size: 7 + state.rng() * 7, grow: 14,
        });
      }
    }
    if (track.def.weather === 'rain' && Math.abs(car.speed) > 150 && state.rng() < 0.5) {
      const bx = car.x - Math.cos(car.angle) * 24, by = car.y - Math.sin(car.angle) * 24;
      state.particles.push({
        x: bx + (state.rng() - 0.5) * 22, y: by + (state.rng() - 0.5) * 22,
        vx: (state.rng() - 0.5) * 60, vy: (state.rng() - 0.5) * 60,
        life: 0.5, max: 0.5, color: '#bcdcf5', size: 3 + state.rng() * 4, grow: 6,
      });
    }
    if (car.offTrack && Math.abs(car.speed) > 80 && state.rng() < 0.4) {
      state.particles.push({
        x: car.x + (state.rng() - 0.5) * 30, y: car.y + (state.rng() - 0.5) * 30,
        vx: (state.rng() - 0.5) * 40, vy: (state.rng() - 0.5) * 40,
        life: 0.6, max: 0.6, color: '#a8895e', size: 4 + state.rng() * 5,
      });
    }
  }
  // Fade marks / particles (smoke puffs grow as they fade).
  for (const m of state.skids) m.life -= dt * 0.05;
  state.skids = state.skids.filter((m) => m.life > 0);
  for (const p of state.particles) {
    p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.grow) p.size += p.grow * dt;
  }
  state.particles = state.particles.filter((p) => p.life > 0);
  // Rain streaks.
  for (const d of state.rain) {
    d.y += d.v * dt; d.x -= 60 * dt;
    if (d.y > vh + 20) { d.y = -20; d.x = Math.random() * (vw + 100); }
  }
  // Camera follows the player, clamped to the track bounds.
  const p = state.player;
  const b = track.bounds;
  const vw2 = vw / state.zoom / 2, vh2 = vh / state.zoom / 2;
  state.cam.x += (Math.max(b.minX + vw2, Math.min(b.maxX - vw2, p.x)) - state.cam.x) * Math.min(1, dt * 5);
  state.cam.y += (Math.max(b.minY + vh2, Math.min(b.maxY - vh2, p.y)) - state.cam.y) * Math.min(1, dt * 5);
  // Corner banner: approaching zone with its target speed.
  const az = approachingZone(track, p.sample, 950);
  state.corner = az ? {
    name: az.zone.name,
    speed: Math.round(az.zone.minTarget * state.setup.st.cornerFactor * 0.55),
    severity: az.zone.severity,
  } : null;
  // Engine + skid audio.
  audio.engine(
    Math.min(1, Math.abs(p.speed) / state.setup.st.top),
    p.sliding, state.screen === 'race' && !state.paused,
  );
  // Results when the player finished and everyone else is done (or +20s).
  const order = positions(state.cars);
  state.position = order.indexOf(p) + 1;
  if (p.finished && !state.results) {
    const allDone = state.cars.every((c) => c.finished);
    if (allDone || t - p.finishTime > 20) {
      finishRace(order);
    }
  }
}

function finishRace(order) {
  const p = state.player;
  const pos = order.indexOf(p) + 1;
  const rows = order.map((c, i) => ({
    name: c.isPlayer ? 'YOU' : c.name,
    color: c.color, isPlayer: c.isPlayer,
    gap: i === 0 ? fmtTime(c.finishTime) : (c.finished ? fmtGap(c.finishTime - order[0].finishTime) : '+1 LAP'),
  }));
  state.results = {
    title: pos === 1 ? '🏆 YOU WIN!' : pos <= 3 ? `P${pos} — PODIUM!` : `P${pos} — RACE OVER`,
    subtitle: `${state.track.def.name} · ${TOTAL_LAPS} laps · best lap ${fmtTime(p.bestLap)}`,
    rows,
    foot: pos === 1
      ? 'Champion of Ember Ridge. Try another track or setup to defend it.'
      : 'The AI never rubber-bands — beat them on pace. Change setup and go again.',
  };
  state.screen = 'results';
  audio.jingle();
  audio.engine(0, false, false);
  statusEl.textContent = `Race finished. You placed P${pos} of ${order.length}. Best lap ${fmtTime(p.bestLap)}.`;
}

// ---- frame ------------------------------------------------------------------

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (state.screen === 'race' && !state.paused) stepRace(dt);
  ctx.clearRect(0, 0, vw, vh);
  if (state.screen === 'menu') {
    state.hotspots = drawMenu(ctx, vw, vh, {
      track: builtTracks[state.trackIdx],
      tracks: builtTracks,
      cars: CARS, carIdx: state.carIdx,
      tyres: TYRES, tyreIdx: state.tyreIdx,
      downforce: DOWNFORCE, dfIdx: state.dfIdx,
      showLine: state.showLine,
      trackIdx: state.trackIdx,
      best: state.bestLap ? fmtTime(state.bestLap) : null,
    });
  } else if (state.screen === 'results' && state.results) {
    // Keep the track visible behind the results panel.
    drawFrame(ctx, vw, vh, frameState());
    drawResults(ctx, vw, vh, state.results);
  } else if (state.screen === 'race' && state.track) {
    drawFrame(ctx, vw, vh, frameState());
  }
  requestAnimationFrame(frame);
}

function frameState() {
  const order = state.cars.length ? positions(state.cars) : [];
  return {
    track: state.track, layer: state.layer, cars: state.cars, player: state.player,
    cam: state.cam, zoom: state.zoom, time: state.raceTime,
    screen: state.screen, showLine: state.showLine,
    race: state.cars.length ? { position: state.position || 6, drivers: state.cars.length, totalLaps: TOTAL_LAPS } : null,
    raceTime: fmtTime(state.raceTime),
    bestLap: state.bestLap ? fmtTime(state.bestLap) : '--:--.---',
    corner: state.corner, delta: state.delta,
    tyre: state.setup.tyre, downforce: state.setup.df, tyreWear: state.tyreWear,
    skids: state.skids, particles: state.particles, rain: state.rain, puddles: state.puddles,
    banner: state.banner, bannerColor: state.bannerColor, subBanner: state.subBanner,
    paused: state.paused,
  };
}

// ---- ?shot= states for screenshots ------------------------------------------

function applyShot() {
  if (!SHOT) return;
  if (SHOT === 'menu') { state.screen = 'menu'; return; }
  startRace();
  if (SHOT === 'grid') return; // countdown frame
  // Fast-forward the race deterministically so the shot shows real racing.
  const target = SHOT === 'results' ? 9999 : 12; // seconds to simulate
  state.countdown = -1; state.banner = null;
  const dt = 1 / 60;
  if (SHOT === 'results') {
    // Drive everyone with AI (player too) until the player finishes.
    const savedInput = playerInput;
    let guard = 0;
    while (!state.player.finished && guard < 60 * 240) {
      // Player autopilot: same brain as the AI, pace 0.99.
      const p = state.player;
      const fake = { ...p, pace: 0.99, aiStats: state.setup.st };
      const input = aiInput(state.track, fake, state.setup.st, state.rng, state.raceTime, 6);
      state.keys = {};
      // Step manually with the autopilot input for the player.
      state.raceTime += dt;
      const t = state.raceTime;
      for (const car of state.cars) {
        const inp = car.isPlayer ? input : aiInput(state.track, car, car.aiStats, state.rng, t, 6);
        const grip = car.isPlayer ? state.setup.st.grip * state.track.def.grip : car.aiStats.grip * state.track.def.grip;
        const crossBefore = car.crossings;
        stepCar(state.track, car, inp, { ...(car.isPlayer ? state.setup.st : car.aiStats), grip }, dt, 1, 1);
        if (car.crossings > crossBefore) {
          if (crossBefore === 0) { car.lapStart = t; }
          else {
            const lapTime = t - car.lapStart;
            car.lapStart = t; car.lastLap = lapTime; car.lapTimes.push(lapTime);
            if (!car.bestLap || lapTime < car.bestLap) car.bestLap = lapTime;
            if (car.isPlayer && !state.bestLap) state.bestLap = lapTime;
            if (car.lap > TOTAL_LAPS) { car.finished = true; car.finishTime = t; }
          }
        }
      }
      guard++;
    }
    const order = positions(state.cars);
    state.position = order.indexOf(state.player) + 1;
    finishRace(order);
    return;
  }
  // race shot: simulate `target` seconds with the player on autopilot.
  let sim = 0;
  while (sim < target) {
    const p = state.player;
    const input = aiInput(state.track, { ...p, pace: 0.99, aiStats: state.setup.st }, state.setup.st, state.rng, state.raceTime, 6);
    state.keys = {};
    state.raceTime += dt;
    const t = state.raceTime;
    for (const car of state.cars) {
      const inp = car.isPlayer ? input : aiInput(state.track, car, car.aiStats, state.rng, t, 6);
      const grip = car.isPlayer ? state.setup.st.grip * state.track.def.grip : car.aiStats.grip * state.track.def.grip;
      const crossBefore = car.crossings;
      stepCar(state.track, car, inp, { ...(car.isPlayer ? state.setup.st : car.aiStats), grip }, dt, 1, 1);
      if (car.crossings > crossBefore) {
        if (crossBefore === 0) { car.lapStart = t; }
        else {
          const lapTime = t - car.lapStart;
          car.lapStart = t; car.lastLap = lapTime; car.lapTimes.push(lapTime);
          if (!car.bestLap || lapTime < car.bestLap) car.bestLap = lapTime;
          if (car.isPlayer) state.bestLap = lapTime;
          if (car.lap > TOTAL_LAPS) { car.finished = true; car.finishTime = t; }
        }
      }
      const slip = Math.abs(car.latVel);
      if (slip > 30 && Math.abs(car.speed) > 60) {
        state.skids.push({ x: car.x, y: car.y, angle: car.angle, life: 1 });
        if (state.rng() < (slip > 55 ? 0.7 : 0.3) && state.particles.length < 80) {
          state.particles.push({
            x: car.x - Math.cos(car.angle) * 22 + (state.rng() - 0.5) * 18,
            y: car.y - Math.sin(car.angle) * 22 + (state.rng() - 0.5) * 18,
            vx: (state.rng() - 0.5) * 36, vy: (state.rng() - 0.5) * 36,
            life: 0.9, max: 0.9, color: '#d5dde6', size: 7 + state.rng() * 7, grow: 14,
          });
        }
      }
    }
    const b = state.track.bounds;
    state.cam.x = state.player.x; state.cam.y = state.player.y;
    const az = approachingZone(state.track, state.player.sample, 950);
    state.corner = az ? { name: az.zone.name, speed: Math.round(az.zone.minTarget * 0.55), severity: az.zone.severity } : null;
    sim += dt;
  }
  state.banner = null;
}

applyShot();
requestAnimationFrame(frame);
