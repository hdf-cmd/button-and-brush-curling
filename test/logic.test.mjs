// Logic tests: physics, scoring, shot-calling, AI strategy, and a render
// smoke test over every staged screenshot state. Run: node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  SHEET, makeStone, stepStone, stepAllStones, anyStoneMoving,
  isOutOfPlay, breaksHogRule, weightToSpeed, previewShot, projectSlidingStone,
} from '../game/src/physics.js';
import { countStones, nextHammer, throwingOrder, distanceToButton } from '../game/src/scoring.js';
import { classifyShot, gradeShot, emptyStats, recordShot, hitRate } from '../game/src/shots.js';
import { planRivalShot, rivalWantsSweep, DIFFICULTIES } from '../game/src/ai.js';
import { drawRink } from '../game/src/render.js';
import { applyShot } from '../game/src/staging.js';

function thrown(weight, spin = 1, angle = 0, sweeping = false) {
  const stone = makeStone('you', SHEET.hackX, SHEET.centerY);
  const speed = weightToSpeed(weight);
  stone.vx = Math.cos(angle) * speed;
  stone.vy = Math.sin(angle) * speed;
  stone.spin = spin;
  stone.moving = true;
  for (let t = 0; t < 16 && stone.moving; t += 1 / 120) stepStone(stone, 1 / 120, sweeping);
  return stone;
}

test('draw weight rests in the house, guard weight stops in front', () => {
  const draw = thrown(52);
  assert.ok(distanceToButton(draw) <= SHEET.houseRadius, `draw dist ${distanceToButton(draw)}`);
  const guard = thrown(40);
  assert.ok(guard.x > SHEET.hogX && guard.x < SHEET.teeX - SHEET.houseRadius,
    `guard at ${guard.x}`);
  assert.equal(breaksHogRule(guard), false);
});

test('take-out weight reaches the house still travelling', () => {
  const stone = makeStone('you', SHEET.hackX, SHEET.centerY);
  stone.vx = weightToSpeed(82);
  stone.moving = true;
  let speedAtTee = 0;
  for (let t = 0; t < 16 && stone.moving; t += 1 / 120) {
    const prevX = stone.x;
    stepStone(stone, 1 / 120, false);
    if (prevX < SHEET.teeX && stone.x >= SHEET.teeX) speedAtTee = Math.hypot(stone.vx, stone.vy);
  }
  assert.ok(speedAtTee > 180, `speed at tee ${speedAtTee}`);
});

test('sweeping carries farther and straightens the curl', () => {
  const plain = thrown(50, 1, 0, false);
  const swept = thrown(50, 1, 0, true);
  assert.ok(swept.x > plain.x + 25, `swept ${swept.x} vs plain ${plain.x}`);
  assert.ok(Math.abs(swept.y - SHEET.centerY) < Math.abs(plain.y - SHEET.centerY),
    'swept line is straighter');
});

test('curl bends opposite ways for opposite turns', () => {
  const inTurn = thrown(52, 1);
  const outTurn = thrown(52, -1);
  assert.ok(inTurn.y > SHEET.centerY + 8);
  assert.ok(outTurn.y < SHEET.centerY - 8);
});

test('collision transfers momentum and marks both stones touched', () => {
  const shooter = makeStone('you', 900, SHEET.centerY);
  shooter.vx = 320;
  shooter.moving = true;
  const target = makeStone('rival', 1018, SHEET.centerY);
  const stones = [shooter, target];
  let impacts = 0;
  for (let t = 0; t < 6 && anyStoneMoving(stones); t += 1 / 240) {
    impacts += stepAllStones(stones, 1 / 240, -1).length;
  }
  assert.ok(impacts >= 1);
  assert.ok(target.x > 1060, `target driven to ${target.x}`);
  assert.ok(shooter.touchedStone && target.touchedStone);
});

test('hog rule and out-of-play boundaries', () => {
  const short = makeStone('you', SHEET.hogX - 40, SHEET.centerY);
  assert.equal(breaksHogRule(short), true);
  short.touchedStone = true;
  assert.equal(breaksHogRule(short), false);
  assert.equal(isOutOfPlay(makeStone('you', SHEET.backX + 30, SHEET.centerY)), true);
  assert.equal(isOutOfPlay(makeStone('you', SHEET.teeX, SHEET.centerY)), false);
});

test('previewShot predicts contact and matches the real throw', () => {
  const target = makeStone('rival', SHEET.teeX, SHEET.centerY);
  const preview = previewShot(0, 82, 1, [target]);
  assert.equal(preview.contactStone.id, target.id);
  assert.ok(preview.moved.length >= 1);
  const empty = previewShot(0, 52, 1, []);
  const real = thrown(52);
  assert.ok(Math.abs(empty.rest.x - real.x) < 3 && Math.abs(empty.rest.y - real.y) < 3);
});

test('projectSlidingStone projects a resting point ahead', () => {
  const stone = makeStone('you', 700, SHEET.centerY);
  stone.vx = 200;
  stone.moving = true;
  const { rest, path } = projectSlidingStone(stone, false);
  assert.ok(rest.x > 850 && path.length > 4);
  const swept = projectSlidingStone(stone, true);
  assert.ok(swept.rest.x > rest.x);
});

test('scoring: only closest team counts, hammer passes to non-scorer', () => {
  const stones = [
    makeStone('you', SHEET.teeX + 10, SHEET.teeY),
    makeStone('you', SHEET.teeX - 40, SHEET.teeY + 20),
    makeStone('rival', SHEET.teeX + 70, SHEET.teeY),
    makeStone('rival', 700, SHEET.centerY), // guard, does not count
  ];
  const count = countStones(stones);
  assert.equal(count.team, 'you');
  assert.equal(count.points, 2);
  assert.equal(nextHammer('you', 'you'), 'rival');
  assert.equal(nextHammer('you', null), 'you'); // blank end keeps hammer
  assert.deepEqual(throwingOrder('rival', 2), ['you', 'rival', 'you', 'rival']);
  assert.equal(countStones([]).team, null);
});

test('shot classification names guard, draw and take-out', () => {
  assert.equal(classifyShot({ angle: 0, weight: 40, spin: 1, team: 'you' }, []).type, 'guard');
  assert.match(classifyShot({ angle: 0, weight: 52, spin: 1, team: 'you' }, []).type, /^draw/);
  const target = makeStone('rival', SHEET.teeX, SHEET.centerY);
  assert.equal(classifyShot({ angle: 0, weight: 82, spin: 1, team: 'you' }, [target]).type, 'takeout');
  const guardStone = makeStone('rival', 758, 300);
  const around = classifyShot({ angle: -0.055, weight: 52, spin: 1, team: 'you' }, [guardStone]);
  assert.match(around.label, /DRAW/);
});

test('grading and statistics accumulate', () => {
  const stats = emptyStats();
  const stone = makeStone('you', SHEET.teeX + 12, SHEET.teeY);
  assert.equal(gradeShot('drawButton', stone, [stone]), true);
  recordShot(stats, 'you', 'drawButton', true, stone);
  recordShot(stats, 'you', 'takeout', false, stone);
  assert.equal(hitRate(stats.you), 50);
  assert.equal(stats.you.takeouts, 1);
  assert.ok(stats.you.bestDist <= 13);
  const removed = makeStone('you', 1200, SHEET.centerY);
  removed.live = false;
  removed.removedTarget = true;
  assert.equal(gradeShot('takeout', removed, []), true);
});

function aiState(overrides = {}) {
  return {
    stones: [], thrownCount: 0, order: throwingOrder('you', 6),
    end: 1, totalEnds: 4, score: { you: 0, rival: 0 },
    hammer: 'you', difficulty: 'club', aiPlan: null, ...overrides,
  };
}

test('AI takes out an open shot stone, guards its own counting stone', () => {
  const open = aiState({ stones: [makeStone('you', SHEET.teeX, SHEET.teeY)] });
  assert.equal(planRivalShot(open).type, 'takeout');
  const counting = aiState({ stones: [makeStone('rival', SHEET.teeX - 8, SHEET.teeY)] });
  assert.match(planRivalShot(counting).type, /guard/i);
});

test('AI protects a late lead with a freeze instead of peeling', () => {
  const state = aiState({
    end: 4, score: { you: 0, rival: 3 }, thrownCount: 4,
    stones: [makeStone('you', SHEET.teeX, SHEET.teeY), makeStone('rival', 800, SHEET.centerY)],
  });
  assert.equal(planRivalShot(state).type, 'freeze');
});

test('AI error shrinks with difficulty', () => {
  const spread = (difficulty) => {
    const weights = [];
    for (let i = 0; i < 240; i++) weights.push(planRivalShot(aiState({ difficulty })).weight);
    const mean = weights.reduce((a, b) => a + b, 0) / weights.length;
    return Math.sqrt(weights.reduce((a, b) => a + (b - mean) ** 2, 0) / weights.length);
  };
  assert.ok(spread('pro') < spread('club'));
  assert.ok(spread('club') < spread('amateur'));
  assert.ok(DIFFICULTIES.pro.error < DIFFICULTIES.amateur.error);
});

test('AI sweeps a light draw, not a firm take-out', () => {
  const light = makeStone('rival', 820, SHEET.centerY);
  light.vx = 110; light.moving = true;
  assert.equal(rivalWantsSweep(light, aiState({
    difficulty: 'pro', aiPlan: { type: 'draw', targetX: SHEET.teeX },
  })), true);
  const firm = makeStone('rival', 820, SHEET.centerY);
  firm.vx = 330; firm.moving = true;
  assert.equal(rivalWantsSweep(firm, aiState({
    difficulty: 'pro', aiPlan: { type: 'takeout', targetX: SHEET.teeX },
  })), false);
});

function fakeCtx() {
  const grad = { addColorStop() {} };
  const base = {
    measureText: (t) => ({ width: String(t).length * 8 }),
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    canvas: { width: 1280, height: 720 },
  };
  return new Proxy(base, { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
}

function baseState() {
  return {
    phase: 'title', end: 1, totalEnds: 4, stonesPerTeam: 6,
    score: { you: 0, rival: 0 }, endScores: [null, null, null, null],
    hammer: 'you', order: throwingOrder('you', 6), thrownCount: 0,
    stones: [], activeStone: null, aimAngle: 0, weight: 52, spin: 1,
    sweeping: false, brushTrail: [], message: 'm', subMessage: 's',
    difficulty: 'club', stats: emptyStats(), endShotLog: [],
    particles: [], effects: [], stoneTrail: [], trajectory: [], showTrajectory: false,
    crowdExcitement: 0, currentTeam: null, shotCall: '',
  };
}

test('every staged screenshot state renders without error', () => {
  for (const shot of ['cover', 'aim', 'sweep', 'score']) {
    const state = baseState();
    applyShot(state, shot);
    drawRink(fakeCtx(), state, 123456);
    assert.ok(state.stones.length >= 4, `${shot} has a real position`);
  }
  const title = baseState();
  title.totalEnds = 8;
  title.endScores = Array(8).fill(null);
  title.showTutorial = true;
  drawRink(fakeCtx(), title, 999);
  const aiWait = baseState();
  aiWait.phase = 'aiWait';
  aiWait.currentTeam = 'rival';
  aiWait.aiPlan = planRivalShot(aiState());
  aiWait.effects = [{ x: 900, y: 355, life: 0.5, maxLife: 0.85, radius: 52, text: 'CLACK!', scale: 1 }];
  aiWait.particles = [{ x: 700, y: 340, vx: 0, vy: 0, life: 0.6, maxLife: 1.1, size: 16, kind: 'mist' }];
  drawRink(fakeCtx(), aiWait, 4242);
  const over = baseState();
  over.phase = 'gameOver';
  over.score = { you: 5, rival: 3 };
  over.paused = true;
  drawRink(fakeCtx(), over, 999);
});
