// shots.js — shot calling and match statistics. Pure module (no DOM).
//
// A skip does not say "weight 52, angle -0.04"; a skip calls a shot:
// guard, draw, freeze, take-out. This module reads the intended delivery
// (weight, line, turn, and the stones already in play, simulated through
// the real physics) and names the shot the way a skip would, so the HUD
// can show the call before release and the stats can grade it after.

import { SHEET, previewShot } from './physics.js';
import { distanceToButton } from './scoring.js';

export const SHOT_LABELS = {
  guard: 'GUARD',
  cornerGuard: 'CORNER GUARD',
  draw: 'DRAW',
  drawButton: 'DRAW TO THE BUTTON',
  freeze: 'FREEZE',
  takeout: 'TAKE-OUT',
  peel: 'PEEL THE GUARD',
  hitRoll: 'HIT & ROLL',
  tapBack: 'TAP-BACK',
  raise: 'RAISE',
  through: 'THROUGH THE HOUSE',
  short: 'SHORT OF THE HOG',
};

// Is a stone sitting in the lane in front of the house, covering the button?
function guardInLane(stones) {
  return stones.some((s) => s.live
    && s.x > SHEET.hogX && s.x < SHEET.teeX - SHEET.houseRadius + 30
    && Math.abs(s.y - SHEET.teeY) < 52);
}

// Classify an intended delivery. `plan` = { angle, weight, spin, team }.
// Returns { type, label, preview } where preview is the simulated outcome
// on the current sheet (path, resting point, first contact).
export function classifyShot(plan, stones) {
  const preview = previewShot(plan.angle, plan.weight, plan.spin, stones);
  const rest = preview.rest;
  const restDist = Math.hypot(rest.x - SHEET.teeX, rest.y - SHEET.teeY);
  const contact = preview.contactStone;
  const contactDist = contact ? distanceToButton(contact) : Infinity;
  const contactInHouse = contactDist <= SHEET.houseRadius + SHEET.stoneRadius;

  let type;
  if (contact && contact.team !== plan.team && plan.weight >= 66) {
    // Firm weight into an opponent stone: a peel if it is only a guard,
    // a take-out if it was counting in the house.
    type = contactInHouse ? 'takeout' : 'peel';
  } else if (contact && contact.team !== plan.team && plan.weight >= 58) {
    type = 'hitRoll';
  } else if (contact && contact.team !== plan.team) {
    // Soft contact on an opponent stone in the house: freeze onto it if we
    // stay glued to it, tap it back if it moves and we take its place.
    const glued = Math.hypot(rest.x - contact.x, rest.y - contact.y) < 52;
    type = contactInHouse && glued ? 'freeze' : 'tapBack';
  } else if (contact && contact.team === plan.team) {
    type = 'raise';
  } else if (rest.x < SHEET.hogX) {
    type = 'short';
  } else if (rest.x > SHEET.backX + 10) {
    type = 'through';
  } else if (plan.weight < 46 && rest.x < SHEET.teeX - SHEET.houseRadius + 24) {
    type = Math.abs(rest.y - SHEET.teeY) > 62 ? 'cornerGuard' : 'guard';
  } else if (restDist <= 34) {
    type = 'drawButton';
  } else {
    type = 'draw';
  }

  let label = SHOT_LABELS[type];
  if ((type === 'draw' || type === 'drawButton') && guardInLane(stones)) {
    label = type === 'drawButton' ? 'DRAW AROUND TO THE BUTTON' : 'DRAW AROUND THE GUARD';
  }
  return { type, label, preview };
}

// Did the delivered stone do its job? Graded after everything stops, by
// shot type, against where stones actually finished.
export function gradeShot(type, delivered, stones) {
  if (!delivered || !delivered.live) {
    // A take-out that rolls out after removing the target still did its job;
    // main.js passes `removedTarget` through the delivered stone's flags.
    return Boolean(delivered && delivered.removedTarget
      && (type === 'takeout' || type === 'peel' || type === 'hitRoll'));
  }
  const dist = distanceToButton(delivered);
  const inHouse = dist <= SHEET.houseRadius + SHEET.stoneRadius;
  switch (type) {
    case 'guard':
    case 'cornerGuard':
      return delivered.x > SHEET.hogX && delivered.x < SHEET.teeX - 40;
    case 'draw':
      return inHouse;
    case 'drawButton':
      return dist <= 46;
    case 'freeze':
      return inHouse && stones.some((s) => s.live && s.team !== delivered.team
        && Math.hypot(s.x - delivered.x, s.y - delivered.y) < 58);
    case 'takeout':
    case 'peel':
    case 'hitRoll':
      return Boolean(delivered.removedTarget);
    case 'tapBack':
    case 'raise':
      return Boolean(delivered.touchedStone) && inHouse;
    default:
      return inHouse;
  }
}

// Per-team running statistics for the end/match panels.
export function emptyStats() {
  const side = () => ({
    shots: 0, made: 0, takeouts: 0, takeoutsMade: 0,
    bestDist: Infinity, bestLabel: '', byType: {},
  });
  return { you: side(), rival: side() };
}

export function recordShot(stats, team, type, made, delivered) {
  const side = stats[team];
  side.shots++;
  if (made) side.made++;
  if (type === 'takeout' || type === 'peel' || type === 'hitRoll') {
    side.takeouts++;
    if (made) side.takeoutsMade++;
  }
  side.byType[type] = (side.byType[type] || 0) + 1;
  if (delivered && delivered.live) {
    const dist = distanceToButton(delivered);
    if (dist < side.bestDist) {
      side.bestDist = dist;
      side.bestLabel = SHOT_LABELS[type] || type;
    }
  }
  return side;
}

export function hitRate(side) {
  return side.shots === 0 ? null : Math.round((side.made / side.shots) * 100);
}

// Human wording for how close a stone finished to the button, in the
// units curlers actually use: biting, covering, inches of daylight.
export function describeDistance(distPx) {
  if (!Number.isFinite(distPx)) return '—';
  if (distPx <= 16) return 'covering the button';
  if (distPx <= 34) return 'biting the button';
  if (distPx <= 62) return 'in the 4-foot';
  if (distPx <= SHEET.houseRadius) return 'in the house';
  return 'outside the house';
}
