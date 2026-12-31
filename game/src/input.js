// input.js — pointer and keyboard: aim with the mouse (or touch drag),
// set weight and turn, deliver on click/Space, sweep by holding while a
// stone slides. Pointer Events unify mouse and touch.

export function attachInput(canvas, handlers) {
  const toGameCoords = (event) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  canvas.addEventListener('pointermove', (event) => {
    handlers.onAim(toGameCoords(event));
  });

  canvas.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    canvas.setPointerCapture?.(event.pointerId);
    handlers.onAim(toGameCoords(event));
    handlers.onPress(toGameCoords(event));
  });

  const release = () => handlers.onRelease();
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  window.addEventListener('pointerup', release);

  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    handlers.onWeightWheel(event.deltaY < 0 ? 1 : -1);
  }, { passive: false });

  const held = new Set();
  window.addEventListener('keydown', (event) => {
    if (event.repeat) {
      // Weight keys repeat happily; everything else is one-shot.
      if (['KeyW', 'KeyS', 'ArrowUp', 'ArrowDown', 'KeyQ', 'KeyE'].includes(event.code)) {
        handlers.onKey(event.code, true);
      }
      return;
    }
    held.add(event.code);
    handlers.onKey(event.code, true);
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) {
      event.preventDefault();
    }
  });
  window.addEventListener('keyup', (event) => {
    held.delete(event.code);
    handlers.onKey(event.code, false);
  });

  return { isHeld: (code) => held.has(code) };
}
