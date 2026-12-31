// physics.js — stone motion on pebbled ice: friction, curl, sweeping, collisions.
// Pure module (no DOM) so the same code can be unit-tested headlessly in Node.

export const SHEET = {
  width: 1280,
  height: 720,
  iceLeft: 36,
  iceRight: 1244,
  iceTop: 118,
  iceBottom: 592,
  centerY: 355,
  hackX: 150,
  hogX: 628,
  teeX: 1018,
  teeY: 355,
  backX: 1132,
  houseRadius: 112,
  stoneRadius: 16,
};

export const ICE_FRICTION = 56; // px/s^2 of deceleration on unswept ice
export const SWEEP_FRICTION_FACTOR = 0.8; // sweeping carries a stone noticeably farther
export const SWEEP_CURL_FACTOR = 0.35; // ...and mostly straightens the line
export const STOP_SPEED = 4; // below this a stone is at rest
export const RESTITUTION = 0.93; // granite on granite is lively, not perfect

let nextStoneId = 1;

export function makeStone(team, x, y) {
  return {
    id: nextStoneId++,
    team, // 'you' | 'rival'
    x, y,
    vx: 0, vy: 0,
    spin: 1, // +1 curls one way, -1 the other; sign flips the lateral bend
    angle: 0, // handle orientation, purely visual
    moving: false,
    live: true, // false once out of play
    touchedStone: false,
  };
}

export function stoneSpeed(stone) {
  return Math.hypot(stone.vx, stone.vy);
}

// One physics step. `sweeping` is true while a brush works in front of a
// moving stone: friction drops so the stone travels farther, and the curl
// is damped so the line straightens — exactly what sweeping is for.
export function stepStone(stone, dt, sweeping) {
  const speed = stoneSpeed(stone);
  if (speed <= STOP_SPEED) {
    stone.vx = 0; stone.vy = 0; stone.moving = false;
    return;
  }
  stone.moving = true;
  const ux = stone.vx / speed;
  const uy = stone.vy / speed;

  // Curl: a rotating stone bends sideways, and the bend grows as it slows
  // (the classic late curl that sneaks a draw around a guard).
  const slowFactor = Math.max(0, 1 - speed / 560);
  let curlAccel = stone.spin * (2.5 + 13 * slowFactor * slowFactor);
  if (sweeping) curlAccel *= SWEEP_CURL_FACTOR;
  // Perpendicular to travel, on the side the rotation favours.
  stone.vx += -uy * curlAccel * dt;
  stone.vy += ux * curlAccel * dt;

  // Friction opposes travel and never reverses the stone.
  const friction = ICE_FRICTION * (sweeping ? SWEEP_FRICTION_FACTOR : 1);
  const newSpeed = Math.max(0, stoneSpeed(stone) - friction * dt);
  if (newSpeed <= STOP_SPEED) {
    stone.vx = 0; stone.vy = 0; stone.moving = false;
  } else {
    const s = stoneSpeed(stone);
    stone.vx = (stone.vx / s) * newSpeed;
    stone.vy = (stone.vy / s) * newSpeed;
  }

  stone.x += stone.vx * dt;
  stone.y += stone.vy * dt;
  stone.angle += stone.spin * dt * (0.6 + speed / 240);
}

// Equal-mass elastic collision with a little energy loss. Returns impact
// strength (closing speed) so callers can play a clack scaled to the hit.
export function collideStones(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const minDist = SHEET.stoneRadius * 2;
  if (dist === 0 || dist >= minDist) return 0;
  const nx = dx / dist;
  const ny = dy / dist;
  // Separate the overlap so stones never interpenetrate.
  const push = (minDist - dist) / 2;
  a.x -= nx * push; a.y -= ny * push;
  b.x += nx * push; b.y += ny * push;

  const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  if (closing <= 0) return 0;
  const impulse = closing * (1 + RESTITUTION) / 2;
  a.vx -= impulse * nx; a.vy -= impulse * ny;
  b.vx += impulse * nx; b.vy += impulse * ny;
  a.touchedStone = true;
  b.touchedStone = true;
  // A struck stone picks up a whisper of the shooter's rotation.
  b.spin = a.spin;
  a.moving = stoneSpeed(a) > STOP_SPEED;
  b.moving = stoneSpeed(b) > STOP_SPEED;
  return closing;
}

export function stepAllStones(stones, dt, sweptStoneId) {
  const impacts = [];
  for (const stone of stones) {
    if (stone.live) stepStone(stone, dt, stone.id === sweptStoneId);
  }
  for (let i = 0; i < stones.length; i++) {
    for (let j = i + 1; j < stones.length; j++) {
      const a = stones[i];
      const b = stones[j];
      if (!a.live || !b.live) continue;
      if (!a.moving && !b.moving) continue;
      const hit = collideStones(a, b);
      if (hit > 18) impacts.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, strength: hit });
    }
  }
  return impacts;
}

export function anyStoneMoving(stones) {
  return stones.some((s) => s.live && s.moving);
}

// Out of play: past the back line, or off either side line. (Centre of the
// stone past the line is the simplified house rule used here.)
export function isOutOfPlay(stone) {
  return stone.x > SHEET.backX + 14
    || stone.y < SHEET.iceTop + 34
    || stone.y > SHEET.iceBottom - 34
    || stone.x < SHEET.iceLeft + 10;
}

// Hog-line rule, simplified: a delivered stone that stops short of the far
// hog line without touching another stone is removed from play.
export function breaksHogRule(stone) {
  return !stone.touchedStone && stone.x < SHEET.hogX;
}

// Weight (0..100 on the meter) -> release speed in px/s. The scale is tuned
// so ~52 is a draw to the button, ~38 a guard, ~78+ a firm take-out.
export function weightToSpeed(weight) {
  return 120 + weight * 3.7;
}

export function speedToWeight(speed) {
  return (speed - 120) / 3.7;
}

// Simulate a delivery on empty ice to preview where it would stop. Used for
// the aim guide's resting marker, so the weight you set is the shot you get.
export function previewRestingPoint(angle, weight, spin) {
  const ghost = makeStone('you', SHEET.hackX, SHEET.centerY);
  const speed = weightToSpeed(weight);
  ghost.vx = Math.cos(angle) * speed;
  ghost.vy = Math.sin(angle) * speed;
  ghost.spin = spin;
  const path = [];
  for (let t = 0; t < 14; t += 1 / 60) {
    stepStone(ghost, 1 / 60, false);
    if (t % 0.12 < 1 / 60) path.push({ x: ghost.x, y: ghost.y });
    if (!ghost.moving) break;
  }
  return { x: ghost.x, y: ghost.y, path };
}

// Full preview of a delivery against the stones already in play: clone the
// sheet, throw the ghost stone through the same physics, and report the
// curling path, where it rests, the first stone it touches, and where every
// struck stone finishes. The aim guide draws this, so the line you see is
// the line the physics will actually take — curl, contact and all.
export function previewShot(angle, weight, spin, stones) {
  const clones = stones.filter((s) => s.live).map((s) => ({ ...s, vx: 0, vy: 0, moving: false }));
  const byId = new Map(clones.map((s) => [s.id, s]));
  const ghost = makeStone('you', SHEET.hackX, SHEET.centerY);
  ghost.id = -1;
  const speed = weightToSpeed(weight);
  ghost.vx = Math.cos(angle) * speed;
  ghost.vy = Math.sin(angle) * speed;
  ghost.spin = spin;
  ghost.moving = true;
  const all = [...clones, ghost];
  const path = [{ x: ghost.x, y: ghost.y }];
  let contactStone = null;
  let contactPoint = null;
  const dt = 1 / 120;
  for (let t = 0; t < 14; t += dt) {
    const impacts = stepAllStones(all, dt, -999);
    if (!contactStone && impacts.length > 0) {
      // The struck stone is the live clone nearest the impact point.
      const hit = impacts[0];
      contactPoint = { x: hit.x, y: hit.y };
      let best = Infinity;
      for (const clone of clones) {
        const d = Math.hypot(clone.x - hit.x, clone.y - hit.y);
        if (d < best) { best = d; contactStone = stones.find((s) => s.id === clone.id) || null; }
      }
    }
    if (Math.round(t / dt) % 11 === 0) path.push({ x: ghost.x, y: ghost.y });
    if (!anyStoneMoving(all)) break;
  }
  path.push({ x: ghost.x, y: ghost.y });
  const moved = clones
    .filter((c) => {
      const orig = stones.find((s) => s.id === c.id);
      return orig && Math.hypot(c.x - orig.x, c.y - orig.y) > 6;
    })
    .map((c) => ({ id: c.id, team: c.team, x: c.x, y: c.y }));
  void byId;
  return {
    path,
    rest: { x: ghost.x, y: ghost.y },
    contactStone,
    contactPoint,
    moved,
    touched: ghost.touchedStone,
  };
}

// Project where a stone already sliding will finish if nobody sweeps:
// simulate a clone from its current position and velocity. Drawn as the
// dashed continuation line while a stone travels.
export function projectSlidingStone(stone, sweeping) {
  const ghost = { ...stone };
  const path = [{ x: ghost.x, y: ghost.y }];
  const dt = 1 / 60;
  for (let t = 0; t < 12; t += dt) {
    stepStone(ghost, dt, sweeping);
    if (Math.round(t / dt) % 6 === 0) path.push({ x: ghost.x, y: ghost.y });
    if (!ghost.moving) break;
  }
  path.push({ x: ghost.x, y: ghost.y });
  return { path, rest: { x: ghost.x, y: ghost.y } };
}
