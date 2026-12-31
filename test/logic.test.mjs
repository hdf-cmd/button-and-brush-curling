// Logic tests: physics, scoring, shot-calling, AI strategy, and a render
// smoke test over every staged screenshot state. Run: node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  SHEET, makeStone, stepStone, stepAllStones, anyStoneMoving,
  isOutOfPlay, breaksHogRule, weightToSpeed, previewShot, projectSlidingStone,
} from '../game/src/physics.js';
import {
  countStones, nextHammer, throwingOrder, distanceToButton,
  isInFreeGuardZone, snapshotStones, checkFreeGuardViolation, applyFreeGuardRuling,
} from '../game/src/scoring.js';
import { CHALLENGES, challengeStones, evaluateChallenge } from '../game/src/challenges.js';
import { classifyShot, gradeShot, emptyStats, recordShot, hitRate } from '../game/src/shots.js';
import { planRivalShot, rivalWantsSweep, DIFFICULTIES } from '../game/src/ai.js';
import { drawRink, TEAM_STYLE, setColourblindMode } from '../game/src/render.js';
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

test('FGZ zone geometry: hog-to-tee, outside the house only', () => {
  assert.equal(isInFreeGuardZone({ x: 750, y: 355 }), true); // centre guard
  assert.equal(isInFreeGuardZone({ x: 628, y: 355 }), true); // on the hog line
  assert.equal(isInFreeGuardZone({ x: 600, y: 355 }), false); // short of hog
  assert.equal(isInFreeGuardZone({ x: 1018, y: 355 }), false); // on the button
  assert.equal(isInFreeGuardZone({ x: 950, y: 355 }), false); // inside house edge
  assert.equal(isInFreeGuardZone({ x: 900, y: 355 }), true); // just outside house
  assert.equal(isInFreeGuardZone({ x: 1050, y: 200 }), false); // past tee line
});

test('FGZ foul restores the guard and removes the delivered stone', () => {
  const guard = makeStone('rival', 750, 340);
  const delivered = makeStone('you', 760, 430);
  const stones = [guard, delivered];
  const snapshot = snapshotStones([guard]);
  guard.x = 1150; guard.y = 200; guard.live = false; // peeled out
  const ruling = checkFreeGuardViolation({
    snapshot, stones, deliveredTeam: 'you', throwNumber: 3,
  });
  assert.equal(ruling.violation, true);
  assert.equal(ruling.restored.length, 1);
  applyFreeGuardRuling(stones, delivered, ruling);
  assert.equal(guard.live, true);
  assert.equal(guard.x, 750);
  assert.equal(guard.y, 340);
  assert.equal(delivered.live, false);
});

test('FGZ: moved within zone is legal, into the house is a foul, sixth stone is free', () => {
  const guard = makeStone('rival', 750, 340);
  const snapshot = snapshotStones([guard]);
  guard.x = 820; guard.y = 380; // nudged, still in the zone
  assert.equal(checkFreeGuardViolation({
    snapshot, stones: [guard], deliveredTeam: 'you', throwNumber: 2,
  }).violation, false);
  guard.x = 960; guard.y = 355; // tapped into the house: out of the zone
  assert.equal(checkFreeGuardViolation({
    snapshot, stones: [guard], deliveredTeam: 'you', throwNumber: 2,
  }).violation, true);
  guard.live = false; // peeled clean out...
  assert.equal(checkFreeGuardViolation({
    snapshot, stones: [guard], deliveredTeam: 'you', throwNumber: 6,
  }).violation, false); // ...but from stone six the rule has lifted
  // Your own guard is never protected against yourself.
  const own = makeStone('you', 750, 340);
  const ownSnap = snapshotStones([own]);
  own.live = false;
  assert.equal(checkFreeGuardViolation({
    snapshot: ownSnap, stones: [own], deliveredTeam: 'you', throwNumber: 1,
  }).violation, false);
});

test('AI will not peel a protected FGZ guard early, but will later', () => {
  const position = () => [
    makeStone('you', SHEET.teeX, SHEET.teeY), // you counting
    makeStone('you', 800, SHEET.centerY), // your centre guard, in the FGZ
  ];
  for (let i = 0; i < 12; i++) {
    const early = aiState({ stones: position(), thrownCount: 2 });
    assert.notEqual(planRivalShot(early).type, 'peel');
  }
  const late = aiState({ stones: position(), thrownCount: 6 });
  assert.equal(planRivalShot(late).type, 'peel');
});

test('six challenges are well-formed preset positions', () => {
  assert.equal(CHALLENGES.length, 6);
  const ids = new Set(CHALLENGES.map((c) => c.id));
  assert.equal(ids.size, 6);
  for (const ch of CHALLENGES) {
    assert.ok(ch.playerStones >= 1 && ch.playerStones <= 3, ch.id);
    assert.ok(ch.stones.length >= 3, ch.id);
    for (const s of ch.stones) {
      assert.ok(s.x > SHEET.hogX && s.x < SHEET.backX, `${ch.id} x`);
      assert.ok(s.y > SHEET.iceTop + 34 && s.y < SHEET.iceBottom - 34, `${ch.id} y`);
    }
    // Untouched, no challenge is already won at three stars.
    assert.ok(evaluateChallenge(ch, challengeStones(ch)).stars < 3, ch.id);
  }
});

test('challenge stars: score, deny, clear and closest goals', () => {
  const byId = (id) => CHALLENGES.find((c) => c.id === id);
  const at = (team, x, y) => makeStone(team, x, y);

  // Down one: drawing shot scores 1 (one star); removing the rival
  // stone so two of yours count close is three.
  const downOne = byId('down-one-last-rock');
  assert.equal(evaluateChallenge(downOne, [
    at('rival', 1004, 340), at('you', 1016, 352), at('you', 1052, 398),
  ]).stars, 1);
  assert.equal(evaluateChallenge(downOne, [
    at('you', 1014, 350), at('you', 1052, 398),
  ]).stars, 3);
  assert.equal(evaluateChallenge(downOne, challengeStones(downOne)).stars, 0);

  // Keep the hammer: blank is one star, scoring two is three.
  const keep = byId('keep-the-hammer');
  assert.equal(evaluateChallenge(keep, [at('you', 978, 392), at('rival', 1078, 404)]).stars, 2);
  assert.equal(evaluateChallenge(keep, []).stars, 1);
  assert.equal(evaluateChallenge(keep, [at('rival', 1036, 330)]).stars, 0);
  assert.equal(evaluateChallenge(keep, [
    at('you', 1012, 350), at('you', 1050, 392), at('rival', 1078, 404),
  ]).stars, 3);

  // Double clear: one rival left is one star, both gone plus counting is three.
  const dbl = byId('double-clear');
  assert.equal(evaluateChallenge(dbl, [at('rival', 1050, 360), at('you', 940, 300)]).stars, 1);
  assert.equal(evaluateChallenge(dbl, [at('you', 940, 300)]).stars, 3);
  assert.equal(evaluateChallenge(dbl, challengeStones(dbl)).stars, 0);

  // Button or bust: closer wins, very close is three stars.
  const bust = byId('button-or-bust');
  assert.equal(evaluateChallenge(bust, [
    at('rival', 1040, 330), at('you', 1032, 368),
  ]).stars, 1);
  assert.equal(evaluateChallenge(bust, [
    at('rival', 1026, 344), at('you', 1021, 352),
  ]).stars, 3);

  // Guard the button: three stars needs two counting plus a front guard.
  const guard = byId('guard-the-button');
  assert.equal(evaluateChallenge(guard, [
    at('you', 1012, 350), at('you', 1058, 330), at('rival', 1064, 392),
  ]).stars, 2);
  assert.equal(evaluateChallenge(guard, [
    at('you', 1012, 350), at('you', 1058, 330),
    at('you', 790, 345), at('rival', 1064, 392),
  ]).stars, 3);
});

test('colourblind palette switches handles and patterns, then restores', () => {
  setColourblindMode(true);
  assert.equal(TEAM_STYLE.you.pattern, 'stripes');
  assert.equal(TEAM_STYLE.rival.pattern, 'dots');
  assert.notEqual(TEAM_STYLE.you.handle, TEAM_STYLE.rival.handle);
  setColourblindMode(false);
  assert.equal(TEAM_STYLE.you.pattern, null);
  assert.equal(TEAM_STYLE.you.handle, '#c62828');
});

test('challenge list, challenge done and colourblind states render', () => {
  const list = baseState();
  list.mode = 'challenge';
  list.phase = 'challengeList';
  list.challengeIndex = 2;
  list.challengeStars = { 'down-one-last-rock': 3, 'steal-two': 1 };
  list.musicOn = true;
  drawRink(fakeCtx(), list, 999);

  const done = baseState();
  done.mode = 'challenge';
  done.phase = 'challengeDone';
  done.challengeIndex = 0;
  done.challengeStars = { 'down-one-last-rock': 2 };
  done.challengeResult = evaluateChallenge(CHALLENGES[0], [
    makeStone('you', 1016, 352), makeStone('you', 1052, 398),
  ]);
  done.stones = challengeStones(CHALLENGES[0]);
  drawRink(fakeCtx(), done, 999);

  setColourblindMode(true);
  const cb = baseState();
  applyShot(cb, 'cover');
  cb.colourblind = true;
  drawRink(fakeCtx(), cb, 999);
  setColourblindMode(false);
});
