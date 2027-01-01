// tutorial.js — the three-step hands-on lesson: AIM, then WEIGHT, then
// SWEEP, each completed by actually doing it on a live sheet with a
// guard to draw around — not by reading a panel. The state machine is
// pure (events in, step out) so progression rules are unit-tested;
// main.js feeds it real input and render.js draws the checklist.

export const TUTORIAL_STEPS = [
  {
    id: 'aim',
    title: '1 · AIM',
    prompt: 'Move the mouse (or Q / E) to swing the dotted line around the gold guard',
    doneText: 'Line set — that curl sneaks around the guard',
  },
  {
    id: 'weight',
    title: '2 · WEIGHT',
    prompt: 'W / S or wheel sets weight — draw ≈ 52, then click to deliver',
    doneText: 'Weight set — click or Space delivers your stone',
  },
  {
    id: 'sweep',
    title: '3 · SWEEP',
    prompt: 'Hold mouse / Space while it slides — sweeping carries it farther and straighter',
    doneText: 'Brushed home — you can curl',
  },
];

export const AIM_MOVE_RADIANS = 0.018; // how far the line must swing
export const WEIGHT_MOVE = 6; // how far the meter must travel
export const SWEEP_HOLD_SECONDS = 0.8; // brush time that counts

export function createTutorial(startAngle = 0, startWeight = 52) {
  return {
    step: 0, // index into TUTORIAL_STEPS; === length when finished
    startAngle,
    startWeight,
    aimMoved: 0, // largest swing from the starting line so far
    weightMoved: 0,
    delivered: false,
    sweptSeconds: 0,
    finished: false,
    message: TUTORIAL_STEPS[0].prompt,
  };
}

export function currentTutorialStep(tutorial) {
  return tutorial.finished ? null : TUTORIAL_STEPS[tutorial.step];
}

function advance(tutorial) {
  const done = TUTORIAL_STEPS[tutorial.step];
  tutorial.step += 1;
  if (tutorial.step >= TUTORIAL_STEPS.length) {
    tutorial.finished = true;
    tutorial.message = done.doneText;
  } else {
    // Next prompt only: the checklist tick already says the last step
    // landed, and the control bar has no room for both sentences.
    tutorial.message = TUTORIAL_STEPS[tutorial.step].prompt;
    // Re-baseline the next step from wherever the controls now sit, so
    // earlier fiddling cannot pre-complete it.
    tutorial.aimMoved = 0;
    tutorial.weightMoved = 0;
  }
  return tutorial;
}

// Feed one real input event. Returns true when the event completed a
// step (main.js plays the chime), false otherwise. Events:
//   { type: 'aim', angle }        mouse / Q / E moved the line
//   { type: 'weight', weight }    W / S / wheel / 1-2-3 moved the meter
//   { type: 'delivered' }         the stone has been released
//   { type: 'sweep', seconds }    brush held for this long, cumulative
//   { type: 'settled' }           stone stopped (forgiving finish)
export function tutorialEvent(tutorial, event) {
  if (tutorial.finished || !event) return false;
  const stepId = TUTORIAL_STEPS[tutorial.step].id;

  if (event.type === 'aim' && stepId === 'aim') {
    tutorial.aimMoved = Math.max(
      tutorial.aimMoved, Math.abs(event.angle - tutorial.startAngle));
    if (tutorial.aimMoved >= AIM_MOVE_RADIANS) {
      tutorial.startWeight = event.weight ?? tutorial.startWeight;
      advance(tutorial);
      return true;
    }
  }

  if (event.type === 'weight' && stepId === 'weight') {
    tutorial.weightMoved = Math.max(
      tutorial.weightMoved, Math.abs(event.weight - tutorial.startWeight));
    if (tutorial.weightMoved >= WEIGHT_MOVE) {
      advance(tutorial);
      return true;
    }
  }

  if (event.type === 'delivered') {
    tutorial.delivered = true;
    // Delivering early is fine — the lesson forgives and jumps to the
    // sweep step, because the stone is already travelling.
    if (stepId !== 'sweep') {
      tutorial.step = TUTORIAL_STEPS.length - 1;
      tutorial.message = TUTORIAL_STEPS[tutorial.step].prompt;
      return true;
    }
    return false;
  }

  if (event.type === 'sweep' && stepId === 'sweep' && tutorial.delivered) {
    tutorial.sweptSeconds = Math.max(tutorial.sweptSeconds, event.seconds);
    if (tutorial.sweptSeconds >= SWEEP_HOLD_SECONDS) {
      advance(tutorial);
      return true;
    }
  }

  if (event.type === 'settled' && stepId === 'sweep' && tutorial.delivered) {
    // Stone stopped: lesson over either way, with honest feedback.
    tutorial.finished = true;
    tutorial.step = TUTORIAL_STEPS.length;
    tutorial.message = tutorial.sweptSeconds >= SWEEP_HOLD_SECONDS
      ? TUTORIAL_STEPS[2].doneText
      : 'Stone stopped — next time hold the brush down and watch it carry';
    return true;
  }

  return false;
}

// Checklist rows for the banner: done / current / todo per step.
export function tutorialChecklist(tutorial) {
  return TUTORIAL_STEPS.map((step, i) => ({
    id: step.id,
    title: step.title,
    status: tutorial.finished || i < tutorial.step
      ? 'done'
      : i === tutorial.step ? 'current' : 'todo',
  }));
}
