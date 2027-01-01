// main.js — Button & Brush: match flow. Ends against the rival skip at a
// chosen difficulty and length (4 or 8 ends, extra end if tied),
// alternating stones, hammer to the team that did not score, sweeping
// while a stone slides, every shot called, graded and logged. Around
// the match sit the Sheet 3 Championship ladder, the seeded Daily Draw,
// endgame challenges, a three-step hands-on tutorial, an attract-mode
// demo on the title screen, and slow-motion close-up replays of big
// hits. Physics, scoring, AI, shot-calling, rendering, people, input,
// audio and each mode's rules live in their own module; this file only
// runs the flow between them.

import {
  SHEET, makeStone, stepAllStones, anyStoneMoving, isOutOfPlay,
  breaksHogRule, weightToSpeed, stoneSpeed,
} from './physics.js';
import {
  countStones, nextHammer, throwingOrder, describeEndResult,
  snapshotStones, checkFreeGuardViolation, applyFreeGuardRuling,
} from './scoring.js';
import { CHALLENGES, challengeStones, evaluateChallenge } from './challenges.js';
import { planRivalShot, rivalWantsSweep } from './ai.js';
import { classifyShot, gradeShot, emptyStats, recordShot, SHOT_LABELS } from './shots.js';
import { drawRink, TEAM_STYLE, DIFFICULTY_LABELS, setColourblindMode } from './render.js';
import { attachInput } from './input.js';
import { RinkAudio } from './audio.js';
import { applyShot } from './staging.js';
import {
  sanitizeTournament, currentOpponent, recordTournamentResult, tournamentHeadline,
} from './tournament.js';
import {
  dailyChallenge, dailyStones, dailyStreak, recordDailyResult,
} from './daily.js';
import {
  createDemoState, demoShotAt, demoSweepingAt, shouldStartDemo, DEMO_BETWEEN_MS,
} from './demo.js';
import {
  createReplayRecorder, beginRecording, recordReplayFrame, recordReplayImpact,
  shouldReplay, buildSlowMoReplay, replayClock,
} from './replay.js';
import { createTutorial, tutorialEvent } from './tutorial.js';

const canvas = document.getElementById('rink');
const ctx = canvas.getContext('2d');
const audio = new RinkAudio();

const DIFFICULTY_ORDER = ['amateur', 'club', 'pro'];

function loadStored(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function storeValue(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode / storage full: stars and palette just won't persist.
  }
}

const state = {
  // title | challengeList | challengeDone | aim | aiWait | sliding |
  // replay | endScore | gameOver | tutorialDone
  phase: 'title',
  mode: 'match', // match | challenge | tournament | daily | tutorial | demo
  challengeIndex: 0,
  challengeStars: loadStored('button-brush-challenge-stars', {}),
  challengeResult: null,
  tournament: sanitizeTournament(loadStored('button-brush-tournament', null)),
  tournamentRecorded: false,
  daily: dailyChallenge(),
  dailyResults: loadStored('button-brush-daily-results', {}),
  dailyStreakCount: 0,
  tutorial: null,
  tutorialSweptSeconds: 0,
  demo: createDemoState(),
  titleIdleMs: 0,
  slowMo: null,
  replayRecorder: createReplayRecorder(),
  pendingAfterReplay: null,
  musicOn: true,
  colourblind: loadStored('button-brush-colourblind', false) === true,
  fgzSnapshot: null,
  fgzThrowNumber: 0,
  difficulty: 'club',
  end: 1,
  totalEnds: 4,
  stonesPerTeam: 6,
  score: { you: 0, rival: 0 },
  endScores: [null, null, null, null],
  hammer: 'you',
  order: throwingOrder('you', 6),
  thrownCount: 0,
  stones: [],
  activeStone: null,
  currentTeam: null,
  aimAngle: 0,
  weight: 52,
  spin: 1,
  sweeping: false,
  brushTrail: [],
  stoneTrail: [],
  particles: [],
  effects: [],
  trajectory: [],
  showTrajectory: false,
  replay: null,
  lastShotTeam: 'you',
  lastShotSpin: 1,
  shotCall: '',
  pendingShot: null,
  aiPlan: null,
  stats: emptyStats(),
  endShotLog: [],
  crowdExcitement: 0,
  throwerTimer: 0,
  paused: false,
  showTutorial: false,
  message: 'Welcome to Sheet 3',
  subMessage: 'Pick a difficulty, then click to start the match',
  aiTimer: 0,
  settleTimer: 0,
  shotStaging: false,
};

state.dailyStreakCount = dailyStreak(state.dailyResults, state.daily.dateKey);
setColourblindMode(state.colourblind);
// Exposed for headless flow checks (title -> demo -> match -> delivery).
window.__buttonBrush = state;

let mouseHeld = false;
let spaceHeld = false;
let lastTime = performance.now();

function currentTeam() {
  return state.order[state.thrownCount];
}

function resetMatch(mode = 'match') {
  state.mode = mode;
  state.challengeResult = null;
  state.tournamentRecorded = false;
  state.slowMo = null;
  state.pendingAfterReplay = null;
  state.stonesPerTeam = 6;
  state.end = 1;
  state.score = { you: 0, rival: 0 };
  state.endScores = Array.from({ length: state.totalEnds }, () => null);
  state.hammer = 'you';
  state.stats = emptyStats();
  state.trajectory = [];
  state.showTrajectory = false;
  state.replay = null;
  state.paused = false;
  startEnd();
}

// Championship match against the ladder's current rung: the rung sets
// difficulty and match length, the result banks season points and
// moves you up or down (see tournament.js).
function startTournamentMatch() {
  const opponent = currentOpponent(state.tournament);
  if (state.mode === 'match') state.matchTotalEnds = state.totalEnds;
  state.difficulty = opponent.difficulty;
  state.totalEnds = opponent.ends;
  resetMatch('tournament');
  state.message = `Championship — you vs the ${opponent.name}`;
  state.subMessage = `${opponent.blurb} · ${opponent.ends} ends · win banks ${opponent.winPoints} pts + margin`;
  audio.uiClick();
}

// Today's seeded rescue (daily.js): same position for every player,
// best stars and the day streak persist.
function startDaily() {
  if (state.mode === 'match') state.matchTotalEnds = state.totalEnds;
  state.daily = dailyChallenge();
  state.mode = 'daily';
  state.challengeResult = null;
  state.slowMo = null;
  state.stones = dailyStones(state.daily);
  state.activeStone = null;
  state.order = Array.from({ length: state.daily.playerStones }, () => 'you');
  state.stonesPerTeam = state.daily.playerStones;
  state.thrownCount = 0;
  state.end = 1;
  state.totalEnds = 1;
  state.endScores = [null];
  state.hammer = 'you';
  state.brushTrail = [];
  state.stoneTrail = [];
  state.particles = [];
  state.effects = [];
  state.sweeping = false;
  state.endShotLog = [];
  state.shotCall = '';
  state.aiPlan = null;
  state.replay = null;
  state.trajectory = [];
  state.showTrajectory = false;
  state.paused = false;
  beginTurn();
  audio.uiClick();
}

// Three hands-on steps on a live sheet: draw around the gold guard.
// Weight starts light (46) so step two's change is a real adjustment
// toward draw weight, not a nudge.
function startTutorial() {
  if (state.mode === 'match') state.matchTotalEnds = state.totalEnds;
  state.mode = 'tutorial';
  state.challengeResult = null;
  state.slowMo = null;
  state.stones = [
    makeStone('rival', 758, 300), // the guard to draw around
    makeStone('rival', 1090, 326), // rival stone at the back
    makeStone('rival', 978, 408), // rival stone front-low in the house
    makeStone('you', 968, 302), // your stone top of the house
    makeStone('you', 820, 452), // your corner guard, already placed
  ];
  state.activeStone = null;
  state.order = ['you'];
  state.stonesPerTeam = 1;
  state.thrownCount = 0;
  state.end = 1;
  state.totalEnds = 1;
  state.endScores = [null];
  state.score = { you: 0, rival: 0 };
  state.hammer = 'you';
  state.aimAngle = 0;
  state.weight = 46;
  state.spin = 1;
  state.currentTeam = 'you';
  state.phase = 'aim';
  state.brushTrail = [];
  state.stoneTrail = [];
  state.particles = [];
  state.effects = [];
  state.sweeping = false;
  state.endShotLog = [];
  state.shotCall = '';
  state.aiPlan = null;
  state.replay = null;
  state.trajectory = [];
  state.showTrajectory = false;
  state.paused = false;
  state.tutorial = createTutorial(0, state.weight);
  state.tutorialSweptSeconds = 0;
  state.message = 'Learn to curl — step 1 of 3: AIM';
  state.subMessage = state.tutorial.message;
  audio.uiClick();
}

// Attract mode: the sheet plays a scripted sequence through the real
// physics (demo.js). Any input exits back to the title.
function startDemo() {
  state.mode = 'demo';
  state.demo = createDemoState();
  state.demo.active = true;
  state.demo.phase = 'between';
  state.demo.timerMs = 500;
  state.stones = [];
  state.activeStone = null;
  state.currentTeam = null;
  state.stonesPerTeam = 6;
  state.end = 1;
  state.totalEnds = 4;
  state.endScores = [null, null, null, null];
  state.score = { you: 0, rival: 0 };
  state.hammer = 'you';
  state.order = throwingOrder('you', 6);
  state.thrownCount = 0;
  state.brushTrail = [];
  state.stoneTrail = [];
  state.particles = [];
  state.effects = [];
  state.sweeping = false;
  state.shotCall = '';
  state.slowMo = null;
  state.phase = 'aim'; // thrower posed at the hack while the demo sets up
  state.currentTeam = demoShotAt(0).team;
  state.message = 'Attract demo — watch a guard, a draw and a take-out';
  state.subMessage = 'Press any key or click to play';
}

function exitDemo() {
  state.demo.active = false;
  backToTitle();
}

function deliverDemoShot() {
  const shot = demoShotAt(state.demo.shotIndex);
  state.demo.phase = 'delivering';
  state.demo.caption = shot.caption;
  state.weight = shot.weight;
  state.spin = shot.spin;
  state.aimAngle = shot.angle;
  deliver(shot.team, shot.angle, shot.weight, shot.spin, {
    type: 'draw', label: shot.call, targetId: null,
  });
  state.demo.releaseAtMs = performance.now();
  state.message = shot.caption;
  state.subMessage = 'Attract demo — press any key or click to play';
}

function startEnd() {
  state.stones = [];
  state.activeStone = null;
  state.thrownCount = 0;
  state.order = throwingOrder(state.hammer, state.stonesPerTeam);
  state.brushTrail = [];
  state.stoneTrail = [];
  state.particles = [];
  state.sweeping = false;
  state.endShotLog = [];
  state.effects = [];
  state.shotCall = '';
  state.aiPlan = null;
  beginTurn();
}

function openChallengeList() {
  if (state.mode === 'match') state.matchTotalEnds = state.totalEnds;
  state.mode = 'challenge';
  state.phase = 'challengeList';
  state.currentTeam = null;
  state.message = 'Endgame Challenges';
  state.subMessage = 'Six preset rescues — pick one and earn your stars';
  audio.uiClick();
}

function startChallenge(index) {
  const challenge = CHALLENGES[index];
  state.mode = 'challenge';
  state.challengeIndex = index;
  state.challengeResult = null;
  state.stones = challengeStones(challenge);
  state.activeStone = null;
  state.order = Array.from({ length: challenge.playerStones }, () => 'you');
  state.stonesPerTeam = challenge.playerStones;
  state.thrownCount = 0;
  state.end = 1;
  state.totalEnds = 1;
  state.endScores = [null];
  state.hammer = 'you';
  state.brushTrail = [];
  state.stoneTrail = [];
  state.particles = [];
  state.effects = [];
  state.sweeping = false;
  state.endShotLog = [];
  state.shotCall = '';
  state.aiPlan = null;
  state.replay = null;
  state.trajectory = [];
  state.showTrajectory = false;
  state.paused = false;
  beginTurn();
}

function backToTitle() {
  state.mode = 'match';
  state.phase = 'title';
  state.demo.active = false;
  state.tutorial = null;
  state.slowMo = null;
  state.pendingAfterReplay = null;
  state.titleIdleMs = 0;
  state.daily = dailyChallenge();
  state.stones = [];
  state.activeStone = null;
  state.currentTeam = null;
  state.stonesPerTeam = 6;
  state.end = 1;
  state.totalEnds = state.matchTotalEnds || 4;
  state.endScores = Array.from({ length: state.totalEnds }, () => null);
  state.score = { you: 0, rival: 0 };
  state.sweeping = false;
  state.shotCall = '';
  state.message = 'Welcome to Sheet 3';
  state.subMessage = 'Click to play · U championship · Y daily draw · T learn · C challenges';
}

function finishChallenge() {
  const isDaily = state.mode === 'daily';
  const challenge = isDaily ? state.daily : CHALLENGES[state.challengeIndex];
  const result = evaluateChallenge(challenge, state.stones);
  state.challengeResult = result;
  if (isDaily) {
    state.dailyResults = recordDailyResult(
      state.dailyResults, challenge.dateKey, result.stars);
    storeValue('button-brush-daily-results', state.dailyResults);
    state.dailyStreakCount = dailyStreak(state.dailyResults, challenge.dateKey);
  } else {
    const best = Math.max(state.challengeStars[challenge.id] || 0, result.stars);
    if (best !== state.challengeStars[challenge.id]) {
      state.challengeStars = { ...state.challengeStars, [challenge.id]: best };
      storeValue('button-brush-challenge-stars', state.challengeStars);
    }
  }
  state.phase = 'challengeDone';
  state.currentTeam = null;
  state.message = `${challenge.name} — ${result.headline}`;
  state.subMessage = result.detail;
  audio.scoreChime(result.success);
  if (result.stars >= 2) {
    state.crowdExcitement = 1;
    audio.cheer(0.8);
  }
}

function beginTurn() {
  if (state.thrownCount >= state.order.length) {
    if (state.mode === 'challenge' || state.mode === 'daily') finishChallenge();
    else finishEnd();
    return;
  }
  if (state.mode === 'challenge' || state.mode === 'daily') {
    const challenge = state.mode === 'daily'
      ? state.daily : CHALLENGES[state.challengeIndex];
    const count = countStones(state.stones);
    state.score = {
      you: count.team === 'you' ? count.points : 0,
      rival: count.team === 'rival' ? count.points : 0,
    };
    state.endScores = [{ ...state.score }];
    state.currentTeam = 'you';
    state.phase = 'aim';
    state.aimAngle = 0;
    state.message = `${challenge.name} — stone ${state.thrownCount + 1} of ${state.order.length}`;
    state.subMessage = `${challenge.goalText} · mouse aims, W/S weight, click delivers`;
    return;
  }
  const team = currentTeam();
  state.currentTeam = team;
  const count = countStones(state.stones);
  const countText = count.team
    ? `${TEAM_STYLE[count.team].name} counting ${count.points}`
    : 'House is empty';
  const hammerText = state.hammer === 'you' ? 'hammer is yours' : 'rival holds hammer';
  if (team === 'you') {
    state.phase = 'aim';
    state.aimAngle = 0;
    state.message = state.thrownCount === state.order.length - 1
      ? 'Hammer stone — last rock of the end!'
      : 'Your stone — call your shot';
    state.subMessage = `${countText} · ${hammerText} · mouse aims, W/S weight, A/D turn, click delivers`;
  } else {
    state.phase = 'aiWait';
    state.aiTimer = 1.15;
    state.aiPlan = planRivalShot(state);
    state.message = 'Rival skip is reading the house…';
    state.subMessage = `${countText} · ${hammerText} · ${DIFFICULTY_LABELS[state.difficulty]} skip`;
  }
}

function deliver(team, angle, weight, spin, callInfo) {
  // Free Guard Zone: remember where everything lay before this stone.
  state.fgzSnapshot = snapshotStones(state.stones);
  state.fgzThrowNumber = state.thrownCount + 1;
  const stone = makeStone(team, SHEET.hackX, SHEET.centerY);
  const speed = weightToSpeed(weight);
  stone.vx = Math.cos(angle) * speed;
  stone.vy = Math.sin(angle) * speed;
  stone.spin = spin;
  stone.moving = true;
  state.stones.push(stone);
  state.activeStone = stone;
  state.currentTeam = team;
  state.thrownCount++;
  state.phase = 'sliding';
  state.settleTimer = 0;
  state.throwerTimer = 1.1;
  state.shotCall = callInfo.label;
  state.pendingShot = { team, type: callInfo.type, label: callInfo.label, targetId: callInfo.targetId ?? null };
  state.trajectory = [{ x: stone.x, y: stone.y }];
  state.showTrajectory = false;
  state.replay = null;
  state.lastShotTeam = team;
  state.lastShotSpin = spin;
  state.stoneTrail = [];
  state.slowMo = null;
  beginRecording(state.replayRecorder, performance.now());
  if (state.mode === 'tutorial' && state.tutorial) {
    tutorialEvent(state.tutorial, { type: 'delivered' });
    state.tutorialSweptSeconds = 0;
    state.message = 'Learn to curl — step 3 of 3: SWEEP';
  }
  audio.release();
}

function deliverPlayerStone() {
  const call = classifyShot(
    { angle: state.aimAngle, weight: state.weight, spin: state.spin, team: 'you' },
    state.stones,
  );
  deliver('you', state.aimAngle, state.weight, state.spin, {
    type: call.type,
    label: call.label,
    targetId: call.preview.contactStone ? call.preview.contactStone.id : null,
  });
  if (state.mode === 'tutorial' && state.tutorial) {
    state.message = 'Learn to curl — step 3 of 3: SWEEP';
    state.subMessage = state.tutorial.message;
  } else {
    state.message = `${call.label.charAt(0) + call.label.slice(1).toLowerCase()} away — hold mouse / Space to sweep!`;
    state.subMessage = 'Sweeping carries it farther and straightens the curl';
  }
}

function deliverRivalStone() {
  const plan = state.aiPlan || planRivalShot(state);
  state.aiPlan = plan;
  state.weight = plan.weight;
  state.spin = plan.spin;
  deliver('rival', plan.angle, plan.weight, plan.spin, {
    type: plan.type,
    label: SHOT_LABELS[plan.type] || plan.call,
    targetId: plan.targetId,
  });
  state.message = `Rival skip calls: “${plan.call}”`;
  state.subMessage = 'Watch the line — the rival sweeps its own stone';
}

function spawnParticles(x, y, count, kind, spread = 90) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = (0.25 + Math.random()) * spread;
    state.particles.push({
      x, y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v - 26,
      life: 0.45 + Math.random() * 0.55,
      maxLife: 1,
      size: kind === 'spark' ? 2.6 : 1.6 + Math.random() * 2.2,
      kind,
    });
  }
  if (state.particles.length > 420) {
    state.particles.splice(0, state.particles.length - 420);
  }
}

// After every stone stops: clear out-of-play stones, apply the hog rule,
// grade the shot for the statistics, then hand over to the next thrower.
function settleShot() {
  const delivered = state.activeStone;
  let note = '';
  // Free Guard Zone ruling comes first: a protected opponent guard
  // knocked out of the zone in the first five stones is restored and
  // the delivered stone removed, before out-of-play/hog bookkeeping.
  let fgzFoul = false;
  if (state.mode === 'match' && delivered && state.pendingShot) {
    const ruling = checkFreeGuardViolation({
      snapshot: state.fgzSnapshot,
      stones: state.stones,
      deliveredTeam: state.pendingShot.team,
      throwNumber: state.fgzThrowNumber,
    });
    if (ruling.violation) {
      fgzFoul = true;
      applyFreeGuardRuling(state.stones, delivered, ruling);
      note = 'FGZ — stone restored, delivered stone removed.';
      const restored = ruling.restored[0];
      state.effects.push({
        x: restored.x, y: restored.y, life: 1.4, maxLife: 1.4,
        radius: 52, text: 'FGZ — RESTORED!', scale: 1.15,
      });
      audio.scoreChime(false);
    }
  }
  state.fgzSnapshot = null;
  for (const stone of state.stones) {
    if (stone.live && isOutOfPlay(stone)) {
      stone.live = false;
      if (stone === delivered && !(state.pendingShot
        && ['takeout', 'peel', 'hitRoll'].includes(state.pendingShot.type))) {
        note = 'Through the house and out — too much weight.';
      }
    }
  }
  if (delivered && delivered.live && breaksHogRule(delivered)) {
    delivered.live = false;
    note = 'Short of the hog line untouched — stone removed.';
  }
  // Did the intended target actually leave play?
  if (delivered && state.pendingShot && state.pendingShot.targetId !== null) {
    const target = state.stones.find((s) => s.id === state.pendingShot.targetId);
    delivered.removedTarget = Boolean(target && !target.live);
  }
  if (state.pendingShot && delivered) {
    const made = !fgzFoul && gradeShot(state.pendingShot.type, delivered, state.stones);
    recordShot(state.stats, state.pendingShot.team, state.pendingShot.type, made, delivered);
    state.endShotLog.push({
      team: state.pendingShot.team, label: state.pendingShot.label, made,
    });
    if (made && ['takeout', 'peel'].includes(state.pendingShot.type) && delivered) {
      state.effects.push({
        x: delivered.x, y: delivered.y, life: 1.25, maxLife: 1.25,
        radius: 58, text: 'REMOVED!', scale: 1.3,
      });
    }
    if (made && ['takeout', 'peel'].includes(state.pendingShot.type)) {
      state.crowdExcitement = Math.min(1, state.crowdExcitement + 0.55);
      audio.cheer(state.pendingShot.team === 'you' ? 0.65 : 0.3);
    }
    if (!note && !fgzFoul) {
      note = made
        ? `${state.pendingShot.label.charAt(0) + state.pendingShot.label.slice(1).toLowerCase()} — made it.`
        : `${state.pendingShot.label.charAt(0) + state.pendingShot.label.slice(1).toLowerCase()} — not quite.`;
    }
  }
  const shotLabel = state.pendingShot ? state.pendingShot.label : state.shotCall;
  state.pendingShot = null;
  state.aiPlan = null;
  state.activeStone = null;
  state.sweeping = false;
  audio.setSweeping(false);
  audio.setSlide(0);
  state.showTrajectory = state.trajectory.length > 2;
  // A heavy impact earns the slow-motion close-up before the next
  // turn: the match pauses on the replay, then resumes exactly where
  // it would have, note and all. Demo and tutorial never interrupt.
  if (!state.shotStaging
    && ['match', 'tournament', 'challenge', 'daily'].includes(state.mode)
    && shouldReplay(state.replayRecorder)) {
    state.slowMo = buildSlowMoReplay(
      state.replayRecorder, performance.now(), shotLabel);
    if (state.slowMo) {
      state.pendingAfterReplay = note;
      state.phase = 'replay';
      state.message = `Slow-mo replay — ${shotLabel.toLowerCase()}`;
      state.subMessage = 'Quarter-speed close-up · any key skips';
      return;
    }
  }
  beginTurn();
  if (note && ['aim', 'aiWait', 'challengeDone'].includes(state.phase)) state.subMessage = note;
}

function finishSlowMoReplay() {
  const note = state.pendingAfterReplay;
  state.slowMo = null;
  state.pendingAfterReplay = null;
  beginTurn();
  if (note && ['aim', 'aiWait', 'challengeDone'].includes(state.phase)) {
    state.subMessage = note;
  }
}

// Demo deliveries settle without scoring: clear dead stones, pause a
// beat, throw the next scripted shot; after the last one, reset the
// sheet and loop the attract sequence.
function settleDemoShot() {
  for (const stone of state.stones) {
    if (stone.live && (isOutOfPlay(stone) || breaksHogRule(stone))) {
      stone.live = false;
    }
  }
  state.activeStone = null;
  state.sweeping = false;
  audio.setSweeping(false);
  audio.setSlide(0);
  state.showTrajectory = state.trajectory.length > 2;
  state.demo.shotIndex += 1;
  if (state.demo.shotIndex >= 4) {
    state.demo.shotIndex = 0;
    state.stones = [];
    state.thrownCount = 0;
    state.trajectory = [];
    state.showTrajectory = false;
    state.brushTrail = [];
    state.stoneTrail = [];
  }
  state.demo.phase = 'between';
  state.demo.timerMs = DEMO_BETWEEN_MS;
  state.phase = 'aim';
  state.currentTeam = demoShotAt(state.demo.shotIndex).team;
  state.aimAngle = demoShotAt(state.demo.shotIndex).angle;
  state.message = 'Attract demo — next shot coming up';
  state.subMessage = 'Press any key or click to play';
}

function settleTutorialShot() {
  for (const stone of state.stones) {
    if (stone.live && isOutOfPlay(stone)) stone.live = false;
  }
  state.activeStone = null;
  state.sweeping = false;
  audio.setSweeping(false);
  audio.setSlide(0);
  state.showTrajectory = state.trajectory.length > 2;
  if (state.tutorial) tutorialEvent(state.tutorial, { type: 'settled' });
  const count = countStones(state.stones);
  state.score = {
    you: count.team === 'you' ? count.points : 0,
    rival: count.team === 'rival' ? count.points : 0,
  };
  state.endScores = [{ ...state.score }];
  state.phase = 'tutorialDone';
  state.currentTeam = null;
  state.message = 'Lesson complete — aim, weight, sweep';
  state.subMessage = state.tutorial ? state.tutorial.message : '';
  audio.scoreChime(true);
  state.crowdExcitement = Math.max(state.crowdExcitement, 0.6);
}

function finishEnd() {
  const result = countStones(state.stones);
  const line = { you: 0, rival: 0 };
  if (result.team) {
    line[result.team] = result.points;
    state.score[result.team] += result.points;
  }
  while (state.endScores.length < state.end) state.endScores.push(null);
  state.endScores[state.end - 1] = line;
  state.message = describeEndResult(result, state.end);
  const oldHammer = state.hammer;
  state.hammer = nextHammer(state.hammer, result.team);
  const tiedLate = state.end >= state.totalEnds && state.score.you === state.score.rival;
  state.subMessage = tiedLate
    ? 'Tied — an extra end decides the match'
    : state.hammer === oldHammer
      ? 'Hammer stays put'
      : `Hammer passes to ${TEAM_STYLE[state.hammer].name}`;
  state.phase = 'endScore';
  state.currentTeam = null;
  audio.scoreChime(result.team === 'you');
  if (result.team === 'you' && result.points >= 2) {
    state.crowdExcitement = 1;
    audio.cheer(0.85);
  } else if (result.team) {
    state.crowdExcitement = Math.max(state.crowdExcitement, 0.45);
    audio.cheer(result.team === 'you' ? 0.5 : 0.22);
  }
}

function advanceFromPanel() {
  if (state.showTutorial) {
    state.showTutorial = false;
    return;
  }
  if (state.phase === 'challengeList') {
    startChallenge(state.challengeIndex);
  } else if (state.phase === 'challengeDone') {
    if (state.mode === 'daily') {
      startTournamentMatch();
    } else if (state.challengeIndex < CHALLENGES.length - 1) {
      startChallenge(state.challengeIndex + 1);
    } else {
      openChallengeList();
    }
  } else if (state.phase === 'tutorialDone') {
    resetMatch();
  } else if (state.phase === 'title') {
    resetMatch();
  } else if (state.phase === 'gameOver') {
    if (state.mode === 'tournament') startTournamentMatch();
    else resetMatch();
  } else if (state.phase === 'endScore') {
    const tied = state.score.you === state.score.rival;
    if (state.end >= state.totalEnds && !tied) {
      state.phase = 'gameOver';
      if (state.mode === 'tournament' && !state.tournamentRecorded) {
        state.tournamentRecorded = true;
        state.tournament = recordTournamentResult(
          state.tournament, state.score.you, state.score.rival);
        storeValue('button-brush-tournament', state.tournament);
        state.message = tournamentHeadline(state.tournament);
        state.subMessage = `Season ${state.tournament.points} pts`
          + ` · next: ${currentOpponent(state.tournament).name} · Esc title`;
      } else {
        state.message = 'Match complete';
        state.subMessage = 'Good curling';
      }
      if (state.score.you > state.score.rival) {
        state.crowdExcitement = 1;
        audio.cheer(1);
      }
    } else {
      state.end++;
      startEnd();
    }
  }
}

function update(dt) {
  // Ambient fades run even between shots.
  for (const point of state.brushTrail) point.life -= dt * 0.5;
  state.brushTrail = state.brushTrail.filter((p) => p.life > 0);
  for (const point of state.stoneTrail) point.life -= dt * 0.85;
  state.stoneTrail = state.stoneTrail.filter((p) => p.life > 0);
  for (const p of state.particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 190 * dt; // ice chips arc and settle
    p.vx *= 1 - dt * 2.4;
  }
  state.particles = state.particles.filter((p) => p.life > 0);
  for (const fx of state.effects) fx.life -= dt;
  state.effects = state.effects.filter((fx) => fx.life > 0);
  state.crowdExcitement = Math.max(0, state.crowdExcitement - dt * 0.22);
  state.throwerTimer = Math.max(0, state.throwerTimer - dt);

  if (state.shotStaging || state.paused) return;

  // Attract mode: a still title screen starts demoing itself.
  if (state.phase === 'title') {
    state.titleIdleMs += dt * 1000;
    if (shouldStartDemo({
      phase: state.phase, idleMs: state.titleIdleMs, staging: state.shotStaging,
    })) startDemo();
    return;
  }
  if (state.mode === 'demo' && state.demo.phase === 'between') {
    state.demo.timerMs -= dt * 1000;
    if (state.demo.timerMs <= 0) deliverDemoShot();
    return;
  }
  if (state.phase === 'replay' && state.slowMo) {
    if (replayClock(state.slowMo, performance.now()).done) finishSlowMoReplay();
    return;
  }

  if (state.phase === 'aiWait') {
    state.aiTimer -= dt;
    if (state.aiTimer <= 0) deliverRivalStone();
    return;
  }
  if (state.phase !== 'sliding') return;

  const active = state.activeStone;
  const playerSweeping = active && active.team === 'you' && (mouseHeld || spaceHeld);
  const rivalSweeping = active && active.team === 'rival' && active.moving
    && rivalWantsSweep(active, state);
  const demoSweeping = state.mode === 'demo' && active && active.moving
    && demoSweepingAt(demoShotAt(state.demo.shotIndex),
      (performance.now() - state.demo.releaseAtMs) / 1000);
  state.sweeping = Boolean(active && active.moving
    && (playerSweeping || rivalSweeping || demoSweeping));
  if (state.mode === 'tutorial' && state.tutorial && state.sweeping) {
    state.tutorialSweptSeconds += dt;
    if (tutorialEvent(state.tutorial,
      { type: 'sweep', seconds: state.tutorialSweptSeconds })) {
      audio.scoreChime(true);
      state.subMessage = state.tutorial.message;
    }
  }
  if (active) {
    recordReplayFrame(state.replayRecorder, state.stones, active.id, performance.now());
  }
  const speed = active ? stoneSpeed(active) : 0;
  audio.setSweeping(state.sweeping, Math.min(1, speed / 320));
  audio.setSlide(active && active.moving ? Math.min(1, speed / 460) : 0);

  if (active && active.moving) {
    state.trajectory.push({ x: active.x, y: active.y });
    state.stoneTrail.push({ x: active.x, y: active.y, life: 1 });
    if (state.stoneTrail.length > 90) state.stoneTrail.shift();
  }

  if (state.sweeping && active) {
    const ux = active.vx / (speed || 1);
    const uy = active.vy / (speed || 1);
    state.brushTrail.push({
      x: active.x + ux * 36,
      y: active.y + uy * 36,
      life: 1,
    });
    if (state.brushTrail.length > 220) state.brushTrail.shift();
    // Ice chips flying off the brush heads, and mist boiling behind them.
    spawnParticles(active.x + ux * 40, active.y + uy * 40, 3, 'chip', 70);
    for (let i = 0; i < 2; i++) {
      state.particles.push({
        x: active.x + ux * (34 + Math.random() * 26) - uy * (Math.random() - 0.5) * 44,
        y: active.y + uy * (34 + Math.random() * 26) + ux * (Math.random() - 0.5) * 44,
        vx: -ux * 26, vy: -uy * 26 - 8,
        life: 0.7 + Math.random() * 0.5, maxLife: 1.1,
        size: 11 + Math.random() * 13, kind: 'mist',
      });
    }
  }

  // Fixed substeps keep collisions stable at take-out weight.
  const steps = Math.max(1, Math.round(dt / (1 / 240)));
  const subDt = dt / steps;
  for (let i = 0; i < steps; i++) {
    const impacts = stepAllStones(state.stones, subDt, state.sweeping ? active.id : -1);
    for (const impact of impacts) {
      recordReplayImpact(state.replayRecorder, impact, performance.now());
      audio.clack(impact.strength);
      spawnParticles(impact.x, impact.y,
        Math.min(26, 6 + Math.round(impact.strength / 14)), 'chip', 120);
      if (impact.strength > 60) {
        state.effects.push({
          x: impact.x, y: impact.y,
          life: 0.85, maxLife: 0.85,
          radius: 34 + Math.min(46, impact.strength / 5),
          text: impact.strength > 230 ? 'HUGE HIT!'
            : impact.strength > 140 ? 'CLACK!' : '',
          scale: Math.min(1.6, impact.strength / 200),
        });
      }
      if (impact.strength > 170) {
        spawnParticles(impact.x, impact.y, 10, 'spark', 160);
        state.crowdExcitement = Math.min(1, state.crowdExcitement + 0.3);
      }
    }
  }

  if (!anyStoneMoving(state.stones)) {
    state.settleTimer += dt;
    if (state.settleTimer > 0.55) {
      if (state.mode === 'demo') settleDemoShot();
      else if (state.mode === 'tutorial') settleTutorialShot();
      else settleShot();
    }
  } else {
    state.settleTimer = 0;
  }
}

function frame(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  update(dt);
  drawRink(ctx, state, now);
  requestAnimationFrame(frame);
}

function cycleDifficulty(dir) {
  const idx = DIFFICULTY_ORDER.indexOf(state.difficulty);
  state.difficulty = DIFFICULTY_ORDER[
    (idx + dir + DIFFICULTY_ORDER.length) % DIFFICULTY_ORDER.length];
  audio.uiClick();
}

// Any real input wakes the title screen and ends attract mode; the
// waking input itself is consumed so a click meant to stop the demo
// does not also start a match.
function wakeFromDemo() {
  state.titleIdleMs = 0;
  if (state.mode === 'demo') {
    exitDemo();
    return true;
  }
  return false;
}

function tutorialControlEvent(event) {
  if (state.mode !== 'tutorial' || !state.tutorial) return;
  if (tutorialEvent(state.tutorial, event)) {
    audio.scoreChime(true);
    const step = state.tutorial.step;
    state.message = state.tutorial.finished
      ? 'Lesson complete'
      : `Learn to curl — step ${step + 1} of 3: ${['AIM', 'WEIGHT', 'SWEEP'][step]}`;
    state.subMessage = state.tutorial.message;
  }
}

attachInput(canvas, {
  onAim(point) {
    if (wakeFromDemo()) return;
    if (state.phase !== 'aim' || state.paused) return;
    const angle = Math.atan2(point.y - SHEET.centerY, Math.max(60, point.x - SHEET.hackX));
    state.aimAngle = Math.max(-0.16, Math.min(0.16, angle));
    tutorialControlEvent({ type: 'aim', angle: state.aimAngle, weight: state.weight });
  },
  onPress(point) {
    audio.ensureContext();
    if (wakeFromDemo()) { mouseHeld = false; return; }
    if (state.phase === 'replay') { finishSlowMoReplay(); mouseHeld = false; return; }
    mouseHeld = true;
    if (state.paused) return;
    if (state.phase === 'challengeList' && point) {
      // Rows match drawChallengeList geometry (panel 780x540 centred).
      const panelY = (SHEET.height - 540) / 2 - 8;
      const row = Math.floor((point.y - (panelY + 106)) / 62);
      if (row >= 0 && row < CHALLENGES.length
        && point.y < panelY + 106 + row * 62 + 54) {
        startChallenge(row);
        return;
      }
    }
    if (state.phase === 'aim' && state.mode !== 'demo') deliverPlayerStone();
    else if (['title', 'endScore', 'gameOver', 'challengeList', 'challengeDone',
      'tutorialDone'].includes(state.phase)) advanceFromPanel();
  },
  onRelease() {
    mouseHeld = false;
  },
  onWeightWheel(dir) {
    if (wakeFromDemo()) return;
    if (state.phase === 'aim' && !state.paused) {
      state.weight = Math.max(5, Math.min(100, state.weight + dir * 1.5));
      tutorialControlEvent({ type: 'weight', weight: state.weight });
    }
  },
  onKey(code, down) {
    if (down && wakeFromDemo()) { spaceHeld = false; return; }
    if (down && state.phase === 'replay') {
      spaceHeld = false;
      finishSlowMoReplay();
      return;
    }
    if (code === 'Space') {
      spaceHeld = down;
      if (down) {
        audio.ensureContext();
        if (!state.paused && state.phase === 'aim' && state.mode !== 'demo') {
          deliverPlayerStone();
        } else if (!state.paused
          && ['title', 'endScore', 'gameOver', 'challengeDone', 'tutorialDone']
            .includes(state.phase)) advanceFromPanel();
      }
    }
    if (!down) return;
    audio.ensureContext();
    if (code === 'KeyN') {
      state.musicOn = audio.toggleMusic();
      state.subMessage = state.musicOn ? 'Music on (N)' : 'Music off (N)';
      return;
    }
    if (code === 'KeyB') {
      state.colourblind = !state.colourblind;
      setColourblindMode(state.colourblind);
      storeValue('button-brush-colourblind', state.colourblind);
      state.subMessage = state.colourblind
        ? 'Colours: blue stripes vs orange dots (B)'
        : 'Colours: red vs gold (B)';
      return;
    }
    if (code === 'KeyM') {
      const on = audio.toggle();
      state.subMessage = on ? 'Sound on' : 'Sound off (M)';
      return;
    }
    if (code === 'KeyH') {
      state.showTutorial = !state.showTutorial;
      return;
    }
    if (code === 'KeyP' || code === 'Escape') {
      if (state.showTutorial) { state.showTutorial = false; return; }
      if (code === 'Escape'
        && ['challengeList', 'challengeDone', 'gameOver', 'tutorialDone']
          .includes(state.phase)) {
        backToTitle();
        return;
      }
      if (code === 'Escape' && state.mode === 'challenge'
        && ['aim', 'sliding'].includes(state.phase)) {
        openChallengeList();
        return;
      }
      if (code === 'Escape'
        && ['daily', 'tutorial', 'tournament'].includes(state.mode)
        && ['aim', 'sliding'].includes(state.phase)) {
        backToTitle();
        return;
      }
      if (!['title', 'challengeList', 'challengeDone', 'tutorialDone']
        .includes(state.phase)) {
        state.paused = !state.paused;
        if (state.paused) { audio.setSweeping(false); audio.setSlide(0); }
      }
      return;
    }
    if (state.paused) return;
    if (code === 'KeyR' && state.phase !== 'title' && state.phase !== 'challengeList') {
      if (state.mode === 'challenge') {
        startChallenge(state.challengeIndex);
      } else if (state.mode === 'daily') {
        startDaily();
      } else if (state.mode === 'tutorial') {
        startTutorial();
      } else if (state.mode === 'tournament') {
        startTournamentMatch();
      } else {
        resetMatch();
        state.message = 'Match restarted — your hammer, end 1';
      }
      return;
    }
    if (state.phase === 'challengeList') {
      if (code === 'Escape' || code === 'KeyC') { backToTitle(); return; }
      if (code === 'ArrowUp' || code === 'KeyW') {
        state.challengeIndex = (state.challengeIndex + CHALLENGES.length - 1) % CHALLENGES.length;
        audio.uiClick();
      }
      if (code === 'ArrowDown' || code === 'KeyS') {
        state.challengeIndex = (state.challengeIndex + 1) % CHALLENGES.length;
        audio.uiClick();
      }
      if (code.startsWith('Digit')) {
        const n = Number(code.slice(5));
        if (n >= 1 && n <= CHALLENGES.length) startChallenge(n - 1);
      }
      if (code === 'Enter') startChallenge(state.challengeIndex);
      return;
    }
    if (state.phase === 'challengeDone') {
      if (code === 'Enter') advanceFromPanel();
      if (code === 'KeyL' && state.mode === 'challenge') openChallengeList();
      if (code === 'Escape') backToTitle();
      return;
    }
    if (state.phase === 'tutorialDone') {
      if (code === 'Enter') advanceFromPanel();
      if (code === 'Escape') backToTitle();
      return;
    }
    if (code === 'Escape' && state.mode === 'challenge'
      && ['aim', 'sliding'].includes(state.phase)) {
      openChallengeList();
      return;
    }
    if (code === 'KeyV' && state.trajectory.length > 2 && state.phase !== 'sliding') {
      if (state.replay) {
        state.replay = null;
      } else {
        state.showTrajectory = true;
        state.replay = {
          startedAt: performance.now(),
          durationMs: 2400,
          team: state.lastShotTeam,
          spin: state.lastShotSpin,
        };
      }
      return;
    }
    if (state.phase === 'title') {
      if (code === 'KeyC') { openChallengeList(); return; }
      if (code === 'KeyU') { startTournamentMatch(); return; }
      if (code === 'KeyY') { startDaily(); return; }
      if (code === 'KeyT') { startTutorial(); return; }
      if (code === 'KeyA' || code === 'ArrowLeft') cycleDifficulty(-1);
      if (code === 'KeyD' || code === 'ArrowRight') cycleDifficulty(1);
      if (code === 'Digit1') { state.difficulty = 'amateur'; audio.uiClick(); }
      if (code === 'Digit2') { state.difficulty = 'club'; audio.uiClick(); }
      if (code === 'Digit3') { state.difficulty = 'pro'; audio.uiClick(); }
      if (code === 'KeyE') {
        state.totalEnds = state.totalEnds === 4 ? 8 : 4;
        state.endScores = Array.from({ length: state.totalEnds }, () => null);
        audio.uiClick();
      }
      if (code === 'Enter') advanceFromPanel();
      return;
    }
    if (code === 'Enter' && ['endScore', 'gameOver'].includes(state.phase)) {
      advanceFromPanel();
      return;
    }
    if (state.phase !== 'aim' || state.mode === 'demo') return;
    if (code === 'KeyW' || code === 'ArrowUp') state.weight = Math.min(100, state.weight + 2);
    if (code === 'KeyS' || code === 'ArrowDown') state.weight = Math.max(5, state.weight - 2);
    if (code === 'KeyA' || code === 'ArrowLeft') state.spin = -1;
    if (code === 'KeyD' || code === 'ArrowRight') state.spin = 1;
    // Fine aim: nudge the line a hair without moving the mouse.
    if (code === 'KeyQ' || code === 'Comma') {
      state.aimAngle = Math.max(-0.16, state.aimAngle - 0.0016);
    }
    if (code === 'KeyE' || code === 'Period') {
      state.aimAngle = Math.min(0.16, state.aimAngle + 0.0016);
    }
    if (code === 'Digit1') state.weight = 40; // guard weight
    if (code === 'Digit2') state.weight = 52; // draw weight
    if (code === 'Digit3') state.weight = 82; // take-out weight
    tutorialControlEvent({ type: 'aim', angle: state.aimAngle, weight: state.weight });
    tutorialControlEvent({ type: 'weight', weight: state.weight });
  },
});

// Deterministic staged states for screenshots: ?shot=cover|aim|sweep|score
const shot = new URLSearchParams(window.location.search).get('shot');
if (shot) {
  state.shotStaging = true;
  applyShot(state, shot);
}

requestAnimationFrame(frame);
