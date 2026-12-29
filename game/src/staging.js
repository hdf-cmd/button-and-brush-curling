// staging.js — deterministic demo positions (?shot=cover|aim|sweep|score)
// so screenshots show real mid-game states of the game's own code.

import { SHEET, makeStone } from './physics.js';
import { throwingOrder } from './scoring.js';

function placed(team, x, y, angle) {
  const stone = makeStone(team, x, y);
  stone.angle = angle;
  return stone;
}

function trailAlong(points) {
  const trail = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const steps = 14;
    for (let s = 0; s < steps; s++) {
      trail.push({
        x: a.x + ((b.x - a.x) * s) / steps,
        y: a.y + ((b.y - a.y) * s) / steps + Math.sin(s * 1.7) * 2.5,
        life: 0.35 + 0.65 * ((i + s / steps) / (points.length - 1)),
      });
    }
  }
  trail.push({ ...points[points.length - 1], life: 1 });
  return trail;
}

export function applyShot(state, shot) {
  if (shot === 'cover') {
    // Mid-end fight: guards up, both teams in the house, your stone sliding
    // in under a sweeping brush with its trail polished behind it.
    state.end = 2;
    state.score = { you: 0, rival: 1 };
    state.endScores = [{ you: 0, rival: 1 }, null, null, null];
    state.hammer = 'you';
    state.order = throwingOrder('you', state.stonesPerTeam);
    state.thrownCount = 8;
    const sliding = placed('you', 884, 402, 0.9);
    sliding.vx = 150; sliding.vy = -26; sliding.moving = true; sliding.spin = 1;
    state.stones = [
      placed('rival', 742, 318, 0.4), // centre guard
      placed('you', 806, 438, 2.1), // corner guard
      placed('rival', 986, 322, 1.2), // in the house, top
      placed('you', 1032, 372, 2.8), // biting the button
      placed('rival', 1078, 318, 0.2), // back of the house
      placed('you', 958, 428, 1.7), // front edge
      sliding,
    ];
    state.activeStone = sliding;
    state.phase = 'sliding';
    state.sweeping = true;
    state.weight = 52;
    state.spin = 1;
    state.brushTrail = trailAlong([
      { x: 560, y: 352 }, { x: 680, y: 382 }, { x: 790, y: 406 }, { x: 868, y: 400 },
    ]);
    state.message = 'Sweeping your draw in — hold to carry it to the button!';
    state.subMessage = 'You are counting 1 · hammer is yours this end';
  } else if (shot === 'aim') {
    state.end = 1;
    state.score = { you: 0, rival: 0 };
    state.endScores = [null, null, null, null];
    state.hammer = 'you';
    state.order = throwingOrder('you', state.stonesPerTeam);
    state.thrownCount = 3;
    state.stones = [
      placed('rival', 758, 296, 0.7),
      placed('you', 968, 298, 2.4),
      placed('rival', 1092, 308, 1.1),
    ];
    state.phase = 'aim';
    state.aimAngle = -0.06;
    state.weight = 52;
    state.spin = 1;
    state.message = 'Your stone — draw around the guard to the button';
    state.subMessage = 'Mouse aims · W/S weight · A/D turn · click to deliver';
  } else if (shot === 'sweep') {
    state.end = 3;
    state.score = { you: 2, rival: 2 };
    state.endScores = [{ you: 0, rival: 2 }, { you: 2, rival: 0 }, null, null];
    state.hammer = 'rival';
    state.order = throwingOrder('rival', state.stonesPerTeam);
    state.thrownCount = 6;
    const sliding = placed('you', 700, 318, 1.4);
    sliding.vx = 235; sliding.vy = 14; sliding.moving = true; sliding.spin = -1;
    state.stones = [
      placed('you', 1016, 350, 0.3),
      placed('rival', 980, 404, 2.2),
      placed('rival', 1086, 330, 1.5),
      sliding,
    ];
    state.activeStone = sliding;
    state.phase = 'sliding';
    state.sweeping = true;
    state.weight = 54;
    state.spin = -1;
    state.brushTrail = trailAlong([
      { x: 300, y: 344 }, { x: 450, y: 322 }, { x: 580, y: 310 }, { x: 688, y: 316 },
    ]);
    state.message = 'SWEEP! Carrying it past the hog line, straightening the curl';
    state.subMessage = 'Hold mouse / Space to sweep · release to let it curl';
  } else if (shot === 'score') {
    state.end = 2;
    state.score = { you: 4, rival: 0 };
    state.endScores = [{ you: 2, rival: 0 }, { you: 2, rival: 0 }, null, null];
    state.hammer = 'rival';
    state.order = throwingOrder('you', state.stonesPerTeam);
    state.thrownCount = 12;
    state.stones = [
      placed('you', 1010, 348, 0.5),
      placed('you', 1046, 386, 2.0),
      placed('rival', 1096, 330, 1.3),
      placed('rival', 946, 300, 0.1),
      placed('you', 768, 420, 2.6),
      placed('rival', 720, 300, 1.9),
    ];
    state.phase = 'endScore';
    state.message = 'You score 2 in end 2.';
    state.subMessage = 'Hammer passes to the rival';
  }
  return state;
}
