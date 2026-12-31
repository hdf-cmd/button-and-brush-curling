// scoring.js — end scoring and hammer, by the real curling rules.
// Pure module (no DOM) so it can be unit-tested headlessly in Node.

import { SHEET } from './physics.js';

export function distanceToButton(stone) {
  return Math.hypot(stone.x - SHEET.teeX, stone.y - SHEET.teeY);
}

// Stones counting toward the score right now, nearest first. Only stones
// touching the house count, and only the team closest to the button scores:
// one point for each of its stones nearer than the opponent's best.
export function countStones(stones) {
  const inHouse = stones
    .filter((s) => s.live && distanceToButton(s) <= SHEET.houseRadius + SHEET.stoneRadius)
    .sort((a, b) => distanceToButton(a) - distanceToButton(b));
  if (inHouse.length === 0) return { team: null, points: 0, counting: [] };
  const scoringTeam = inHouse[0].team;
  const counting = [];
  for (const stone of inHouse) {
    if (stone.team !== scoringTeam) break;
    counting.push(stone);
  }
  return { team: scoringTeam, points: counting.length, counting };
}

// Who is lying shot (closest stone), for the live "shot stone" marker.
export function shotStone(stones) {
  const live = stones.filter((s) => s.live);
  if (live.length === 0) return null;
  return live.reduce((best, s) => (distanceToButton(s) < distanceToButton(best) ? s : best));
}

// The hammer (last stone of the end) passes to the team that did not score.
// A blank end (nobody scores) keeps the hammer where it is.
export function nextHammer(currentHammer, scoringTeam) {
  if (!scoringTeam) return currentHammer;
  return scoringTeam === 'you' ? 'rival' : 'you';
}

// Order of play for an end: the team without hammer throws first, then the
// teams alternate until both have thrown `stonesPerTeam` stones.
export function throwingOrder(hammerTeam, stonesPerTeam) {
  const first = hammerTeam === 'you' ? 'rival' : 'you';
  const order = [];
  for (let i = 0; i < stonesPerTeam; i++) order.push(first, hammerTeam);
  return order;
}

export function describeEndResult(result, endNumber) {
  if (!result.team) return `End ${endNumber} blanked — no score, hammer stays.`;
  const who = result.team === 'you' ? 'You score' : 'Rival scores';
  return `${who} ${result.points} in end ${endNumber}.`;
}

// Free Guard Zone (FGZ): for the first five deliveries of an end, an
// opponent stone sitting between the hog line and the tee line but outside
// the house may not be removed from that zone. Knocking it out of play —
// or out of the zone at all, including into the house — is a foul: the
// moved stone is restored to where it lay and the delivered stone is
// taken off. From the sixth delivery on, guards may be peeled freely.
export const FGZ_PROTECTED_THROWS = 5;

export function isInFreeGuardZone(pos) {
  return pos.x >= SHEET.hogX && pos.x <= SHEET.teeX
    && Math.hypot(pos.x - SHEET.teeX, pos.y - SHEET.teeY) > SHEET.houseRadius;
}

// Positions of every live stone before a delivery, for the FGZ ruling.
export function snapshotStones(stones) {
  return stones.filter((s) => s.live)
    .map((s) => ({ id: s.id, team: s.team, x: s.x, y: s.y }));
}

// Pure ruling: given the pre-delivery snapshot and the settled stones,
// which protected opponent stones were moved out of the zone?
// `throwNumber` is 1-based (the delivery just made).
export function checkFreeGuardViolation({ snapshot, stones, deliveredTeam, throwNumber }) {
  if (!snapshot || throwNumber > FGZ_PROTECTED_THROWS) {
    return { violation: false, restored: [] };
  }
  const restored = [];
  for (const before of snapshot) {
    if (before.team === deliveredTeam) continue; // only opponent stones
    if (!isInFreeGuardZone(before)) continue; // only zone stones
    const now = stones.find((s) => s.id === before.id);
    if (!now) continue;
    if (!now.live || !isInFreeGuardZone(now)) restored.push(before);
  }
  return { violation: restored.length > 0, restored };
}

// Apply a ruling in place: restored stones go back exactly where they
// lay, at rest and live; the delivered stone leaves play.
export function applyFreeGuardRuling(stones, delivered, ruling) {
  for (const before of ruling.restored) {
    const stone = stones.find((s) => s.id === before.id);
    if (!stone) continue;
    stone.x = before.x;
    stone.y = before.y;
    stone.vx = 0;
    stone.vy = 0;
    stone.moving = false;
    stone.live = true;
  }
  if (delivered) {
    delivered.live = false;
    delivered.moving = false;
    delivered.vx = 0;
    delivered.vy = 0;
  }
}
