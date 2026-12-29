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
