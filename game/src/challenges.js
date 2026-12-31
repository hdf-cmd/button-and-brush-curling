// challenges.js — Endgame Challenges: six preset late-end positions.
// The rival has already thrown; you have one to three stones to rescue
// the end. Pure data plus a pure evaluator (no DOM) so the star logic
// is unit-tested headlessly. Positions are on the real sheet:
// tee (1018, 355), house radius 112, hog line x=628.

import { SHEET, makeStone } from './physics.js';
import { countStones, distanceToButton, isInFreeGuardZone } from './scoring.js';

// goal.kind:
//  'score'      — you must count at least `points`; extra stars for
//                 counting more, or counting with a stone very close.
//  'deny'       — the rival must not score (blank keeps the hammer);
//                 extra stars for scoring yourself.
//  'clearRival' — rival stones must leave the house; extra stars for
//                 clearing them all and counting yourself.
//  'closest'    — out-draw the rival's shot stone; stars by how close
//                 your best stone finishes to the button.
export const CHALLENGES = [
  {
    id: 'down-one-last-rock',
    name: 'Down One, Last Rock',
    brief: 'Last end, down one, hammer in hand. The rival sits shot behind a centre guard.',
    goalText: 'Score to tie — score two to win it outright',
    playerStones: 1,
    stones: [
      { team: 'rival', x: 748, y: 322 }, // centre guard
      { team: 'rival', x: 1004, y: 340 }, // shot stone
      { team: 'you', x: 1052, y: 398 }, // yours, counting second
      { team: 'you', x: 812, y: 448 }, // corner guard
    ],
    goal: { kind: 'score', points: 1, twoStarPoints: 2, threeStarPoints: 2, threeStarMaxDist: 26 },
  },
  {
    id: 'keep-the-hammer',
    name: 'Keep the Hammer',
    brief: 'You hold hammer and the lead. Blank the end — or take points — but do not let them steal.',
    goalText: 'Rival must not score (a blank keeps your hammer)',
    playerStones: 2,
    stones: [
      { team: 'rival', x: 1036, y: 330 }, // rival shot
      { team: 'you', x: 978, y: 392 }, // yours in the house
      { team: 'rival', x: 1078, y: 404 }, // rival back stone
    ],
    goal: { kind: 'deny', twoStarPoints: 1, threeStarPoints: 2 },
  },
  {
    id: 'steal-two',
    name: 'Steal Two',
    brief: 'No hammer, two stones left, rival counting one behind cover. Steal the end.',
    goalText: 'Steal at least one — two if you dare',
    playerStones: 2,
    stones: [
      { team: 'rival', x: 770, y: 300 }, // guard
      { team: 'rival', x: 1044, y: 318 }, // rival shot
      { team: 'you', x: 986, y: 402 }, // yours, front of house
      { team: 'rival', x: 1096, y: 386 }, // rival back stone
    ],
    goal: { kind: 'score', points: 1, twoStarPoints: 2, threeStarPoints: 2, threeStarMaxDist: 30 },
  },
  {
    id: 'double-clear',
    name: 'The Double Clear',
    brief: 'Two rival stones lined up in the house and one firm stone in your hand. Clear them both.',
    goalText: 'Remove rival stones from the house — both for full marks',
    playerStones: 1,
    stones: [
      { team: 'rival', x: 986, y: 348 }, // front rival stone
      { team: 'rival', x: 1050, y: 360 }, // the one behind it
      { team: 'you', x: 940, y: 300 }, // yours, edge of the house
    ],
    goal: { kind: 'clearRival' },
  },
  {
    id: 'guard-the-button',
    name: 'Guard the Button',
    brief: 'You sit right on the button. Two stones to protect it — cover it, then back it up.',
    goalText: 'Still be counting when your stones run out',
    playerStones: 2,
    stones: [
      { team: 'you', x: 1012, y: 350 }, // on the button
      { team: 'rival', x: 1064, y: 392 }, // rival second
      { team: 'rival', x: 790, y: 318 }, // rival guard, off line
    ],
    goal: { kind: 'score', points: 1, twoStarPoints: 2, threeStarPoints: 2, threeStarGuard: true },
  },
  {
    id: 'button-or-bust',
    name: 'Button or Bust',
    brief: 'The rival is buried on the button behind a centre guard. One stone: out-draw it.',
    goalText: 'Finish closer to the button than the rival',
    playerStones: 1,
    stones: [
      { team: 'rival', x: 742, y: 368 }, // centre guard
      { team: 'rival', x: 1026, y: 344 }, // buried shot stone
      { team: 'you', x: 1088, y: 398 }, // yours at the back
    ],
    goal: { kind: 'closest', twoStarMaxDist: 16, threeStarMaxDist: 9 },
  },
];

export function challengeStones(challenge) {
  return challenge.stones.map((s) => makeStone(s.team, s.x, s.y));
}

function yourGuardInFront(stones) {
  return stones.some((s) => s.live && s.team === 'you'
    && isInFreeGuardZone(s) && Math.abs(s.y - SHEET.teeY) < 72);
}

// Grade a finished challenge position: 0–3 stars.
export function evaluateChallenge(challenge, stones) {
  const count = countStones(stones);
  const yourPoints = count.team === 'you' ? count.points : 0;
  const rivalPoints = count.team === 'rival' ? count.points : 0;
  const yourLive = stones.filter((s) => s.live && s.team === 'you');
  const yourBestDist = yourLive.length
    ? Math.min(...yourLive.map(distanceToButton)) : Infinity;
  const rivalInHouse = stones.filter((s) => s.live && s.team === 'rival'
    && distanceToButton(s) <= SHEET.houseRadius + SHEET.stoneRadius).length;
  const goal = challenge.goal;
  let stars = 0;

  if (goal.kind === 'score') {
    if (yourPoints >= goal.points) stars = 1;
    if (yourPoints >= goal.twoStarPoints) stars = 2;
    if (yourPoints >= goal.threeStarPoints
      && (goal.threeStarMaxDist === undefined || yourBestDist <= goal.threeStarMaxDist)
      && (!goal.threeStarGuard || yourGuardInFront(stones))) stars = 3;
  } else if (goal.kind === 'deny') {
    if (rivalPoints === 0) stars = 1;
    if (yourPoints >= goal.twoStarPoints) stars = 2;
    if (yourPoints >= goal.threeStarPoints) stars = 3;
  } else if (goal.kind === 'clearRival') {
    const startRival = challenge.stones.filter((s) => s.team === 'rival').length;
    if (rivalInHouse < startRival) stars = 1;
    if (rivalInHouse === 0) stars = 2;
    if (rivalInHouse === 0 && yourPoints >= 1) stars = 3;
  } else if (goal.kind === 'closest') {
    if (yourPoints >= 1) stars = 1;
    if (yourPoints >= 1 && yourBestDist <= goal.twoStarMaxDist) stars = 2;
    if (yourPoints >= 1 && yourBestDist <= goal.threeStarMaxDist) stars = 3;
  }

  const scoreLine = yourPoints > 0
    ? `You count ${yourPoints}`
    : rivalPoints > 0 ? `Rival counts ${rivalPoints}` : 'House blank';
  const headline = stars === 3 ? 'Perfect — three stars!'
    : stars === 2 ? 'Made it — two stars'
      : stars === 1 ? 'Made it — one star'
        : 'Not this time';
  return {
    stars,
    success: stars > 0,
    yourPoints,
    rivalPoints,
    yourBestDist,
    rivalInHouse,
    headline,
    detail: `${scoreLine} · ${challenge.goalText}`,
  };
}
