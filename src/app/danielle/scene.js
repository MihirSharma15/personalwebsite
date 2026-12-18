import { createPrinter } from './ascii';

const initialPitch = .085;
const strideMs = 760;
const orbitMs = 20000;

// Keep the full stride in view on wide screens. On a phone, run towards the viewer.
function startingYaw(canvas) {
  return canvas.clientWidth < canvas.clientHeight * .8 ? 1.49 : .235;
}

export function createScene(canvas) {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let yaw = startingYaw(canvas);
  let pitch = initialPitch;
  let elapsedMs = 0;
  let paused = motion.matches;
  let drag;
  let frame;
  let previousTime;
  let print = createPrinter(canvas);

  function update(now) {
    frame = null;
    if (!paused && previousTime != null) {
      const dt = Math.min(now - previousTime, 50);
      if (!drag) yaw += 2 * Math.PI * dt / orbitMs;
      elapsedMs += dt;
    }
    previousTime = now;
    // The tail sways once every two strides.
    const phase = (elapsedMs / strideMs) % 2;
    print(phase, yaw, pitch, elapsedMs);
    if (!paused) requestFrame();
  }

  function requestFrame() {
    if (frame == null) frame = requestAnimationFrame(update);
  }

  function rotate(dx, dy) {
    yaw -= dx;
    pitch = Math.max(-1.45, Math.min(1.45, pitch + dy));
    requestFrame();
  }

  function onDown(event) {
    if (!event.isPrimary || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    drag = event;
  }

  function onMove(event) {
    if (event.pointerId !== drag?.pointerId) return;
    const rate = Math.PI / Math.min(canvas.clientWidth * .62, canvas.clientHeight * .85);
    rotate((event.clientX - drag.clientX) * rate, (event.clientY - drag.clientY) * rate);
    drag = event;
  }

  function release() {
    drag = null;
  }

  function setPaused(value) {
    paused = value;
    previousTime = null;
    requestFrame();
  }

  function onMotion() {
    setPaused(motion.matches);
  }

  function onKey(event) {
    if (event.key === ' ') {
      event.preventDefault();
      if (!event.repeat) setPaused(!paused);
      return;
    }

    const movement = {
      ArrowLeft: [-.13, 0], ArrowRight: [.13, 0], ArrowUp: [0, -.13], ArrowDown: [0, .13]
    }[event.key];
    if (!movement) return;
    event.preventDefault();
    rotate(...movement);
  }

  function onResize() {
    print = createPrinter(canvas);
    requestFrame();
  }

  motion.addEventListener('change', onMotion);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('lostpointercapture', release);
  canvas.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);
  requestFrame();

  return () => {
    cancelAnimationFrame(frame);
    motion.removeEventListener('change', onMotion);
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('lostpointercapture', release);
    canvas.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
  };
}
