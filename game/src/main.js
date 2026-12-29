// main.js — Button & Brush: game flow. Four ends against the rival skip,
// alternating stones, hammer to the team that did not score, sweeping while
// your stone slides. Physics, scoring, AI, rendering, input and audio each
// live in their own module; this file only runs the match.

import {
  SHEET, makeStone, stepAllStones, anyStoneMoving, isOutOfPlay,
  breaksHogRule, weightToSpeed,
} from './physics.js';
import { countStones, nextHammer, throwingOrder, describeEndResult } from './scoring.js';
import { planRivalShot, rivalWantsSweep } from './ai.js';
import { drawRink, TEAM_STYLE } from './render.js';
import { attachInput } from './input.js';
import { RinkAudio } from './audio.js';
import { applyShot } from './staging.js';

const canvas = document.getElementById('rink');
const ctx = canvas.getContext('2d');
const audio = new RinkAudio();

const state = {
  phase: 'title',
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
  aimAngle: 0,
  weight: 52,
  spin: 1,
  sweeping: false,
  brushTrail: [],
  message: 'Welcome to Sheet 3',
  subMessage: 'Click to start the match',
  aiTimer: 0,
  settleTimer: 0,
  shotStaging: false,
};

let mouseHeld = false;
let spaceHeld = false;
let lastTime = performance.now();

function currentTeam() {
  return state.order[state.thrownCount];
}

function resetMatch() {
  state.end = 1;
  state.score = { you: 0, rival: 0 };
  state.endScores = [null, null, null, null];
  state.hammer = 'you';
  startEnd();
}

function startEnd() {
  state.stones = [];
  state.activeStone = null;
  state.thrownCount = 0;
  state.order = throwingOrder(state.hammer, state.stonesPerTeam);
  state.brushTrail = [];
  state.sweeping = false;
  beginTurn();
}

function beginTurn() {
  if (state.thrownCount >= state.order.length) {
    finishEnd();
    return;
  }
  const team = currentTeam();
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
    state.message = 'Rival skip is reading the house…';
    state.subMessage = `${countText} · ${hammerText}`;
  }
}

function deliver(team, angle, weight, spin) {
  const stone = makeStone(team, SHEET.hackX, SHEET.centerY);
  const speed = weightToSpeed(weight);
  stone.vx = Math.cos(angle) * speed;
  stone.vy = Math.sin(angle) * speed;
  stone.spin = spin;
  stone.moving = true;
  state.stones.push(stone);
  state.activeStone = stone;
  state.thrownCount++;
  state.phase = 'sliding';
  state.settleTimer = 0;
  audio.release();
}

function deliverPlayerStone() {
  deliver('you', state.aimAngle, state.weight, state.spin);
  state.message = 'Away it goes — hold mouse / Space to sweep!';
  state.subMessage = 'Sweeping carries it farther and straightens the curl';
}

function deliverRivalStone() {
  const plan = planRivalShot(state);
  state.weight = plan.weight;
  state.spin = plan.spin;
  deliver('rival', plan.angle, plan.weight, plan.spin);
  state.message = `Rival skip calls: “${plan.call}”`;
  state.subMessage = 'Watch the line — the rival sweeps its own stone';
}

// After every stone stops: clear out-of-play stones, apply the hog rule to
// the delivered stone, then hand over to the next thrower.
function settleShot() {
  const delivered = state.activeStone;
  let note = '';
  for (const stone of state.stones) {
    if (stone.live && isOutOfPlay(stone)) {
      stone.live = false;
      if (stone === delivered) note = 'Through the house and out — too much weight.';
    }
  }
  if (delivered && delivered.live && breaksHogRule(delivered)) {
    delivered.live = false;
    note = 'Short of the hog line untouched — stone removed.';
  }
  state.activeStone = null;
  state.sweeping = false;
  audio.setSweeping(false);
  if (note) state.subMessage = note;
  beginTurn();
  if (note && state.phase === 'aim') state.subMessage = note;
}

function finishEnd() {
  const result = countStones(state.stones);
  const line = { you: 0, rival: 0 };
  if (result.team) {
    line[result.team] = result.points;
    state.score[result.team] += result.points;
  }
  state.endScores[state.end - 1] = line;
  state.message = describeEndResult(result, state.end);
  const oldHammer = state.hammer;
  state.hammer = nextHammer(state.hammer, result.team);
  state.subMessage = state.hammer === oldHammer
    ? 'Hammer stays put'
    : `Hammer passes to ${TEAM_STYLE[state.hammer].name}`;
  state.phase = 'endScore';
  audio.scoreChime(result.team === 'you');
}

function advanceFromPanel() {
  if (state.phase === 'title' || state.phase === 'gameOver') {
    resetMatch();
  } else if (state.phase === 'endScore') {
    if (state.end >= state.totalEnds) {
      state.phase = 'gameOver';
      state.message = 'Match complete';
      state.subMessage = 'Good curling';
    } else {
      state.end++;
      startEnd();
    }
  }
}

function update(dt) {
  // Brush trail fades whether or not anyone is sweeping.
  for (const point of state.brushTrail) point.life -= dt * 0.55;
  state.brushTrail = state.brushTrail.filter((p) => p.life > 0);

  if (state.shotStaging) return; // staged screenshot states hold still

  if (state.phase === 'aiWait') {
    state.aiTimer -= dt;
    if (state.aiTimer <= 0) deliverRivalStone();
    return;
  }
  if (state.phase !== 'sliding') return;

  const active = state.activeStone;
  const playerSweeping = active && active.team === 'you' && (mouseHeld || spaceHeld);
  const rivalSweeping = active && active.team === 'rival' && active.moving && rivalWantsSweep(active);
  state.sweeping = Boolean(active && active.moving && (playerSweeping || rivalSweeping));
  audio.setSweeping(state.sweeping && active.team === 'you');

  if (state.sweeping && active) {
    const speed = Math.hypot(active.vx, active.vy) || 1;
    state.brushTrail.push({
      x: active.x + (active.vx / speed) * 34,
      y: active.y + (active.vy / speed) * 34,
      life: 1,
    });
    if (state.brushTrail.length > 220) state.brushTrail.shift();
  }

  // Fixed substeps keep collisions stable at take-out weight.
  const steps = Math.max(1, Math.round(dt / (1 / 240)));
  const subDt = dt / steps;
  for (let i = 0; i < steps; i++) {
    const impacts = stepAllStones(state.stones, subDt, state.sweeping ? active.id : -1);
    for (const impact of impacts) audio.clack(impact.strength);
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

attachInput(canvas, {
  onAim(point) {
    if (state.phase !== 'aim') return;
    const angle = Math.atan2(point.y - SHEET.centerY, Math.max(60, point.x - SHEET.hackX));
    state.aimAngle = Math.max(-0.16, Math.min(0.16, angle));
  },
  onPress() {
    audio.ensureContext();
    mouseHeld = true;
    if (state.phase === 'aim') deliverPlayerStone();
    else if (['title', 'endScore', 'gameOver'].includes(state.phase)) advanceFromPanel();
  },
  onRelease() {
    mouseHeld = false;
  },
  onWeightWheel(dir) {
    if (state.phase === 'aim') {
      state.weight = Math.max(5, Math.min(100, state.weight + dir * 1.5));
    }
  },
  onKey(code, down) {
    if (code === 'Space') {
      spaceHeld = down;
      if (down) {
        audio.ensureContext();
        if (state.phase === 'aim') deliverPlayerStone();
        else if (['title', 'endScore', 'gameOver'].includes(state.phase)) advanceFromPanel();
      }
    }
    if (!down) return;
    if (code === 'Enter' && ['title', 'endScore', 'gameOver'].includes(state.phase)) advanceFromPanel();
    if (code === 'KeyM') {
      const on = audio.toggle();
      state.subMessage = on ? 'Sound on' : 'Sound off (M)';
    }
    if (state.phase !== 'aim') return;
    if (code === 'KeyW' || code === 'ArrowUp') state.weight = Math.min(100, state.weight + 2);
    if (code === 'KeyS' || code === 'ArrowDown') state.weight = Math.max(5, state.weight - 2);
    if (code === 'KeyA' || code === 'ArrowLeft') state.spin = -1;
    if (code === 'KeyD' || code === 'ArrowRight') state.spin = 1;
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
