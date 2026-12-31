// people.js — the humans on the sheet, drawn as stylised top-down figures:
// two sweepers working in front of a travelling stone, the thrower sliding
// out of the hack, the skip calling line at the far end, and the crowd
// behind the boards. All canvas paths, no images.
//
// Figures are drawn in local space with +x as "forward" (direction of
// travel), then rotated into place. `style` is the team's TEAM_STYLE entry
// from render.js, passed in to keep this module free of imports.

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const SKIN = ['#f2c79b', '#e0a878', '#c68642', '#8d5524'];

// One sweeper: skating stride, team jacket, cap, and a brush whose head
// scrubs side to side across the stone's path while `sweeping` is true.
// `phase` offsets the stride/scrub cycle so the pair never move in sync.
export function drawSweeper(ctx, x, y, angle, style, timeMs, phase, sweeping) {
  const t = timeMs / 1000;
  const stride = Math.sin(t * (sweeping ? 9 : 6) + phase);
  const scrub = sweeping ? Math.sin(t * 17 + phase) : 0;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  // Shadow.
  ctx.beginPath();
  ctx.ellipse(2, 7, 17, 9, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(35,70,110,0.28)';
  ctx.fill();

  // Legs in a skating stride, dark trousers, slider shoe glinting.
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    const swing = stride * side * 8;
    ctx.strokeStyle = '#26313d';
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(-3, side * 4.5);
    ctx.lineTo(-13 - swing, side * 8);
    ctx.stroke();
    ctx.fillStyle = side > 0 ? '#eceff1' : '#37474f';
    ctx.beginPath();
    ctx.ellipse(-16 - swing, side * 8.5, 5.5, 3, 0.3 * side, 0, Math.PI * 2);
    ctx.fill();
  }

  // Jacket torso, leaning into the work, team colours with a white stripe.
  ctx.save();
  ctx.rotate(0.12);
  const jacket = ctx.createLinearGradient(-11, -10, 11, 10);
  jacket.addColorStop(0, style.light);
  jacket.addColorStop(1, style.handle);
  ctx.fillStyle = jacket;
  rr(ctx, -11, -10, 23, 20, 8);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(-11, -2.2, 23, 4.4);
  ctx.restore();

  // Arms reaching forward-down to the brush shaft.
  const brushX = 30;
  const brushY = scrub * 13;
  ctx.strokeStyle = style.dark;
  ctx.lineWidth = 5.5;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(7, side * 8);
    ctx.lineTo(brushX - 12 + side * 3, brushY * 0.55 + side * 4);
    ctx.stroke();
  }
  // Hands.
  ctx.fillStyle = SKIN[phase % SKIN.length | 0] || SKIN[0];
  ctx.beginPath(); ctx.arc(brushX - 13, brushY * 0.55 - 4, 3.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(brushX - 9, brushY * 0.55 + 4, 3.2, 0, Math.PI * 2); ctx.fill();

  // Brush: shaft, head bar across the path, bristles fanning on the ice.
  ctx.strokeStyle = '#6d4c41';
  ctx.lineWidth = 3.6;
  ctx.beginPath();
  ctx.moveTo(brushX - 14, brushY * 0.55);
  ctx.lineTo(brushX, brushY);
  ctx.stroke();
  ctx.save();
  ctx.translate(brushX, brushY);
  ctx.rotate(scrub * 0.16);
  if (sweeping) {
    ctx.strokeStyle = 'rgba(120,180,225,0.95)';
    ctx.lineWidth = 1.8;
    for (let i = -17; i <= 17; i += 4.25) {
      ctx.beginPath();
      ctx.moveTo(2, i);
      ctx.lineTo(9 + Math.abs(scrub) * 3, i + scrub * 4);
      ctx.stroke();
    }
  }
  ctx.fillStyle = style.dark;
  rr(ctx, -4, -20, 9, 40, 3.5);
  ctx.fill();
  ctx.fillStyle = style.light;
  rr(ctx, -4, -20, 9, 7, 3.5);
  ctx.fill();
  ctx.restore();

  // Head with team cap, looking down the sheet.
  ctx.beginPath();
  ctx.arc(10, 0, 7.4, 0, Math.PI * 2);
  ctx.fillStyle = SKIN[(phase * 7 | 0) % SKIN.length] || SKIN[1];
  ctx.fill();
  ctx.beginPath();
  ctx.arc(9, 0, 7.4, Math.PI * 0.55, Math.PI * 1.75);
  ctx.lineTo(9, 0);
  ctx.closePath();
  ctx.fillStyle = style.handle;
  ctx.fill();
  ctx.fillStyle = style.dark;
  ctx.beginPath();
  ctx.ellipse(16.5, 0, 4.6, 3.4, 0, 0, Math.PI * 2);
  ctx.fill(); // cap brim

  ctx.restore();
}

// The thrower in the delivery slide: low lunge out of the hack, trailing
// leg extended, throwing arm reaching toward the stone. `extend` 0..1
// animates the slide-out after release.
export function drawThrower(ctx, x, y, angle, style, extend) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  const reach = 10 + extend * 16;

  ctx.beginPath();
  ctx.ellipse(0, 7, 24, 9, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(35,70,110,0.28)';
  ctx.fill();

  ctx.lineCap = 'round';
  // Trailing leg stretched behind, slider leg folded under the chest.
  ctx.strokeStyle = '#26313d';
  ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(-6, 3); ctx.lineTo(-30, 9); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-2, -5); ctx.lineTo(10, -11); ctx.lineTo(20, -6); ctx.stroke();
  ctx.fillStyle = '#eceff1';
  ctx.beginPath(); ctx.ellipse(-33, 10, 6, 3.2, 0.25, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#37474f';
  ctx.beginPath(); ctx.ellipse(23, -6, 6, 3.2, 0, 0, Math.PI * 2); ctx.fill();

  // Torso low and long.
  const jacket = ctx.createLinearGradient(-14, -9, 16, 9);
  jacket.addColorStop(0, style.light);
  jacket.addColorStop(1, style.handle);
  ctx.fillStyle = jacket;
  rr(ctx, -14, -9.5, 30, 19, 8);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(-14, -2, 30, 4);

  // Throwing arm reaching to the handle; balance arm swept back.
  ctx.strokeStyle = style.dark;
  ctx.lineWidth = 5.5;
  ctx.beginPath(); ctx.moveTo(12, 6); ctx.lineTo(12 + reach, 3); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(10, -7); ctx.lineTo(-8, -17); ctx.stroke();
  ctx.fillStyle = SKIN[0];
  ctx.beginPath(); ctx.arc(13 + reach, 3, 3.4, 0, Math.PI * 2); ctx.fill();

  // Head up, eyes on the broom.
  ctx.beginPath(); ctx.arc(17, 0, 7.2, 0, Math.PI * 2);
  ctx.fillStyle = SKIN[1]; ctx.fill();
  ctx.beginPath();
  ctx.arc(16, 0, 7.2, Math.PI * 0.55, Math.PI * 1.75);
  ctx.lineTo(16, 0); ctx.closePath();
  ctx.fillStyle = style.handle; ctx.fill();
  ctx.fillStyle = style.dark;
  ctx.beginPath(); ctx.ellipse(23.5, 0, 4.4, 3.2, 0, 0, Math.PI * 2); ctx.fill();

  ctx.restore();
}

// The skip at the far end: standing, broom planted as the target, free arm
// pointing the line. `pointAngle` is where the arm points (radians, local).
export function drawSkip(ctx, x, y, angle, style, timeMs) {
  const bob = Math.sin(timeMs / 620) * 1.2;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.rotate(angle);

  ctx.beginPath();
  ctx.ellipse(2, 8, 15, 8, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(35,70,110,0.28)';
  ctx.fill();

  ctx.lineCap = 'round';
  ctx.strokeStyle = '#26313d';
  ctx.lineWidth = 6.5;
  ctx.beginPath(); ctx.moveTo(-2, -4); ctx.lineTo(-6, -11); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-2, 4); ctx.lineTo(2, 12); ctx.stroke();

  const jacket = ctx.createLinearGradient(-10, -10, 11, 10);
  jacket.addColorStop(0, style.light);
  jacket.addColorStop(1, style.handle);
  ctx.fillStyle = jacket;
  rr(ctx, -10, -10, 21, 20, 8);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(-10, -2.2, 21, 4.4);

  // Broom planted ahead as the aiming target, head on the ice.
  ctx.strokeStyle = '#6d4c41';
  ctx.lineWidth = 3.6;
  ctx.beginPath(); ctx.moveTo(8, 7); ctx.lineTo(30, 10); ctx.stroke();
  ctx.fillStyle = style.dark;
  rr(ctx, 28, -2, 8, 24, 3);
  ctx.fill();
  // Pointing arm.
  ctx.strokeStyle = style.dark;
  ctx.lineWidth = 5.5;
  ctx.beginPath(); ctx.moveTo(7, -7); ctx.lineTo(24, -13); ctx.stroke();
  ctx.fillStyle = SKIN[2];
  ctx.beginPath(); ctx.arc(25, -13, 3.2, 0, Math.PI * 2); ctx.fill();

  ctx.beginPath(); ctx.arc(9, 0, 7.4, 0, Math.PI * 2);
  ctx.fillStyle = SKIN[2]; ctx.fill();
  ctx.beginPath();
  ctx.arc(8, 0, 7.4, Math.PI * 0.55, Math.PI * 1.75);
  ctx.lineTo(8, 0); ctx.closePath();
  ctx.fillStyle = style.handle; ctx.fill();
  ctx.fillStyle = style.dark;
  ctx.beginPath(); ctx.ellipse(15.5, 0, 4.6, 3.4, 0, 0, Math.PI * 2); ctx.fill();

  ctx.restore();
}

// Deterministic pseudo-random for crowd/ice decoration (stable per frame).
export function seededRand(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

const CROWD_COATS = ['#31517a', '#5d4037', '#37474f', '#6a1b4d', '#1b5e20',
  '#7f3f00', '#283593', '#4e342e', '#006064', '#880e4f', '#33691e', '#4527a0'];

// Two rows of spectators behind the top boards: heads, shoulders, scarves.
// `excitement` 0..1 raises arms and bounce after a big shot.
export function drawCrowd(ctx, x, y, width, timeMs, excitement) {
  const rand = seededRand(20261228);
  const rows = [
    { dy: 4, scale: 0.82, alpha: 0.75 },
    { dy: 15, scale: 1, alpha: 1 },
  ];
  for (const row of rows) {
    let cx = x + 6;
    while (cx < x + width - 8) {
      const coat = CROWD_COATS[(rand() * CROWD_COATS.length) | 0];
      const skin = SKIN[(rand() * SKIN.length) | 0];
      const hat = rand() < 0.45;
      const phase = rand() * Math.PI * 2;
      const bounce = excitement > 0.05
        ? Math.abs(Math.sin(timeMs / 160 + phase)) * 4.5 * excitement
        : Math.sin(timeMs / 900 + phase) * 0.7;
      const cy = y + row.dy - bounce;
      ctx.save();
      ctx.globalAlpha = row.alpha;
      ctx.translate(cx, cy);
      ctx.scale(row.scale, row.scale);
      // Shoulders/coat.
      ctx.fillStyle = coat;
      rr(ctx, -8.5, 3, 17, 13, 6);
      ctx.fill();
      // Raised arms when the crowd is up.
      if (excitement > 0.25 && rand() < excitement) {
        ctx.strokeStyle = coat;
        ctx.lineWidth = 3.6;
        ctx.lineCap = 'round';
        const wave = Math.sin(timeMs / 130 + phase) * 3;
        ctx.beginPath(); ctx.moveTo(-7, 5); ctx.lineTo(-12, -7 + wave); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(7, 5); ctx.lineTo(12, -7 - wave); ctx.stroke();
      }
      // Head, hat or hair, scarf stripe in a team colour.
      ctx.beginPath(); ctx.arc(0, 0, 5.6, 0, Math.PI * 2);
      ctx.fillStyle = skin; ctx.fill();
      if (hat) {
        ctx.beginPath(); ctx.arc(0, -1.6, 5.8, Math.PI, Math.PI * 2); ctx.closePath();
        ctx.fillStyle = rand() < 0.5 ? '#c62828' : '#f2b705'; ctx.fill();
        ctx.fillRect(-6.4, -2.4, 12.8, 2.4);
      } else {
        ctx.beginPath(); ctx.arc(0, -1.2, 5.6, Math.PI * 1.05, Math.PI * 1.95); ctx.closePath();
        ctx.fillStyle = ['#263238', '#4e342e', '#795548', '#b0bec5'][(rand() * 4) | 0];
        ctx.fill();
      }
      ctx.fillStyle = rand() < 0.5 ? 'rgba(198,40,40,0.9)' : 'rgba(242,183,5,0.9)';
      ctx.fillRect(-5.5, 4.6, 11, 2.6);
      ctx.restore();
      cx += 19 + rand() * 7;
    }
  }
}
