# Ember Ridge GP

[![competition](https://make.fun/badge/best-racing-game-20261202-2000/kriptmwan/best-racing-game-20261202-2000-r2/competition.svg)](https://make.fun/c/best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/kriptmwan/best-racing-game-20261202-2000-r2/rank.svg)](https://make.fun/c/best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/kriptmwan/best-racing-game-20261202-2000-r2/reward.svg)](https://make.fun/c/best-racing-game-20261202-2000)

A 3-track championship racer for the make.fun "Make the best racing game" competition.
Top-down 2D canvas, keyboard + mouse, fully offline from its own files.

## What makes it race

- **Three circuits, three weathers** — Ember Ridge (sunset hairpins), Harbor Lights
  (night street circuit), Storm Coast (rain, sweepers, puddles). Every corner has a name.
- **Braking is a skill** — braking-zone chevrons, per-corner speed limits, a toggleable
  racing line, and a slide-wide penalty when you carry too much speed in.
- **Handling you can feel** — three cars (grip / top speed / acceleration) plus a setup
  choice: tyre compound (grip vs wear over the laps) and downforce (corner speed vs
  top speed).
- **Honest AI** — five rivals with fixed pace profiles race the racing line, make
  occasional mistakes, and never rubber-band. Beat them on pace, not on pity.
- **A real race** — 3 laps, countdown lights, live positions, lap and best times,
  delta to your best, results podium with gaps, minimap, tyre wear, corner names.
- **Synthesised sound** — engine, skid, beeps and finish jingle generated in code
  with WebAudio. No audio files, no network requests.

## Play

Open `game/index.html` in desktop Chrome (or `node serve.ts` then
http://localhost:8080). Arrow keys / WASD to drive, Space to handbrake,
P to pause, R to restart, M to mute. Pick a track, a car and a setup with the
mouse, then race.

## Layout

- `game/` — the playable game as static files (`index.html`, `src/`)
- `main.ts` — hands the game in: copies `game/` + `screenshots/` to `/output`
  and writes `/output/dossier.json`
- `screenshots/` — real renders of the game's own code
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged

## License

MIT — see `LICENSE`.
