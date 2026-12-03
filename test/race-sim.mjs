// Headless logic test for Ember Ridge GP: runs whole races in Node with the same
// pure simulation the browser game uses. No DOM needed.
// Usage: node --test test/race-sim.mjs  (or: node test/race-sim.mjs)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS, buildTrack, nearestSample } from '../game/src/tracks.js';
import {
  CARS, TYRES, DOWNFORCE, AI_DRIVERS, mulberry32, makeCar, stepCar, aiInput,
  positions, setupStats,
} from '../game/src/physics.js';

const DT = 1 / 60;

function runRace(track, playerPace = 0.99, maxSeconds = 300, playerCar = CARS[0]) {
  const rng = mulberry32(42);
  const st = setupStats(playerCar, TYRES[1], DOWNFORCE[1], track.def.grip);
  const cars = [];
  AI_DRIVERS.forEach((d, i) => {
    const back = 10 + Math.floor(i / 2) * 26;
    const idx = (track.count - back + track.count) % track.count;
    const c = makeCar(track, CARS[i % CARS.length], {
      name: d.name, color: d.color, startSample: idx, lateral: (i % 2 === 0 ? -1 : 1) * 34,
      pace: d.pace, skill: d.skill, lineOffset: (i - 2) * 16,
    });
    c.aiStats = setupStats(CARS[i % CARS.length], TYRES[1], DOWNFORCE[1], track.def.grip);
    cars.push(c);
  });
  const pg = (track.count - (10 + Math.floor(5 / 2) * 26) + track.count) % track.count;
  const player = makeCar(track, playerCar, {
    name: 'YOU', color: playerCar.color, isPlayer: true, startSample: pg, lateral: 34,
  });
  cars.push(player);
  let t = 0;
  let nanSeen = false;
  const lapTimes = [];
  while (t < maxSeconds) {
    t += DT;
    for (const car of cars) {
      const s = car.isPlayer ? st : car.aiStats;
      const input = car.isPlayer
        ? aiInput(track, { ...car, pace: playerPace, aiStats: st }, st, rng, t, 6)
        : aiInput(track, car, s, rng, t, 6);
      const crossBefore = car.crossings;
      stepCar(track, car, input, s, DT, 1, 1);
      if (!isFinite(car.x) || !isFinite(car.y) || !isFinite(car.speed) || !isFinite(car.progress)) nanSeen = true;
      if (car.crossings > crossBefore) {
        if (crossBefore === 0) {
          car.lapStart = t; // first crossing starts lap timing; grid is behind the line
        } else {
          const lt = t - car.lapStart;
          car.lapStart = t;
          if (car.isPlayer) lapTimes.push(lt);
          if (car.lap > 3) { car.finished = true; car.finishTime = t; }
        }
      }
    }
    if (cars.every((c) => c.finished)) break;
  }
  return { cars, player, lapTimes, t, nanSeen };
}

describe('tracks', () => {
  it('all three tracks build with sane geometry', () => {
    for (const def of TRACKS) {
      const track = buildTrack(def);
      assert.ok(track.length > 5000, `${def.id}: length ${track.length}`);
      assert.ok(track.zones.length >= 3, `${def.id}: zones ${track.zones.length}`);
      for (const s of track.samples) {
        assert.ok(isFinite(s.target) && s.target >= 120 && s.target <= 430, `${def.id}: target ${s.target}`);
        assert.ok(s.halfWidth > 40 && s.halfWidth < 130, `${def.id}: halfWidth ${s.halfWidth}`);
      }
      const names = new Set(track.zones.map((z) => z.name));
      assert.ok(names.size >= 3, `${def.id}: distinct corner names`);
    }
  });
  it('track geometries differ (not palette swaps)', () => {
    const lens = TRACKS.map((d) => buildTrack(d).length);
    const spread = Math.max(...lens) - Math.min(...lens);
    assert.ok(spread > 800, `length spread ${spread}`);
  });
  it('nearestSample ribbon test: apex is on-track, outside is off-track', () => {
    const track = buildTrack(TRACKS[0]);
    const s = track.samples[100];
    // A point just inside the edge is on-track; 60 units beyond the edge is off.
    const on = nearestSample(track, s.x + s.ty * (s.halfWidth - 10), s.y - s.tx * (s.halfWidth - 10), 100);
    assert.ok(Math.abs(on.lateral) < s.halfWidth + 6);
    const off = nearestSample(track, s.x + s.ty * (s.halfWidth + 80), s.y - s.tx * (s.halfWidth + 80), 100);
    assert.ok(Math.abs(off.lateral) > s.halfWidth + 6);
  });
});

describe('races', () => {
  for (const def of TRACKS) {
    it(`full 3-lap race completes on ${def.id} with no NaN`, () => {
      const track = buildTrack(def);
      const { cars, player, lapTimes, t, nanSeen } = runRace(track);
      assert.equal(nanSeen, false, 'NaN in car state');
      assert.ok(cars.every((c) => c.finished), `not all finished after ${t}s`);
      assert.ok(t < 300, `race took ${t}s`);
      assert.equal(lapTimes.length, 3, `player lap times: ${lapTimes}`);
      for (const lt of lapTimes) assert.ok(lt > 12 && lt < 150, `lap time ${lt}`);
      const order = positions(cars);
      assert.equal(new Set(order).size, 6, '6 distinct finishers');
      assert.ok(order[0].finishTime < order[5].finishTime, 'finish spread exists');
      assert.ok(player.bestLap === null || player.bestLap > 0);
    });
  }
  it('player autopilot at 1.04 pace can reach the podium (race is winnable)', () => {
    const track = buildTrack(TRACKS[0]);
    // Vortex S, the top-speed car, is the right pick for Ember's long straights.
    const { cars, player } = runRace(track, 1.04, 300, CARS[1]);
    const pos = positions(cars).indexOf(player) + 1;
    assert.ok(pos <= 3, `player finished P${pos}`);
  });
  it('off-track car is slower on the same straight (grass drag + low grip)', () => {
    const track = buildTrack(TRACKS[0]);
    const st = setupStats(CARS[0], TYRES[1], DOWNFORCE[1], track.def.grip);
    // Find a straight run: 50 consecutive samples at full target speed.
    let straight = -1;
    for (let i = 0; i < track.count; i++) {
      let ok = true;
      for (let o = 0; o < 50; o++) if (track.samples[(i + o) % track.count].target < 400) { ok = false; break; }
      if (ok) { straight = i; break; }
    }
    assert.ok(straight >= 0, 'no straight found');
    const s = track.samples[straight];
    const onCar = makeCar(track, CARS[0], { startSample: straight, lateral: 0 });
    const offCar = makeCar(track, CARS[0], { startSample: straight, lateral: s.halfWidth + 60 });
    // One step: flags must already be right.
    const input = { throttle: 1, brake: 0, steer: 0, handbrake: false };
    stepCar(track, onCar, input, st, DT, 1, 1);
    stepCar(track, offCar, input, st, DT, 1, 1);
    assert.equal(onCar.offTrack, false, 'on-track not flagged');
    assert.equal(offCar.offTrack, true, 'off-track flagged');
    // 2 s flat out down the straight: the grass car must be clearly slower.
    for (let i = 0; i < 120; i++) {
      stepCar(track, onCar, input, st, DT, 1, 1);
      stepCar(track, offCar, input, st, DT, 1, 1);
    }
    assert.ok(offCar.speed < onCar.speed * 0.8,
      `grass ${offCar.speed.toFixed(0)} vs asphalt ${onCar.speed.toFixed(0)}`);
  });
});
