// staging.js — deterministic demo positions (?shot=cover|aim|sweep|score)
// so screenshots show real mid-game states of the game's own code: the
// sweepers, house camera, shot call, trajectory, particles, statistics
// and panels all render exactly as they do in play, frozen at the most
// readable moment of each scene.

import { SHEET, makeStone } from './physics.js';
import { throwingOrder } from './scoring.js';
import { emptyStats } from './shots.js';
import { seededRand } from './people.js';
import { CHALLENGES, challengeStones, evaluateChallenge } from './challenges.js';
import { setColourblindMode } from './render.js';

function placed(team, x, y, angle) {
  const stone = makeStone(team, x, y);
  stone.angle = angle;
  return stone;
}

// Smooth curve through control points (quadratic segments), sampled.
function curveThrough(points, samplesPerSegment = 16) {
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    for (let s = 0; s < samplesPerSegment; s++) {
      const t = s / samplesPerSegment;
      out.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t + Math.sin(t * Math.PI) * 3,
      });
    }
  }
  out.push({ ...points[points.length - 1] });
  return out;
}

function trailAlong(points) {
  return curveThrough(points, 14).map((p, i, all) => ({
    x: p.x,
    y: p.y + Math.sin(i * 1.7) * 2.5,
    life: 0.3 + 0.7 * (i / Math.max(1, all.length - 1)),
  }));
}

function stoneTrailBehind(points) {
  return curveThrough(points, 10).map((p, i, all) => ({
    ...p,
    life: 0.25 + 0.75 * (i / Math.max(1, all.length - 1)),
  }));
}

// Deterministic ice chips around a point, frozen mid-flight.
function chipsAt(x, y, count, seed, spread = 46) {
  const rand = seededRand(seed);
  const particles = [];
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2;
    const d = rand() * spread;
    particles.push({
      x: x + Math.cos(a) * d,
      y: y + Math.sin(a) * d * 0.62 - rand() * 14,
      vx: 0, vy: 0,
      life: 0.35 + rand() * 0.6,
      maxLife: 1,
      size: 1.5 + rand() * 2.4,
      kind: rand() < 0.14 ? 'spark' : 'chip',
    });
  }
  return particles;
}

function mistAt(x, y, count, seed) {
  const rand = seededRand(seed);
  return Array.from({ length: count }, () => ({
    x: x + (rand() - 0.5) * 92,
    y: y + (rand() - 0.5) * 52,
    vx: 0, vy: 0,
    life: 0.45 + rand() * 0.55,
    maxLife: 1.1,
    size: 12 + rand() * 15,
    kind: 'mist',
  }));
}

function plausibleStats(you, rival) {
  const stats = emptyStats();
  Object.assign(stats.you, you);
  Object.assign(stats.rival, rival);
  return stats;
}

function base(state) {
  state.mode = 'match';
  state.musicOn = true;
  state.colourblind = false;
  state.challengeIndex = 0;
  state.challengeStars = {};
  state.challengeResult = null;
  state.difficulty = 'club';
  state.totalEnds = 4;
  state.paused = false;
  state.showTutorial = false;
  state.replay = null;
  state.pendingShot = null;
  state.aiPlan = null;
  state.throwerTimer = 0;
  state.particles = [];
  state.effects = [];
  state.stoneTrail = [];
  state.trajectory = [];
  state.showTrajectory = false;
  state.crowdExcitement = 0;
  state.endShotLog = [];
  state.stats = plausibleStats(
    { shots: 9, made: 6, takeouts: 3, takeoutsMade: 2, bestDist: 21, bestLabel: 'DRAW TO THE BUTTON' },
    { shots: 9, made: 5, takeouts: 2, takeoutsMade: 1, bestDist: 38, bestLabel: 'FREEZE' },
  );
}

export function applyShot(state, shot) {
  base(state);
  if (shot === 'cover') {
    // The full picture: guards up, both teams in the house, your draw
    // sliding in around the guard under two sweepers, its recorded line
    // behind it, the projected rest ahead, crowd rising, house cam live.
    state.end = 3;
    state.score = { you: 3, rival: 2 };
    state.endScores = [{ you: 2, rival: 0 }, { you: 1, rival: 2 }, null, null];
    state.hammer = 'you';
    state.order = throwingOrder('you', state.stonesPerTeam);
    state.thrownCount = 9;
    state.currentTeam = 'you';
    const sliding = placed('you', 872, 404, 0.9);
    sliding.vx = 152; sliding.vy = -25; sliding.moving = true; sliding.spin = 1;
    state.stones = [
      placed('rival', 742, 318, 0.4), // centre guard
      placed('you', 806, 442, 2.1), // corner guard
      placed('rival', 986, 326, 1.2), // in the house, top
      placed('you', 1034, 374, 2.8), // biting the button
      placed('rival', 1082, 334, 0.2), // back of the house
      placed('you', 956, 430, 1.7), // front edge
      sliding,
    ];
    state.activeStone = sliding;
    state.phase = 'sliding';
    state.sweeping = true;
    state.weight = 52;
    state.spin = 1;
    state.shotCall = 'DRAW AROUND THE GUARD';
    state.brushTrail = trailAlong([
      { x: 520, y: 348 }, { x: 660, y: 384 }, { x: 780, y: 408 }, { x: 862, y: 402 },
    ]);
    const line = [
      { x: SHEET.hackX, y: SHEET.centerY }, { x: 420, y: 362 },
      { x: 640, y: 392 }, { x: 800, y: 410 }, { x: 872, y: 404 },
    ];
    state.trajectory = curveThrough(line, 18);
    state.showTrajectory = true;
    state.stoneTrail = stoneTrailBehind(line.slice(1));
    state.particles = [...mistAt(910, 398, 16, 555), ...chipsAt(916, 396, 42, 777)];
    state.effects = [{ x: 916, y: 396, life: 0.55, maxLife: 0.85, radius: 52, text: '', scale: 1 }];
    state.crowdExcitement = 0.72;
    state.message = 'Sweeping your draw in — hold to carry it to the button!';
    state.subMessage = 'You are counting 1 · hammer is yours this end · V replays the line';
  } else if (shot === 'aim') {
    // Reading the house: dotted curl prediction around the guard, contact
    // and resting ghost, last shot's line still on the ice.
    state.end = 2;
    state.score = { you: 1, rival: 1 };
    state.endScores = [{ you: 1, rival: 0 }, null, null, null];
    state.hammer = 'rival';
    state.order = throwingOrder('rival', state.stonesPerTeam);
    state.thrownCount = 5;
    state.currentTeam = 'you';
    state.stones = [
      placed('rival', 758, 300, 0.7), // guard to draw around
      placed('you', 820, 452, 2.6), // your corner guard
      placed('you', 968, 304, 2.4), // top of the house
      placed('rival', 1090, 326, 1.1), // back house
    ];
    state.phase = 'aim';
    state.aimAngle = -0.055;
    state.weight = 52;
    state.spin = 1;
    state.sweeping = false;
    state.activeStone = null;
    state.trajectory = curveThrough([
      { x: SHEET.hackX, y: SHEET.centerY }, { x: 480, y: 330 },
      { x: 760, y: 312 }, { x: 968, y: 304 },
    ], 18);
    state.showTrajectory = true;
    state.crowdExcitement = 0.3;
    state.message = 'Your stone — draw around the guard to the button';
    state.subMessage = 'Mouse aims · W/S weight · A/D turn · Q/E fine aim · click to deliver';
  } else if (shot === 'sweep') {
    // Sweeping at full stretch past the hog line, chips flying, the
    // projection stretching as the brush carries the stone.
    state.end = 3;
    state.score = { you: 2, rival: 2 };
    state.endScores = [{ you: 0, rival: 2 }, { you: 2, rival: 0 }, null, null];
    state.hammer = 'rival';
    state.order = throwingOrder('rival', state.stonesPerTeam);
    state.thrownCount = 7;
    state.currentTeam = 'you';
    const sliding = placed('you', 712, 324, 1.4);
    sliding.vx = 238; sliding.vy = 13; sliding.moving = true; sliding.spin = -1;
    state.stones = [
      placed('rival', 798, 430, 0.9), // corner guard
      placed('you', 1016, 352, 0.3), // on the button
      placed('rival', 978, 406, 2.2),
      placed('rival', 1086, 332, 1.5),
      sliding,
    ];
    state.activeStone = sliding;
    state.phase = 'sliding';
    state.sweeping = true;
    state.weight = 54;
    state.spin = -1;
    state.shotCall = 'DRAW TO THE BUTTON';
    state.brushTrail = trailAlong([
      { x: 280, y: 350 }, { x: 440, y: 330 }, { x: 580, y: 318 }, { x: 700, y: 322 },
    ]);
    const line = [
      { x: SHEET.hackX, y: SHEET.centerY }, { x: 400, y: 338 },
      { x: 580, y: 320 }, { x: 712, y: 324 },
    ];
    state.trajectory = curveThrough(line, 18);
    state.showTrajectory = true;
    state.stoneTrail = stoneTrailBehind(line.slice(1));
    state.particles = [...mistAt(752, 332, 20, 999), ...chipsAt(756, 330, 56, 31337, 58)];
    state.effects = [{ x: 752, y: 330, life: 0.5, maxLife: 0.85, radius: 58, text: '', scale: 1 }];
    state.crowdExcitement = 0.58;
    state.message = 'SWEEP! Carrying it past the hog line, straightening the curl';
    state.subMessage = 'Hold mouse / Space to sweep · release to let it curl';
  } else if (shot === 'score') {
    // End settled: the panel tells the story — score, every shot called
    // and graded, hit rates and best stones — house cam still counting.
    state.end = 2;
    state.score = { you: 4, rival: 1 };
    state.endScores = [{ you: 2, rival: 1 }, { you: 2, rival: 0 }, null, null];
    state.hammer = 'rival';
    state.order = throwingOrder('you', state.stonesPerTeam);
    state.thrownCount = 12;
    state.currentTeam = null;
    state.stones = [
      placed('you', 1010, 348, 0.5),
      placed('you', 1046, 388, 2.0),
      placed('rival', 1096, 334, 1.3),
      placed('rival', 946, 302, 0.1),
      placed('you', 768, 422, 2.6),
      placed('rival', 722, 302, 1.9),
    ];
    state.phase = 'endScore';
    state.sweeping = false;
    state.activeStone = null;
    state.shotCall = '';
    state.endShotLog = [
      { team: 'rival', label: 'GUARD', made: true },
      { team: 'you', label: 'CORNER GUARD', made: true },
      { team: 'rival', label: 'DRAW', made: true },
      { team: 'you', label: 'DRAW AROUND THE GUARD', made: true },
      { team: 'rival', label: 'TAKE-OUT', made: false },
      { team: 'you', label: 'FREEZE', made: true },
      { team: 'rival', label: 'PEEL THE GUARD', made: true },
      { team: 'you', label: 'GUARD', made: true },
      { team: 'rival', label: 'DRAW', made: false },
      { team: 'you', label: 'HIT & ROLL', made: true },
      { team: 'rival', label: 'TAKE-OUT', made: false },
      { team: 'you', label: 'DRAW TO THE BUTTON', made: true },
    ];
    state.stats = plausibleStats(
      { shots: 12, made: 9, takeouts: 3, takeoutsMade: 2, bestDist: 14, bestLabel: 'DRAW TO THE BUTTON' },
      { shots: 12, made: 7, takeouts: 4, takeoutsMade: 2, bestDist: 33, bestLabel: 'DRAW' },
    );
    state.crowdExcitement = 0.9;
    state.message = 'You score 2 in end 2.';
    state.subMessage = 'Hammer passes to the rival';
  } else if (shot === 'challenges') {
    // Self-check only (not a dossier screenshot): the challenge list.
    state.mode = 'challenge';
    state.phase = 'challengeList';
    state.challengeIndex = 2;
    state.challengeStars = { 'down-one-last-rock': 3, 'keep-the-hammer': 2, 'steal-two': 1 };
    state.stones = challengeStones(CHALLENGES[2]);
    state.message = 'Endgame Challenges';
    state.subMessage = 'Six preset rescues — pick one and earn your stars';
  } else if (shot === 'challenge-done') {
    state.mode = 'challenge';
    state.phase = 'challengeDone';
    state.challengeIndex = 0;
    state.stones = [placed('you', 1014, 350, 0.4), placed('you', 1052, 398, 2.8),
      placed('you', 812, 448, 2.1), placed('rival', 748, 322, 0.4)];
    state.challengeStars = { 'down-one-last-rock': 3 };
    state.challengeResult = evaluateChallenge(CHALLENGES[0], state.stones);
    state.score = { you: 2, rival: 0 };
    state.endScores = [{ you: 2, rival: 0 }];
    state.totalEnds = 1;
    state.message = 'Down One, Last Rock — Perfect';
    state.subMessage = state.challengeResult.detail;
  } else if (shot === 'colourblind') {
    // Cover position in the blue-stripes / orange-dots palette.
    applyShot(state, 'cover');
    state.colourblind = true;
    setColourblindMode(true);
    return state;
  }
  return state;
}
