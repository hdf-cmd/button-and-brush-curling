// render.js — draws the whole rink on canvas: pebbled ice, the house,
// handled stones, brush trail, aim guide, and a sport-style scoreboard.

import { SHEET, previewRestingPoint } from './physics.js';
import { countStones } from './scoring.js';

export const TEAM_STYLE = {
  you: { name: 'YOU', handle: '#c62828', light: '#ef5350', dark: '#7f1414' },
  rival: { name: 'RIVAL', handle: '#f2b705', light: '#ffd54f', dark: '#9a7200' },
};

// Deterministic speckle so the ice pebble never shimmers between frames.
function pebbleRand(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawRink(ctx, state, timeMs) {
  drawSurround(ctx);
  drawIce(ctx);
  drawLines(ctx);
  drawHouse(ctx);
  drawBrushTrail(ctx, state);
  if (state.phase === 'aim') drawAimGuide(ctx, state);
  for (const stone of state.stones) if (stone.live) drawStone(ctx, stone, state);
  if (state.phase === 'aim') drawStoneAtHack(ctx, state);
  if (state.sweeping && state.activeStone) drawBrush(ctx, state, timeMs);
  drawCountingRings(ctx, state, timeMs);
  drawScoreboard(ctx, state);
  drawControlBar(ctx, state);
  if (state.phase === 'title') drawTitlePanel(ctx, state);
  if (state.phase === 'endScore') drawEndPanel(ctx, state);
  if (state.phase === 'gameOver') drawGameOverPanel(ctx, state);
}

function drawSurround(ctx) {
  const grad = ctx.createLinearGradient(0, 0, 0, SHEET.height);
  grad.addColorStop(0, '#10243e');
  grad.addColorStop(1, '#0a1828');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, SHEET.width, SHEET.height);
  // Rink boards with the club name, like a real sheet's side boards.
  ctx.fillStyle = '#173a5e';
  ctx.fillRect(0, SHEET.iceTop - 26, SHEET.width, 22);
  ctx.fillRect(0, SHEET.iceBottom + 4, SHEET.width, 22);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = 'bold 14px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (const x of [220, 640, 1060]) {
    ctx.fillText('BUTTON & BRUSH CURLING CLUB', x, SHEET.iceTop - 11);
    ctx.fillText('SHEET 3 · EST. 2026 · GOOD CURLING', x, SHEET.iceBottom + 19);
  }
}

function drawIce(ctx) {
  const { iceLeft, iceRight, iceTop, iceBottom } = SHEET;
  const grad = ctx.createLinearGradient(iceLeft, iceTop, iceRight, iceBottom);
  grad.addColorStop(0, '#eef6fb');
  grad.addColorStop(0.55, '#dceef8');
  grad.addColorStop(1, '#cfe6f4');
  ctx.fillStyle = grad;
  roundRect(ctx, iceLeft, iceTop, iceRight - iceLeft, iceBottom - iceTop, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(90,140,180,0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Pebbled texture: thousands of tiny frozen droplets catching the light.
  const rand = pebbleRand(987654);
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  for (let i = 0; i < 900; i++) {
    const x = iceLeft + rand() * (iceRight - iceLeft);
    const y = iceTop + rand() * (iceBottom - iceTop);
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.fillStyle = 'rgba(120,170,210,0.28)';
  for (let i = 0; i < 500; i++) {
    const x = iceLeft + rand() * (iceRight - iceLeft);
    const y = iceTop + rand() * (iceBottom - iceTop);
    ctx.fillRect(x, y, 2, 2);
  }
  // Skate-scratch sheen down the middle of the sheet.
  const sheen = ctx.createLinearGradient(0, SHEET.centerY - 90, 0, SHEET.centerY + 90);
  sheen.addColorStop(0, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0.20)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(iceLeft, SHEET.centerY - 90, iceRight - iceLeft, 180);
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
  // Hog line (thick red), tee line and back line through the house.
  ctx.fillStyle = 'rgba(198,40,40,0.85)';
  ctx.fillRect(hogX - 4, iceTop + 6, 8, iceBottom - iceTop - 12);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.save();
  ctx.translate(hogX, centerY + 150);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = 'rgba(160,30,30,0.9)';
  ctx.fillText('HOG LINE', 0, 4);
  ctx.restore();
  ctx.strokeStyle = 'rgba(60,110,160,0.6)';
  ctx.beginPath();
  ctx.moveTo(teeX, iceTop + 6);
  ctx.lineTo(teeX, iceBottom - 6);
  ctx.moveTo(backX, iceTop + 6);
  ctx.lineTo(backX, iceBottom - 6);
  ctx.stroke();
  ctx.fillStyle = 'rgba(40,90,140,0.85)';
  ctx.font = 'bold 12px system-ui, sans-serif';
  ctx.fillText('BACK LINE', backX, iceTop + 22);
  // The hack: two footholds the delivery pushes from.
  ctx.fillStyle = '#37474f';
  roundRect(ctx, hackX - 26, centerY - 30, 16, 24, 4); ctx.fill();
  roundRect(ctx, hackX - 26, centerY + 6, 16, 24, 4); ctx.fill();
  ctx.fillStyle = 'rgba(40,90,140,0.85)';
  ctx.fillText('HACK', hackX - 18, centerY - 42);
}

function drawHouse(ctx) {
  const { teeX, teeY, houseRadius } = SHEET;
  // The far house at the delivery end, faded under the hack — a real sheet
  // has a house at both ends, and it gives the left of the rink its shape.
  ctx.save();
  ctx.globalAlpha = 0.16;
  for (const [r, colour] of [[houseRadius, '#1565c0'], [houseRadius * 0.66, '#ffffff'], [houseRadius * 0.36, '#c62828']]) {
    ctx.beginPath();
    ctx.arc(SHEET.hackX, teeY, r, 0, Math.PI * 2);
    ctx.fillStyle = colour;
    ctx.fill();
  }
  ctx.restore();
  const rings = [
    [houseRadius, '#1565c0'],
    [houseRadius * 0.66, '#ffffff'],
    [houseRadius * 0.36, '#c62828'],
    [houseRadius * 0.13, '#ffffff'],
  ];
  for (const [r, colour] of rings) {
    ctx.beginPath();
    ctx.arc(teeX, teeY, r, 0, Math.PI * 2);
    ctx.fillStyle = colour;
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,70,110,0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(teeX, teeY, 4, 0, Math.PI * 2);
  ctx.fillStyle = '#263238';
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('THE HOUSE', teeX, teeY - houseRadius - 12);
}

// The swept path: a wide, fading, polished streak behind the brush.
function drawBrushTrail(ctx, state) {
  const trail = state.brushTrail;
  if (trail.length < 2) return;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1];
    const b = trail[i];
    const alpha = Math.max(0, Math.min(0.55, b.life * 0.55));
    ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
    ctx.lineWidth = 30;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.strokeStyle = `rgba(140,200,240,${alpha * 0.8})`;
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
}

function drawAimGuide(ctx, state) {
  const preview = previewRestingPoint(state.aimAngle, state.weight, state.spin);
  ctx.save();
  ctx.setLineDash([2, 12]);
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(21,101,192,0.85)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(SHEET.hackX, SHEET.centerY);
  for (const p of preview.path) ctx.lineTo(p.x, p.y);
  ctx.lineTo(preview.x, preview.y);
  ctx.stroke();
  ctx.setLineDash([]);
  // Resting marker: where this weight and turn finish on empty ice.
  ctx.beginPath();
  ctx.arc(preview.x, preview.y, SHEET.stoneRadius, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(21,101,192,0.9)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(preview.x - 7, preview.y - 7);
  ctx.lineTo(preview.x + 7, preview.y + 7);
  ctx.moveTo(preview.x + 7, preview.y - 7);
  ctx.lineTo(preview.x - 7, preview.y + 7);
  ctx.stroke();
  ctx.font = 'bold 14px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.strokeText('RESTS HERE', preview.x, preview.y + SHEET.stoneRadius + 22);
  ctx.fillStyle = '#0d47a1';
  ctx.fillText('RESTS HERE', preview.x, preview.y + SHEET.stoneRadius + 22);
  ctx.restore();
}

export function drawStone(ctx, stone, state) {
  const r = SHEET.stoneRadius;
  const style = TEAM_STYLE[stone.team];
  // Soft shadow on the ice.
  ctx.beginPath();
  ctx.ellipse(stone.x + 3, stone.y + 5, r, r * 0.82, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(40,80,120,0.30)';
  ctx.fill();
  // Granite body.
  const grad = ctx.createRadialGradient(stone.x - 5, stone.y - 6, 3, stone.x, stone.y, r);
  grad.addColorStop(0, '#b0bec5');
  grad.addColorStop(0.7, '#78909c');
  grad.addColorStop(1, '#455a64');
  ctx.beginPath();
  ctx.arc(stone.x, stone.y, r, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = '#37474f';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Running band.
  ctx.beginPath();
  ctx.arc(stone.x, stone.y, r * 0.78, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(38,50,56,0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Handle: coloured bar across the top, rotating with the stone's turn.
  ctx.save();
  ctx.translate(stone.x, stone.y);
  ctx.rotate(stone.angle);
  ctx.fillStyle = style.dark;
  roundRect(ctx, -r * 0.72, -4.5, r * 1.44, 9, 4.5);
  ctx.fill();
  const handleGrad = ctx.createLinearGradient(0, -5, 0, 5);
  handleGrad.addColorStop(0, style.light);
  handleGrad.addColorStop(1, style.handle);
  ctx.fillStyle = handleGrad;
  roundRect(ctx, -r * 0.72, -5.5, r * 1.44, 8, 4);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
  ctx.fillStyle = '#eceff1';
  ctx.fill();
  ctx.strokeStyle = style.dark;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
  // Highlight glint.
  ctx.beginPath();
  ctx.arc(stone.x - 6, stone.y - 7, 3.4, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fill();
}

function drawStoneAtHack(ctx, state) {
  const ghost = {
    team: 'you', x: SHEET.hackX, y: SHEET.centerY,
    angle: state.spin > 0 ? 0.5 : -0.5,
  };
  drawStone(ctx, ghost, state);
  // Turn arrow curving the way the stone will bend.
  ctx.save();
  ctx.strokeStyle = TEAM_STYLE.you.handle;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  const dir = state.spin > 0 ? 1 : -1;
  ctx.arc(SHEET.hackX + 34, SHEET.centerY, 24, dir > 0 ? -1.2 : 1.2, dir > 0 ? 0.9 : -0.9, dir < 0);
  ctx.stroke();
  ctx.restore();
}

// The brush itself, working side to side just ahead of the stone.
function drawBrush(ctx, state, timeMs) {
  const stone = state.activeStone;
  const speed = Math.hypot(stone.vx, stone.vy) || 1;
  const ux = stone.vx / speed;
  const uy = stone.vy / speed;
  const sway = Math.sin(timeMs / 55) * 15;
  const bx = stone.x + ux * 34 - uy * sway;
  const by = stone.y + uy * 34 + ux * sway;
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(Math.atan2(uy, ux) + Math.PI / 2);
  // Bristles.
  ctx.strokeStyle = 'rgba(90,140,190,0.9)';
  ctx.lineWidth = 2;
  for (let i = -20; i <= 20; i += 5) {
    ctx.beginPath();
    ctx.moveTo(i, 2);
    ctx.lineTo(i + sway * 0.18, 13);
    ctx.stroke();
  }
  // Brush head and handle reaching up-sheet.
  ctx.fillStyle = '#1565c0';
  roundRect(ctx, -26, -7, 52, 11, 4);
  ctx.fill();
  ctx.fillStyle = '#90caf9';
  roundRect(ctx, -26, -7, 52, 4, 2);
  ctx.fill();
  ctx.strokeStyle = '#5d4037';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -7);
  ctx.lineTo(46, -58);
  ctx.stroke();
  ctx.restore();
  ctx.font = 'bold 19px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.strokeText('SWEEP!', bx, by - 70);
  ctx.fillStyle = '#0d47a1';
  ctx.fillText('SWEEP!', bx, by - 70);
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
  ctx.restore();
}

// Top scoreboard: title, end, hammer, both scores, per-end line.
function drawScoreboard(ctx, state) {
  ctx.fillStyle = 'rgba(8,24,42,0.92)';
  ctx.fillRect(0, 0, SHEET.width, 86);
  ctx.fillStyle = '#f2b705';
  ctx.fillRect(0, 86, SHEET.width, 3);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 27px system-ui, sans-serif';
  ctx.fillText('BUTTON & BRUSH', 24, 38);
  ctx.fillStyle = '#90caf9';
  ctx.font = 'bold 14px system-ui, sans-serif';
  ctx.fillText('C U R L I N G', 25, 62);

  // End and hammer in the middle.
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.fillText(`END ${state.end} / ${state.totalEnds}`, 470, 42);
  const hammerStyle = TEAM_STYLE[state.hammer];
  drawHammerIcon(ctx, 392, 62, 0.9);
  ctx.fillStyle = hammerStyle.light;
  ctx.font = 'bold 17px system-ui, sans-serif';
  ctx.fillText(`HAMMER: ${hammerStyle.name}`, 478, 70);

  // Team scores.
  drawTeamScore(ctx, 640, 'you', state);
  drawTeamScore(ctx, 830, 'rival', state);

  // Per-end line score, like the board at the end of a real sheet.
  ctx.textAlign = 'left';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillStyle = '#90caf9';
  ctx.fillText('ENDS', 1002, 24);
  for (let e = 0; e < state.totalEnds; e++) {
    const x = 1064 + e * 50;
    ctx.fillStyle = e + 1 === state.end ? '#f2b705' : '#546e7a';
    ctx.fillText(String(e + 1), x + 8, 24);
    const line = state.endScores[e];
    ctx.font = 'bold 19px system-ui, sans-serif';
    ctx.fillStyle = '#ef9a9a';
    ctx.fillText(line ? String(line.you) : '–', x + 6, 50);
    ctx.fillStyle = '#ffe082';
    ctx.fillText(line ? String(line.rival) : '–', x + 6, 76);
    ctx.font = 'bold 13px system-ui, sans-serif';
  }
}

function drawTeamScore(ctx, x, team, state) {
  const style = TEAM_STYLE[team];
  ctx.beginPath();
  ctx.arc(x, 34, 13, 0, Math.PI * 2);
  ctx.fillStyle = '#78909c';
  ctx.fill();
  ctx.fillStyle = style.handle;
  roundRect(ctx, x - 11, 30, 22, 8, 4);
  ctx.fill();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 19px system-ui, sans-serif';
  ctx.fillText(style.name, x + 20, 41);
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.fillText(String(state.score[team]), x + 20, 80);
  if (state.hammer === team) drawHammerIcon(ctx, x + 86, 66, 0.8);
}

// Bottom bar: message, weight meter with shot zones, turn, stones left.
function drawControlBar(ctx, state) {
  const y = 628;
  ctx.fillStyle = 'rgba(8,24,42,0.94)';
  ctx.fillRect(0, y, SHEET.width, SHEET.height - y);
  ctx.fillStyle = '#f2b705';
  ctx.fillRect(0, y, SHEET.width, 3);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 21px system-ui, sans-serif';
  ctx.fillText(state.message, 24, y + 36);
  ctx.fillStyle = '#b0bec5';
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillText(state.subMessage, 24, y + 62);

  if (state.phase === 'aim' || state.phase === 'sliding' || state.phase === 'aiWait') {
    drawWeightMeter(ctx, state, 700, y + 22, 330);
    drawTurnIndicator(ctx, state, 1064, y + 16);
    drawStonesLeft(ctx, state, 1150, y + 16);
  }
}

function drawWeightMeter(ctx, state, x, y, w) {
  ctx.textAlign = 'left';
  ctx.fillStyle = '#90caf9';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillText('WEIGHT', x, y - 4);
  const zones = [
    [0, 34, '#546e7a', ''],
    [34, 46, '#2e7d32', 'GUARD'],
    [46, 62, '#1565c0', 'DRAW'],
    [62, 74, '#ef6c00', 'HIT'],
    [74, 100, '#c62828', 'TAKE-OUT'],
  ];
  for (const [from, to, colour, label] of zones) {
    ctx.fillStyle = colour;
    ctx.fillRect(x + (from / 100) * w, y + 4, ((to - from) / 100) * w - 2, 18);
    if (label) {
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(label, x + ((from + to) / 200) * w, y + 17);
    }
  }
  const markerX = x + (state.weight / 100) * w;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(markerX, y + 26);
  ctx.lineTo(markerX - 8, y + 40);
  ctx.lineTo(markerX + 8, y + 40);
  ctx.closePath();
  ctx.fill();
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(Math.round(state.weight)), markerX, y + 58);
}

function drawTurnIndicator(ctx, state, x, y) {
  ctx.textAlign = 'left';
  ctx.fillStyle = '#90caf9';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillText('TURN', x, y + 10);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 19px system-ui, sans-serif';
  ctx.fillText(state.spin > 0 ? 'IN ↷' : 'OUT ↶', x, y + 36);
  ctx.fillStyle = '#b0bec5';
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText(state.spin > 0 ? 'curls down' : 'curls up', x, y + 54);
}

function drawStonesLeft(ctx, state, x, y) {
  ctx.textAlign = 'left';
  ctx.fillStyle = '#90caf9';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillText('STONES', x, y + 10);
  const thrownBy = { you: 0, rival: 0 };
  for (let i = 0; i < state.thrownCount; i++) thrownBy[state.order[i]]++;
  for (const [row, team] of [[0, 'you'], [1, 'rival']]) {
    for (let i = 0; i < state.stonesPerTeam; i++) {
      ctx.beginPath();
      ctx.arc(x + 10 + i * 19, y + 28 + row * 22, 7, 0, Math.PI * 2);
      ctx.fillStyle = i < thrownBy[team] ? '#37474f' : TEAM_STYLE[team].handle;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
}

function panel(ctx, w, h) {
  const x = (SHEET.width - w) / 2;
  const y = (SHEET.height - h) / 2 - 10;
  ctx.fillStyle = 'rgba(6,20,36,0.88)';
  roundRect(ctx, x, y, w, h, 18);
  ctx.fill();
  ctx.strokeStyle = '#f2b705';
  ctx.lineWidth = 3;
  ctx.stroke();
  return { x, y };
}

function drawTitlePanel(ctx, state) {
  const { x, y } = panel(ctx, 640, 400);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 52px system-ui, sans-serif';
  ctx.fillText('BUTTON & BRUSH', SHEET.width / 2, y + 78);
  ctx.fillStyle = '#f2b705';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText('A  G A M E  O F  C U R L I N G', SHEET.width / 2, y + 112);
  ctx.fillStyle = '#cfd8dc';
  ctx.font = '18px system-ui, sans-serif';
  const lines = [
    '4 ends · 6 stones each · you hold the hammer first',
    'Only the team closest to the button scores.',
    '',
    'Mouse aims · W/S or wheel sets weight · A/D picks the turn',
    'Click or Space delivers · hold mouse / Space to sweep',
    'Sweeping carries the stone farther and straightens it.',
    'Short of the hog line untouched? Stone comes off.',
  ];
  lines.forEach((line, i) => ctx.fillText(line, SHEET.width / 2, y + 158 + i * 27));
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillText('Click or press Enter to play', SHEET.width / 2, y + 368);
  void x;
}

function drawEndPanel(ctx, state) {
  const { y } = panel(ctx, 560, 250);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.fillText(`END ${state.end} COMPLETE`, SHEET.width / 2, y + 66);
  ctx.fillStyle = '#f2b705';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillText(state.message, SHEET.width / 2, y + 116);
  ctx.fillStyle = '#cfd8dc';
  ctx.font = '20px system-ui, sans-serif';
  ctx.fillText(`You ${state.score.you} — ${state.score.rival} Rival`, SHEET.width / 2, y + 158);
  ctx.fillText(state.end >= state.totalEnds ? 'Click for the final result' : 'Click for the next end', SHEET.width / 2, y + 208);
}

function drawGameOverPanel(ctx, state) {
  const { y } = panel(ctx, 600, 300);
  ctx.textAlign = 'center';
  const won = state.score.you > state.score.rival;
  const tied = state.score.you === state.score.rival;
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 48px system-ui, sans-serif';
  ctx.fillText(tied ? 'A DRAWN MATCH' : won ? 'YOU WIN THE MATCH!' : 'RIVAL WINS', SHEET.width / 2, y + 80);
  ctx.fillStyle = '#f2b705';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillText(`You ${state.score.you} — ${state.score.rival} Rival`, SHEET.width / 2, y + 138);
  ctx.fillStyle = '#cfd8dc';
  ctx.font = '19px system-ui, sans-serif';
  ctx.fillText(won ? 'The button was yours. Good curling!' : tied ? 'Honours even on Sheet 3.' : 'The hammer tells in the end. Rematch?', SHEET.width / 2, y + 188);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 23px system-ui, sans-serif';
  ctx.fillText('Click or press Enter for a rematch', SHEET.width / 2, y + 252);
}
