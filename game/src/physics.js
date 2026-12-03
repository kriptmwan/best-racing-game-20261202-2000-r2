// Ember Ridge GP — pure race simulation. No DOM, no canvas: Node can import this
// file directly and run a whole race headlessly (see ../../test/race-sim.mjs).
import { nearestSample, approachingZone } from './tracks.js';

export const CARS = [
  { id: 'kestrel', name: 'Kestrel GT', tag: 'GRIP', color: '#ffcf3d', dark: '#c79a12', top: 400, accel: 300, brake: 560, grip: 1.12, turn: 2.55, desc: 'Grips hard, forgiving in corners' },
  { id: 'vortex', name: 'Vortex S', tag: 'SPEED', color: '#ff4d5e', dark: '#b32a37', top: 452, accel: 265, brake: 520, grip: 1.0, turn: 2.3, desc: 'Fastest straight, loose at the limit' },
  { id: 'atlas', name: 'Atlas R', tag: 'LAUNCH', color: '#4dc3ff', dark: '#2277b3', top: 412, accel: 345, brake: 600, grip: 1.05, turn: 2.45, desc: 'Rocket starts, strongest brakes' },
];

export const TYRES = [
  { id: 'soft', name: 'Soft', grip: 1.1, wear: 0.055, desc: 'Most grip, fades after lap 2' },
  { id: 'medium', name: 'Medium', grip: 1.0, wear: 0.025, desc: 'Balanced all race' },
  { id: 'hard', name: 'Hard', grip: 0.93, wear: 0.008, desc: 'Less grip, never fades' },
];

export const DOWNFORCE = [
  { id: 'low', name: 'Low', corner: 0.94, top: 1.05, desc: 'Top speed, slides in corners' },
  { id: 'med', name: 'Medium', corner: 1.0, top: 1.0, desc: 'Balanced aero' },
  { id: 'high', name: 'High', corner: 1.08, top: 0.95, desc: 'Planted in corners, slower straight' },
];

export const AI_DRIVERS = [
  { name: 'Mara Voss', color: '#9d6bff', pace: 1.0, skill: 0.98 },
  { name: 'Dario Flint', color: '#ff8a3d', pace: 0.985, skill: 0.96 },
  { name: 'Yuki Tanaka', color: '#3ddc97', pace: 0.97, skill: 0.97 },
  { name: 'Sofia Reyes', color: '#ff6fb5', pace: 0.955, skill: 0.94 },
  { name: 'Omar Haddad', color: '#e8e4da', pace: 0.94, skill: 0.92 },
];

// Deterministic RNG so screenshots and tests reproduce.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TAU = Math.PI * 2;
function angDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return d;
}

// Effective car numbers after setup: top speed, cornering (aLat factor), grip.
export function setupStats(car, tyre, downforce, weatherGrip) {
  const wearGrip = 1; // wear applies live, per lap
  return {
    top: car.top * downforce.top,
    accel: car.accel,
    brake: car.brake,
    grip: car.grip * tyre.grip * weatherGrip * wearGrip,
    turn: car.turn,
    cornerFactor: downforce.corner, // scales corner target speed
  };
}

export function makeCar(track, carDef, opts = {}) {
  const idx = opts.startSample ?? 0;
  const s = track.samples[idx];
  const lat = opts.lateral ?? 0;
  const rx = s.ty, ry = -s.tx;
  return {
    name: opts.name ?? carDef.name, color: opts.color ?? carDef.color, dark: carDef.dark ?? '#333',
    isPlayer: !!opts.isPlayer, carDef,
    x: s.x + rx * lat, y: s.y + ry * lat,
    angle: Math.atan2(s.ty, s.tx),
    vx: 0, vy: 0, speed: 0, latVel: 0,
    sample: idx, lateral: lat, offTrack: false, sliding: false,
    lap: 1, progress: 0, distance: idx * track.ds, crossings: 0,
    lapStarted: false, finished: false, finishTime: null,
    lapStart: 0, lapTimes: [], bestLap: null, lastLap: null,
    pace: opts.pace ?? 1, skill: opts.skill ?? 1,
    mistakeAt: -1, mistakeUntil: -1, lineOffset: opts.lineOffset ?? 0,
    wrongWay: false, prevSample: idx,
  };
}

// One physics step for one car. input: {throttle 0..1, brake 0..1, steer -1..1, handbrake bool}
export function stepCar(track, car, input, st, dt, weatherGrip, tyreWear) {
  const fx = Math.cos(car.angle), fy = Math.sin(car.angle);
  const rx = -fy, ry = fx; // right vector
  let vF = car.vx * fx + car.vy * fy;
  let vL = car.vx * rx + car.vy * ry;
  const top = st.top;
  // Engine / brake.
  if (input.throttle > 0) {
    const pull = Math.max(0, 1 - vF / top);
    vF += st.accel * pull * input.throttle * dt;
  }
  if (input.brake > 0) {
    if (vF > 4) vF -= st.brake * input.brake * dt;
    else vF = Math.max(-70, vF - 90 * input.brake * dt); // crawl backwards to unstick
    if (vF > 0 && vF < 4 && input.throttle <= 0) vF = 0;
  }
  // Drag + rolling resistance; grass drags much harder. Tuned so a car reaches
  // ~90% of its top speed on a straight (equilibrium just under top).
  const dragK = car.offTrack ? 0.35 : 0.03;
  vF -= (dragK * vF + 0.00012 * vF * Math.abs(vF)) * dt;
  // Steering: turn rate falls with speed; handbrake turns harder, grips less.
  const spdN = Math.min(1, Math.abs(vF) / top);
  const steerAuthority = 1 - 0.5 * spdN;
  const turnRate = input.steer * st.turn * steerAuthority * (input.handbrake ? 1.45 : 1)
    * Math.sign(vF || 1) * Math.min(1, Math.abs(vF) / 40 + 0.15);
  car.angle += turnRate * dt;
  // Lateral grip: damps sideways velocity; handbrake / grass / rain loosen it.
  let grip = st.grip * tyreWear * weatherGrip;
  if (car.offTrack) grip *= 0.42;
  if (input.handbrake) grip *= 0.32;
  const decay = Math.exp(-grip * 2.6 * dt);
  vL *= decay;
  car.sliding = Math.abs(vL) > 55;
  if (car.sliding) vF -= Math.abs(vL) * 0.12 * dt; // scrub speed while sliding
  // Recompose velocity from the (possibly rotated) frame.
  const nfx = Math.cos(car.angle), nfy = Math.sin(car.angle);
  const nrx = -nfy, nry = nfx;
  car.vx = nfx * vF + nrx * vL;
  car.vy = nfy * vF + nry * vL;
  car.speed = vF;
  car.latVel = vL;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  // Track position: nearest sample near the last one; the ribbon test is
  // lateral offset vs half-width AT that sample (Gate 1 fix: never penalise
  // a clean apex by measuring distance to the centreline alone).
  const n = track.count;
  const near = nearestSample(track, car.x, car.y, car.sample);
  // Signed index step (handles the wrap), for distance and wrong-way.
  let idxDelta = (near.index - car.prevSample + n) % n;
  if (idxDelta > n / 2) idxDelta -= n;
  car.distance += idxDelta * track.ds;
  car.prevSample = car.sample;
  car.sample = near.index;
  car.lateral = near.lateral;
  const hw = track.samples[near.index].halfWidth;
  car.offTrack = Math.abs(near.lateral) > hw + 6;
  // Line crossings: the FIRST crossing only starts lap timing (the grid sits
  // behind the line, so grid-to-line is not a timed lap); later crossings
  // complete timed laps. `progress` is total distance travelled, so position
  // order never breaks at the wrap.
  if (car.prevSample > n - 30 && near.index < 30) {
    car.crossings += 1;
    if (!car.lapStarted) car.lapStarted = true;
    else car.lap += 1;
  } else if (car.prevSample < 30 && near.index > n - 30) {
    if (car.lapStarted) car.lap = Math.max(1, car.lap - 1); // crossed backwards
  }
  car.progress = car.distance;
  // Wrong way: the sample index is marching backwards while the car moves.
  car.wrongWay = idxDelta < -1 && Math.abs(car.speed) > 25;
}

// AI driver input for one step. `rng` is the race RNG; `now` is race time.
export function aiInput(track, car, st, rng, now, driverCount) {
  const n = track.count;
  const speed = Math.max(0, car.speed);
  const look = Math.round(10 + speed * 0.055);
  // Corner target ahead: the slowest target in the lookahead window, scaled
  // by this driver's pace and the car's corner factor. Fixed pace — the AI
  // never rubber-bands to the player.
  let target = st.top;
  for (let o = 4; o <= look + 14; o++) {
    const s = track.samples[(car.sample + o) % n];
    const t = s.target * car.pace * st.cornerFactor * 0.98;
    if (t < target) target = t;
  }
  // A planned mistake: brake late for one corner, run wide, recover. Rare
  // (about one per driver per race) and only armed while the corner is ahead.
  if (car.mistakeAt >= 0) {
    const distTo = (car.mistakeAt - car.sample + n) % n;
    if (!car.mistakeArmed && distTo < 70) { car.mistakeArmed = true; car.mistakeUntil = now + 3.5; }
    if (car.mistakeArmed && now < car.mistakeUntil) target *= 1.3;
    if (car.mistakeArmed && now >= car.mistakeUntil) { car.mistakeAt = -1; car.mistakeArmed = false; }
  } else if (rng() < 0.00035) {
    const zone = track.zones[Math.floor(rng() * track.zones.length)];
    if (zone) car.mistakeAt = (zone.start - 14 + n) % n;
  }
  // Steering: aim at a point ahead on the driver's own line offset.
  const aimIdx = (car.sample + look) % n;
  const s = track.samples[aimIdx];
  const rx = s.ty, ry = -s.tx;
  const wobble = Math.sin(now * 0.35 + car.lineOffset * 7) * 14;
  const tx = s.x + rx * (car.lineOffset + wobble) - car.x;
  const ty = s.y + ry * (car.lineOffset + wobble) - car.y;
  const want = Math.atan2(ty, tx);
  const steer = Math.max(-1, Math.min(1, angDiff(want, car.angle) * 2.4));
  const brake = speed > target + 6 ? 1 : 0;
  const throttle = brake ? 0 : 1;
  return { throttle, brake, steer, handbrake: false };
}

// Positions: most progress first. Returns a new array, best first.
export function positions(cars) {
  return [...cars].sort((a, b) => {
    if (a.finished && b.finished) return (a.finishTime ?? 1e9) - (b.finishTime ?? 1e9);
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
}

export function fmtTime(t) {
  if (t == null || !isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

export function fmtGap(g) {
  if (g == null || !isFinite(g)) return '';
  return `+${g.toFixed(3)}`;
}
