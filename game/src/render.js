// Ember Ridge GP — canvas renderer. Everything is drawn: the world, the HUD and
// the menus, so a screenshot is always a real render of the game's own code.
import { mulberry32 } from './physics.js';

const TAU = Math.PI * 2;

// ---- track layer (prerendered once per track) --------------------------------

export function buildTrackLayer(track) {
  const { def, samples, zones } = track;
  const pal = def.palette;
  const scale = 0.5;
  const b = track.bounds;
  const W = Math.ceil(b.w * scale), H = Math.ceil(b.h * scale);
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const X = (x) => (x - b.minX) * scale;
  const Y = (y) => (y - b.minY) * scale;
  const rng = mulberry32(1234 + def.name.length * 77);

  // Ground.
  c.fillStyle = pal.ground;
  c.fillRect(0, 0, W, H);
  // Mottled ground patches so the outside of the track is not flat colour.
  // Subtle: small, faint, and under the asphalt (drawn before the ribbon).
  for (let i = 0; i < 130; i++) {
    const x = rng() * W, y = rng() * H, r = 8 + rng() * 26;
    c.fillStyle = rng() < 0.5 ? pal.grass : pal.ground2;
    c.globalAlpha = 0.07 + rng() * 0.08;
    c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
  }
  c.globalAlpha = 1;
  // Water (harbour basin / sea) where the palette names it.
  if (pal.water) {
    c.fillStyle = pal.water;
    c.globalAlpha = 0.85;
    c.beginPath();
    if (def.id === 'harbor') { c.rect(W * 0.62, H * 0.62, W * 0.38, H * 0.38); }
    else { c.rect(0, H * 0.78, W, H * 0.22); }
    c.fill();
    c.globalAlpha = 1;
  }
  // Asphalt ribbon.
  const path = () => {
    c.beginPath();
    samples.forEach((s, i) => { if (i === 0) c.moveTo(X(s.x), Y(s.y)); else c.lineTo(X(s.x), Y(s.y)); });
    c.closePath();
  };
  c.lineJoin = 'round'; c.lineCap = 'round';
  path();
  c.strokeStyle = pal.asphaltEdge;
  c.lineWidth = (def.baseHalfWidth * 2 + 14) * scale;
  c.stroke();
  path();
  c.strokeStyle = pal.asphalt;
  c.lineWidth = def.baseHalfWidth * 2 * scale;
  c.stroke();
  // Centre dashes.
  c.setLineDash([26 * scale, 30 * scale]);
  path();
  c.strokeStyle = 'rgba(232,228,218,0.28)';
  c.lineWidth = 3 * scale;
  c.stroke();
  c.setLineDash([]);
  // Kerbs on corner zones: red/white blocks along both edges.
  for (const z of zones) {
    for (let side = -1; side <= 1; side += 2) {
      let k = 0;
      const span = z.wraps ? (track.count - z.start + z.end) : (z.end - z.start);
      for (let o = 0; o < span; o += 3) {
        const idx = (z.start + o) % track.count;
        const s = samples[idx];
        const ex = s.x + s.ty * side * s.halfWidth;
        const ey = s.y - s.tx * side * s.halfWidth;
        c.fillStyle = (k++ % 2 === 0) ? pal.curbA : pal.curbB;
        c.beginPath(); c.arc(X(ex), Y(ey), 7 * scale, 0, TAU); c.fill();
      }
    }
  }
  // Start / finish gantry + chequered line.
  const s0 = samples[0];
  const rx = s0.ty, ry = -s0.tx;
  for (let k = -6; k < 6; k++) {
    for (let j = 0; j < 2; j++) {
      c.fillStyle = (k + j) % 2 === 0 ? '#111' : '#f5f2ea';
      const px = s0.x + rx * k * 13, py = s0.y + ry * k * 13;
      c.fillRect(X(px) - 5 * scale, Y(py) + (j - 1) * 10 * scale, 10 * scale, 10 * scale);
    }
  }
  c.strokeStyle = pal.accent;
  c.lineWidth = 4 * scale;
  c.beginPath();
  c.moveTo(X(s0.x - rx * s0.halfWidth), Y(s0.y - ry * s0.halfWidth));
  c.lineTo(X(s0.x + rx * s0.halfWidth), Y(s0.y + ry * s0.halfWidth));
  c.stroke();
  // Braking chevrons before each corner, coloured by severity (one visual
  // system with the racing line and the corner name — Gate 1).
  for (const z of zones) {
    const col = z.severity === 3 ? '#ff5a3c' : z.severity === 2 ? '#ffb13d' : '#ffe14d';
    for (let d = 1; d <= 3; d++) {
      const idx = (z.start - d * 7 + track.count * 2) % track.count;
      const s = samples[idx];
      c.save();
      c.translate(X(s.x), Y(s.y));
      c.rotate(Math.atan2(s.ty, s.tx));
      c.fillStyle = col;
      c.globalAlpha = 0.95 - d * 0.18;
      const w = s.halfWidth * scale * 0.86;
      c.beginPath();
      c.moveTo(-14 * scale, -w); c.lineTo(10 * scale, 0); c.lineTo(-14 * scale, w);
      c.lineTo(-2 * scale, 0); c.closePath(); c.fill();
      c.restore();
    }
    c.globalAlpha = 1;
  }
  // Corner names, set along the track so a screenshot names the corner.
  c.fillStyle = 'rgba(245,242,234,0.92)';
  c.font = `bold ${Math.round(26 * scale)}px system-ui, sans-serif`;
  c.textAlign = 'center';
  for (const z of zones) {
    const mid = z.wraps ? (z.start + track.count + z.end) / 2 % track.count : Math.round((z.start + z.end) / 2);
    const s = samples[Math.round(mid) % track.count];
    c.save();
    c.translate(X(s.x), Y(s.y));
    c.rotate(Math.atan2(s.ty, s.tx));
    c.fillText(z.name.toUpperCase(), 0, -s.halfWidth * scale - 14 * scale);
    c.restore();
  }
  // Scenery: trees / lamps / stands, seeded so every load looks the same.
  // Never on the ribbon: keep clear of the track (checked against samples).
  const nearTrack = (wx, wy) => {
    for (let i = 0; i < samples.length; i += 4) {
      const s = samples[i];
      const dx = X(s.x) - wx, dy = Y(s.y) - wy;
      if (dx * dx + dy * dy < (s.halfWidth * scale + 26) * (s.halfWidth * scale + 26)) return true;
    }
    return false;
  };
  const treeR = def.id === 'harbor' ? 0 : 1;
  for (let i = 0; i < 170; i++) {
    const x = rng() * W, y = rng() * H;
    if (nearTrack(x, y)) continue;
    if (def.id === 'harbor') {
      // City blocks away from the ribbon: small lit rectangles.
      c.fillStyle = rng() < 0.5 ? '#2e3040' : '#3a3d55';
      c.globalAlpha = 0.9;
      c.fillRect(x, y, 14 + rng() * 22, 10 + rng() * 16);
      c.fillStyle = '#ffd94d';
      c.globalAlpha = 0.8;
      c.fillRect(x + 3, y + 3, 2, 2);
      c.globalAlpha = 1;
    } else if (treeR) {
      c.fillStyle = rng() < 0.5 ? '#2f4d22' : '#3a5c28';
      c.globalAlpha = 0.9;
      c.beginPath(); c.arc(x, y, 4 + rng() * 6, 0, TAU); c.fill();
      c.globalAlpha = 1;
    }
  }
  // Grandstand near the start line.
  c.fillStyle = def.id === 'harbor' ? '#39415e' : '#5e4632';
  const gx = X(s0.x + rx * (s0.halfWidth + 90)), gy = Y(s0.y + ry * (s0.halfWidth + 90));
  c.save();
  c.translate(gx, gy);
  c.rotate(Math.atan2(s0.ty, s0.tx));
  c.fillRect(-90 * scale, -26 * scale, 180 * scale, 52 * scale);
  c.fillStyle = pal.accent;
  c.font = `bold ${Math.round(20 * scale)}px system-ui, sans-serif`;
  c.textAlign = 'center';
  c.fillText(def.name.toUpperCase(), 0, 7 * scale);
  c.restore();
  return { canvas: cv, scale, bounds: b };
}

// ---- cars -------------------------------------------------------------------

function drawCar(c, car, zoom, time) {
  c.save();
  c.translate(car.x, car.y);
  c.rotate(car.angle);
  const L = 52, Wd = 24;
  // Shadow.
  c.fillStyle = 'rgba(0,0,0,0.35)';
  c.beginPath(); c.ellipse(3, 4, L * 0.52, Wd * 0.55, 0, 0, TAU); c.fill();
  // Body.
  c.fillStyle = car.dark;
  roundRect(c, -L / 2, -Wd / 2, L, Wd, 7);
  c.fill();
  c.fillStyle = car.color;
  roundRect(c, -L / 2 + 2, -Wd / 2 + 2, L - 4, Wd - 4, 6);
  c.fill();
  // Nose stripe + cockpit.
  c.fillStyle = 'rgba(255,255,255,0.85)';
  c.fillRect(L * 0.18, -3, L * 0.2, 6);
  c.fillStyle = '#14161f';
  roundRect(c, -6, -8, 18, 16, 5);
  c.fill();
  c.fillStyle = 'rgba(160,220,255,0.7)';
  roundRect(c, -2, -6, 9, 12, 3);
  c.fill();
  // Wheels.
  c.fillStyle = '#101116';
  const wy = Wd / 2 - 1;
  c.fillRect(-L * 0.32, -wy - 4, 12, 5); c.fillRect(L * 0.22, -wy - 4, 12, 5);
  c.fillRect(-L * 0.32, wy - 1, 12, 5); c.fillRect(L * 0.22, wy - 1, 12, 5);
  // Number on the roof.
  if (car.raceNumber) {
    c.fillStyle = '#fff';
    c.font = 'bold 11px system-ui, sans-serif';
    c.textAlign = 'center';
    c.fillText(String(car.raceNumber), -L * 0.28, 4);
  }
  c.restore();
  // Headlight cone at night.
  if (car.night) {
    c.save();
    c.translate(car.x, car.y);
    c.rotate(car.angle);
    const g = c.createLinearGradient(0, 0, 190, 0);
    g.addColorStop(0, 'rgba(255,240,180,0.20)');
    g.addColorStop(1, 'rgba(255,240,180,0)');
    c.fillStyle = g;
    c.beginPath(); c.moveTo(20, -6); c.lineTo(190, -46); c.lineTo(190, 46); c.lineTo(20, 6); c.closePath(); c.fill();
    c.restore();
  }
  // Sliding: a little smoke puff marker is handled by particles in main.
}

function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

// ---- frame ------------------------------------------------------------------

export function drawFrame(c, vw, vh, st) {
  const { track, layer, cars, player, cam, zoom } = st;
  const pal = track.def.palette;
  c.clearRect(0, 0, vw, vh);
  c.fillStyle = pal.sky;
  c.fillRect(0, 0, vw, vh);
  c.save();
  c.translate(vw / 2 - cam.x * zoom, vh / 2 - cam.y * zoom);
  c.scale(zoom, zoom);
  // Ground under everything the camera can see (the prerendered layer only
  // covers the track bounds; beyond it the sky would show through).
  c.fillStyle = pal.ground;
  c.fillRect(cam.x - vw / zoom / 2 - 200, cam.y - vh / zoom / 2 - 200, vw / zoom + 400, vh / zoom + 400);
  // Track layer.
  c.save();
  c.translate(layer.bounds.minX, layer.bounds.minY);
  c.scale(1 / layer.scale, 1 / layer.scale);
  c.drawImage(layer.canvas, 0, 0);
  c.restore();
  // Racing line (ideal line, dashed) — toggleable, on by default.
  if (st.showLine) {
    c.save();
    c.strokeStyle = 'rgba(120,255,170,0.75)';
    c.lineWidth = 3 / zoom;
    c.setLineDash([18, 16]);
    c.beginPath();
    track.samples.forEach((s, i) => {
      // Ideal line hugs the inside of corners: offset opposite the curvature.
      const off = Math.max(-track.samples[i].halfWidth * 0.55,
        Math.min(track.samples[i].halfWidth * 0.55, -s.k * 9000));
      const px = s.x + s.ty * off, py = s.y - s.tx * off;
      if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
    });
    c.closePath();
    c.stroke();
    c.restore();
  }
  // Skid marks.
  for (const m of st.skids) {
    c.save();
    c.translate(m.x, m.y);
    c.rotate(m.angle);
    c.fillStyle = `rgba(12,10,14,${0.5 * m.life})`;
    c.fillRect(-9, -2.5, 18, 5);
    c.restore();
  }
  // Puddles (rain track): glossy ellipses that also slow the car.
  if (track.def.weather === 'rain') {
    for (const p of st.puddles) {
      c.fillStyle = 'rgba(90,160,210,0.4)';
      c.beginPath(); c.ellipse(p.x, p.y, p.r, p.r * 0.45, p.rot, 0, TAU); c.fill();
      c.fillStyle = 'rgba(200,235,255,0.25)';
      c.beginPath(); c.ellipse(p.x - p.r * 0.2, p.y - 2, p.r * 0.5, p.r * 0.2, p.rot, 0, TAU); c.fill();
    }
  }
  // Cars, furthest first so the player draws on top in a pack.
  const order = [...cars].sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
  for (const car of order) {
    const cc = { ...car, night: track.def.weather === 'night' };
    drawCar(c, cc, zoom, st.time);
  }
  // Particles.
  for (const p of st.particles) {
    c.globalAlpha = Math.max(0, p.life / p.max);
    c.fillStyle = p.color;
    c.beginPath(); c.arc(p.x, p.y, p.size, 0, TAU); c.fill();
  }
  c.globalAlpha = 1;
  c.restore();
  // Night vignette: bright around the player, dark at the edges.
  if (track.def.weather === 'night') {
    const px = vw / 2, py = vh / 2;
    const g = c.createRadialGradient(px, py, vh * 0.28, px, py, vh * 0.85);
    g.addColorStop(0, 'rgba(6,9,24,0)');
    g.addColorStop(1, 'rgba(6,9,24,0.62)');
    c.fillStyle = g;
    c.fillRect(0, 0, vw, vh);
  }
  if (track.def.weather === 'rain') {
    // Rain streaks in screen space.
    c.strokeStyle = 'rgba(190,220,245,0.35)';
    c.lineWidth = 1.5;
    c.beginPath();
    for (const d of st.rain) {
      c.moveTo(d.x, d.y);
      c.lineTo(d.x - 4, d.y + 13);
    }
    c.stroke();
  }
  if (track.def.weather === 'sunset') {
    const g = c.createLinearGradient(0, 0, vw, vh * 0.4);
    g.addColorStop(0, 'rgba(255,140,60,0.10)');
    g.addColorStop(1, 'rgba(255,140,60,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, vw, vh);
  }
  // Speed streaks at high speed: short radial lines at the screen edges.
  const spd = Math.abs(player.speed);
  if (spd > 300 && st.screen === 'race') {
    const f = Math.min(1, (spd - 300) / 90);
    c.save();
    c.strokeStyle = `rgba(255,255,255,${(0.22 * f).toFixed(3)})`;
    c.lineWidth = 2;
    c.beginPath();
    const cx = vw / 2, cy = vh / 2;
    const r0 = Math.hypot(vw, vh) * 0.42, r1 = r0 + 40 + 50 * f;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU + st.time * 0.05;
      c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      c.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    }
    c.stroke();
    c.restore();
  }
  drawHUD(c, vw, vh, st);
}

function drawHUD(c, vw, vh, st) {
  const { player, race, track } = st;
  if (!race || st.screen === 'menu' || st.screen === 'results') return;
  c.textAlign = 'left';
  // Top-left: position + lap.
  c.fillStyle = 'rgba(10,12,20,0.72)';
  roundRect(c, 16, 14, 250, 92, 12); c.fill();
  c.fillStyle = '#fff';
  c.font = '900 44px system-ui, sans-serif';
  c.fillText(`P${race.position}`, 30, 58);
  c.font = '600 17px system-ui, sans-serif';
  c.fillStyle = '#ffd94d';
  c.fillText(`/ ${race.drivers}   LAP ${Math.min(race.totalLaps, player.lap)}/${race.totalLaps}`, 108, 54);
  c.fillStyle = '#cfd6e4';
  c.font = '500 15px system-ui, sans-serif';
  c.fillText(`TIME ${st.raceTime}`, 30, 90);
  c.fillText(`BEST ${st.bestLap}`, 150, 90);
  // Corner banner: the corner being approached, with its target speed.
  if (st.corner) {
    const cx = vw / 2;
    c.fillStyle = 'rgba(10,12,20,0.72)';
    const w = 340;
    roundRect(c, cx - w / 2, 14, w, 44, 10); c.fill();
    c.textAlign = 'center';
    c.fillStyle = st.corner.severity === 3 ? '#ff7a5c' : st.corner.severity === 2 ? '#ffb13d' : '#ffe14d';
    c.font = '800 19px system-ui, sans-serif';
    c.fillText(`${st.corner.name.toUpperCase()}  ·  ${st.corner.speed} km/h`, cx, 43);
    c.textAlign = 'left';
  }
  // Speed, bottom-right.
  c.fillStyle = 'rgba(10,12,20,0.72)';
  roundRect(c, vw - 216, vh - 108, 200, 92, 12); c.fill();
  c.textAlign = 'right';
  c.fillStyle = '#fff';
  c.font = '900 52px system-ui, sans-serif';
  c.fillText(String(Math.round(Math.abs(player.speed) * 0.55)), vw - 40, vh - 46);
  c.font = '600 15px system-ui, sans-serif';
  c.fillStyle = '#cfd6e4';
  c.fillText('km/h', vw - 40, vh - 22);
  c.textAlign = 'left';
  // Tyre wear + setup, bottom-left.
  c.fillStyle = 'rgba(10,12,20,0.72)';
  roundRect(c, 16, vh - 108, 260, 92, 12); c.fill();
  c.fillStyle = '#cfd6e4';
  c.font = '600 14px system-ui, sans-serif';
  c.fillText(`${st.tyre.name.toUpperCase()} TYRES  ·  ${st.downforce.name.toUpperCase()} DOWNFORCE`, 30, vh - 80);
  c.fillStyle = '#22242e';
  roundRect(c, 30, vh - 66, 200, 10, 5); c.fill();
  const wear = st.tyreWear; // 1 = fresh, 0 = gone
  c.fillStyle = wear > 0.6 ? '#3ddc97' : wear > 0.3 ? '#ffb13d' : '#ff5a3c';
  roundRect(c, 30, vh - 66, 200 * wear, 10, 5); c.fill();
  c.fillStyle = '#cfd6e4';
  c.fillText(`GRIP ${Math.round(wear * 100)}%`, 30, vh - 34);
  // Delta to best lap.
  if (st.delta) {
    c.font = '700 17px system-ui, sans-serif';
    c.fillStyle = st.delta.startsWith('-') ? '#3ddc97' : '#ff7a5c';
    c.fillText(`Δ ${st.delta}`, 150, vh - 34);
  }
  // Minimap, top-right.
  const mw = 210, mh = 150, mx = vw - mw - 16, my = 14;
  c.fillStyle = 'rgba(10,12,20,0.72)';
  roundRect(c, mx, my, mw, mh, 12); c.fill();
  const b = track.bounds;
  const sc = Math.min((mw - 24) / b.w, (mh - 24) / b.h);
  const ox = mx + 12 + (mw - 24 - b.w * sc) / 2;
  const oy = my + 12 + (mh - 24 - b.h * sc) / 2;
  c.strokeStyle = 'rgba(255,255,255,0.55)';
  c.lineWidth = 5;
  c.beginPath();
  track.samples.forEach((s, i) => {
    const px = ox + (s.x - b.minX) * sc, py = oy + (s.y - b.minY) * sc;
    if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
  });
  c.closePath(); c.stroke();
  for (const car of st.cars) {
    const px = ox + (car.x - b.minX) * sc, py = oy + (car.y - b.minY) * sc;
    c.fillStyle = car.isPlayer ? '#fff' : car.color;
    c.beginPath(); c.arc(px, py, car.isPlayer ? 5 : 3.5, 0, TAU); c.fill();
    if (car.isPlayer) { c.strokeStyle = '#111'; c.lineWidth = 1.5; c.stroke(); }
  }
  // Messages: countdown, wrong way, finished.
  if (st.banner) {
    c.textAlign = 'center';
    c.font = '900 84px system-ui, sans-serif';
    c.fillStyle = st.bannerColor || '#fff';
    c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 18;
    c.fillText(st.banner, vw / 2, vh / 2 - 40);
    c.shadowBlur = 0;
    if (st.subBanner) {
      c.font = '600 22px system-ui, sans-serif';
      c.fillStyle = '#fff';
      c.fillText(st.subBanner, vw / 2, vh / 2 + 6);
    }
    c.textAlign = 'left';
  }
  if (player.wrongWay) {
    c.textAlign = 'center';
    c.font = '900 30px system-ui, sans-serif';
    c.fillStyle = '#ff5a3c';
    c.fillText('⚠ WRONG WAY', vw / 2, vh - 140);
    c.textAlign = 'left';
  }
  if (st.paused) {
    c.fillStyle = 'rgba(8,10,18,0.6)';
    c.fillRect(0, 0, vw, vh);
    c.textAlign = 'center';
    c.fillStyle = '#fff';
    c.font = '900 54px system-ui, sans-serif';
    c.fillText('PAUSED', vw / 2, vh / 2 - 10);
    c.font = '500 20px system-ui, sans-serif';
    c.fillText('P to resume · R to restart · Esc for menu', vw / 2, vh / 2 + 30);
    c.textAlign = 'left';
  }
}

// ---- menus ------------------------------------------------------------------

export function drawMenu(c, vw, vh, menu) {
  const { track, tracks, carIdx, tyreIdx, dfIdx, showLine, best } = menu;
  c.fillStyle = '#14101d';
  c.fillRect(0, 0, vw, vh);
  // Title.
  c.textAlign = 'center';
  c.fillStyle = '#ff9a3d';
  c.font = '900 56px system-ui, sans-serif';
  c.fillText('EMBER RIDGE GP', vw / 2, 76);
  c.fillStyle = '#e8e4da';
  c.font = '500 19px system-ui, sans-serif';
  c.fillText('Three circuits. Real braking. Honest rivals. No rubber bands.', vw / 2, 106);
  const hot = [];
  // Track cards.
  const cw = 300, ch = 178, gap = 26;
  const x0 = vw / 2 - (cw * 3 + gap * 2) / 2;
  const y0 = 126;
  tracks.forEach((t, i) => {
    const x = x0 + i * (cw + gap);
    const sel = i === menu.trackIdx;
    c.fillStyle = sel ? 'rgba(255,154,61,0.22)' : 'rgba(255,255,255,0.06)';
    roundRect(c, x, y0, cw, ch, 14); c.fill();
    c.strokeStyle = sel ? '#ff9a3d' : 'rgba(255,255,255,0.18)';
    c.lineWidth = sel ? 3 : 1.5;
    roundRect(c, x, y0, cw, ch, 14); c.stroke();
    // Mini track outline, aspect preserved, centred in its box.
    const boxW = cw - 48, boxH = 96;
    let maxX = 0, maxY = 0;
    t.mini.forEach((p) => { maxX = Math.max(maxX, p[0]); maxY = Math.max(maxY, p[1]); });
    const sc = Math.min(boxW / (maxX || 1), boxH / (maxY || 1));
    const ox = x + 24 + (boxW - maxX * sc) / 2;
    const oy = y0 + 16 + (boxH - maxY * sc) / 2;
    c.strokeStyle = '#fff';
    c.lineWidth = 4;
    c.beginPath();
    t.mini.forEach((p, j) => {
      const px = ox + p[0] * sc, py = oy + p[1] * sc;
      if (j === 0) c.moveTo(px, py); else c.lineTo(px, py);
    });
    c.closePath(); c.stroke();
    c.fillStyle = '#fff';
    c.font = '800 21px system-ui, sans-serif';
    c.fillText(t.def.name.toUpperCase(), x + cw / 2, y0 + 146);
    c.fillStyle = '#cfd6e4';
    c.font = '500 15px system-ui, sans-serif';
    c.fillText(t.def.subtitle, x + cw / 2, y0 + 168);
    hot.push({ x, y: y0, w: cw, h: ch, id: `track:${i}` });
  });
  // Car cards.
  const y1 = y0 + ch + 16;
  menu.cars.forEach((car, i) => {
    const x = x0 + i * (cw + gap);
    const sel = i === carIdx;
    c.fillStyle = sel ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.05)';
    roundRect(c, x, y1, cw, 118, 14); c.fill();
    c.strokeStyle = sel ? car.color : 'rgba(255,255,255,0.15)';
    c.lineWidth = sel ? 3 : 1.5;
    roundRect(c, x, y1, cw, 118, 14); c.stroke();
    // Car silhouette.
    c.save();
    c.translate(x + cw / 2, y1 + 36);
    c.fillStyle = car.dark;
    roundRect(c, -52, -12, 104, 24, 8); c.fill();
    c.fillStyle = car.color;
    roundRect(c, -50, -10, 100, 20, 7); c.fill();
    c.fillStyle = '#14161f';
    roundRect(c, -12, -8, 26, 16, 5); c.fill();
    c.restore();
    c.textAlign = 'center';
    c.fillStyle = '#fff';
    c.font = '800 19px system-ui, sans-serif';
    c.fillText(`${car.name}  ·  ${car.tag}`, x + cw / 2, y1 + 76);
    c.fillStyle = '#cfd6e4';
    c.font = '500 14px system-ui, sans-serif';
    c.fillText(car.desc, x + cw / 2, y1 + 96);
    // Stat bars: top speed / accel / grip.
    const stats = [car.top / 452, car.accel / 345, car.grip / 1.12];
    stats.forEach((v, k) => {
      const bx = x + 24 + k * 92;
      c.fillStyle = '#22242e';
      c.fillRect(bx, y1 + 106, 76, 5);
      c.fillStyle = car.color;
      c.fillRect(bx, y1 + 106, 76 * v, 5);
    });
    hot.push({ x, y: y1, w: cw, h: 118, id: `car:${i}` });
  });
  // Setup row: tyres, downforce, racing line.
  const y2 = y1 + 118 + 14;
  c.textAlign = 'left';
  c.fillStyle = '#e8e4da';
  c.font = '700 17px system-ui, sans-serif';
  c.fillText('SETUP — your choices change how the car feels', x0, y2);
  const pills = [
    { label: 'TYRES', opts: menu.tyres, idx: tyreIdx, id: 'tyre' },
    { label: 'DOWNFORCE', opts: menu.downforce, idx: dfIdx, id: 'df' },
  ];
  let py = y2 + 12;
  for (const p of pills) {
    c.fillStyle = '#9aa3b5';
    c.font = '600 14px system-ui, sans-serif';
    c.fillText(p.label, x0, py + 20);
    let px = x0 + 130;
    p.opts.forEach((o, i) => {
      const w = 150;
      const sel = i === p.idx;
      c.fillStyle = sel ? '#ff9a3d' : 'rgba(255,255,255,0.08)';
      roundRect(c, px, py, w, 30, 8); c.fill();
      c.fillStyle = sel ? '#14101d' : '#fff';
      c.font = '700 15px system-ui, sans-serif';
      c.textAlign = 'center';
      c.fillText(o.name, px + w / 2, py + 20);
      c.textAlign = 'left';
      hot.push({ x: px, y: py, w, h: 30, id: `${p.id}:${i}` });
      px += w + 10;
    });
    py += 40;
  }
  // Racing line toggle + start button.
  const lx = x0, ly = py + 2;
  c.fillStyle = showLine ? '#3ddc97' : 'rgba(255,255,255,0.14)';
  roundRect(c, lx, ly, 28, 28, 7); c.fill();
  if (showLine) {
    c.strokeStyle = '#14101d'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(lx + 7, ly + 14); c.lineTo(lx + 13, ly + 21); c.lineTo(lx + 23, ly + 8); c.stroke();
  }
  c.fillStyle = '#e8e4da';
  c.font = '600 16px system-ui, sans-serif';
  c.fillText('Show racing line + braking chevrons', lx + 40, ly + 20);
  hot.push({ x: lx, y: ly, w: 380, h: 28, id: 'toggle:line' });
  const bw = 320, bh = 54;
  const bx = vw / 2 - bw / 2, by = vh - 84;
  c.fillStyle = '#ff9a3d';
  roundRect(c, bx, by, bw, bh, 12); c.fill();
  c.fillStyle = '#14101d';
  c.font = '900 26px system-ui, sans-serif';
  c.textAlign = 'center';
  c.fillText('START RACE  ▶', vw / 2, by + 36);
  hot.push({ x: bx, y: by, w: bw, h: bh, id: 'start' });
  c.font = '500 14px system-ui, sans-serif';
  c.fillStyle = '#9aa3b5';
  c.fillText('Arrows / WASD drive · Space handbrake · P pause · R restart · M mute', vw / 2, vh - 12);
  c.textAlign = 'left';
  if (best) {
    c.textAlign = 'right';
    c.fillStyle = '#ffd94d';
    c.font = '600 15px system-ui, sans-serif';
    c.fillText(`Best lap ${best}`, vw - 24, 40);
    c.textAlign = 'left';
  }
  return hot;
}

export function drawResults(c, vw, vh, res) {
  c.fillStyle = 'rgba(10,12,20,0.88)';
  c.fillRect(0, 0, vw, vh);
  c.textAlign = 'center';
  c.fillStyle = '#ffd94d';
  c.font = '900 52px system-ui, sans-serif';
  c.fillText(res.title, vw / 2, 110);
  c.fillStyle = '#e8e4da';
  c.font = '500 20px system-ui, sans-serif';
  c.fillText(res.subtitle, vw / 2, 146);
  // Podium rows.
  const rows = res.rows;
  const rw = 640, rh = 52, x0 = vw / 2 - rw / 2;
  let y = 190;
  rows.forEach((r, i) => {
    const isPlayer = r.isPlayer;
    c.fillStyle = isPlayer ? 'rgba(255,154,61,0.25)' : 'rgba(255,255,255,0.06)';
    roundRect(c, x0, y, rw, rh, 10); c.fill();
    c.strokeStyle = isPlayer ? '#ff9a3d' : 'rgba(255,255,255,0.12)';
    c.lineWidth = isPlayer ? 2.5 : 1;
    roundRect(c, x0, y, rw, rh, 10); c.stroke();
    c.fillStyle = r.color;
    c.beginPath(); c.arc(x0 + 34, y + rh / 2, 13, 0, TAU); c.fill();
    c.fillStyle = '#fff';
    c.font = '900 20px system-ui, sans-serif';
    c.textAlign = 'left';
    c.fillText(`P${i + 1}`, x0 + 62, y + 33);
    c.font = '700 20px system-ui, sans-serif';
    c.fillText(r.name, x0 + 130, y + 33);
    c.textAlign = 'right';
    c.font = '600 18px system-ui, sans-serif';
    c.fillStyle = '#cfd6e4';
    c.fillText(r.gap, x0 + rw - 24, y + 33);
    c.textAlign = 'left';
    y += rh + 10;
  });
  c.textAlign = 'center';
  c.fillStyle = '#9aa3b5';
  c.font = '500 17px system-ui, sans-serif';
  c.fillText(res.foot, vw / 2, y + 30);
  c.fillStyle = '#ff9a3d';
  c.font = '900 22px system-ui, sans-serif';
  c.fillText('CLICK OR PRESS ENTER FOR MENU', vw / 2, y + 72);
  c.textAlign = 'left';
}
