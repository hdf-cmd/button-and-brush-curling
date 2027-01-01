// staging.js — deterministic demo positions (?shot=cover|aim|sweep|score)
// so screenshots show real mid-game states of the game's own code: the
// sweepers, house camera, shot call, trajectory, particles, statistics
// and panels all render exactly as they do in play, frozen at the most
// readable moment of each scene. The four dossier shots are the full
// final end under the brushes (cover), the hands-on tutorial's weight
// step with the aim guide live (aim), a slow-motion take-out close-up
// (sweep), and a championship promotion with the ladder (score).

import { SHEET, makeStone } from './physics.js';
import { throwingOrder } from './scoring.js';
import { emptyStats } from './shots.js';
import { seededRand } from './people.js';
import { CHALLENGES, challengeStones, evaluateChallenge } from './challenges.js';
import { setColourblindMode } from './render.js';
import { createTournament, recordTournamentResult } from './tournament.js';
import { dailyChallenge, dailyStones } from './daily.js';
import { createTutorial } from './tutorial.js';
import { createDemoState } from './demo.js';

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
  state.tournament = createTournament();
  state.tournamentRecorded = false;
  state.daily = dailyChallenge('2027-01-01');
  state.dailyResults = {};
  state.dailyStreakCount = 0;
  state.tutorial = null;
  state.demo = createDemoState();
  state.slowMo = null;
  state.pendingAfterReplay = null;
  state.titleIdleMs = 0;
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

// Recorded frames for the staged slow-motion close-up: your take-out
// stone arriving at the rival shot stone on the button, contact at
// t=1200ms, the rival stone driven out the back. Frozen just after
// contact so the impact ring and CLACK badge are in frame.
function stagedSlowMo() {
  const frames = [];
  for (let t = 0; t <= 2200; t += 100) {
    const approach = Math.min(1, t / 1200);
    const shooterX = 760 + approach * 226; // 760 -> 986 at contact
    const after = Math.max(0, (t - 1200) / 1000);
    const rivalX = 1018 + Math.min(1, after) * 96;
    const rivalY = 355 - Math.min(1, after) * 26;
    frames.push({
      tMs: t,
      activeId: 501,
      stones: [
        { id: 501, team: 'you', x: shooterX, y: 352, angle: t / 300 },
        { id: 502, team: 'rival', x: rivalX, y: rivalY, angle: 0.4 + after * 2 },
        { id: 503, team: 'you', x: 1046, y: 398, angle: 2.0 },
        { id: 504, team: 'rival', x: 946, y: 300, angle: 1.1 },
        { id: 505, team: 'you', x: 806, y: 452, angle: 2.6 },
      ],
    });
  }
  return {
    frames,
    impact: { x: 1002, y: 353, strength: 265, tMs: 1200 },
    label: 'TAKE-OUT',
    fromMs: 350,
    toMs: 2200,
    startedAtMs: 0,
    durationMs: 3400,
    speed: 0.25,
    zoom: 2.35,
    // Source clock just past contact: ring blooming, badge up.
    frozenAtMs: ((1280 - 350) / (2200 - 350)) * 3400,
  };
}

export function applyShot(state, shot) {
  base(state);
  if (shot === 'cover') {
    // The full picture, last end, hammer stone travelling: all twelve
    // stones on the sheet — guards up, both teams packed in the house —
    // your draw sliding in under two sweepers with the brush trail
    // behind it, projected rest ahead, scoreboard and house cam live.
    state.end = 4;
    state.score = { you: 4, rival: 3 };
    state.endScores = [
      { you: 2, rival: 0 }, { you: 0, rival: 2 },
      { you: 2, rival: 1 }, null,
    ];
    state.hammer = 'you';
    state.order = throwingOrder('you', state.stonesPerTeam);
    state.thrownCount = 12;
    state.currentTeam = 'you';
    const sliding = placed('you', 800, 404, 0.9);
    sliding.vx = 168; sliding.vy = -22; sliding.moving = true; sliding.spin = 1;
    state.stones = [
      placed('rival', 742, 318, 0.4), // centre guard
      placed('you', 806, 452, 2.1), // corner guard
      placed('rival', 696, 438, 1.1), // second guard, low
      placed('you', 880, 298, 0.7), // front of the house, top
      placed('rival', 986, 326, 1.2), // in the house, top
      placed('you', 1034, 374, 2.8), // biting the button
      placed('rival', 1082, 334, 0.2), // back of the house
      placed('you', 956, 430, 1.7), // front edge, low
      placed('rival', 1078, 422, 2.4), // back corner
      placed('you', 928, 380, 1.9), // counting second
      placed('rival', 884, 474, 0.9), // low corner guard
      sliding, // hammer stone, travelling under the brushes
    ];
    state.activeStone = sliding;
    state.phase = 'sliding';
    state.sweeping = true;
    state.weight = 52;
    state.spin = 1;
    state.shotCall = 'HAMMER DRAW TO THE BUTTON';
    state.brushTrail = trailAlong([
      { x: 430, y: 352 }, { x: 580, y: 380 }, { x: 700, y: 400 }, { x: 792, y: 402 },
    ]);
    const line = [
      { x: SHEET.hackX, y: SHEET.centerY }, { x: 420, y: 362 },
      { x: 620, y: 390 }, { x: 730, y: 402 }, { x: 800, y: 404 },
    ];
    state.trajectory = curveThrough(line, 18);
    state.showTrajectory = true;
    state.stoneTrail = stoneTrailBehind(line.slice(1));
    state.particles = [...mistAt(842, 398, 16, 555), ...chipsAt(848, 396, 42, 777)];
    state.effects = [{ x: 848, y: 396, life: 0.55, maxLife: 0.85, radius: 52, text: '', scale: 1 }];
    state.crowdExcitement = 0.85;
    state.message = 'Hammer stone away — sweeping your draw to the button!';
    state.subMessage = 'End 4 · you lead 4–3 · hammer is yours · hold to carry it home';
  } else if (shot === 'aim') {
    // The hands-on tutorial at step two: AIM ticked, WEIGHT lit, the
    // dotted curl prediction bending around the gold guard to the
    // resting ghost — learned by doing, on a live sheet.
    state.mode = 'tutorial';
    state.tutorial = createTutorial(0, 46);
    state.tutorial.step = 1;
    state.tutorial.message = 'W / S or wheel sets weight — draw ≈ 52, then click to deliver';
    state.end = 1;
    state.totalEnds = 1;
    state.score = { you: 0, rival: 0 };
    state.endScores = [null];
    state.hammer = 'you';
    state.order = ['you'];
    state.stonesPerTeam = 1;
    state.thrownCount = 0;
    state.currentTeam = 'you';
    state.stones = [
      placed('rival', 758, 300, 0.7), // guard to draw around
      placed('you', 820, 452, 2.6), // your corner guard
      placed('rival', 1090, 326, 1.1), // back house
      placed('rival', 978, 408, 2.2), // rival front-low
      placed('you', 968, 302, 2.4), // yours, top of the house
    ];
    state.phase = 'aim';
    state.aimAngle = -0.055;
    state.weight = 50;
    state.spin = 1;
    state.sweeping = false;
    state.activeStone = null;
    state.trajectory = [];
    state.showTrajectory = false;
    state.crowdExcitement = 0.3;
    state.message = 'Learn to curl — step 2 of 3: WEIGHT';
    state.subMessage = state.tutorial.message;
  } else if (shot === 'sweep') {
    // The slow-motion close-up after a firm take-out: quarter-speed
    // magnified house, impact ring blooming, brush trail and the full
    // sheet still readable around the letterbox, scoreboard on top.
    state.mode = 'tournament';
    state.tournament = recordTournamentResult(
      { ...createTournament(), rung: 1, wins: 1, points: 175 },
      3, 2);
    state.end = 3;
    state.totalEnds = 4;
    state.score = { you: 3, rival: 2 };
    state.endScores = [{ you: 2, rival: 0 }, { you: 1, rival: 2 }, null, null];
    state.hammer = 'rival';
    state.order = throwingOrder('rival', state.stonesPerTeam);
    state.thrownCount = 8;
    state.currentTeam = 'you';
    state.stones = [
      placed('rival', 758, 312, 0.9), // centre guard
      placed('you', 986, 352, 1.4), // your shooter, stayed
      placed('you', 1046, 398, 2.0),
      placed('rival', 946, 300, 1.1),
      placed('you', 806, 452, 2.6), // corner guard
      placed('rival', 1114, 330, 0.5), // driven out the back
    ];
    state.activeStone = null;
    state.phase = 'replay';
    state.slowMo = stagedSlowMo();
    state.sweeping = false;
    state.weight = 82;
    state.spin = 1;
    state.shotCall = 'TAKE-OUT';
    state.brushTrail = trailAlong([
      { x: 300, y: 348 }, { x: 470, y: 352 }, { x: 640, y: 352 }, { x: 760, y: 352 },
    ]);
    state.trajectory = curveThrough([
      { x: SHEET.hackX, y: SHEET.centerY }, { x: 480, y: 352 },
      { x: 760, y: 352 }, { x: 986, y: 352 },
    ], 18);
    state.showTrajectory = true;
    state.crowdExcitement = 0.8;
    state.message = 'Slow-mo replay — take-out, quarter speed';
    state.subMessage = 'Granite on granite · any key skips back to the match';
  } else if (shot === 'score') {
    // Championship promotion: match won, ladder showing two rungs
    // cleared and the Bonspiel Veteran next, season points banked —
    // the settled house still visible around the panel.
    state.mode = 'tournament';
    state.tournament = recordTournamentResult(
      {
        ...createTournament(),
        rung: 1, wins: 1, losses: 0, streak: 1, bestStreak: 1,
        points: 175, bestRung: 1,
      },
      5, 3);
    state.tournamentRecorded = true;
    state.end = 4;
    state.totalEnds = 4;
    state.score = { you: 5, rival: 3 };
    state.endScores = [
      { you: 2, rival: 0 }, { you: 0, rival: 2 },
      { you: 2, rival: 1 }, { you: 1, rival: 0 },
    ];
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
    state.phase = 'gameOver';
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
    state.message = 'Promoted — next: Bonspiel Veteran';
    state.subMessage = `Season ${state.tournament.points} pts · win streak ${state.tournament.streak}`;
  } else if (shot === 'demo') {
    // Self-check only: attract mode mid-draw under the brushes.
    applyShot(state, 'cover');
    state.mode = 'demo';
    state.demo = { ...createDemoState(), active: true, phase: 'delivering' };
    state.message = 'Demo — draw around it, sweepers carry it home';
    state.subMessage = 'Press any key or click to play';
    return state;
  } else if (shot === 'daily') {
    // Self-check only: today's seeded rescue at the aim.
    state.mode = 'daily';
    state.stones = dailyStones(state.daily);
    state.order = Array.from({ length: state.daily.playerStones }, () => 'you');
    state.stonesPerTeam = state.daily.playerStones;
    state.thrownCount = 0;
    state.end = 1;
    state.totalEnds = 1;
    state.endScores = [null];
    state.currentTeam = 'you';
    state.phase = 'aim';
    state.aimAngle = -0.04;
    state.weight = 52;
    state.message = `${state.daily.name} — stone 1 of ${state.order.length}`;
    state.subMessage = state.daily.goalText;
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
