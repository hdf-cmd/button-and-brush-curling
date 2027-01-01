// render.js — draws the whole arena on canvas: crowd and boards, pebbled
// ice with frost and light reflections, the house, 3D-shaded stones, the
// sweepers/thrower/skip, aim prediction, particles, a broadcast-style
// house-camera inset, scoreboard, control bar and panels.
//
// Everything is procedural canvas drawing — no image assets — so the game
// stays a handful of text files that run offline.

import { SHEET, projectSlidingStone } from './physics.js';
import { countStones, FGZ_PROTECTED_THROWS } from './scoring.js';
import { CHALLENGES } from './challenges.js';
import { classifyShot, hitRate, describeDistance } from './shots.js';
import { drawSweeper, drawThrower, drawSkip, drawCrowd, seededRand } from './people.js';
import { TOURNAMENT_LADDER, currentOpponent, tournamentHeadline } from './tournament.js';
import { tutorialChecklist } from './tutorial.js';
import { replayClock, replayFrameAt, replayCamera } from './replay.js';

// Two palettes: the classic red/gold, and a colourblind-friendly
// blue/orange pair (B toggles) where the teams also differ by pattern —
// stripes for you, dots for the rival — so stones read apart even with
// no colour vision at all. TEAM_STYLE is mutated in place so every
// importer sees the switch immediately.
const PALETTES = {
  classic: {
    you: { name: 'YOU', handle: '#c62828', light: '#ef5350', dark: '#7f1414', pattern: null },
    rival: { name: 'RIVAL', handle: '#f2b705', light: '#ffd54f', dark: '#9a7200', pattern: null },
  },
  colourblind: {
    you: { name: 'YOU', handle: '#1565c0', light: '#64b5f6', dark: '#0a3670', pattern: 'stripes' },
    rival: { name: 'RIVAL', handle: '#ef6c00', light: '#ffb74d', dark: '#7a3800', pattern: 'dots' },
  },
};

export const TEAM_STYLE = {
  you: { ...PALETTES.classic.you },
  rival: { ...PALETTES.classic.rival },
};

export function setColourblindMode(on) {
  const palette = on ? PALETTES.colourblind : PALETTES.classic;
  TEAM_STYLE.you = { ...palette.you };
  TEAM_STYLE.rival = { ...palette.rival };
  return on;
}

export const DIFFICULTY_LABELS = {
  amateur: 'AMATEUR',
  club: 'CLUB',
  pro: 'PRO',
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function chip(ctx, x, y, text, fill, fg = '#ffffff', font = 'bold 13px system-ui, sans-serif') {
  ctx.font = font;
  const w = ctx.measureText(text).width + 22;
  ctx.fillStyle = fill;
  roundRect(ctx, x, y, w, 26, 13);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.fillText(text, x + w / 2, y + 18);
  return w;
}

// Cache the aim classification: previewing a shot simulates ~1,700 physics
// steps, and the call only changes when the aim does.
let callCache = { key: '', value: null };
function currentCall(state) {
  const key = [state.aimAngle.toFixed(4), state.weight.toFixed(1), state.spin,
    state.thrownCount, state.stones.filter((s) => s.live).length].join('|');
  if (callCache.key !== key) {
    callCache = {
      key,
      value: classifyShot(
        { angle: state.aimAngle, weight: state.weight, spin: state.spin, team: 'you' },
        state.stones,
      ),
    };
  }
  return callCache.value;
}

export function drawRink(ctx, state, timeMs) {
  drawSurround(ctx, state, timeMs);
  drawIce(ctx);
  drawLines(ctx);
  drawHouse(ctx);
  drawTrajectory(ctx, state, timeMs);
  drawBrushTrail(ctx, state);
  drawStoneTrail(ctx, state);
  let call = null;
  if (state.phase === 'aim') {
    call = currentCall(state);
    drawAimGuide(ctx, state, call);
  }
  if (state.phase === 'sliding' && state.activeStone && state.activeStone.moving) {
    drawProjection(ctx, state);
  }
  if (state.phase === 'aiWait' && state.aiPlan) drawAiIndicator(ctx, state);
  for (const stone of state.stones) if (stone.live) drawStone(ctx, stone);
  if (state.phase === 'aim') drawStoneAtHack(ctx, state);
  drawPeople(ctx, state, timeMs);
  drawParticles(ctx, state);
  drawEffects(ctx, state);
  drawCountingRings(ctx, state, timeMs);
  drawShotBadge(ctx, state, call);
  if (state.phase === 'aim') drawAimHud(ctx, state, call);
  drawHouseCam(ctx, state, timeMs);
  drawMinimap(ctx, state);
  drawScoreboard(ctx, state);
  drawModeBanner(ctx, state, timeMs);
  if (state.phase === 'replay' && state.slowMo) drawSlowMoReplay(ctx, state, timeMs);
  drawControlBar(ctx, state, timeMs, call);
  if (state.phase === 'title') drawTitlePanel(ctx, state, timeMs);
  if (state.phase === 'challengeList') drawChallengeList(ctx, state);
  if (state.phase === 'challengeDone') drawChallengeDone(ctx, state);
  if (state.phase === 'endScore') drawEndPanel(ctx, state);
  if (state.phase === 'gameOver') drawGameOverPanel(ctx, state, timeMs);
  if (state.phase === 'tutorialDone') drawTutorialDonePanel(ctx, state);
  if (state.paused) drawPauseOverlay(ctx);
  if (state.showTutorial) drawTutorialOverlay(ctx);
}

// ---------------------------------------------------------------- arena ---

function drawSurround(ctx, state, timeMs) {
  const grad = ctx.createLinearGradient(0, 0, 0, SHEET.height);
  grad.addColorStop(0, '#122a47');
  grad.addColorStop(0.5, '#0d2036');
  grad.addColorStop(1, '#081627');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, SHEET.width, SHEET.height);

  // Arena light rigs: glow pools above the sheet and soft cones onto it.
  for (const lx of [240, 640, 1040]) {
    const glow = ctx.createRadialGradient(lx, 84, 4, lx, 84, 190);
    glow.addColorStop(0, 'rgba(255,246,200,0.34)');
    glow.addColorStop(1, 'rgba(255,246,200,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(lx - 200, 0, 400, 300);
    ctx.beginPath();
    ctx.moveTo(lx - 16, 88);
    ctx.lineTo(lx + 16, 88);
    ctx.lineTo(lx + 190, SHEET.iceBottom);
    ctx.lineTo(lx - 190, SHEET.iceBottom);
    ctx.closePath();
    const cone = ctx.createLinearGradient(0, 88, 0, SHEET.iceBottom);
    cone.addColorStop(0, 'rgba(255,250,215,0.07)');
    cone.addColorStop(1, 'rgba(255,250,215,0)');
    ctx.fillStyle = cone;
    ctx.fill();
    // Lamp housing.
    ctx.fillStyle = '#1c3550';
    roundRect(ctx, lx - 30, 82, 60, 10, 4);
    ctx.fill();
    ctx.fillStyle = '#fff3b0';
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.arc(lx + i * 11, 90, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Crowd behind the top boards.
  drawCrowd(ctx, 0, 88, SHEET.width, timeMs, state.crowdExcitement || 0);
  // Top board banner.
  ctx.fillStyle = '#173a5e';
  ctx.fillRect(0, SHEET.iceTop - 9, SHEET.width, 9);
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.font = 'bold 8.5px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (const x of [220, 640, 1060]) {
    ctx.fillText('B U T T O N   &   B R U S H   C U R L I N G   C L U B', x, SHEET.iceTop - 2);
  }

  // Bottom advertising boards, segmented like a real rink's sponsors.
  const ads = [
    ['GRANITE & CO.', '#0d47a1'], ['PEBBLE ICE', '#00695c'],
    ['SHEET 3', '#6a1b4d'], ['HACK & HOUSE', '#4e342e'],
    ['BUTTON & BRUSH', '#7f1414'], ['GOOD CURLING', '#1b5e20'],
  ];
  const boardY = SHEET.iceBottom + 5;
  const segW = SHEET.width / ads.length;
  ads.forEach(([text, colour], i) => {
    ctx.fillStyle = colour;
    ctx.fillRect(i * segW + 2, boardY, segW - 4, 24);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(i * segW + 2, boardY, segW - 4, 5);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(text, i * segW + segW / 2, boardY + 17);
  });
}

// ------------------------------------------------------------------ ice ---

// The static ice detail (pebble, scratches, frost) is rendered once to an
// offscreen canvas and blitted each frame; redrawing thousands of speckles
// per frame would waste the budget the physics needs.
let iceCache = null;

function drawIce(ctx) {
  const { iceLeft, iceRight, iceTop, iceBottom } = SHEET;
  const grad = ctx.createLinearGradient(iceLeft, iceTop, iceRight, iceBottom);
  grad.addColorStop(0, '#f2f8fc');
  grad.addColorStop(0.45, '#e2f0f8');
  grad.addColorStop(0.78, '#d4e9f5');
  grad.addColorStop(1, '#c6e0f0');
  ctx.fillStyle = grad;
  roundRect(ctx, iceLeft, iceTop, iceRight - iceLeft, iceBottom - iceTop, 14);
  ctx.fill();

  ctx.save();
  roundRect(ctx, iceLeft, iceTop, iceRight - iceLeft, iceBottom - iceTop, 14);
  ctx.clip();
  if (typeof document !== 'undefined') {
    if (!iceCache) {
      iceCache = document.createElement('canvas');
      iceCache.width = SHEET.width;
      iceCache.height = SHEET.height;
      drawIceDetail(iceCache.getContext('2d'));
    }
    ctx.drawImage(iceCache, 0, 0);
  } else {
    drawIceDetail(ctx);
  }
  // Moving light reflections: long soft bands from the rigs above.
  for (const [lx, alpha] of [[300, 0.10], [660, 0.13], [1020, 0.10]]) {
    const band = ctx.createLinearGradient(lx - 130, iceTop, lx + 130, iceBottom);
    band.addColorStop(0, 'rgba(255,255,255,0)');
    band.addColorStop(0.5, `rgba(255,255,255,${alpha})`);
    band.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = band;
    ctx.fillRect(lx - 130, iceTop, 260, iceBottom - iceTop);
  }
  // Vignette so the sheet edges fall away like a lit arena floor.
  const vig = ctx.createRadialGradient(640, 355, 330, 640, 355, 760);
  vig.addColorStop(0, 'rgba(20,50,85,0)');
  vig.addColorStop(1, 'rgba(20,50,85,0.20)');
  ctx.fillStyle = vig;
  ctx.fillRect(iceLeft, iceTop, iceRight - iceLeft, iceBottom - iceTop);
  ctx.restore();

  ctx.strokeStyle = 'rgba(90,140,180,0.6)';
  ctx.lineWidth = 2;
  roundRect(ctx, iceLeft, iceTop, iceRight - iceLeft, iceBottom - iceTop, 14);
  ctx.stroke();
}

function drawIceDetail(ctx) {
  const { iceLeft, iceRight, iceTop, iceBottom } = SHEET;
  const rand = seededRand(987654321);

  // Pebbled texture: thousands of tiny frozen droplets catching the light.
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  for (let i = 0; i < 1500; i++) {
    ctx.fillRect(iceLeft + rand() * (iceRight - iceLeft),
      iceTop + rand() * (iceBottom - iceTop), 2, 2);
  }
  ctx.fillStyle = 'rgba(110,165,210,0.30)';
  for (let i = 0; i < 800; i++) {
    ctx.fillRect(iceLeft + rand() * (iceRight - iceLeft),
      iceTop + rand() * (iceBottom - iceTop), 2, 2);
  }

  // Skate scratches and slider scuffs, mostly along the playing lanes.
  ctx.lineCap = 'round';
  for (let i = 0; i < 90; i++) {
    const x = iceLeft + rand() * (iceRight - iceLeft);
    const y = SHEET.centerY + (rand() + rand() - 1) * 210;
    const len = 30 + rand() * 150;
    const bend = (rand() - 0.5) * 26;
    ctx.strokeStyle = `rgba(255,255,255,${0.10 + rand() * 0.20})`;
    ctx.lineWidth = 1 + rand() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + len / 2, y + bend, x + len, y + bend * 0.4);
    ctx.stroke();
  }
  // A few deep arcs where sliders carve around the house.
  for (let i = 0; i < 14; i++) {
    const r = 60 + rand() * 150;
    const a0 = rand() * Math.PI * 2;
    ctx.strokeStyle = `rgba(140,190,230,${0.12 + rand() * 0.16})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(SHEET.teeX, SHEET.teeY, r, a0, a0 + 0.5 + rand() * 0.9);
    ctx.stroke();
  }

  // Frost blooms creeping in from the cold edges of the sheet.
  for (let i = 0; i < 46; i++) {
    const edge = rand();
    const x = edge < 0.5
      ? iceLeft + rand() * 130
      : iceRight - rand() * 130;
    const y = iceTop + rand() * (iceBottom - iceTop);
    const r = 18 + rand() * 52;
    const frost = ctx.createRadialGradient(x, y, 2, x, y, r);
    frost.addColorStop(0, 'rgba(255,255,255,0.34)');
    frost.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = frost;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Frost fern strokes in the corners.
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 1;
  for (const [cx, cy, dir] of [[iceLeft + 8, iceTop + 8, 1], [iceRight - 8, iceTop + 8, -1],
    [iceLeft + 8, iceBottom - 8, 1], [iceRight - 8, iceBottom - 8, -1]]) {
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 0.5;
      const len = 16 + rand() * 30;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * len * dir, cy + Math.sin(a) * len * (cy < 355 ? 1 : -1));
      ctx.stroke();
    }
  }

  // Club crest painted under the ice at centre sheet, worn by play.
  ctx.save();
  ctx.globalAlpha = 0.10;
  ctx.strokeStyle = '#0d47a1';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(430, SHEET.centerY, 74, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#0d47a1';
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('B & B', 430, SHEET.centerY + 2);
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillText('EST. 2026', 430, SHEET.centerY + 28);
  ctx.restore();
}

function drawLines(ctx) {
  const { iceTop, iceBottom, centerY, hogX, teeX, backX, hackX } = SHEET;
  ctx.lineWidth = 2;
  // Centre line.
  ctx.strokeStyle = 'rgba(60,110,160,0.45)';
  ctx.beginPath();
  ctx.moveTo(SHEET.iceLeft + 8, centerY);
  ctx.lineTo(SHEET.iceRight - 8, centerY);
  ctx.stroke();
  // Hog line (thick red) with worn paint texture.
  ctx.fillStyle = 'rgba(198,40,40,0.88)';
  ctx.fillRect(hogX - 4, iceTop + 6, 8, iceBottom - iceTop - 12);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  const rand = seededRand(4242);
  for (let i = 0; i < 60; i++) {
    ctx.fillRect(hogX - 4 + rand() * 7, iceTop + 8 + rand() * (iceBottom - iceTop - 16), 1.6, 3);
  }
  ctx.save();
  ctx.translate(hogX, centerY + 158);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = 'rgba(160,30,30,0.92)';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('HOG LINE', 0, 4);
  ctx.restore();
  // Tee and back lines.
  ctx.strokeStyle = 'rgba(60,110,160,0.6)';
  ctx.beginPath();
  ctx.moveTo(teeX, iceTop + 6);
  ctx.lineTo(teeX, iceBottom - 6);
  ctx.moveTo(backX, iceTop + 6);
  ctx.lineTo(backX, iceBottom - 6);
  ctx.stroke();
  ctx.fillStyle = 'rgba(40,90,140,0.85)';
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('BACK LINE', backX, iceTop + 22);
  ctx.fillText('TEE LINE', teeX, iceBottom - 12);
  // Side-line ticks every quarter sheet.
  ctx.fillStyle = 'rgba(60,110,160,0.55)';
  for (let i = 1; i < 8; i++) {
    const x = SHEET.iceLeft + ((SHEET.iceRight - SHEET.iceLeft) / 8) * i;
    ctx.fillRect(x - 1, iceTop + 4, 2, 12);
    ctx.fillRect(x - 1, iceBottom - 16, 2, 12);
  }
  // The hack: two footholds the delivery pushes from.
  for (const dy of [-30, 6]) {
    ctx.fillStyle = '#37474f';
    roundRect(ctx, hackX - 28, centerY + dy, 17, 24, 4);
    ctx.fill();
    ctx.fillStyle = '#546e7a';
    roundRect(ctx, hackX - 28, centerY + dy, 17, 7, 3);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(40,90,140,0.85)';
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.fillText('HACK', hackX - 19, centerY - 42);
}

function drawHouse(ctx) {
  const { teeX, teeY, houseRadius } = SHEET;
  // The far house at the delivery end, faded under the hack — a real sheet
  // has a house at both ends, and it gives the left of the rink its shape.
  ctx.save();
  ctx.globalAlpha = 0.15;
  for (const [r, colour] of [[houseRadius, '#1565c0'], [houseRadius * 0.66, '#ffffff'], [houseRadius * 0.36, '#c62828']]) {
    ctx.beginPath();
    ctx.arc(SHEET.hackX, teeY, r, 0, Math.PI * 2);
    ctx.fillStyle = colour;
    ctx.fill();
  }
  ctx.restore();

  // Painted rings with a soft radial shade so they sit *in* the ice.
  const rings = [
    [houseRadius, '#1565c0', '12'],
    [houseRadius * 0.66, '#ffffff', '8'],
    [houseRadius * 0.36, '#c62828', '4'],
    [houseRadius * 0.13, '#ffffff', ''],
  ];
  for (const [r, colour] of rings) {
    const shade = ctx.createRadialGradient(teeX - r * 0.35, teeY - r * 0.4, r * 0.15, teeX, teeY, r);
    shade.addColorStop(0, colour);
    shade.addColorStop(1, colour === '#ffffff' ? '#dbe9f2' : colour);
    ctx.beginPath();
    ctx.arc(teeX, teeY, r, 0, Math.PI * 2);
    ctx.fillStyle = shade;
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,70,110,0.4)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  // Ring size labels (feet) along the top of each ring.
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (const [r, , label] of rings) {
    if (!label) continue;
    ctx.fillStyle = label === '8' ? 'rgba(21,101,192,0.75)' : 'rgba(255,255,255,0.85)';
    ctx.fillText(`${label} FT`, teeX, teeY - r + 15);
  }
  ctx.beginPath();
  ctx.arc(teeX, teeY, 4, 0, Math.PI * 2);
  ctx.fillStyle = '#263238';
  ctx.fill();
  ctx.fillStyle = 'rgba(21,71,117,0.92)';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillText('THE HOUSE', teeX, teeY - houseRadius - 12);
}

// ------------------------------------------------------- guides & trails ---

// The swept path: a wide, fading, polished streak behind the brush.
function drawBrushTrail(ctx, state) {
  // Fan of polished ice opening ahead of the brush heads: the bright
  // wedge the sweepers are scrubbing into the stone's path.
  const active = state.activeStone;
  if (state.sweeping && active && active.moving) {
    const speed = Math.hypot(active.vx, active.vy) || 1;
    const ux = active.vx / speed;
    const uy = active.vy / speed;
    const fan = ctx.createRadialGradient(active.x, active.y, 8,
      active.x + ux * 92, active.y + uy * 92, 104);
    fan.addColorStop(0, 'rgba(255,255,255,0.42)');
    fan.addColorStop(0.55, 'rgba(190,228,252,0.20)');
    fan.addColorStop(1, 'rgba(190,228,252,0)');
    ctx.fillStyle = fan;
    ctx.beginPath();
    ctx.moveTo(active.x + ux * 10, active.y + uy * 10);
    ctx.lineTo(active.x + ux * 104 - uy * 52, active.y + uy * 104 + ux * 52);
    ctx.quadraticCurveTo(active.x + ux * 122, active.y + uy * 122,
      active.x + ux * 104 + uy * 52, active.y + uy * 104 - ux * 52);
    ctx.closePath();
    ctx.fill();
  }
  const trail = state.brushTrail || [];
  if (trail.length < 2) return;
  // The swept band: polished blue ice the brushes have worked, bright
  // enough to read as a trail across the sheet at a glance.
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1];
    const b = trail[i];
    const alpha = Math.max(0, Math.min(0.62, b.life * 0.62));
    ctx.strokeStyle = `rgba(110,180,232,${alpha * 0.55})`;
    ctx.lineWidth = 38;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.strokeStyle = `rgba(52,138,210,${alpha * 0.75})`;
    ctx.lineWidth = 16;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.strokeStyle = `rgba(255,255,255,${alpha * 0.9})`;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
}

// The travelling stone's own wake: a narrowing ribbon of disturbed pebble.
function drawStoneTrail(ctx, state) {
  const trail = state.stoneTrail || [];
  if (trail.length < 2) return;
  ctx.lineCap = 'round';
  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1];
    const b = trail[i];
    const alpha = Math.max(0, Math.min(0.34, b.life * 0.34));
    ctx.strokeStyle = `rgba(90,150,205,${alpha})`;
    ctx.lineWidth = 4 + b.life * 13;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
}

// Last shot's recorded line (V replays it with a ghost stone), kept faint
// on the ice while you plan the next one.
function drawTrajectory(ctx, state, timeMs) {
  const points = state.trajectory || [];
  if (points.length < 2 || !state.showTrajectory) return;
  ctx.save();
  ctx.setLineDash([3, 9]);
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(106,27,154,0.55)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (const p of points) ctx.lineTo(p.x, p.y);
  ctx.stroke();
  ctx.setLineDash([]);
  const last = points[points.length - 1];
  ctx.beginPath();
  ctx.arc(last.x, last.y, 9, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(106,27,154,0.8)';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(74,20,110,0.9)';
  ctx.fillText('LAST SHOT', last.x, last.y - 16);

  // Replay ghost: a translucent stone re-running the recorded line.
  if (state.replay) {
    const span = Math.max(1, state.replay.durationMs || 2600);
    const frac = ((timeMs - state.replay.startedAt) % (span + 700)) / span;
    if (frac <= 1) {
      const idx = Math.min(points.length - 1, Math.floor(frac * points.length));
      const p = points[idx];
      ctx.globalAlpha = 0.55;
      drawStone(ctx, {
        team: state.replay.team || 'you', x: p.x, y: p.y,
        angle: frac * 6 * (state.replay.spin || 1), id: 999,
      });
      ctx.globalAlpha = 1;
      chip(ctx, SHEET.iceLeft + 14, SHEET.iceBottom - 40, '▶ REPLAY — V to hide', 'rgba(74,20,110,0.88)');
    }
  }
  ctx.restore();
}

// Aim guide: the simulated curling path as fading dots, the first contact
// ringed, struck stones ghosted where they would finish, and your stone
// ghosted at its resting point with the shot call.
function drawAimGuide(ctx, state, call) {
  const { preview } = call;
  ctx.save();
  const path = preview.path;
  for (let i = 1; i < path.length; i++) {
    const frac = i / path.length;
    ctx.beginPath();
    ctx.arc(path[i].x, path[i].y, 2.2 + frac * 2.6, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(21,101,192,${0.28 + frac * 0.62})`;
    ctx.fill();
  }
  // First contact: burst ring on the stone we would hit.
  if (preview.contactStone && preview.contactPoint) {
    const c = preview.contactStone;
    ctx.beginPath();
    ctx.arc(c.x, c.y, SHEET.stoneRadius + 7, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(230,126,34,0.95)';
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.strokeText('CONTACT', c.x, c.y - SHEET.stoneRadius - 14);
    ctx.fillStyle = '#b95c00';
    ctx.fillText('CONTACT', c.x, c.y - SHEET.stoneRadius - 14);
  }
  // Where struck stones would finish: hollow ghosts with an arrow of travel.
  for (const moved of preview.moved) {
    const orig = state.stones.find((s) => s.id === moved.id);
    if (orig) {
      ctx.strokeStyle = 'rgba(230,126,34,0.75)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(orig.x, orig.y);
      ctx.lineTo(moved.x, moved.y);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(moved.x, moved.y, SHEET.stoneRadius, 0, Math.PI * 2);
    ctx.strokeStyle = TEAM_STYLE[moved.team].handle;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // Resting ghost of the delivered stone.
  const rest = preview.rest;
  ctx.globalAlpha = 0.62;
  drawStone(ctx, { team: 'you', x: rest.x, y: rest.y, angle: state.spin * 1.4, id: 998 });
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(rest.x, rest.y, SHEET.stoneRadius + 5, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(21,101,192,0.9)';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  const restLabel = rest.x > SHEET.backX + 10 ? 'OUT THE BACK'
    : rest.x < SHEET.hogX ? 'SHORT — REMOVED' : 'RESTS HERE';
  ctx.strokeText(restLabel, rest.x, rest.y + SHEET.stoneRadius + 24);
  ctx.fillStyle = '#0d47a1';
  ctx.fillText(restLabel, rest.x, rest.y + SHEET.stoneRadius + 24);
  ctx.restore();
}

// While a stone travels: dashed projection of where it finishes from here
// (sweeping-aware), so the sweep decision is readable at a glance.
function drawProjection(ctx, state) {
  const stone = state.activeStone;
  const { path, rest } = projectSlidingStone(stone, state.sweeping);
  if (path.length < 2) return;
  ctx.save();
  ctx.setLineDash([2, 10]);
  ctx.lineCap = 'round';
  ctx.strokeStyle = state.sweeping ? 'rgba(21,140,60,0.85)' : 'rgba(21,101,192,0.7)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(stone.x, stone.y);
  for (const p of path) ctx.lineTo(p.x, p.y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(rest.x, rest.y, SHEET.stoneRadius, 0, Math.PI * 2);
  ctx.strokeStyle = state.sweeping ? 'rgba(21,140,60,0.9)' : 'rgba(21,101,192,0.85)';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.strokeText(state.sweeping ? 'SWEEPING — CARRIES TO HERE' : 'PROJECTED REST',
    rest.x, rest.y + SHEET.stoneRadius + 20);
  ctx.fillStyle = state.sweeping ? '#146c2e' : '#0d47a1';
  ctx.fillText(state.sweeping ? 'SWEEPING — CARRIES TO HERE' : 'PROJECTED REST',
    rest.x, rest.y + SHEET.stoneRadius + 20);
  ctx.restore();
}

// ---------------------------------------------------------------- stones ---

export function drawStone(ctx, stone) {
  const r = SHEET.stoneRadius;
  const style = TEAM_STYLE[stone.team];
  // Soft contact shadow, offset from the arena lights.
  ctx.beginPath();
  ctx.ellipse(stone.x + 4, stone.y + 6, r * 1.02, r * 0.8, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(35,70,110,0.34)';
  ctx.fill();
  // Granite body with a bevelled shoulder: dark rim, lit dome.
  const body = ctx.createRadialGradient(stone.x - 6, stone.y - 7, 3, stone.x, stone.y, r);
  body.addColorStop(0, '#cfd8dc');
  body.addColorStop(0.55, '#90a4ae');
  body.addColorStop(0.85, '#607d8b');
  body.addColorStop(1, '#37474f');
  ctx.beginPath();
  ctx.arc(stone.x, stone.y, r, 0, Math.PI * 2);
  ctx.fillStyle = body;
  ctx.fill();
  ctx.strokeStyle = '#263238';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  // Granite speckle, seeded by stone id so it never shimmers.
  const rand = seededRand(1000 + (stone.id || 1) * 7919);
  for (let i = 0; i < 26; i++) {
    const a = rand() * Math.PI * 2;
    const d = rand() * (r - 3);
    ctx.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(38,50,56,0.35)';
    ctx.fillRect(stone.x + Math.cos(a) * d, stone.y + Math.sin(a) * d, 1.7, 1.7);
  }
  // Running band and top plate.
  ctx.beginPath();
  ctx.arc(stone.x, stone.y, r * 0.8, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(38,50,56,0.5)';
  ctx.lineWidth = 2.2;
  ctx.stroke();
  const plate = ctx.createRadialGradient(stone.x - 4, stone.y - 5, 2, stone.x, stone.y, r * 0.72);
  plate.addColorStop(0, '#eceff1');
  plate.addColorStop(1, '#b0bec5');
  ctx.beginPath();
  ctx.arc(stone.x, stone.y, r * 0.72, 0, Math.PI * 2);
  ctx.fillStyle = plate;
  ctx.fill();
  ctx.strokeStyle = 'rgba(84,110,122,0.7)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  // Colourblind pattern on the plate: diagonal stripes vs dots.
  if (style.pattern) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(stone.x, stone.y, r * 0.72, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = style.handle;
    ctx.globalAlpha = 0.5;
    if (style.pattern === 'stripes') {
      ctx.translate(stone.x, stone.y);
      ctx.rotate(-0.6);
      for (let i = -3; i <= 3; i++) ctx.fillRect(i * 7 - 2, -r, 4, r * 2);
    } else {
      for (const [dx, dy] of [[-7, -6], [0, -8], [7, -6], [-8, 1], [8, 1], [-7, 8], [0, 9], [7, 8]]) {
        ctx.beginPath();
        ctx.arc(stone.x + dx, stone.y + dy, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }
  // Handle: two posts and the coloured grip, rotating with the turn.
  ctx.save();
  ctx.translate(stone.x, stone.y);
  ctx.rotate(stone.angle || 0);
  ctx.fillStyle = '#455a64';
  ctx.beginPath(); ctx.arc(-r * 0.52, 0, 3.4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(r * 0.52, 0, 3.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = style.dark;
  roundRect(ctx, -r * 0.74, -3.4, r * 1.48, 9.4, 4.6);
  ctx.fill();
  const grip = ctx.createLinearGradient(0, -6, 0, 5);
  grip.addColorStop(0, style.light);
  grip.addColorStop(0.55, style.handle);
  grip.addColorStop(1, style.dark);
  ctx.fillStyle = grip;
  roundRect(ctx, -r * 0.74, -6, r * 1.48, 9.4, 4.6);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  roundRect(ctx, -r * 0.66, -5.2, r * 1.32, 2.6, 1.3);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, -1, 4.4, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = style.dark;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();
  // Specular glint.
  ctx.beginPath();
  ctx.ellipse(stone.x - 6.5, stone.y - 8, 4.4, 2.8, -0.6, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fill();
}

function drawStoneAtHack(ctx, state) {
  drawStone(ctx, {
    team: 'you', x: SHEET.hackX, y: SHEET.centerY,
    angle: state.spin > 0 ? 0.5 : -0.5, id: 997,
  });
  // Turn arrow curving the way the stone will bend.
  ctx.save();
  ctx.strokeStyle = TEAM_STYLE.you.handle;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  const dir = state.spin > 0 ? 1 : -1;
  ctx.beginPath();
  ctx.arc(SHEET.hackX + 38, SHEET.centerY, 25,
    dir > 0 ? -1.25 : 1.25, dir > 0 ? 0.95 : -0.95, dir < 0);
  ctx.stroke();
  const tipA = dir > 0 ? 0.95 : -0.95;
  const tipX = SHEET.hackX + 38 + Math.cos(tipA) * 25;
  const tipY = SHEET.centerY + Math.sin(tipA) * 25;
  ctx.fillStyle = TEAM_STYLE.you.handle;
  ctx.beginPath();
  ctx.moveTo(tipX + 8, tipY + dir * 3);
  ctx.lineTo(tipX - 6, tipY - dir * 6);
  ctx.lineTo(tipX - 4, tipY + dir * 8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------- people ---

function drawPeople(ctx, state, timeMs) {
  const active = state.activeStone;
  const sliding = state.phase === 'sliding' && active && active.moving;
  const throwTeam = state.currentTeam
    || (state.phase === 'aiWait' ? 'rival' : 'you');

  // Skip at the far end calling line, broom planted by the house.
  if (['aim', 'aiWait', 'sliding'].includes(state.phase)) {
    drawSkip(ctx, 1166, 472, Math.atan2(SHEET.teeY - 472, SHEET.teeX - 1166),
      TEAM_STYLE[throwTeam], timeMs);
  }

  // Thrower: set in the hack while aiming, sliding out just after release.
  if (state.phase === 'aim' || state.phase === 'aiWait') {
    drawThrower(ctx, SHEET.hackX - 54, SHEET.centerY + 4, state.aimAngle || 0,
      TEAM_STYLE[throwTeam], 0.25);
  } else if (sliding && state.throwerTimer > 0) {
    const extend = 1 - Math.max(0, state.throwerTimer) / 1.1;
    drawThrower(ctx, SHEET.hackX - 54 + extend * 46, SHEET.centerY + 4,
      Math.atan2(active.vy, active.vx), TEAM_STYLE[active.team], extend);
  }

  // Two sweepers travelling with the stone, brushes scrubbing when called.
  if (sliding) {
    const speed = Math.hypot(active.vx, active.vy) || 1;
    const ux = active.vx / speed;
    const uy = active.vy / speed;
    const angle = Math.atan2(uy, ux);
    for (const [side, phase] of [[-1, 0], [1, 2.4]]) {
      const sx = active.x + ux * 2 - uy * side * 30;
      const sy = active.y + uy * 2 + ux * side * 30;
      drawSweeper(ctx, sx, sy, angle, TEAM_STYLE[active.team], timeMs, phase, state.sweeping);
    }
    if (state.sweeping) {
      ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(255,255,255,0.94)';
      const label = active.team === 'you' ? 'SWEEP! SWEEP!' : 'HARD! HARD!';
      ctx.strokeText(label, active.x + ux * 58, active.y + uy * 58 - 46);
      ctx.fillStyle = TEAM_STYLE[active.team].dark;
      ctx.fillText(label, active.x + ux * 58, active.y + uy * 58 - 46);
    }
  }
}

// Ice chips and collision sparks, simulated in main.js, drawn here.
function drawParticles(ctx, state) {
  for (const p of state.particles || []) {
    const alpha = Math.max(0, Math.min(1, p.life / (p.maxLife || 1)));
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * (p.kind === 'spark' ? alpha : 1), 0, Math.PI * 2);
    if (p.kind === 'mist') {
      // Soft ice mist boiling off the brush heads.
      const mist = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, p.size);
      mist.addColorStop(0, `rgba(240,250,255,${alpha * 0.34})`);
      mist.addColorStop(1, 'rgba(240,250,255,0)');
      ctx.fillStyle = mist;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.fillStyle = p.kind === 'spark'
      ? `rgba(255,${170 + ((alpha * 70) | 0)},60,${alpha})`
      : `rgba(235,248,255,${alpha * 0.95})`;
    ctx.fill();
  }
}

// Pulsing rings on the stones that are counting right now.
function drawCountingRings(ctx, state, timeMs) {
  if (state.phase === 'title') return;
  const { counting } = countStones(state.stones);
  const pulse = 3 + Math.sin(timeMs / 280) * 1.6;
  for (const stone of counting) {
    ctx.beginPath();
    ctx.arc(stone.x, stone.y, SHEET.stoneRadius + 5 + pulse, 0, Math.PI * 2);
    ctx.strokeStyle = TEAM_STYLE[stone.team].handle;
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 6]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

// The skip's call, top-left of the sheet: shot type, weight, turn.
function drawShotBadge(ctx, state, call) {
  const label = state.phase === 'aim' && call ? call.label : state.shotCall;
  if (!label || ['title', 'endScore', 'gameOver'].includes(state.phase)) return;
  const team = state.phase === 'aim' ? 'you' : (state.currentTeam || 'you');
  const text = `CALL: ${label}`;
  ctx.font = 'bold 14px system-ui, sans-serif';
  const w = ctx.measureText(text).width + 44;
  // Right of the sheet map, under the mode banner.
  const bx = SHEET.iceLeft + 330;
  const by = SHEET.iceTop + 20;
  ctx.fillStyle = 'rgba(8,24,42,0.88)';
  roundRect(ctx, bx, by, w, 32, 9);
  ctx.fill();
  ctx.strokeStyle = TEAM_STYLE[team].handle;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(bx + 18, by + 16, 8, 0, Math.PI * 2);
  ctx.fillStyle = '#90a4ae';
  ctx.fill();
  ctx.fillStyle = TEAM_STYLE[team].handle;
  roundRect(ctx, bx + 11, by + 13, 14, 6, 3);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.fillText(text, bx + 33, by + 21);
}

// Broadcast house-camera inset: a magnified view of the button area in the
// top-right corner, with the counting situation read out underneath.
function drawHouseCam(ctx, state, timeMs) {
  if (['title', 'challengeList'].includes(state.phase)) return;
  const w = 196;
  const h = 150;
  const x = SHEET.width - w - 16;
  const y = SHEET.iceTop + 10;
  const scale = 1.45;
  const viewR = (w / 2) / scale;

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = '#0a1c30';
  roundRect(ctx, x - 4, y - 4, w + 8, h + 34, 12);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.strokeStyle = '#f2b705';
  ctx.lineWidth = 2;
  roundRect(ctx, x - 4, y - 4, w + 8, h + 34, 12);
  ctx.stroke();

  // Magnified ice around the button.
  ctx.save();
  roundRect(ctx, x, y, w, h, 8);
  ctx.clip();
  const ice = ctx.createLinearGradient(x, y, x + w, y + h);
  ice.addColorStop(0, '#e8f3fa');
  ice.addColorStop(1, '#cfe6f4');
  ctx.fillStyle = ice;
  ctx.fillRect(x, y, w, h);
  ctx.translate(x + w / 2, y + h / 2);
  ctx.scale(scale, scale);
  ctx.translate(-SHEET.teeX, -SHEET.teeY);
  // House rings at inset scale.
  for (const [r, colour] of [[SHEET.houseRadius, '#1565c0'],
    [SHEET.houseRadius * 0.66, '#ffffff'], [SHEET.houseRadius * 0.36, '#c62828'],
    [SHEET.houseRadius * 0.13, '#ffffff']]) {
    ctx.beginPath();
    ctx.arc(SHEET.teeX, SHEET.teeY, r, 0, Math.PI * 2);
    ctx.fillStyle = colour;
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,70,110,0.4)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(60,110,160,0.55)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(SHEET.teeX - viewR, SHEET.teeY);
  ctx.lineTo(SHEET.teeX + viewR, SHEET.teeY);
  ctx.moveTo(SHEET.teeX, SHEET.teeY - viewR);
  ctx.lineTo(SHEET.teeX, SHEET.teeY + viewR);
  ctx.stroke();
  for (const stone of state.stones) {
    if (!stone.live) continue;
    if (Math.hypot(stone.x - SHEET.teeX, stone.y - SHEET.teeY) > viewR + 30) continue;
    drawStone(ctx, stone);
  }
  if (state.phase === 'aim') {
    const call = currentCall(state);
    const rest = call.preview.rest;
    if (Math.hypot(rest.x - SHEET.teeX, rest.y - SHEET.teeY) <= viewR + 20) {
      ctx.globalAlpha = 0.6;
      drawStone(ctx, { team: 'you', x: rest.x, y: rest.y, angle: state.spin, id: 996 });
      ctx.globalAlpha = 1;
    }
  }
  ctx.beginPath();
  ctx.arc(SHEET.teeX, SHEET.teeY, 3.4, 0, Math.PI * 2);
  ctx.fillStyle = '#263238';
  ctx.fill();
  ctx.restore();

  // Caption bar: camera name, live dot, who is counting.
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('HOUSE CAM', x + 4, y + h + 20);
  if (Math.sin(timeMs / 420) > -0.2) {
    ctx.beginPath();
    ctx.arc(x + 88, y + h + 16, 4.4, 0, Math.PI * 2);
    ctx.fillStyle = '#e53935';
    ctx.fill();
  }
  const count = countStones(state.stones);
  ctx.textAlign = 'right';
  ctx.font = 'bold 12.5px system-ui, sans-serif';
  ctx.fillStyle = count.team ? TEAM_STYLE[count.team].light : '#90caf9';
  ctx.fillText(count.team ? `${TEAM_STYLE[count.team].name} +${count.points}` : 'HOUSE EMPTY',
    x + w - 2, y + h + 20);
  ctx.restore();
}

// ------------------------------------------------------------ scoreboard ---

function drawHammerIcon(ctx, x, y, scale) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.rotate(-0.6);
  ctx.fillStyle = '#8d6e63';
  ctx.fillRect(-2.5, -2, 5, 22);
  ctx.fillStyle = '#eceff1';
  roundRect(ctx, -11, -12, 22, 11, 3);
  ctx.fill();
  ctx.fillStyle = '#b0bec5';
  ctx.fillRect(-11, -4, 22, 3);
  ctx.restore();
}

function drawScoreboard(ctx, state) {
  // Broadcast glass: translucent deep blue, top sheen, hairline frame.
  const bar = ctx.createLinearGradient(0, 0, 0, 86);
  bar.addColorStop(0, 'rgba(24,58,94,0.94)');
  bar.addColorStop(0.5, 'rgba(13,38,64,0.94)');
  bar.addColorStop(1, 'rgba(7,22,40,0.96)');
  ctx.fillStyle = bar;
  ctx.fillRect(0, 0, SHEET.width, 86);
  const sheen = ctx.createLinearGradient(0, 0, SHEET.width, 86);
  sheen.addColorStop(0, 'rgba(255,255,255,0.14)');
  sheen.addColorStop(0.35, 'rgba(255,255,255,0.03)');
  sheen.addColorStop(0.6, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, SHEET.width, 86);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(0, 0, SHEET.width, 1.5);
  ctx.fillStyle = '#f2b705';
  ctx.fillRect(0, 86, SHEET.width, 3);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillText('BUTTON & BRUSH', 22, 37);
  ctx.fillStyle = '#90caf9';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillText('C U R L I N G   ·   S H E E T  3', 23, 59);
  const modeChip = state.mode === 'tournament' && state.tournament
    ? `CHAMPIONSHIP · ${currentOpponent(state.tournament).short}`
    : state.mode === 'daily'
      ? `DAILY DRAW · ${(state.daily && state.daily.dateKey) || ''}`
      : state.mode === 'demo'
        ? 'ATTRACT DEMO'
        : state.mode === 'tutorial'
          ? 'LEARN TO CURL'
          : DIFFICULTY_LABELS[state.difficulty || 'club'] || 'CLUB';
  chip(ctx, 23, 64, modeChip,
    'rgba(242,183,5,0.18)', '#ffd54f', 'bold 11px system-ui, sans-serif');

  // End, hammer, and overtime flag in the middle.
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 29px system-ui, sans-serif';
  const inChallenge = (state.mode === 'challenge' || state.mode === 'daily')
    && state.phase !== 'challengeList';
  const endLabel = state.mode === 'tutorial'
    ? 'TUTORIAL'
    : state.mode === 'daily'
      ? 'DAILY DRAW'
    : inChallenge
      ? `CHALLENGE ${(state.challengeIndex || 0) + 1} / ${CHALLENGES.length}`
      : state.end > state.totalEnds
        ? `EXTRA END ${state.end - state.totalEnds}`
        : `END ${state.end} / ${state.totalEnds}`;
  ctx.fillText(endLabel, 452, 41);
  const hammerStyle = TEAM_STYLE[state.hammer];
  if (!inChallenge) drawHammerIcon(ctx, 372, 62, 0.9);
  ctx.fillStyle = hammerStyle.light;
  ctx.font = 'bold 16px system-ui, sans-serif';
  ctx.fillText(state.mode === 'tutorial'
    ? 'AIM · WEIGHT · SWEEP'
    : state.mode === 'daily' && state.daily
      ? state.daily.name.replace('Daily Draw — ', '').toUpperCase()
    : inChallenge
      ? CHALLENGES[state.challengeIndex || 0].name.toUpperCase()
      : `HAMMER: ${hammerStyle.name}`, 460, 70);

  drawTeamScore(ctx, 612, 'you', state);
  drawTeamScore(ctx, 772, 'rival', state);

  // Per-end line score, like the board at the end of a real sheet. Cells
  // shrink for 8-end matches; an extra-end column appears in overtime.
  const cols = Math.max(state.totalEnds, (state.endScores || []).length);
  const tableX = 928;
  const cellW = Math.min(52, (SHEET.width - tableX - 14) / cols);
  ctx.textAlign = 'left';
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.fillStyle = '#90caf9';
  ctx.fillText(inChallenge ? 'STARS' : 'ENDS', tableX, 23);
  for (let e = 0; e < cols; e++) {
    const x = tableX + 52 + e * cellW;
    if (x + cellW > SHEET.width - 6) break;
    const isCurrent = e + 1 === state.end;
    if (isCurrent) {
      ctx.fillStyle = 'rgba(242,183,5,0.16)';
      roundRect(ctx, x - 3, 8, cellW - 2, 72, 7);
      ctx.fill();
    }
    ctx.fillStyle = isCurrent ? '#f2b705' : '#7d97ab';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(e >= state.totalEnds ? 'OT' : String(e + 1), x + cellW / 2 - 2, 23);
    const line = (state.endScores || [])[e];
    ctx.font = 'bold 19px system-ui, sans-serif';
    ctx.fillStyle = TEAM_STYLE.you.light;
    ctx.fillText(line ? String(line.you) : '–', x + cellW / 2 - 2, 50);
    ctx.fillStyle = TEAM_STYLE.rival.light;
    ctx.fillText(line ? String(line.rival) : '–', x + cellW / 2 - 2, 76);
  }
}

function drawTeamScore(ctx, x, team, state) {
  const style = TEAM_STYLE[team];
  const isTurn = state.currentTeam === team
    && ['aim', 'aiWait', 'sliding'].includes(state.phase);
  if (isTurn) {
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    roundRect(ctx, x - 20, 8, 148, 72, 10);
    ctx.fill();
    ctx.strokeStyle = style.handle;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  // Mini stone badge.
  ctx.beginPath();
  ctx.arc(x, 33, 13, 0, Math.PI * 2);
  const badge = ctx.createRadialGradient(x - 4, 28, 2, x, 33, 13);
  badge.addColorStop(0, '#cfd8dc');
  badge.addColorStop(1, '#607d8b');
  ctx.fillStyle = badge;
  ctx.fill();
  ctx.fillStyle = style.handle;
  roundRect(ctx, x - 11, 29.5, 22, 7.5, 3.5);
  ctx.fill();
  if (style.pattern === 'stripes') {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    for (const dx of [-7, 0, 7]) {
      ctx.beginPath(); ctx.moveTo(x + dx - 2, 42); ctx.lineTo(x + dx + 2, 25); ctx.stroke();
    }
  } else if (style.pattern === 'dots') {
    ctx.fillStyle = '#ffffff';
    for (const [dx, dy] of [[-7, 27], [7, 27], [-7, 40], [7, 40]]) {
      ctx.beginPath(); ctx.arc(x + dx, dy, 1.9, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.fillText(style.name, x + 19, 40);
  ctx.font = 'bold 39px system-ui, sans-serif';
  ctx.fillText(String(state.score[team]), x + 19, 79);
  if (state.hammer === team) drawHammerIcon(ctx, x + 82, 64, 0.85);
  if (isTurn) {
    ctx.fillStyle = style.light;
    ctx.font = 'bold 10.5px system-ui, sans-serif';
    ctx.fillText('● THROWING', x + 58, 40);
  }
}

// ------------------------------------------------------------ control bar ---

function drawControlBar(ctx, state, timeMs, call) {
  const y = 628;
  const bar = ctx.createLinearGradient(0, y, 0, SHEET.height);
  bar.addColorStop(0, 'rgba(24,58,94,0.95)');
  bar.addColorStop(0.45, 'rgba(13,38,64,0.95)');
  bar.addColorStop(1, 'rgba(6,18,34,0.97)');
  ctx.fillStyle = bar;
  ctx.fillRect(0, y, SHEET.width, SHEET.height - y);
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  ctx.fillRect(0, y + 3, SHEET.width, 10);
  ctx.fillStyle = '#f2b705';
  ctx.fillRect(0, y, SHEET.width, 3);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText(state.message, 22, y + 34);
  ctx.fillStyle = '#a9c2d4';
  ctx.font = '14.5px system-ui, sans-serif';
  ctx.fillText(state.subMessage, 22, y + 59);
  // Key hints, always visible, bottom-left.
  ctx.fillStyle = '#5f7d94';
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText(`P pause · R restart · H help · V replay · M sound`
    + ` · N music ${state.musicOn === false ? 'off' : 'on'}`
    + ` · B colours${state.colourblind ? ' (blue/orange)' : ''}`
    + (state.phase === 'title'
      ? ' · C challenges · U championship · Y daily · T learn'
      : ''), 22, y + 82);

  if (['aim', 'sliding', 'aiWait', 'replay'].includes(state.phase)) {
    drawWeightMeter(ctx, state, 676, y + 20, 306, timeMs, call);
    drawTurnDial(ctx, state, 1032, y + 44, timeMs);
    drawStonesLeft(ctx, state, 1108, y + 14);
  }
}

function drawWeightMeter(ctx, state, x, y, w, timeMs, call) {
  ctx.textAlign = 'left';
  ctx.fillStyle = '#90caf9';
  ctx.font = 'bold 12.5px system-ui, sans-serif';
  const zoneName = call ? call.label
    : state.weight < 46 ? 'GUARD WEIGHT'
      : state.weight < 62 ? 'DRAW WEIGHT'
        : state.weight < 74 ? 'HIT WEIGHT' : 'TAKE-OUT WEIGHT';
  ctx.fillText(`WEIGHT — ${zoneName}`, x, y - 5);
  const zones = [
    [0, 34, '#546e7a', ''],
    [34, 46, '#2e7d32', 'GUARD'],
    [46, 62, '#1565c0', 'DRAW'],
    [62, 74, '#ef6c00', 'HIT'],
    [74, 100, '#c62828', 'TAKE-OUT'],
  ];
  // Track with gradient zones and a lit fill up to the current weight.
  ctx.save();
  roundRect(ctx, x, y + 3, w, 19, 9);
  ctx.clip();
  for (const [from, to, colour] of zones) {
    ctx.fillStyle = colour;
    ctx.globalAlpha = 0.45;
    ctx.fillRect(x + (from / 100) * w, y + 3, ((to - from) / 100) * w, 19);
  }
  ctx.globalAlpha = 1;
  const fillW = (state.weight / 100) * w;
  const fill = ctx.createLinearGradient(x, 0, x + w, 0);
  fill.addColorStop(0, '#43a047');
  fill.addColorStop(0.5, '#1e88e5');
  fill.addColorStop(0.75, '#fb8c00');
  fill.addColorStop(1, '#e53935');
  ctx.fillStyle = fill;
  ctx.fillRect(x, y + 3, fillW, 19);
  // Shimmer sweeping the lit portion while aiming.
  if (state.phase === 'aim') {
    const sx = x + ((timeMs / 9) % (fillW + 90)) - 45;
    const shimmer = ctx.createLinearGradient(sx - 34, 0, sx + 34, 0);
    shimmer.addColorStop(0, 'rgba(255,255,255,0)');
    shimmer.addColorStop(0.5, 'rgba(255,255,255,0.4)');
    shimmer.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = shimmer;
    ctx.fillRect(x, y + 3, fillW, 19);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.fillRect(x, y + 3, w, 6);
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1.2;
  roundRect(ctx, x, y + 3, w, 19, 9);
  ctx.stroke();
  ctx.font = 'bold 10.5px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (const [from, to, , label] of zones) {
    if (!label) continue;
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.fillText(label, x + ((from + to) / 200) * w, y + 16.5);
  }
  // Marker with a gentle pulse and the numeric weight.
  const markerX = x + (state.weight / 100) * w;
  const pulse = state.phase === 'aim' ? Math.sin(timeMs / 240) * 1.6 : 0;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(markerX, y + 25 + pulse * 0.3);
  ctx.lineTo(markerX - 8, y + 39);
  ctx.lineTo(markerX + 8, y + 39);
  ctx.closePath();
  ctx.fill();
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillText(String(Math.round(state.weight)), markerX, y + 57);
}

function drawTurnDial(ctx, state, cx, cy, timeMs) {
  ctx.textAlign = 'center';
  ctx.fillStyle = '#90caf9';
  ctx.font = 'bold 12.5px system-ui, sans-serif';
  ctx.fillText('TURN', cx, cy - 30);
  ctx.beginPath();
  ctx.arc(cx, cy, 21, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Curved arrow rotating the way the handle turns.
  const dir = state.spin > 0 ? 1 : -1;
  const base = (timeMs / 700) * dir;
  ctx.strokeStyle = TEAM_STYLE.you.light;
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, 13, base, base + dir * 4.2, dir < 0);
  ctx.stroke();
  const tipA = base + dir * 4.2;
  const tipX = cx + Math.cos(tipA) * 13;
  const tipY = cy + Math.sin(tipA) * 13;
  ctx.fillStyle = TEAM_STYLE.you.light;
  ctx.beginPath();
  ctx.arc(tipX, tipY, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 14px system-ui, sans-serif';
  ctx.fillText(dir > 0 ? 'IN ↷' : 'OUT ↶', cx, cy + 40);
}

function drawStonesLeft(ctx, state, x, y) {
  ctx.textAlign = 'left';
  ctx.fillStyle = '#90caf9';
  ctx.font = 'bold 12.5px system-ui, sans-serif';
  ctx.fillText('STONES LEFT', x, y + 8);
  const thrownBy = { you: 0, rival: 0 };
  for (let i = 0; i < Math.min(state.thrownCount, state.order.length); i++) {
    thrownBy[state.order[i]]++;
  }
  if (state.mode === 'challenge') {
    const ch = CHALLENGES[state.challengeIndex || 0];
    ctx.fillStyle = '#ffd54f';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText(`BEST ${'★'.repeat((state.challengeStars || {})[ch.id] || 0) || '—'}`, x, y + 54);
  }
  const rows = state.mode === 'challenge' ? [[0, 'you']] : [[0, 'you'], [1, 'rival']];
  for (const [row, team] of rows) {
    ctx.fillStyle = TEAM_STYLE[team].light;
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.fillText(team === 'you' ? 'YOU' : 'RIV', x, y + 30 + row * 24);
    for (let i = 0; i < state.stonesPerTeam; i++) {
      const cx = x + 42 + i * 19;
      const cy = y + 26 + row * 24;
      const thrown = i < thrownBy[team];
      ctx.beginPath();
      ctx.arc(cx, cy, 7.4, 0, Math.PI * 2);
      ctx.fillStyle = thrown ? '#2b3f52' : '#90a4ae';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 1;
      ctx.stroke();
      if (!thrown) {
        ctx.fillStyle = TEAM_STYLE[team].handle;
        roundRect(ctx, cx - 6, cy - 2.4, 12, 4.8, 2.4);
        ctx.fill();
      }
    }
  }
}


// Collision impact rings and floating call-outs ("CLACK!", "REMOVED!"):
// spawned by main.js on granite contact, expanding and fading here.
function drawEffects(ctx, state) {
  for (const fx of state.effects || []) {
    const frac = 1 - Math.max(0, fx.life) / (fx.maxLife || 1);
    const alpha = Math.max(0, 1 - frac);
    ctx.beginPath();
    ctx.arc(fx.x, fx.y, 12 + frac * (fx.radius || 54), 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(255,${190 - Math.round(frac * 60)},70,${alpha * 0.9})`;
    ctx.lineWidth = 4.5 * (1 - frac) + 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(fx.x, fx.y, 7 + frac * (fx.radius || 54) * 0.62, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(255,255,255,${alpha * 0.75})`;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    if (fx.text) {
      const rise = frac * 34;
      ctx.font = `bold ${19 + Math.round((fx.scale || 1) * 5)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 5;
      ctx.strokeStyle = `rgba(255,255,255,${alpha * 0.95})`;
      ctx.strokeText(fx.text, fx.x, fx.y - 30 - rise);
      ctx.fillStyle = `rgba(183,28,28,${alpha})`;
      ctx.fillText(fx.text, fx.x, fx.y - 30 - rise);
    }
  }
}

// While the rival skip reads the house: its intended line and ghost target
// stone, so you can see the shot being called before it is thrown.
function drawAiIndicator(ctx, state) {
  const plan = state.aiPlan;
  ctx.save();
  ctx.setLineDash([4, 9]);
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(242,183,5,0.75)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(SHEET.hackX, SHEET.centerY);
  ctx.quadraticCurveTo(
    (SHEET.hackX + plan.targetX) / 2,
    SHEET.centerY + plan.spin * 46,
    plan.targetX, plan.targetY ?? SHEET.teeY,
  );
  ctx.stroke();
  ctx.setLineDash([]);
  const ty = plan.targetY ?? SHEET.teeY;
  ctx.globalAlpha = 0.55;
  drawStone(ctx, { team: 'rival', x: plan.targetX, y: ty, angle: plan.spin, id: 995 });
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(plan.targetX, ty, SHEET.stoneRadius + 8, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(242,183,5,0.95)';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([6, 5]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.strokeText(`SKIP'S TARGET — ${plan.call.toUpperCase()}`,
    plan.targetX, ty - SHEET.stoneRadius - 18);
  ctx.fillStyle = '#8a6400';
  ctx.fillText(`SKIP'S TARGET — ${plan.call.toUpperCase()}`,
    plan.targetX, ty - SHEET.stoneRadius - 18);
  ctx.restore();
}

// Aim HUD: line, weight and turn in one glass panel by the hack, with the
// shot call — everything the thrower is deciding, in one glance.
function drawAimHud(ctx, state, call) {
  const x = SHEET.iceLeft + 16;
  const y = SHEET.iceBottom - 138;
  const w = 258;
  const h = 122;
  ctx.save();
  ctx.shadowColor = 'rgba(10,35,60,0.35)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  const glass = ctx.createLinearGradient(x, y, x, y + h);
  glass.addColorStop(0, 'rgba(16,44,74,0.88)');
  glass.addColorStop(1, 'rgba(8,24,42,0.90)');
  ctx.fillStyle = glass;
  roundRect(ctx, x, y, w, h, 14);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 1.4;
  roundRect(ctx, x, y, w, h, 14);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.13)';
  roundRect(ctx, x + 3, y + 3, w - 6, 26, 11);
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd54f';
  ctx.font = 'bold 14.5px system-ui, sans-serif';
  ctx.fillText(call ? call.label : 'CALL YOUR SHOT', x + 16, y + 24);

  // Line: aim angle as degrees off centre, with a miniature sheet arrow.
  const deg = (state.aimAngle * 180 / Math.PI).toFixed(1);
  ctx.fillStyle = '#90caf9';
  ctx.font = 'bold 11.5px system-ui, sans-serif';
  ctx.fillText('LINE', x + 16, y + 50);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 16px system-ui, sans-serif';
  ctx.fillText(`${deg > 0 ? '+' : ''}${deg}°`, x + 58, y + 51);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + 118, y + 46);
  ctx.lineTo(x + 168, y + 46);
  ctx.stroke();
  ctx.strokeStyle = TEAM_STYLE.you.light;
  ctx.beginPath();
  ctx.moveTo(x + 118, y + 46);
  ctx.lineTo(x + 118 + Math.cos(state.aimAngle) * 50,
    y + 46 + Math.sin(state.aimAngle) * 50);
  ctx.stroke();

  // Weight mini-meter.
  ctx.fillStyle = '#90caf9';
  ctx.font = 'bold 11.5px system-ui, sans-serif';
  ctx.fillText('WEIGHT', x + 16, y + 76);
  const meterX = x + 76;
  const meterW = 132;
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  roundRect(ctx, meterX, y + 64, meterW, 13, 6.5);
  ctx.fill();
  const fill = ctx.createLinearGradient(meterX, 0, meterX + meterW, 0);
  fill.addColorStop(0, '#43a047');
  fill.addColorStop(0.55, '#1e88e5');
  fill.addColorStop(1, '#e53935');
  ctx.fillStyle = fill;
  roundRect(ctx, meterX, y + 64, (state.weight / 100) * meterW, 13, 6.5);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 16px system-ui, sans-serif';
  ctx.fillText(String(Math.round(state.weight)), meterX + meterW + 10, y + 77);

  // Turn.
  ctx.fillStyle = '#90caf9';
  ctx.font = 'bold 11.5px system-ui, sans-serif';
  ctx.fillText('TURN', x + 16, y + 104);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 16px system-ui, sans-serif';
  ctx.fillText(state.spin > 0 ? 'IN ↷ curls down' : 'OUT ↶ curls up', x + 58, y + 105);
  ctx.restore();
}

// ----------------------------------------------------------------- panels ---

function panel(ctx, w, h) {
  const x = (SHEET.width - w) / 2;
  const y = (SHEET.height - h) / 2 - 8;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 10;
  const fill = ctx.createLinearGradient(0, y, 0, y + h);
  fill.addColorStop(0, 'rgba(13,38,64,0.95)');
  fill.addColorStop(1, 'rgba(6,20,36,0.95)');
  ctx.fillStyle = fill;
  roundRect(ctx, x, y, w, h, 18);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = '#f2b705';
  ctx.lineWidth = 3;
  roundRect(ctx, x, y, w, h, 18);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1.2;
  roundRect(ctx, x + 7, y + 7, w - 14, h - 14, 13);
  ctx.stroke();
  return { x, y };
}

function statsLines(state) {
  const stats = state.stats;
  if (!stats) return [];
  const fmt = (team) => {
    const side = stats[team];
    const rate = hitRate(side);
    const best = Number.isFinite(side.bestDist)
      ? `best: ${side.bestLabel.toLowerCase()} ${describeDistance(side.bestDist)}`
      : 'best: —';
    return `${TEAM_STYLE[team].name}: ${rate === null ? '—' : `${rate}%`} shots made`
      + ` · take-outs ${side.takeoutsMade}/${side.takeouts} · ${best}`;
  };
  return [fmt('you'), fmt('rival')];
}

function drawTitlePanel(ctx, state, timeMs) {
  const { x, y } = panel(ctx, 700, 492);
  const cx = SHEET.width / 2;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 54px system-ui, sans-serif';
  ctx.fillText('BUTTON & BRUSH', cx, y + 72);
  ctx.fillStyle = '#f2b705';
  ctx.font = 'bold 19px system-ui, sans-serif';
  ctx.fillText('A  G A M E  O F  C U R L I N G', cx, y + 104);

  // Difficulty selector: three chips, the chosen one lit gold.
  const diffs = [
    ['amateur', 'AMATEUR', 'a friendly club night'],
    ['club', 'CLUB', 'a proper skip'],
    ['pro', 'PRO', 'tour-level precision'],
  ];
  diffs.forEach(([key, label, desc], i) => {
    const bx = x + 52 + i * 204;
    const selected = (state.difficulty || 'club') === key;
    ctx.fillStyle = selected ? 'rgba(242,183,5,0.22)' : 'rgba(255,255,255,0.06)';
    roundRect(ctx, bx, y + 128, 188, 62, 12);
    ctx.fill();
    ctx.strokeStyle = selected ? '#f2b705' : 'rgba(255,255,255,0.25)';
    ctx.lineWidth = selected ? 2.6 : 1.4;
    ctx.stroke();
    ctx.fillStyle = selected ? '#ffd54f' : '#ffffff';
    ctx.font = 'bold 19px system-ui, sans-serif';
    ctx.fillText(label, bx + 94, y + 156);
    ctx.fillStyle = '#a9c2d4';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(desc, bx + 94, y + 178);
  });
  ctx.fillStyle = '#a9c2d4';
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillText(`A / D — difficulty        E — match length: ${state.totalEnds} ends`
    + (state.totalEnds === 4 ? ' (tied? extra end decides)' : ''), cx, y + 218);

  ctx.fillStyle = '#cfd8dc';
  ctx.font = '16px system-ui, sans-serif';
  const lines = [
    '6 stones each per end · you hold the hammer first',
    'Mouse aims · W/S weight · A/D turn · click delivers, hold to sweep',
    'Q / E fine aim · 1/2/3 guard/draw/take-out weight · H full help',
    'C — Endgame Challenges · T — learn in three hands-on steps',
    'U — Sheet 3 Championship: climb five skips, bank season points',
    'Y — Daily Draw: today’s seeded rescue, same sheet for everyone',
  ];
  lines.forEach((line, i) => ctx.fillText(line, cx, y + 248 + i * 25));
  // Season + daily status, so progress is visible before you throw.
  const season = state.tournament;
  const dailyStars = state.dailyResults && state.daily
    ? state.dailyResults[state.daily.dateKey] : undefined;
  ctx.font = 'bold 14px system-ui, sans-serif';
  ctx.fillStyle = '#ffd54f';
  ctx.fillText(season
    ? `Season: ${season.points} pts · ${season.wins}W–${season.losses}L`
      + ` · next: ${currentOpponent(season).name}`
      + (season.titles ? ` · titles: ${season.titles}` : '')
      + (dailyStars !== undefined ? ` · daily: ${'★'.repeat(dailyStars)}${'☆'.repeat(3 - dailyStars)}` : ' · daily unplayed')
    : 'Leave the title still and the sheet demos itself', cx, y + 408);
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillStyle = '#90caf9';
  ctx.fillText(`N — music ${state.musicOn === false ? 'off' : 'on'}`
    + `        B — colours: ${state.colourblind ? 'blue stripes / orange dots' : 'red / gold'}`
    + '        M — sound', cx, y + 432);

  const pulse = 0.75 + Math.sin(timeMs / 380) * 0.25;
  ctx.globalAlpha = pulse;
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillText('Click or press Enter to play', cx, y + 462);
  ctx.globalAlpha = 1;
}

function drawEndPanel(ctx, state) {
  const { y } = panel(ctx, 640, 400);
  const cx = SHEET.width / 2;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 38px system-ui, sans-serif';
  ctx.fillText(state.end > state.totalEnds ? 'EXTRA END COMPLETE' : `END ${state.end} COMPLETE`, cx, y + 58);
  ctx.fillStyle = '#f2b705';
  ctx.font = 'bold 25px system-ui, sans-serif';
  ctx.fillText(state.message, cx, y + 100);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.fillText(`You ${state.score.you} — ${state.score.rival} Rival`, cx, y + 142);

  // Shot-by-shot log of the end: every call, made or missed.
  const log = state.endShotLog || [];
  if (log.length > 0) {
    ctx.fillStyle = '#90caf9';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillText('SHOTS THIS END', cx, y + 176);
    log.slice(0, 12).forEach((shot, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const lx = cx - 292 + col * 300;
      const ly = y + 200 + row * 24;
      ctx.beginPath();
      ctx.arc(lx + 8, ly - 4, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#90a4ae';
      ctx.fill();
      ctx.fillStyle = TEAM_STYLE[shot.team].handle;
      roundRect(ctx, lx + 2.5, ly - 6.5, 11, 5, 2.5);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.fillStyle = shot.made ? '#a5d6a7' : '#90a4ae';
      ctx.font = '14px system-ui, sans-serif';
      ctx.fillText(`${shot.made ? '✓' : '✗'} ${shot.label.toLowerCase()}`, lx + 22, ly);
      ctx.textAlign = 'center';
    });
  }
  ctx.fillStyle = '#cfd8dc';
  ctx.font = '15px system-ui, sans-serif';
  statsLines(state).forEach((line, i) => ctx.fillText(line, cx, y + 336 + i * 22));
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 19px system-ui, sans-serif';
  const tied = state.score.you === state.score.rival;
  ctx.fillText(state.end >= state.totalEnds && !tied
    ? 'Click for the final result'
    : state.end >= state.totalEnds
      ? 'Tied — click for the extra end'
      : 'Click for the next end', cx, y + 384);
}

function drawTrophy(ctx, cx, cy, scale) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  const gold = ctx.createLinearGradient(-30, -34, 30, 30);
  gold.addColorStop(0, '#ffe082');
  gold.addColorStop(0.55, '#f2b705');
  gold.addColorStop(1, '#b8860b');
  ctx.fillStyle = gold;
  // Cup bowl and handles.
  ctx.beginPath();
  ctx.moveTo(-28, -34);
  ctx.lineTo(28, -34);
  ctx.quadraticCurveTo(26, 2, 8, 12);
  ctx.lineTo(-8, 12);
  ctx.quadraticCurveTo(-26, 2, -28, -34);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#f2b705';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(-32, -22, 11, Math.PI * 0.4, Math.PI * 1.5); ctx.stroke();
  ctx.beginPath(); ctx.arc(32, -22, 11, Math.PI * 1.5, Math.PI * 0.6); ctx.stroke();
  ctx.fillRect(-4, 12, 8, 12);
  ctx.fillRect(-16, 24, 32, 7);
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.beginPath();
  ctx.ellipse(-12, -20, 6, 13, 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawGameOverPanel(ctx, state, timeMs) {
  const inTournament = state.mode === 'tournament' && state.tournament;
  const { x, y } = panel(ctx, inTournament ? 720 : 640, inTournament ? 520 : 392);
  const cx = SHEET.width / 2;
  const won = state.score.you > state.score.rival;
  ctx.textAlign = 'center';
  if (won) drawTrophy(ctx, cx, y + 58 + Math.sin(timeMs / 500) * 3, 0.9);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 42px system-ui, sans-serif';
  const champion = inTournament
    && state.tournament.lastResult
    && state.tournament.lastResult.outcome === 'champion';
  ctx.fillText(champion ? 'CHAMPION OF SHEET 3!'
    : won ? 'YOU WIN THE MATCH!' : 'RIVAL WINS', cx, y + (won ? 128 : 76));
  ctx.fillStyle = '#f2b705';
  ctx.font = 'bold 32px system-ui, sans-serif';
  ctx.fillText(`You ${state.score.you} — ${state.score.rival} Rival`, cx, y + (won ? 168 : 122));
  ctx.fillStyle = '#cfd8dc';
  ctx.font = '16px system-ui, sans-serif';
  ctx.fillText(inTournament
    ? tournamentHeadline(state.tournament)
    : won ? 'The button was yours. Good curling!'
      : 'The hammer tells in the end. Rematch?', cx, y + (won ? 198 : 154));

  if (inTournament) {
    drawTournamentLadder(ctx, state, x, y + 222);
    const season = state.tournament;
    const result = season.lastResult;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd54f';
    ctx.font = 'bold 17px system-ui, sans-serif';
    ctx.fillText(`Season points: ${season.points}`
      + (result ? `  (+${result.pointsEarned} this match)` : '')
      + ` · ${season.wins}W–${season.losses}L · streak ${season.streak}`
      + (season.titles ? ` · titles ${season.titles}` : ''), cx, y + 448);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillText(`Click for the next rung: ${currentOpponent(season).name} · Esc title`,
      cx, y + 486);
    return;
  }

  ctx.font = '15px system-ui, sans-serif';
  statsLines(state).forEach((line, i) => ctx.fillText(line, cx, y + (won ? 238 : 196) + i * 23));
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.fillText('Click or press Enter for a rematch', cx, y + 364);
}

// The five championship rungs as a ladder: cleared rungs ticked, the
// next opponent lit gold, the rest dimmed — progression at a glance.
function drawTournamentLadder(ctx, state, panelX, topY) {
  const season = state.tournament;
  const rowW = 600;
  const rowX = SHEET.width / 2 - rowW / 2;
  void panelX;
  [...TOURNAMENT_LADDER].reverse().forEach((rung, i) => {
    const rungIndex = TOURNAMENT_LADDER.length - 1 - i;
    const ry = topY + i * 42;
    const isNext = rungIndex === season.rung;
    const cleared = rungIndex < season.rung
      || (season.titles > 0 && rungIndex === TOURNAMENT_LADDER.length - 1);
    ctx.fillStyle = isNext ? 'rgba(242,183,5,0.22)'
      : cleared ? 'rgba(46,125,50,0.28)' : 'rgba(255,255,255,0.05)';
    roundRect(ctx, rowX, ry, rowW, 36, 9);
    ctx.fill();
    ctx.strokeStyle = isNext ? '#f2b705' : 'rgba(255,255,255,0.20)';
    ctx.lineWidth = isNext ? 2.4 : 1.2;
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = isNext ? '#ffd54f' : '#ffffff';
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.fillText(`${cleared ? '✓' : isNext ? '▶' : '·'}  ${rung.name}`, rowX + 18, ry + 24);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#a9c2d4';
    ctx.font = '14px system-ui, sans-serif';
    ctx.fillText(`${rung.ends} ends · ${DIFFICULTY_LABELS[rung.difficulty]} · ${rung.winPoints} pts`,
      rowX + rowW - 18, ry + 24);
  });
}

function drawPauseOverlay(ctx) {
  ctx.fillStyle = 'rgba(4,14,26,0.62)';
  ctx.fillRect(0, 0, SHEET.width, SHEET.height);
  const { y } = panel(ctx, 440, 220);
  const cx = SHEET.width / 2;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 42px system-ui, sans-serif';
  ctx.fillText('PAUSED', cx, y + 74);
  ctx.fillStyle = '#cfd8dc';
  ctx.font = '17px system-ui, sans-serif';
  ctx.fillText('P or Esc — resume', cx, y + 122);
  ctx.fillText('R — restart match · H — help · M — sound', cx, y + 152);
  ctx.fillText('The ice will wait. It is very patient.', cx, y + 188);
}

function drawTutorialOverlay(ctx) {
  ctx.fillStyle = 'rgba(4,14,26,0.55)';
  ctx.fillRect(0, 0, SHEET.width, SHEET.height);
  const { x, y } = panel(ctx, 760, 556);
  const cx = SHEET.width / 2;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 36px system-ui, sans-serif';
  ctx.fillText('HOW TO CURL', cx, y + 56);
  ctx.fillStyle = '#f2b705';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillText('SHEET 3 · BUTTON & BRUSH CURLING CLUB', cx, y + 84);

  const rows = [
    ['AIM', 'Mouse sets the line. Dots preview the real curling path;'],
    ['', 'the ghost stone is where it rests, CONTACT rings what you hit.'],
    ['WEIGHT', 'W/S or wheel. Guard ≈ 40 · draw ≈ 52 · take-out ≈ 82 (keys 1/2/3).'],
    ['TURN', 'A/D picks in-turn (curls down) or out-turn (curls up). Q/E fine aim.'],
    ['DELIVER', 'Click or Space. Then hold mouse / Space to sweep: sweeping'],
    ['', 'carries the stone farther and straightens its curl.'],
    ['SCORE', 'Closest stone to the button scores 1 per stone nearer than'],
    ['', 'the rival’s best. Hammer (last stone) passes to whoever did not score.'],
    ['RULES', 'Short of the hog line untouched — stone removed. Past the'],
    ['', 'back line or off the sides — out of play. Tied match? Extra end.'],
    ['FGZ', 'First five stones: guards between hog and tee, outside the'],
    ['', 'house, are protected. Knock one out and it is restored,'],
    ['', 'your stone removed. From stone six, peel away.'],
    ['KEYS', 'P pause · R restart · V replay · M sound · N music · B colours'],
    ['', 'Title: C challenges · U championship · Y daily · T learn · H close'],
  ];
  rows.forEach(([head, text], i) => {
    const ly = y + 122 + i * 29;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffd54f';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillText(head, x + 56, ly);
    ctx.fillStyle = '#e3edf5';
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText(text, x + 168, ly);
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 19px system-ui, sans-serif';
  ctx.fillText('H or click to close', cx, y + 528);
}

// --------------------------------------------------------------- minimap --
// Whole-sheet inset, top-left under the scoreboard (house cam owns the
// top-right, aim HUD the bottom-left). Shows hog/tee lines, the house,
// every live stone in the current palette, and the travelling stone
// ringed with its line so far.
function drawMinimap(ctx, state) {
  if (['title', 'challengeList'].includes(state.phase)) return;
  const x = 16;
  const y = 98;
  const w = 304;
  const h = 132;
  const labelH = 20;
  const pad = 8;
  const mapX = x + pad;
  const mapY = y + labelH + 4;
  const mapW = w - pad * 2;
  const mapH = h - labelH - 12;
  const sx = (px) => mapX + ((px - SHEET.iceLeft) / (SHEET.iceRight - SHEET.iceLeft)) * mapW;
  const sy = (py) => mapY + ((py - SHEET.iceTop) / (SHEET.iceBottom - SHEET.iceTop)) * mapH;
  const scaleX = mapW / (SHEET.iceRight - SHEET.iceLeft);

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = 'rgba(10,28,48,0.92)';
  roundRect(ctx, x, y, w, h, 10);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1.4;
  roundRect(ctx, x, y, w, h, 10);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 11.5px system-ui, sans-serif';
  ctx.fillText('SHEET MAP', x + 10, y + 15);
  const fgzThrow = state.phase === 'sliding' ? state.thrownCount : state.thrownCount + 1;
  const fgzLive = state.mode !== 'challenge'
    && fgzThrow >= 1 && fgzThrow <= FGZ_PROTECTED_THROWS
    && ['aim', 'aiWait', 'sliding'].includes(state.phase);
  if (fgzLive) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffd54f';
    ctx.fillText(`FGZ · guards protected · stone ${fgzThrow}/${FGZ_PROTECTED_THROWS}`,
      x + w - 10, y + 15);
  }

  // Ice, lines, house.
  const ice = ctx.createLinearGradient(mapX, mapY, mapX + mapW, mapY + mapH);
  ice.addColorStop(0, '#dceef8');
  ice.addColorStop(1, '#bcd9ee');
  ctx.fillStyle = ice;
  roundRect(ctx, mapX, mapY, mapW, mapH, 5);
  ctx.fill();
  ctx.save();
  roundRect(ctx, mapX, mapY, mapW, mapH, 5);
  ctx.clip();
  ctx.strokeStyle = 'rgba(21,101,192,0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(mapX, sy(SHEET.centerY));
  ctx.lineTo(mapX + mapW, sy(SHEET.centerY));
  ctx.stroke();
  for (const [lx, colour, width] of [[SHEET.hogX, '#c62828', 2.4],
    [SHEET.teeX, 'rgba(21,101,192,0.7)', 1.4], [SHEET.backX, 'rgba(21,101,192,0.5)', 1.2]]) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(sx(lx), mapY);
    ctx.lineTo(sx(lx), mapY + mapH);
    ctx.stroke();
  }
  for (const [r, colour] of [[SHEET.houseRadius, '#1565c0'],
    [SHEET.houseRadius * 0.66, '#ffffff'], [SHEET.houseRadius * 0.36, '#c62828'],
    [SHEET.houseRadius * 0.13, '#ffffff']]) {
    ctx.beginPath();
    ctx.ellipse(sx(SHEET.teeX), sy(SHEET.teeY), r * scaleX,
      r * (mapH / (SHEET.iceBottom - SHEET.iceTop)), 0, 0, Math.PI * 2);
    ctx.fillStyle = colour;
    ctx.fill();
  }
  // Travelling stone's line so far.
  if (state.phase === 'sliding' && state.trajectory && state.trajectory.length > 1) {
    ctx.strokeStyle = 'rgba(38,50,56,0.55)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    state.trajectory.forEach((pt, i) => {
      if (i === 0) ctx.moveTo(sx(pt.x), sy(pt.y));
      else ctx.lineTo(sx(pt.x), sy(pt.y));
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }
  for (const stone of state.stones) {
    if (!stone.live) continue;
    const style = TEAM_STYLE[stone.team];
    const cx = sx(stone.x);
    const cy = sy(stone.y);
    ctx.beginPath();
    ctx.arc(cx, cy, 4.6, 0, Math.PI * 2);
    ctx.fillStyle = '#eceff1';
    ctx.fill();
    ctx.strokeStyle = '#37474f';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 3.1, 0, Math.PI * 2);
    ctx.fillStyle = style.handle;
    ctx.fill();
    if (style.pattern === 'stripes') {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(cx - 2.6, cy + 2.6); ctx.lineTo(cx + 2.6, cy - 2.6); ctx.stroke();
    } else if (style.pattern === 'dots') {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(cx, cy, 1.3, 0, Math.PI * 2); ctx.fill();
    }
    if (state.activeStone && stone.id === state.activeStone.id
      && state.phase === 'sliding') {
      ctx.beginPath();
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.strokeStyle = '#263238';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
  }
  ctx.restore();
  ctx.restore();
}

// ------------------------------------------------------------- challenges --
function wrapCentred(ctx, text, cx, y, maxWidth, lineHeight) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = trial;
    }
  }
  if (line) lines.push(line);
  lines.forEach((l, i) => ctx.fillText(l, cx, y + i * lineHeight));
}

function starRow(ctx, cx, y, earned, size = 17) {
  ctx.textAlign = 'center';
  ctx.font = `bold ${size}px system-ui, sans-serif`;
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i < earned ? '#ffd54f' : 'rgba(255,255,255,0.22)';
    ctx.fillText('★', cx + (i - 1) * (size + 5), y);
  }
}

function drawChallengeList(ctx, state) {
  const { x, y } = panel(ctx, 780, 540);
  const cx = SHEET.width / 2;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.fillText('ENDGAME CHALLENGES', cx, y + 58);
  ctx.fillStyle = '#f2b705';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillText('S I X   L A S T - E N D   R E S C U E S   ·   S T A R - R A T E D', cx, y + 86);

  const stars = state.challengeStars || {};
  CHALLENGES.forEach((ch, i) => {
    const ry = y + 106 + i * 62;
    const selected = (state.challengeIndex || 0) === i;
    ctx.fillStyle = selected ? 'rgba(242,183,5,0.20)' : 'rgba(255,255,255,0.05)';
    roundRect(ctx, x + 36, ry, 708, 54, 12);
    ctx.fill();
    ctx.strokeStyle = selected ? '#f2b705' : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = selected ? 2.6 : 1.3;
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = selected ? '#ffd54f' : '#ffffff';
    ctx.font = 'bold 19px system-ui, sans-serif';
    ctx.fillText(`${i + 1}. ${ch.name}`, x + 58, ry + 24);
    ctx.fillStyle = '#a9c2d4';
    ctx.font = '13.5px system-ui, sans-serif';
    ctx.fillText(`${ch.goalText} · ${ch.playerStones} stone${ch.playerStones > 1 ? 's' : ''}`,
      x + 58, ry + 44);
    starRow(ctx, x + 780 - 92, ry + 35, stars[ch.id] || 0, 19);
  });

  ctx.textAlign = 'center';
  ctx.fillStyle = '#cfd8dc';
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillText('↑ / ↓ choose · Enter or 1–6 play · Esc back to title', cx, y + 516);
}

function drawChallengeDone(ctx, state) {
  const { y } = panel(ctx, 640, 380);
  const cx = SHEET.width / 2;
  const isDaily = state.mode === 'daily' && state.daily;
  const ch = isDaily ? state.daily : CHALLENGES[state.challengeIndex || 0];
  const result = state.challengeResult || { stars: 0, headline: '', detail: '' };
  ctx.textAlign = 'center';
  ctx.fillStyle = '#90caf9';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillText(isDaily
    ? `${ch.name.toUpperCase()} · ${ch.dateKey}`
    : `CHALLENGE ${(state.challengeIndex || 0) + 1} · ${ch.name.toUpperCase()}`, cx, y + 52);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.fillText(result.headline, cx, y + 102);
  starRow(ctx, cx, y + 152, result.stars, 34);
  ctx.fillStyle = '#cfd8dc';
  ctx.font = '16.5px system-ui, sans-serif';
  ctx.fillText(result.detail, cx, y + 196);
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillStyle = '#a9c2d4';
  wrapCentred(ctx, ch.brief, cx, y + 224, 540, 21);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 18px system-ui, sans-serif';
  const last = (state.challengeIndex || 0) >= CHALLENGES.length - 1;
  ctx.fillText(isDaily
    ? 'R retry today’s draw · Enter championship · Esc title'
    : `R retry · Enter ${last ? 'back to list' : 'next challenge'} · L list · Esc title`,
  cx, y + 300);
  ctx.fillStyle = '#ffd54f';
  ctx.font = 'bold 15px system-ui, sans-serif';
  if (isDaily) {
    const streak = state.dailyStreakCount || 0;
    ctx.fillText(`Daily streak: ${streak} day${streak === 1 ? '' : 's'}`
      + ' · a new sheet at midnight', cx, y + 338);
  } else {
    const total = Object.values(state.challengeStars || {})
      .reduce((sum, n) => sum + (n || 0), 0);
    ctx.fillText(`Total stars: ${total} / ${CHALLENGES.length * 3}`, cx, y + 338);
  }
}

function drawTutorialDonePanel(ctx, state) {
  const { y } = panel(ctx, 640, 300);
  const cx = SHEET.width / 2;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd54f';
  ctx.font = 'bold 16px system-ui, sans-serif';
  ctx.fillText('✓ AIM   ✓ WEIGHT   ✓ SWEEP', cx, y + 58);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.fillText('YOU CAN CURL', cx, y + 112);
  ctx.fillStyle = '#cfd8dc';
  ctx.font = '17px system-ui, sans-serif';
  wrapCentred(ctx, state.tutorial ? state.tutorial.message : '', cx, y + 152, 540, 24);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText('Click for a match · R practise again · Esc title', cx, y + 252);
}

// ------------------------------------------------------- mode banners ---
// One centred banner under the scoreboard tells the player which game
// they are in: championship rung + season points, today's daily goal,
// the tutorial checklist, or the attract-demo caption. The sheet map
// owns the top-left and the house cam the top-right, so the banner
// stays in the middle where the ice is usually empty.
function bannerPill(ctx, cx, y, text, fill, fg = '#ffffff') {
  ctx.font = 'bold 15px system-ui, sans-serif';
  const w = ctx.measureText(text).width + 36;
  ctx.fillStyle = fill;
  roundRect(ctx, cx - w / 2, y, w, 34, 17);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.fillText(text, cx, y + 23);
  return w;
}

function drawModeBanner(ctx, state, timeMs) {
  // Panels own the centre in these phases; a banner would ghost through.
  if (['title', 'challengeList', 'challengeDone', 'endScore', 'gameOver',
    'tutorialDone'].includes(state.phase)) return;
  const cx = SHEET.width / 2;
  const y = 98;
  if (state.mode === 'tutorial' && state.tutorial) {
    // Three-step checklist: done steps ticked green, current lit gold.
    const rows = tutorialChecklist(state.tutorial);
    const pillW = 168;
    const totalW = pillW * 3 + 24;
    rows.forEach((row, i) => {
      const px = cx - totalW / 2 + i * (pillW + 12);
      const fill = row.status === 'done' ? 'rgba(46,125,50,0.92)'
        : row.status === 'current' ? 'rgba(242,183,5,0.95)' : 'rgba(13,38,64,0.88)';
      ctx.fillStyle = fill;
      roundRect(ctx, px, y, pillW, 36, 18);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.fillStyle = row.status === 'current' ? '#263238' : '#ffffff';
      ctx.font = 'bold 16px system-ui, sans-serif';
      ctx.textAlign = 'center';
      const mark = row.status === 'done' ? '✓ ' : row.status === 'current' ? '▶ ' : '';
      ctx.fillText(mark + row.title, px + pillW / 2, y + 24);
    });
    return;
  }
  if (state.mode === 'demo') {
    const pulse = 0.82 + Math.sin(timeMs / 420) * 0.18;
    ctx.save();
    ctx.globalAlpha = pulse;
    bannerPill(ctx, cx, y,
      'ATTRACT DEMO — press any key or click to play',
      'rgba(106,27,154,0.92)');
    ctx.restore();
    return;
  }
  if (['title', 'challengeList'].includes(state.phase)) return;
  if (state.mode === 'tournament' && state.tournament) {
    const season = state.tournament;
    bannerPill(ctx, cx, y,
      `CHAMPIONSHIP · vs ${currentOpponent(season).name}`
      + ` · season ${season.points} pts · streak ${season.streak}`,
      'rgba(13,38,64,0.90)', '#ffd54f');
  } else if (state.mode === 'daily' && state.daily) {
    bannerPill(ctx, cx, y,
      `${state.daily.name} · ${state.daily.goalText}`,
      'rgba(13,38,64,0.90)', '#ffd54f');
  }
}

// ------------------------------------------------- slow-mo close-up ---
// Letterboxed magnified replay around the contact point: house rings
// and stones redrawn at REPLAY_ZOOM from the recorded frames, impact
// ring blooming as the source clock crosses the hit, quarter-speed
// badge and progress bar. Scoreboard and control bar stay visible so
// the match context (end, hammer, score) never leaves the screen.
function drawSlowMoReplay(ctx, state, timeMs) {
  const replay = state.slowMo;
  // Staged screenshots freeze the close-up at the contact frame.
  const clock = replayClock(replay, replay.frozenAtMs ?? timeMs);
  const frame = replayFrameAt(replay, clock.sourceMs);
  const view = { x: 170, y: 104, w: 940, h: 500 };
  const cam = replayCamera(replay, {
    width: view.w, height: view.h,
    sheetWidth: SHEET.width, sheetHeight: SHEET.height,
  });
  const toView = (px, py) => ({
    x: view.x + view.w / 2 + (px - cam.focusX) * cam.zoom,
    y: view.y + view.h / 2 + (py - cam.focusY) * cam.zoom,
  });

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 12;
  ctx.fillStyle = '#0a1c30';
  roundRect(ctx, view.x, view.y, view.w, view.h, 16);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = '#f2b705';
  ctx.lineWidth = 3;
  roundRect(ctx, view.x, view.y, view.w, view.h, 16);
  ctx.stroke();

  ctx.save();
  roundRect(ctx, view.x + 3, view.y + 3, view.w - 6, view.h - 6, 13);
  ctx.clip();
  // Magnified ice.
  const ice = ctx.createLinearGradient(0, view.y, 0, view.y + view.h);
  ice.addColorStop(0, '#e8f3fa');
  ice.addColorStop(0.55, '#d7e9f4');
  ice.addColorStop(1, '#c3dcee');
  ctx.fillStyle = ice;
  ctx.fillRect(view.x, view.y, view.w, view.h);
  // House rings at close-up scale.
  const tee = toView(SHEET.teeX, SHEET.teeY);
  const rings = [
    [SHEET.houseRadius, '#1565c0'],
    [SHEET.houseRadius * 0.66, '#ffffff'],
    [SHEET.houseRadius * 0.4, '#c62828'],
    [SHEET.houseRadius * 0.16, '#ffffff'],
  ];
  for (const [radius, colour] of rings) {
    ctx.beginPath();
    ctx.arc(tee.x, tee.y, radius * cam.zoom, 0, Math.PI * 2);
    ctx.fillStyle = colour;
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(21,101,192,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(view.x, tee.y);
  ctx.lineTo(view.x + view.w, tee.y);
  ctx.stroke();
  // Hog line if it falls in frame.
  const hog = toView(SHEET.hogX, SHEET.teeY);
  if (hog.x > view.x && hog.x < view.x + view.w) {
    ctx.strokeStyle = 'rgba(198,40,40,0.7)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(hog.x, view.y);
    ctx.lineTo(hog.x, view.y + view.h);
    ctx.stroke();
  }
  // Stones from the recorded frame, drawn big by the same stone painter
  // through a transform (drawStone works in sheet coordinates).
  ctx.translate(view.x + view.w / 2 - cam.focusX * cam.zoom,
    view.y + view.h / 2 - cam.focusY * cam.zoom);
  ctx.scale(cam.zoom, cam.zoom);
  for (const stone of frame.stones) drawStone(ctx, stone);
  ctx.restore();

  // Impact ring: blooms for a beat after the source clock passes the hit.
  const sinceHit = clock.sourceMs - replay.impact.tMs;
  if (sinceHit >= -120 && sinceHit < 620) {
    const at = toView(replay.impact.x, replay.impact.y);
    const frac = Math.max(0, (sinceHit + 120) / 740);
    ctx.beginPath();
    ctx.arc(at.x, at.y, 26 + frac * 120, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(230,126,34,${0.95 * (1 - frac)})`;
    ctx.lineWidth = 6 - frac * 3;
    ctx.stroke();
    if (sinceHit >= 0 && sinceHit < 420) {
      ctx.font = 'bold 30px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.strokeText('CLACK!', at.x, at.y - 64);
      ctx.fillStyle = '#b95c00';
      ctx.fillText('CLACK!', at.x, at.y - 64);
    }
  }

  // Letterbox bars + badges.
  ctx.fillStyle = 'rgba(4,14,26,0.88)';
  ctx.fillRect(view.x, view.y, view.w, 46);
  ctx.fillRect(view.x, view.y + view.h - 40, view.w, 40);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd54f';
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.fillText(`▶ SLOW-MO REPLAY · ${replay.label}`, view.x + 22, view.y + 32);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.fillText('×0.25 SPEED', view.x + view.w - 22, view.y + 32);
  // Progress bar along the bottom letterbox.
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  roundRect(ctx, view.x + 22, view.y + view.h - 26, view.w - 220, 9, 4.5);
  ctx.fill();
  ctx.fillStyle = '#f2b705';
  roundRect(ctx, view.x + 22, view.y + view.h - 26,
    Math.max(9, (view.w - 220) * clock.progress), 9, 4.5);
  ctx.fill();
  ctx.textAlign = 'right';
  ctx.fillStyle = '#a9c2d4';
  ctx.font = 'bold 14px system-ui, sans-serif';
  ctx.fillText('any key skips', view.x + view.w - 22, view.y + view.h - 15);
}
