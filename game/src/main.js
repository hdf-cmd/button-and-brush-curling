// main.js — Button & Brush: match flow. Ends against the rival skip at a
// chosen difficulty and length (4 or 8 ends, extra end if tied),
// alternating stones, hammer to the team that did not score, sweeping
// while a stone slides, every shot called, graded and logged. Physics,
// scoring, AI, shot-calling, rendering, people, input and audio each live
// in their own module; this file only runs the match.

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
  phase: 'title', // title | challengeList | challengeDone | aim | aiWait | sliding | endScore | gameOver
  mode: 'match', // match | challenge
  challengeIndex: 0,
  challengeStars: loadStored('button-brush-challenge-stars', {}),
  challengeResult: null,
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

setColourblindMode(state.colourblind);

let mouseHeld = false;
let spaceHeld = false;
let lastTime = performance.now();

function currentTeam() {
  return state.order[state.thrownCount];
}

function resetMatch() {
  state.mode = 'match';
  state.challengeResult = null;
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
  state.stones = [];
  state.activeStone = null;
  state.currentTeam = null;
  state.stonesPerTeam = 6;
  state.end = 1;
  state.totalEnds = state.matchTotalEnds || 4;
  state.endScores = Array.from({ length: state.totalEnds }, () => null);
  state.score = { you: 0, rival: 0 };
  state.message = 'Welcome to Sheet 3';
  state.subMessage = 'Pick a difficulty, then click to start the match — or C for challenges';
}

function finishChallenge() {
  const challenge = CHALLENGES[state.challengeIndex];
  const result = evaluateChallenge(challenge, state.stones);
  state.challengeResult = result;
  const best = Math.max(state.challengeStars[challenge.id] || 0, result.stars);
  if (best !== state.challengeStars[challenge.id]) {
    state.challengeStars = { ...state.challengeStars, [challenge.id]: best };
    storeValue('button-brush-challenge-stars', state.challengeStars);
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
    if (state.mode === 'challenge') finishChallenge();
    else finishEnd();
    return;
  }
  if (state.mode === 'challenge') {
    const challenge = CHALLENGES[state.challengeIndex];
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
  state.message = `${call.label.charAt(0) + call.label.slice(1).toLowerCase()} away — hold mouse / Space to sweep!`;
  state.subMessage = 'Sweeping carries it farther and straightens the curl';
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
  state.pendingShot = null;
  state.aiPlan = null;
  state.activeStone = null;
  state.sweeping = false;
  audio.setSweeping(false);
  audio.setSlide(0);
  state.showTrajectory = state.trajectory.length > 2;
  beginTurn();
  if (note && ['aim', 'aiWait', 'challengeDone'].includes(state.phase)) state.subMessage = note;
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
    if (state.challengeIndex < CHALLENGES.length - 1) {
      startChallenge(state.challengeIndex + 1);
    } else {
      openChallengeList();
    }
  } else if (state.phase === 'title' || state.phase === 'gameOver') {
    resetMatch();
  } else if (state.phase === 'endScore') {
    const tied = state.score.you === state.score.rival;
    if (state.end >= state.totalEnds && !tied) {
      state.phase = 'gameOver';
      state.message = 'Match complete';
      state.subMessage = 'Good curling';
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
  state.sweeping = Boolean(active && active.moving && (playerSweeping || rivalSweeping));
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
    if (state.settleTimer > 0.55) settleShot();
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

attachInput(canvas, {
  onAim(point) {
    if (state.phase !== 'aim' || state.paused) return;
    const angle = Math.atan2(point.y - SHEET.centerY, Math.max(60, point.x - SHEET.hackX));
    state.aimAngle = Math.max(-0.16, Math.min(0.16, angle));
  },
  onPress(point) {
    audio.ensureContext();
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
    if (state.phase === 'aim') deliverPlayerStone();
    else if (['title', 'endScore', 'gameOver', 'challengeList', 'challengeDone']
      .includes(state.phase)) advanceFromPanel();
  },
  onRelease() {
    mouseHeld = false;
  },
  onWeightWheel(dir) {
    if (state.phase === 'aim' && !state.paused) {
      state.weight = Math.max(5, Math.min(100, state.weight + dir * 1.5));
    }
  },
  onKey(code, down) {
    if (code === 'Space') {
      spaceHeld = down;
      if (down) {
        audio.ensureContext();
        if (!state.paused && state.phase === 'aim') deliverPlayerStone();
        else if (!state.paused && ['title', 'endScore', 'gameOver', 'challengeDone']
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
      if (code === 'Escape' && ['challengeList', 'challengeDone'].includes(state.phase)) {
        backToTitle();
        return;
      }
      if (code === 'Escape' && state.mode === 'challenge'
        && ['aim', 'sliding'].includes(state.phase)) {
        openChallengeList();
        return;
      }
      if (!['title', 'challengeList', 'challengeDone'].includes(state.phase)) {
        state.paused = !state.paused;
        if (state.paused) { audio.setSweeping(false); audio.setSlide(0); }
      }
      return;
    }
    if (state.paused) return;
    if (code === 'KeyR' && state.phase !== 'title' && state.phase !== 'challengeList') {
      if (state.mode === 'challenge') {
        startChallenge(state.challengeIndex);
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
      if (code === 'KeyL') openChallengeList();
      if (code === 'Escape' || code === 'KeyT') backToTitle();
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
    if (state.phase !== 'aim') return;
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
  },
});

// Deterministic staged states for screenshots: ?shot=cover|aim|sweep|score
const shot = new URLSearchParams(window.location.search).get('shot');
if (shot) {
  state.shotStaging = true;
  applyShot(state, shot);
}

requestAnimationFrame(frame);
