// ai.js — the rival skip. Reads the house and the scoreboard the way a skip
// does: guard a counting stone, take out an open shot stone, freeze onto a
// guarded one, peel cover when chasing, and manage the end differently
// when protecting a lead than when hunting points late. Aim is solved by
// simulating the same physics the player gets, then adding human error
// sized by the chosen difficulty.

import { SHEET, makeStone, stepStone, weightToSpeed } from './physics.js';
import { countStones, distanceToButton, isInFreeGuardZone, FGZ_PROTECTED_THROWS } from './scoring.js';

export const DIFFICULTIES = {
  amateur: { label: 'AMATEUR', error: 2.0, sweepSkill: 0.35, blunder: 0.12 },
  club: { label: 'CLUB', error: 1.0, sweepSkill: 0.65, blunder: 0.04 },
  pro: { label: 'PRO', error: 0.42, sweepSkill: 0.92, blunder: 0.0 },
};

export function difficultyOf(state) {
  return DIFFICULTIES[state.difficulty] || DIFFICULTIES.club;
}

// Simulate a delivery on empty ice; report where it rests and how fast and
// where it crosses a given x (for take-out weight).
function simulate(angle, weight, spin, watchX) {
  const ghost = makeStone('rival', SHEET.hackX, SHEET.centerY);
  const speed = weightToSpeed(weight);
  ghost.vx = Math.cos(angle) * speed;
  ghost.vy = Math.sin(angle) * speed;
  ghost.spin = spin;
  let speedAtWatch = 0;
  let yAtWatch = ghost.y;
  for (let t = 0; t < 14; t += 1 / 120) {
    const prevX = ghost.x;
    stepStone(ghost, 1 / 120, false);
    if (prevX < watchX && ghost.x >= watchX) {
      speedAtWatch = Math.hypot(ghost.vx, ghost.vy);
      yAtWatch = ghost.y;
    }
    if (!ghost.moving) break;
  }
  return { restX: ghost.x, restY: ghost.y, speedAtWatch, yAtWatch };
}

// Find the release angle whose curving path finishes at (targetX, targetY)
// for a given weight and turn, by nudging the angle against the simulator.
function solveAngle(targetX, targetY, weight, spin) {
  let angle = Math.atan2(targetY - SHEET.centerY, targetX - SHEET.hackX);
  for (let i = 0; i < 7; i++) {
    const sim = simulate(angle, weight, spin, targetX);
    const errY = (weight > 66 ? sim.yAtWatch : sim.restY) - targetY;
    angle -= errY / Math.max(300, targetX - SHEET.hackX);
  }
  return angle;
}

function isGuarded(stone, stones) {
  return stones.some((s) => s.live && s.id !== stone.id
    && s.x < stone.x - 20 && s.x > SHEET.hogX
    && Math.abs(s.y - stone.y) < 34);
}

function guardInFrontOf(stone, stones) {
  return stones
    .filter((s) => s.live && s.x > SHEET.hogX && s.x < stone.x - 20
      && Math.abs(s.y - stone.y) < 40)
    .sort((a, b) => b.x - a.x)[0] || null;
}

function jitter(amount) {
  return (Math.random() + Math.random() - 1) * amount;
}

// Decide the rival's shot. Returns { angle, weight, spin, call, type,
// targetId } — call is the skip's shouted instruction, type feeds the
// statistics, targetId lets the grader know what was meant to move.
export function planRivalShot(state) {
  const stones = state.stones;
  const count = countStones(stones);
  const thrown = state.thrownCount;
  const lastStone = thrown === state.order.length - 1;
  const rivalStonesLeft = state.order.slice(thrown).filter((t) => t === 'rival').length;
  const spin = Math.random() < 0.5 ? 1 : -1;
  const diff = difficultyOf(state);
  // The rival sharpens a little late in the match, at every level.
  const err = diff.error * (state.end >= state.totalEnds - 1 ? 0.8 : 1);
  const blunder = Math.random() < diff.blunder ? 2.6 : 1;

  // Scoreboard context: protecting a lead vs chasing the game.
  const lead = state.score.rival - state.score.you;
  const endsLeft = Math.max(1, state.totalEnds - state.end + 1);
  const protecting = lead >= 2 && endsLeft <= 2;
  const chasing = lead <= -2 && endsLeft <= 2;
  const hasHammer = state.hammer === 'rival';

  const yourStones = stones
    .filter((s) => s.live && s.team === 'you')
    .sort((a, b) => distanceToButton(a) - distanceToButton(b));
  const yourBest = yourStones[0] || null;

  const shot = (type, call, weight, tx, ty, weightJitter, angleJitter, targetId = null) => ({
    type,
    call,
    weight: weight + jitter(weightJitter * err * blunder),
    angle: solveAngle(tx, ty, weight, spin) + jitter(angleJitter * err * blunder),
    spin,
    targetId,
    targetX: tx,
    targetY: ty,
  });

  // You are counting. The menu depends on cover, stones left and the board.
  if (count.team === 'you' && yourBest) {
    const guarded = isGuarded(yourBest, stones);
    // Double take-out: two of yours lined up in the house — hit the front
    // one firm and let it clear its partner.
    const partner = yourStones.find((s) => s.id !== yourBest.id
      && distanceToButton(s) <= SHEET.houseRadius
      && s.x > yourBest.x - 10 && Math.abs(s.y - yourBest.y) < 44);
    if (partner && !guarded && (chasing || count.points >= 2)) {
      return shot('takeout', 'Double take-out!', 88, yourBest.x, yourBest.y, 3.5, 0.003, yourBest.id);
    }
    if (!guarded) {
      // Protecting a lead against a single point: a soft hit-and-roll
      // keeps a stone in play instead of opening the house up.
      if (protecting && count.points === 1 && !lastStone) {
        const rollY = yourBest.y + (yourBest.y > SHEET.teeY ? -26 : 26);
        return shot('hitRoll', 'Hit and roll!', 68, yourBest.x, rollY, 3, 0.0035, yourBest.id);
      }
      return shot('takeout', 'Take-out!', 81, yourBest.x, yourBest.y, 4, 0.0035, yourBest.id);
    }
    // Guarded shot stone.
    if (lastStone) {
      // Hammer or not, the last stone must out-draw it: tuck in beside.
      const ty = SHEET.teeY + (yourBest.y > SHEET.teeY ? -36 : 36);
      return shot('drawButton', hasHammer ? 'Hammer draw around!' : 'Draw around for the steal!',
        53, SHEET.teeX - 6, ty, 2.4, 0.004);
    }
    if (protecting && count.points === 1) {
      // Do not open the house: freeze onto their stone and sit shot.
      const fx = yourBest.x - SHEET.stoneRadius * 2 - 4;
      return shot('freeze', 'Freeze on it!', 50.5, fx, yourBest.y, 2.2, 0.004, yourBest.id);
    }
    if (rivalStonesLeft >= 2 || chasing) {
      const guard = guardInFrontOf(yourBest, stones);
      // Free Guard Zone: peeling a protected guard in the first five
      // stones is a foul, so the rival freezes instead until it lifts.
      const fgzProtected = thrown < FGZ_PROTECTED_THROWS
        && guard && guard.team === 'you' && isInFreeGuardZone(guard);
      if (guard && !fgzProtected) {
        return shot('peel', 'Peel the guard!', 86, guard.x, guard.y, 4, 0.0035, guard.id);
      }
    }
    // No lane and no stones to spare: freeze and hope it bites.
    const fx = yourBest.x - SHEET.stoneRadius * 2 - 4;
    return shot('freeze', 'Freeze on it!', 50.5, fx, yourBest.y, 2.2, 0.004, yourBest.id);
  }

  // Rival counting: protect it. Centre guard for a central shot stone,
  // corner guard when the shot stone sits to a side; with the hammer and
  // the last stone, draw for a second point instead.
  if (count.team === 'rival') {
    const shotStone = count.counting[0];
    if (lastStone && hasHammer && !protecting) {
      const ty = SHEET.teeY + (shotStone.y > SHEET.teeY ? -58 : 58);
      return shot('draw', 'Draw for two!', 51.5, SHEET.teeX - 18, ty, 2.6, 0.0045);
    }
    if (!lastStone && !isGuarded(shotStone, stones)) {
      const central = Math.abs(shotStone.y - SHEET.teeY) < 46;
      const tx = Math.max(SHEET.hogX + 95, shotStone.x - 155);
      return shot(central ? 'guard' : 'cornerGuard',
        central ? 'Guard!' : 'Corner guard!', 39.5, tx, shotStone.y, 2.6, 0.005);
    }
    if (lastStone && !hasHammer && yourBest) {
      // Last stone without hammer, already counting: clear your best so
      // the steal stands.
      return shot('takeout', 'Clear it out!', 80, yourBest.x, yourBest.y, 4, 0.0035, yourBest.id);
    }
  }

  // Empty or blank house: draw. With hammer, favour the side away from
  // any guard so the second point stays possible; chasing late, draw
  // right to the button and dare the take-out.
  const guard = stones.find((s) => s.live && s.x > SHEET.hogX
    && s.x < SHEET.teeX - 60 && Math.abs(s.y - SHEET.teeY) < 60);
  const side = guard ? (guard.y > SHEET.teeY ? -1 : 1) : (Math.random() < 0.5 ? -1 : 1);
  if (lastStone && hasHammer && count.team === null && protecting) {
    // Blank the end and keep the hammer rather than risk a steal:
    // through the house on purpose.
    return shot('through', 'Blank it — keep the hammer!', 74, SHEET.teeX + 130, SHEET.teeY, 3, 0.004);
  }
  const weight = lastStone ? 52.5 : 51.5;
  const tx = SHEET.teeX + jitter(22);
  const ty = SHEET.teeY + side * (chasing ? 14 : 34) + jitter(16);
  return shot(lastStone ? 'drawButton' : 'draw',
    lastStone ? (hasHammer ? 'Hammer draw!' : 'Draw for the steal!') : 'Draw to the button!',
    weight, tx, ty, 2.6, 0.0045);
}

// The rival sweeps its own stone: carry a light draw/guard, hold a line
// that is curling away, never sweep a take-out heavier. Skill by level —
// an amateur pair reacts late, a pro pair is on it early.
export function rivalWantsSweep(stone, state) {
  const plan = (state && state.aiPlan) || {};
  const skill = state ? difficultyOf(state).sweepSkill : 0.65;
  const speed = Math.hypot(stone.vx, stone.vy);
  const type = plan.type || 'draw';
  if (stone.x < SHEET.hogX - 260 + skill * 120) return false;
  if (type === 'takeout' || type === 'peel' || type === 'through') {
    // Only to hold the line if it is curling off the target.
    return Math.abs(stone.y - SHEET.teeY) > 120 && speed > 260;
  }
  const targetX = plan.targetX || SHEET.teeX;
  const remaining = Math.max(0, targetX - stone.x);
  // Rough speed needed to cover the remaining ice against friction.
  const needed = Math.sqrt(2 * 56 * remaining) * (1.06 - skill * 0.1);
  const light = speed < needed;
  const curlingOff = Math.abs(stone.y - SHEET.teeY) > 105 && speed < 240;
  return (light || curlingOff) && Math.abs(stone.y - SHEET.teeY) < 215;
}
