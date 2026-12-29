# Button & Brush

[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/hdf-cmd/button-and-brush-curling/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/hdf-cmd/button-and-brush-curling/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)


A curling game for the browser: four ends against a rival skip on Sheet 3
of the Button & Brush Curling Club. Top-down sheet, real house, guards,
take-outs, draws that curl late, sweeping that carries a stone farther and
straightens its line, and the hammer passing to the team that did not score.

## How to play

- **Mouse** aims the delivery line. The dotted guide shows the curling path
  and where the stone rests on empty ice at the current weight and turn.
- **W / S** or the **mouse wheel** sets weight (the meter marks guard, draw,
  hit and take-out zones; keys **1 / 2 / 3** jump to guard / draw / take-out
  weight).
- **A / D** chooses the turn — in-turn curls down, out-turn curls up.
- **Click** or **Space** delivers the stone.
- While your stone slides, **hold the mouse button or Space to sweep**:
  sweeping reduces friction and damps the curl, so a light stone can be
  carried to the button and a curling stone held straight.
- **M** toggles the synthesized rink sound (granite clacks, brush hiss).

## Rules in brief

- 4 ends, 6 stones per team per end, alternating deliveries. You hold the
  hammer (last stone) in the first end.
- Only the team with the stone closest to the button scores, one point for
  each of its stones closer than the opponent's best. Stones must touch the
  house to count.
- The hammer passes to the team that did not score; a blank end keeps it.
- A delivered stone that stops short of the far hog line without touching
  another stone is removed (simplified hog-line rule). Stones past the back
  line or off the side lines are out of play.
- The rival skip guards when counting, takes out your shot stone when it is
  open, peels guards, and draws around cover with the hammer.

## Run it

Static files, no build step, no network:

```sh
node serve.ts        # then open http://localhost:8080
```

or serve `game/` with any static HTTP server and open `game/index.html`.

Staged demo positions for screenshots: `?shot=cover`, `?shot=aim`,
`?shot=sweep`, `?shot=score`.

## Layout

- `game/index.html`, `game/style.css` — page frame
- `game/src/physics.js` — ice friction, curl, sweeping, collisions
- `game/src/scoring.js` — end scoring, hammer, throwing order
- `game/src/ai.js` — the rival skip's shot selection
- `game/src/render.js` — rink, stones, brush trail, scoreboard
- `game/src/input.js` — mouse and keyboard
- `game/src/audio.js` — WebAudio-synthesized sound, no audio files
- `game/src/staging.js` — deterministic screenshot positions
- `game/src/main.js` — match flow
- `main.ts` — hands the game in (copies `game/` + `screenshots/`, writes
  `dossier.json`); `vendor/makefun-game.ts` is the kit library, unchanged
- `screenshots/` — four renders of the game

MIT licensed; see `LICENSE`.
