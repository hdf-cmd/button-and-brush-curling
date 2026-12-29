// input.js — mouse and keyboard: aim with the mouse, set weight and turn,
// deliver on click/Space, and sweep by holding while a stone slides.

export function attachInput(canvas, handlers) {
  const toGameCoords = (event) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  canvas.addEventListener('mousemove', (event) => {
    handlers.onAim(toGameCoords(event));
  });

  canvas.addEventListener('mousedown', (event) => {
    event.preventDefault();
    handlers.onPress(toGameCoords(event));
  });

  window.addEventListener('mouseup', () => handlers.onRelease());

  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    handlers.onWeightWheel(event.deltaY < 0 ? 1 : -1);
  }, { passive: false });

  const held = new Set();
  window.addEventListener('keydown', (event) => {
    if (event.repeat) return;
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
