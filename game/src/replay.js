// replay.js — slow-motion close-up replay of a big hit. While a stone
// slides, the recorder snapshots every live stone at a steady rate;
// when a delivery lands a heavy impact (a real take-out clack, not a
// nudge), the settle hands over to a letterboxed close-up: the house
// magnified around the contact point, frames interpolated at quarter
// speed, impact ring blooming at the moment of contact. Any input
// skips it. Pure recording/interpolation logic here; render.js draws
// the close-up and main.js schedules it.

export const REPLAY_IMPACT_THRESHOLD = 150; // closing speed that earns a replay
export const REPLAY_SPEED = 0.25; // quarter speed
export const REPLAY_MAX_MS = 3400; // never hold the match longer than this
export const REPLAY_FRAME_MS = 33; // snapshot cadence while sliding
export const REPLAY_ZOOM = 2.35; // close-up magnification

export function createReplayRecorder() {
  return { frames: [], impacts: [], lastFrameAtMs: -Infinity, startedAtMs: 0 };
}

export function beginRecording(recorder, nowMs) {
  recorder.frames = [];
  recorder.impacts = [];
  recorder.lastFrameAtMs = -Infinity;
  recorder.startedAtMs = nowMs;
  return recorder;
}

function snapshotStones(stones) {
  return stones.filter((s) => s.live).map((s) => ({
    id: s.id, team: s.team, x: s.x, y: s.y, angle: s.angle,
  }));
}

// Called every update tick while sliding; throttles itself to the
// frame cadence so a long draw stays a few hundred small snapshots.
export function recordReplayFrame(recorder, stones, activeId, nowMs) {
  if (nowMs - recorder.lastFrameAtMs < REPLAY_FRAME_MS) return false;
  recorder.lastFrameAtMs = nowMs;
  recorder.frames.push({
    tMs: nowMs - recorder.startedAtMs,
    activeId,
    stones: snapshotStones(stones),
  });
  if (recorder.frames.length > 420) recorder.frames.shift();
  return true;
}

export function recordReplayImpact(recorder, impact, nowMs) {
  recorder.impacts.push({
    x: impact.x,
    y: impact.y,
    strength: impact.strength,
    tMs: nowMs - recorder.startedAtMs,
  });
}

export function biggestImpact(recorder) {
  if (!recorder || recorder.impacts.length === 0) return null;
  return recorder.impacts.reduce(
    (best, hit) => (hit.strength > best.strength ? hit : best),
    recorder.impacts[0],
  );
}

export function shouldReplay(recorder) {
  const hit = biggestImpact(recorder);
  return Boolean(hit && hit.strength >= REPLAY_IMPACT_THRESHOLD
    && recorder.frames.length >= 8);
}

// Build the playback object main.js stores on state. The close-up
// window starts a beat before contact so the shooter is seen arriving,
// and ends shortly after the struck stone leaves.
export function buildSlowMoReplay(recorder, nowMs, label) {
  const hit = biggestImpact(recorder);
  if (!hit) return null;
  const fromMs = Math.max(0, hit.tMs - 850);
  const lastMs = recorder.frames.length
    ? recorder.frames[recorder.frames.length - 1].tMs : hit.tMs;
  const toMs = Math.min(lastMs, hit.tMs + 1100);
  const spanMs = Math.max(1, toMs - fromMs);
  return {
    frames: recorder.frames,
    impact: hit,
    label: label || 'TAKE-OUT',
    fromMs,
    toMs,
    startedAtMs: nowMs,
    durationMs: Math.min(REPLAY_MAX_MS, spanMs / REPLAY_SPEED),
    speed: REPLAY_SPEED,
    zoom: REPLAY_ZOOM,
  };
}

// Where playback is right now: 0..1 progress plus the source time.
export function replayClock(replay, nowMs) {
  const elapsed = Math.max(0, nowMs - replay.startedAtMs);
  const progress = Math.min(1, elapsed / replay.durationMs);
  const sourceMs = replay.fromMs + progress * (replay.toMs - replay.fromMs);
  return { progress, sourceMs, done: progress >= 1 };
}

// Interpolated stone positions at a source time. Stones present in
// both bracketing frames glide; a stone only in the later frame
// (just delivered) pops in, one only in the earlier has left play.
export function replayFrameAt(replay, sourceMs) {
  const frames = replay.frames;
  if (!frames.length) return { stones: [], activeId: null };
  if (sourceMs <= frames[0].tMs) return frames[0];
  const last = frames[frames.length - 1];
  if (sourceMs >= last.tMs) return last;
  let lo = 0;
  let hi = frames.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].tMs <= sourceMs) lo = mid;
    else hi = mid;
  }
  const a = frames[lo];
  const b = frames[hi];
  const span = Math.max(1, b.tMs - a.tMs);
  const t = (sourceMs - a.tMs) / span;
  const before = new Map(a.stones.map((s) => [s.id, s]));
  const stones = b.stones.map((s) => {
    const prev = before.get(s.id);
    if (!prev) return { ...s };
    return {
      ...s,
      x: prev.x + (s.x - prev.x) * t,
      y: prev.y + (s.y - prev.y) * t,
      angle: prev.angle + (s.angle - prev.angle) * t,
    };
  });
  return { stones, activeId: b.activeId, tMs: sourceMs };
}

// Camera for the close-up: centre on the impact, zoomed, clamped so
// the magnified view never shows past the sheet edges by much.
export function replayCamera(replay, view) {
  const zoom = replay.zoom || REPLAY_ZOOM;
  const halfW = view.width / (2 * zoom);
  const halfH = view.height / (2 * zoom);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  return {
    zoom,
    focusX: clamp(replay.impact.x, halfW * 0.55, view.sheetWidth - halfW * 0.55),
    focusY: clamp(replay.impact.y, halfH * 0.55, view.sheetHeight - halfH * 0.55),
  };
}
