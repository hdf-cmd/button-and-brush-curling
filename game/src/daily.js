// daily.js — the Daily Draw: one preset endgame per calendar day,
// generated from the date alone so every player faces the same position
// and the same goal. A small seeded generator jitters one of three
// hand-built templates (buried shot stone, guarded button, open double)
// into a fresh-but-fair rescue. Pure and deterministic: same date in,
// same challenge out, which the tests pin down.

import { SHEET, makeStone } from './physics.js';

// Local calendar key, e.g. "2027-01-01". The daily rolls over at the
// player's own midnight, not UTC.
export function dailyKey(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// FNV-1a hash of the date key -> 32-bit seed.
export function dateSeed(key) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

// mulberry32: tiny deterministic stream for position jitter.
export function seededStream(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAILY_TITLES = [
  'Frost on the Button', 'The Long Guard', 'Hammer Weather',
  'Pebble and Pride', 'Last Rock Standing', 'The Quiet House',
  'Granite Arithmetic', 'Sweep or Weep', 'The Buried Shot',
  'Corner Pocket', 'Ice Reading', 'The Patient Skip',
];

// Three rescue shapes. Coordinates sit on the real sheet (tee 1018,355,
// house radius 112, hog 628); jitter keeps them recognisable but new.
// `goal` uses the same shape challenges.js evaluates, so star logic is
// shared rather than duplicated.
const DAILY_TEMPLATES = [
  {
    shape: 'buried-shot',
    brief: 'The rival is buried on the button behind a centre guard.',
    goalText: 'Out-draw it — finish closer to the button',
    playerStones: 2,
    stones: [
      { team: 'rival', x: 748, y: 344 },
      { team: 'rival', x: 1024, y: 346 },
      { team: 'you', x: 1086, y: 402 },
      { team: 'rival', x: 966, y: 416 },
    ],
    goal: { kind: 'closest', twoStarMaxDist: 17, threeStarMaxDist: 10 },
  },
  {
    shape: 'steal-the-end',
    brief: 'No hammer, rival counting two behind cover. Steal it back.',
    goalText: 'Steal at least one — two for full marks',
    playerStones: 2,
    stones: [
      { team: 'rival', x: 776, y: 306 },
      { team: 'rival', x: 1032, y: 330 },
      { team: 'rival', x: 1066, y: 390 },
      { team: 'you', x: 980, y: 404 },
      { team: 'you', x: 824, y: 452 },
    ],
    goal: { kind: 'score', points: 1, twoStarPoints: 2, threeStarPoints: 2, threeStarMaxDist: 30 },
  },
  {
    shape: 'double-clear',
    brief: 'Two rival stones in the house, one firm stone in your hand.',
    goalText: 'Clear the rival out of the house',
    playerStones: 2,
    stones: [
      { team: 'rival', x: 990, y: 344 },
      { team: 'rival', x: 1052, y: 366 },
      { team: 'you', x: 938, y: 302 },
      { team: 'you', x: 796, y: 430 },
    ],
    goal: { kind: 'clearRival' },
  },
];

function overlapsAny(placed, x, y) {
  return placed.some((s) => Math.hypot(s.x - x, s.y - y) < SHEET.stoneRadius * 2 + 5);
}

// Build today's challenge. Jitter is rejection-sampled against overlap
// and sheet bounds, so a generated position is always legal to play.
export function dailyChallenge(key = dailyKey()) {
  const rand = seededStream(dateSeed(key));
  const template = DAILY_TEMPLATES[Math.floor(rand() * DAILY_TEMPLATES.length)];
  const title = DAILY_TITLES[Math.floor(rand() * DAILY_TITLES.length)];
  const placed = [];
  for (const base of template.stones) {
    let x = base.x;
    let y = base.y;
    for (let attempt = 0; attempt < 24; attempt++) {
      const jx = base.x + (rand() - 0.5) * 36;
      const jy = base.y + (rand() - 0.5) * 36;
      const legal = jx > SHEET.hogX + 24 && jx < SHEET.backX - 18
        && jy > SHEET.iceTop + 52 && jy < SHEET.iceBottom - 52;
      if (legal && !overlapsAny(placed, jx, jy)) {
        x = Math.round(jx);
        y = Math.round(jy);
        break;
      }
    }
    placed.push({ team: base.team, x, y });
  }
  return {
    id: `daily-${key}`,
    dateKey: key,
    shape: template.shape,
    name: `Daily Draw — ${title}`,
    brief: template.brief,
    goalText: template.goalText,
    playerStones: template.playerStones,
    stones: placed,
    goal: { ...template.goal },
  };
}

export function dailyStones(challenge) {
  return challenge.stones.map((s) => makeStone(s.team, s.x, s.y));
}

// Stored results: { "2027-01-01": 2, ... } best stars per day.
// Consecutive-day streak ending today (or yesterday, so an unplayed
// morning does not break it yet).
export function dailyStreak(results, todayKey = dailyKey()) {
  if (!results || typeof results !== 'object') return 0;
  const dayMs = 24 * 60 * 60 * 1000;
  const parse = (key) => {
    const [y, m, d] = key.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  const keyAt = (utcMs) => {
    const d = new Date(utcMs);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  };
  let cursor = parse(todayKey);
  if (!(todayKey in results)) cursor -= dayMs; // grace for today
  let streak = 0;
  while (keyAt(cursor) in results && streak <= 366) {
    streak += 1;
    cursor -= dayMs;
  }
  return streak;
}

export function recordDailyResult(results, key, stars) {
  const next = { ...(results || {}) };
  next[key] = Math.max(next[key] || 0, stars);
  return next;
}
