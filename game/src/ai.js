// ai.js — the rival skip. Reads the house the way a skip does: if you are
// counting and the stone is open, take it out; if the rival is counting,
// guard it; otherwise draw to the button. Aim is solved by simulating the
// same physics the player gets, then adding human-sized error.

import { SHEET, makeStone, stepStone, weightToSpeed } from './physics.js';
import { countStones, distanceToButton } from './scoring.js';

// Simulate a delivery on empty ice; report where it rests and how fast it
// was travelling when it reached a given x (for take-out weight).
function simulate(angle, weight, spin, watchX) {
  const ghost = makeStone('rival', SHEET.hackX, SHEET.centerY);
  const speed = weightToSpeed(weight);
  ghost.vx = Math.cos(angle) * speed;
  ghost.vy = Math.sin(angle) * speed;
  ghost.spin = spin;
  let speedAtWatch = 0;
  for (let t = 0; t < 14; t += 1 / 120) {
    const prevX = ghost.x;
    stepStone(ghost, 1 / 120, false);
    if (prevX < watchX && ghost.x >= watchX) {
      speedAtWatch = Math.hypot(ghost.vx, ghost.vy);
      var yAtWatch = ghost.y;
    }
    if (!ghost.moving) break;
  }
  return { restX: ghost.x, restY: ghost.y, speedAtWatch, yAtWatch: yAtWatch ?? ghost.y };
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
  // A stone is guarded if another stone sits in the lane in front of it.
  return stones.some((s) => s.live && s.id !== stone.id
    && s.x < stone.x - 20 && s.x > SHEET.hogX
    && Math.abs(s.y - stone.y) < 34);
}

function jitter(amount) {
  return (Math.random() + Math.random() - 1) * amount;
}

// Decide the rival's shot. Returns { angle, weight, spin, call } where call
// is the skip's shouted instruction shown on screen.
export function planRivalShot(state) {
  const stones = state.stones;
  const count = countStones(stones);
  const thrown = state.thrownCount;
  const lastStone = thrown === state.order.length - 1;
  const spin = Math.random() < 0.5 ? 1 : -1;
  const err = state.end >= 3 ? 0.75 : 1; // rival sharpens late in the game

  const yourBest = stones
    .filter((s) => s.live && s.team === 'you')
    .sort((a, b) => distanceToButton(a) - distanceToButton(b))[0];

  // You are counting: remove the shot stone if it is open, or draw past a
  // guard if it is covered and this is the hammer stone.
  if (count.team === 'you' && yourBest) {
    if (!isGuarded(yourBest, stones)) {
      const weight = 80 + jitter(4 * err);
      return {
        angle: solveAngle(yourBest.x, yourBest.y, weight, spin) + jitter(0.0035 * err),
        weight, spin, call: 'Take-out!',
      };
    }
    if (lastStone) {
      const weight = 53 + jitter(2.4 * err);
      const tx = SHEET.teeX - 6;
      const ty = SHEET.teeY + (yourBest.y > SHEET.teeY ? -34 : 34);
      return { angle: solveAngle(tx, ty, weight, spin) + jitter(0.004 * err), weight, spin, call: 'Draw around!' };
    }
    // Peel the guard away so the next stone has a lane.
    const guard = stones
      .filter((s) => s.live && s.x > SHEET.hogX && s.x < yourBest.x - 20 && Math.abs(s.y - yourBest.y) < 40)
      .sort((a, b) => b.x - a.x)[0];
    if (guard) {
      const weight = 86 + jitter(4 * err);
      return {
        angle: solveAngle(guard.x, guard.y, weight, spin) + jitter(0.0035 * err),
        weight, spin, call: 'Peel the guard!',
      };
    }
  }

  // Rival counting: put a guard in front of the shot stone.
  if (count.team === 'rival' && !lastStone) {
    const shot = count.counting[0];
    if (!isGuarded(shot, stones)) {
      const weight = 39 + jitter(2.6 * err);
      const tx = Math.max(SHEET.hogX + 90, shot.x - 150);
      return {
        angle: solveAngle(tx, shot.y, weight, spin) + jitter(0.005 * err),
        weight, spin, call: 'Guard!',
      };
    }
  }

  // Default: draw to the button, tucked to one side.
  const weight = (lastStone ? 52.5 : 51.5) + jitter(2.6 * err);
  const tx = SHEET.teeX + jitter(26);
  const ty = SHEET.teeY + jitter(40);
  return {
    angle: solveAngle(tx, ty, weight, spin) + jitter(0.0045 * err),
    weight, spin, call: lastStone ? 'Hammer draw!' : 'Draw to the button!',
  };
}

// The rival sweeps its own stone when it looks light or is curling off line.
export function rivalWantsSweep(stone) {
  const speed = Math.hypot(stone.vx, stone.vy);
  return stone.x > SHEET.hogX - 160 && speed < 210 && Math.abs(stone.y - SHEET.teeY) < 190;
}
