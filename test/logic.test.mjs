// Logic tests: physics, scoring, shot-calling, AI strategy, the
// championship ladder, daily draw, attract demo, slow-mo replay and
// hands-on tutorial, plus a render smoke test over every staged
// screenshot state. Run: node --test test/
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
import {
  TOURNAMENT_LADDER, createTournament, currentOpponent,
  recordTournamentResult, sanitizeTournament,
} from '../game/src/tournament.js';
import {
  dailyKey, dailyChallenge, dailyStones, dailyStreak, recordDailyResult,
} from '../game/src/daily.js';
import {
  DEMO_SHOTS, demoShotAt, demoSweepingAt, shouldStartDemo,
} from '../game/src/demo.js';
import {
  createReplayRecorder, beginRecording, recordReplayFrame,
  recordReplayImpact, shouldReplay, buildSlowMoReplay,
  replayClock, replayFrameAt, replayCamera,
} from '../game/src/replay.js';
import {
  createTutorial, tutorialEvent, tutorialChecklist,
} from '../game/src/tutorial.js';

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

test('championship: wins climb the ladder and bank season points', () => {
  let season = createTournament();
  assert.equal(currentOpponent(season).id, 'club-night');
  season = recordTournamentResult(season, 5, 3);
  assert.equal(season.rung, 1);
  assert.equal(season.lastResult.outcome, 'promoted');
  // 100 win points + 2 margin x 25.
  assert.equal(season.points, 150);
  assert.equal(season.streak, 1);
  season = recordTournamentResult(season, 4, 3);
  assert.equal(season.rung, 2);
  assert.equal(season.points, 150 + 160 + 25);
  assert.equal(currentOpponent(season).ends, 6);
});

test('championship: a loss slips a rung, top-rung win takes the title', () => {
  let season = { ...createTournament(), rung: 2, points: 500, streak: 2 };
  season = recordTournamentResult(season, 2, 6);
  assert.equal(season.rung, 1);
  assert.equal(season.streak, 0);
  assert.equal(season.lastResult.outcome, 'relegated');
  assert.equal(season.points, 520); // consolation only
  // Bottom rung loss holds instead of falling off the ladder.
  const bottom = recordTournamentResult(createTournament(), 1, 4);
  assert.equal(bottom.rung, 0);
  assert.equal(bottom.lastResult.outcome, 'held');
  // Championship match: title, bonus, stay to defend.
  let champ = { ...createTournament(), rung: TOURNAMENT_LADDER.length - 1 };
  champ = recordTournamentResult(champ, 6, 5);
  assert.equal(champ.titles, 1);
  assert.equal(champ.rung, TOURNAMENT_LADDER.length - 1);
  assert.equal(champ.lastResult.outcome, 'champion');
  assert.equal(champ.points, 550 + 25 + 400);
});

test('championship: stored seasons are sanitized, never trusted raw', () => {
  assert.deepEqual(sanitizeTournament(null), createTournament());
  assert.deepEqual(sanitizeTournament('junk'), createTournament());
  const fixed = sanitizeTournament({ rung: 99, points: -5, wins: 3.7, titles: 'x' });
  assert.equal(fixed.rung, TOURNAMENT_LADDER.length - 1);
  assert.equal(fixed.points, 0);
  assert.equal(fixed.wins, 3);
  assert.equal(fixed.titles, 0);
  assert.ok(fixed.bestRung >= fixed.rung);
});

test('daily draw: same date, same sheet; positions always legal', () => {
  const a = dailyChallenge('2027-01-01');
  const b = dailyChallenge('2027-01-01');
  assert.deepEqual(a, b);
  const c = dailyChallenge('2027-01-02');
  assert.notDeepEqual(
    a.stones.map((s) => [s.x, s.y]), c.stones.map((s) => [s.x, s.y]));
  for (let day = 1; day <= 28; day++) {
    const key = `2027-02-${String(day).padStart(2, '0')}`;
    const daily = dailyChallenge(key);
    assert.ok(daily.playerStones >= 1 && daily.playerStones <= 3, key);
    for (const s of daily.stones) {
      assert.ok(s.x > SHEET.hogX && s.x < SHEET.backX, `${key} x ${s.x}`);
      assert.ok(s.y > SHEET.iceTop + 34 && s.y < SHEET.iceBottom - 34, `${key} y`);
    }
    for (let i = 0; i < daily.stones.length; i++) {
      for (let j = i + 1; j < daily.stones.length; j++) {
        const d = Math.hypot(
          daily.stones[i].x - daily.stones[j].x,
          daily.stones[i].y - daily.stones[j].y);
        assert.ok(d >= SHEET.stoneRadius * 2, `${key} overlap ${d}`);
      }
    }
    // Untouched, the daily is never already a three-star gift.
    assert.ok(evaluateChallenge(daily, dailyStones(daily)).stars < 3, key);
  }
  assert.match(dailyKey(new Date(2027, 0, 5)), /^2027-01-05$/);
});

test('daily draw: best stars persist and the streak counts days', () => {
  let results = {};
  results = recordDailyResult(results, '2027-01-01', 2);
  results = recordDailyResult(results, '2027-01-01', 1); // worse retry
  assert.equal(results['2027-01-01'], 2); // best kept
  results = recordDailyResult(results, '2027-01-02', 3);
  results = recordDailyResult(results, '2027-01-03', 1);
  assert.equal(dailyStreak(results, '2027-01-03'), 3);
  assert.equal(dailyStreak(results, '2027-01-04'), 3); // grace for today
  assert.equal(dailyStreak(results, '2027-01-06'), 0); // gap breaks it
  assert.equal(dailyStreak(null, '2027-01-03'), 0);
});

test('attract demo: script is playable weights, idle gate works', () => {
  assert.ok(DEMO_SHOTS.length >= 3);
  for (const shot of DEMO_SHOTS) {
    assert.ok(shot.weight >= 35 && shot.weight <= 85, shot.call);
    assert.ok(Math.abs(shot.angle) <= 0.16, shot.call);
    assert.ok([1, -1].includes(shot.spin));
    assert.equal(demoSweepingAt(shot, shot.sweepDelay + 0.1), true);
    assert.equal(demoSweepingAt(shot, 0), shot.sweepDelay === 0);
  }
  assert.equal(demoShotAt(DEMO_SHOTS.length), DEMO_SHOTS[0]); // loops
  assert.equal(shouldStartDemo({ phase: 'title', idleMs: 4000, staging: false }), true);
  assert.equal(shouldStartDemo({ phase: 'title', idleMs: 100, staging: false }), false);
  assert.equal(shouldStartDemo({ phase: 'aim', idleMs: 99999, staging: false }), false);
  assert.equal(shouldStartDemo({ phase: 'title', idleMs: 99999, staging: true }), false);
});

test('slow-mo replay: only heavy impacts trigger, frames interpolate', () => {
  const recorder = createReplayRecorder();
  beginRecording(recorder, 1000);
  const shooter = makeStone('you', 800, 355);
  const target = makeStone('rival', 1018, 355);
  for (let i = 0; i <= 20; i++) {
    shooter.x = 800 + i * 9;
    recordReplayFrame(recorder, [shooter, target], shooter.id, 1000 + i * 50);
  }
  recordReplayImpact(recorder, { x: 1000, y: 355, strength: 90 }, 1950);
  assert.equal(shouldReplay(recorder), false); // a nudge earns nothing
  recordReplayImpact(recorder, { x: 1002, y: 355, strength: 260 }, 2000);
  assert.equal(shouldReplay(recorder), true);
  const replay = buildSlowMoReplay(recorder, 5000, 'TAKE-OUT');
  assert.equal(replay.impact.strength, 260);
  assert.ok(replay.durationMs <= 3400);
  const mid = replayFrameAt(replay, 500);
  const midShooter = mid.stones.find((s) => s.id === shooter.id);
  assert.ok(midShooter.x > 800 && midShooter.x < 980, `mid ${midShooter.x}`);
  const clock = replayClock(replay, 5000 + replay.durationMs);
  assert.equal(clock.done, true);
  assert.equal(clock.progress, 1);
  const cam = replayCamera(replay, {
    width: 940, height: 500, sheetWidth: 1280, sheetHeight: 720,
  });
  assert.ok(cam.zoom > 2);
  assert.ok(cam.focusX > 700 && cam.focusX < 1280);
});

test('tutorial: aim, weight and sweep complete by doing, in order', () => {
  const tut = createTutorial(0, 46);
  assert.deepEqual(tutorialChecklist(tut).map((r) => r.status),
    ['current', 'todo', 'todo']);
  // Weight fiddling does not pre-complete the aim step.
  assert.equal(tutorialEvent(tut, { type: 'weight', weight: 60 }), false);
  assert.equal(tutorialEvent(tut, { type: 'aim', angle: 0.005, weight: 46 }), false);
  assert.equal(tutorialEvent(tut, { type: 'aim', angle: -0.05, weight: 46 }), true);
  assert.equal(tut.step, 1);
  assert.equal(tutorialEvent(tut, { type: 'weight', weight: 49 }), false);
  assert.equal(tutorialEvent(tut, { type: 'weight', weight: 52 }), true);
  assert.equal(tut.step, 2);
  // Sweeping before delivery does not count.
  assert.equal(tutorialEvent(tut, { type: 'sweep', seconds: 2 }), false);
  tutorialEvent(tut, { type: 'delivered' });
  assert.equal(tutorialEvent(tut, { type: 'sweep', seconds: 0.4 }), false);
  assert.equal(tutorialEvent(tut, { type: 'sweep', seconds: 0.9 }), true);
  assert.equal(tut.finished, true);
  assert.deepEqual(tutorialChecklist(tut).map((r) => r.status),
    ['done', 'done', 'done']);
});

test('tutorial: early delivery jumps to sweep, settle always finishes', () => {
  const tut = createTutorial(0, 46);
  tutorialEvent(tut, { type: 'delivered' }); // impatient click
  assert.equal(tut.step, 2);
  assert.equal(tutorialEvent(tut, { type: 'settled' }), true);
  assert.equal(tut.finished, true);
  assert.match(tut.message, /hold the brush/);
});

test('new mode states render: demo, daily, replay, ladder, tutorial done', () => {
  for (const shot of ['demo', 'daily']) {
    const state = baseState();
    applyShot(state, shot);
    drawRink(fakeCtx(), state, 777);
    assert.ok(state.stones.length >= 3, shot);
  }
  const sweep = baseState();
  applyShot(sweep, 'sweep');
  assert.equal(sweep.phase, 'replay');
  assert.ok(sweep.slowMo && sweep.slowMo.frames.length > 10);
  drawRink(fakeCtx(), sweep, 1234);

  const score = baseState();
  applyShot(score, 'score');
  assert.equal(score.mode, 'tournament');
  assert.equal(score.tournament.rung, 2); // promoted past league captain
  drawRink(fakeCtx(), score, 1234);

  const cover = baseState();
  applyShot(cover, 'cover');
  assert.equal(cover.stones.length, 12); // full final end
  assert.equal(cover.stones.filter((s) => s.team === 'you').length, 6);
  assert.equal(cover.stones.filter((s) => s.team === 'rival').length, 6);
  drawRink(fakeCtx(), cover, 1234);

  const done = baseState();
  applyShot(done, 'aim');
  done.phase = 'tutorialDone';
  done.tutorial.finished = true;
  done.tutorial.step = 3;
  drawRink(fakeCtx(), done, 1234);

  const title = baseState();
  applyShot(title, 'aim'); // borrow a full state, then show the title
  title.mode = 'match';
  title.phase = 'title';
  title.tutorial = null;
  drawRink(fakeCtx(), title, 1234);
});
