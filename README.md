# Button & Brush

[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/hdf-cmd/button-and-brush-curling/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/hdf-cmd/button-and-brush-curling/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

A curling game for the browser, now in its fourth season on Sheet 3 of
the Button & Brush Curling Club. Call your shot the way a skip does —
guard, draw around, freeze, take-out — then sweep it home with two
sweepers working in front of the stone, the crowd rising behind the
boards and the house camera watching the button. Top-down sheet, real
house, draws that curl late, sweeping that carries a stone farther and
straightens its line, and the hammer passing to the team that did not
score.

## What's new in v4

- **Sheet 3 Championship (U on the title screen)** — a five-rung
  ladder of rival skips, from Club Night to the eight-end championship
  match. Win and you climb to a sharper skip over a longer match; lose
  and you slip a rung. Season points bank every result (rung and
  winning margin both pay, titles pay a bonus), with wins, streak and
  titles persisted in `localStorage` and the ladder shown after every
  championship match.
- **Daily Draw (Y)** — one seeded endgame rescue per calendar day,
  generated from the date so every player faces the same position and
  goal. Best stars per day and a consecutive-day streak persist; a new
  sheet arrives at midnight.
- **Learn to curl in three hands-on steps (T)** — AIM, WEIGHT, SWEEP,
  each completed by actually doing it on a live sheet with a guard to
  draw around and a checklist banner tracking progress. Delivering
  early jumps straight to the sweep step; the lesson always finishes
  with honest feedback.
- **Attract demo** — leave the title screen still for a few seconds
  and the sheet plays itself: a centre guard, a draw around it under
  the brushes, a firm take-out and the hammer draw, all through the
  real physics with captions. Any key, click, wheel or mouse move
  hands the sheet straight back.
- **Slow-motion close-up replay** — land a heavy take-out and the
  match pauses on a letterboxed, quarter-speed magnified replay
  around the contact point, impact ring blooming at the clack, before
  the next turn. Any input skips it. (**V** still replays your last
  shot's line with a ghost stone.)

## What's new in v3

- **Endgame Challenges (C on the title screen)** — six preset last-end
  rescues: down one with the hammer, keep the hammer, steal two, the
  double clear, guard the button, button or bust. One to three stones
  each, no rival reply, graded 0–3 stars with retry / next / list.
  Best stars persist in `localStorage`.
- **Free Guard Zone rule** — for the first five stones of an end,
  guards between the hog and tee lines outside the house are
  protected: knock one out of the zone and it is restored while your
  delivered stone is removed ("FGZ — stone restored"). From stone six,
  peel away. The rival skip respects it too and freezes instead of
  peeling early. The sheet map flags the protected stones.
- **Ambient music (N)** — a synthesized pad-chord loop with sparse
  piano-like plucks under the rink sounds, starting on first
  interaction. **M** still mutes everything.
- **Colourblind palette (B)** — blue stripes vs orange dots, high
  contrast, applied to stones, people, scoreboard, house cam and the
  sheet map, and remembered between visits.
- **Sheet map** — a whole-sheet inset (top-left) with hog/tee lines,
  the house, every live stone, and the travelling stone ringed with
  its line so far.

## What's new in v2

- **Difficulty and match length** — Amateur / Club / Pro rival skips
  (A/D or 1/2/3 on the title screen) and 4- or 8-end matches (E). A tied
  match goes to an extra end.
- **A skip that reads the scoreboard** — the rival guards when counting,
  freezes instead of peeling when protecting a late lead, hunts doubles
  and peels when chasing, blanks an end to keep the hammer, and sweeps
  its own stones by skill level. Its intended line and ghost target stone
  show while it reads the house.
- **Every shot called and graded** — the HUD names your shot before
  release (guard / corner guard / draw / freeze / take-out / peel /
  hit & roll / tap-back), the end panel logs each call made or missed,
  and match statistics track hit rate, take-outs and your best stone.
- **Broadcast presentation** — glass scoreboard with per-end line score,
  hammer and throwing indicators, a live house-camera inset magnifying
  the button, shot-call badge, projected resting point while a stone
  travels, and an aim HUD with line, weight and turn in one panel.
- **People on the ice** — two animated sweepers scrubbing in front of
  every travelling stone with a fan of polished ice, ice mist and chips,
  the thrower sliding out of the hack, the skip calling line at the far
  end, and a crowd that gets to its feet for big hits.
- **Arena ice** — pebbled texture, skate scratches, frost blooms and
  ferns, light-rig reflections and cones, advertising boards, worn hog
  line paint. The static detail is cached offscreen; stones are
  bevelled, speckled granite with rotating handles.
- **Feel** — aim prediction simulates the real physics including first
  contact and where struck stones finish; collision impact rings and
  floating call-outs; stone wake and brush trails; last shot's line
  stays on the ice and **V** replays it with a ghost stone.
- **Sound, all synthesized** — granite clacks with a noise crack and low
  thock, sliding rumble pitched by speed, brush hiss, crowd cheers with
  hand-claps, score chimes. **M** mutes.
- **Controls** — pause (P/Esc), restart (R), help overlay (H), fine aim
  (Q/E), touch drag aiming.

## How to play

- **Mouse** aims the delivery line. The dotted guide shows the curling
  path, rings the first stone you would contact, ghosts struck stones
  where they would finish, and marks where your stone rests.
- **W / S** or the **mouse wheel** sets weight (the meter marks guard,
  draw, hit and take-out zones; keys **1 / 2 / 3** jump to guard / draw /
  take-out weight). **Q / E** nudges the line.
- **A / D** chooses the turn — in-turn curls down, out-turn curls up.
- **Click** or **Space** delivers the stone.
- While your stone slides, **hold the mouse button or Space to sweep**:
  sweeping reduces friction and damps the curl, so a light stone can be
  carried to the button and a curling stone held straight. The dashed
  projection shows where it finishes from here, sweeping-aware.
- **V** replays your last shot · **P** pauses · **R** restarts ·
  **H** shows help · **M** toggles sound · **N** toggles music ·
  **B** toggles the colourblind palette · on the title screen **C**
  opens the Endgame Challenges, **U** the Sheet 3 Championship, **Y**
  the Daily Draw and **T** the three-step lesson. Leave the title
  still and the attract demo plays itself; any input stops it.

## Rules in brief

- 4 or 8 ends, 6 stones per team per end, alternating deliveries. You
  hold the hammer (last stone) in the first end; a tied match is decided
  by an extra end.
- Only the team with the stone closest to the button scores, one point
  for each of its stones closer than the opponent's best. Stones must
  touch the house to count.
- The hammer passes to the team that did not score; a blank end keeps it.
- A delivered stone that stops short of the far hog line without touching
  another stone is removed (simplified hog-line rule). Stones past the
  back line or off the side lines are out of play.
- Free Guard Zone: during the first five deliveries of an end, an
  opponent stone between the hog line and the tee line but outside the
  house may not be moved out of that zone. If it is, the stone is
  restored to where it lay and the delivered stone is removed. The
  rule lifts from the sixth delivery.

## Run it

Static files, no build step, no network:

```sh
node serve.ts        # then open http://localhost:8080
```

or serve `game/` with any static HTTP server and open `game/index.html`.

Staged demo positions for screenshots: `?shot=cover`, `?shot=aim`,
`?shot=sweep`, `?shot=score`.

Logic tests (physics, scoring, FGZ, challenges, championship, daily,
demo, replay, tutorial, shot-calling, AI, render smoke):

```sh
node --test test/logic.test.mjs
```

## Layout

- `game/index.html`, `game/style.css` — page frame
- `game/src/physics.js` — ice friction, curl, sweeping, collisions,
  full shot preview and sliding projection
- `game/src/scoring.js` — end scoring, hammer, throwing order, Free
  Guard Zone ruling
- `game/src/challenges.js` — the six Endgame Challenges and star grading
- `game/src/tournament.js` — Sheet 3 Championship ladder and season points
- `game/src/daily.js` — the date-seeded Daily Draw and day streak
- `game/src/demo.js` — attract-mode demo script for the title screen
- `game/src/replay.js` — slow-motion close-up recording and playback
- `game/src/tutorial.js` — three-step hands-on lesson state machine
- `game/src/shots.js` — shot classification, grading, match statistics
- `game/src/ai.js` — the rival skip: difficulty levels, scoreboard-aware
  strategy, sweep decisions
- `game/src/render.js` — arena, ice, house camera, HUD, panels
- `game/src/people.js` — sweepers, thrower, skip, crowd
- `game/src/input.js` — pointer (mouse/touch) and keyboard
- `game/src/audio.js` — WebAudio-synthesized sound, no audio files
- `game/src/staging.js` — deterministic screenshot positions
- `game/src/main.js` — match flow
- `test/logic.test.mjs` — headless logic and render tests
- `main.ts` — hands the game in (copies `game/` + `screenshots/`, writes
  `dossier.json`); `vendor/makefun-game.ts` is the kit library, unchanged
- `screenshots/` — four renders of the game

MIT licensed; see `LICENSE`.
