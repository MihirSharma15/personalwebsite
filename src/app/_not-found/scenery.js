import { makeSpruce } from './spruce.js';

const { sin, cos, min, max, floor } = Math;
const unit = n => min(1, max(0, n));

// Keep the grain in the same place when the browser chrome changes height.
function noise(x, y) {
  const value = sin(x * 127.1 + y * 311.7) * 43758.5453;
  return value - floor(value);
}

function layer(w, h, scale) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(h * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  return ctx;
}

// The overlapping lobes are shaded from their tops to their undersides.
// x, y, width and height are relative to a bank's center and baseline.
const lobes = [
  [-.32, .11, .12, .14], [-.24, .28, .08, .21], [-.17, .32, .12, .33],
  [-.12, .58, .066, .23], [-.05, .56, .096, .41], [.04, .53, .066, .27],
  [.12, .29, .11, .27], [.24, .16, .085, .15], [.30, .11, .092, .115],
  [-.32, .04, .14, .075], [-.24, .12, .09, .18], [-.14, .19, .092, .27],
  [-.036, .15, .115, .20], [.09, .12, .10, .13], [.18, .03, .19, .07]
];

function cloud(ctx, cx, base, width, height, flip = 1) {
  const step = min(5.5, max(3.7, width / 124));
  ctx.font = '600 ' + step * 1.65 + 'px ui-monospace, Menlo, Consolas, monospace';
  ctx.fillStyle = '#505e53';
  const cols = Math.ceil(width * .53 / step);
  for (let i = -cols; i <= cols; i++) {
    const u = i * step / width;
    for (let j = -Math.ceil(height / step); j <= height * .16 / step; j++) {
      const v = -j * step / height;
      const grain = noise(i, j * flip);
      const curl = .019 * sin(i * .48 + j * .33) + .026 * cos(i * .32 - j * .66);
      let shade = 0;
      for (const [x, y, rx, ry] of lobes) {
        const dx = (u - x + (flip < 0 ? .085 * v * v : 0)) / rx;
        const dy = (v - y + curl + .05 * (grain - .5)) / ry;
        const r2 = dx * dx + dy * dy;
        if (r2 < 1) shade = .24 - .47 * dy + .13 * dx + .34 * r2;
      }
      const streak = v < .14 && noise(floor(i / 8), j) > .56 && grain > .17;
      if (!shade && !streak) continue;
      const ramp = streak || v < .04 ? ' .--=~===~' : " .,:;+*x%#@";
      const ink = unit(shade + grain * .44 - .12 + (streak ? .23 : 0));
      ctx.globalAlpha = .33 + .28 * ink;
      ctx.fillText(ramp[floor(ink * (ramp.length - 1))], cx + i * step * flip, base + j * step);
    }
  }
}

function composeSky(ctx, w, h, scale) {
  const skyH = Math.ceil(h * .32);
  // Cache two seamless strips. The extra width lets whole banks drift in
  // from the edges without cutting a cloud at the wrap point.
  const period = w * 1.5;
  const clouds = layer(period, skyH, scale);
  cloud(clouds, .365 * w, .194 * h, .58 * w, min(.145 * h, .21 * w));
  cloud(clouds, 1.06 * w, .219 * h, .47 * w, min(.116 * h, .17 * w), -1);
  const wisps = layer(period, skyH, scale);
  cloud(wisps, .774 * w, .122 * h, .245 * w, min(.043 * h, .08 * w));
  cloud(wisps, .555 * w, .235 * h, .23 * w, min(.023 * h, .042 * w), -1);
  cloud(wisps, 1.21 * w, .258 * h, .268 * w, min(.025 * h, .05 * w));

  function drift(sheet, offset) {
    const x = (offset + period - .25 * w) % period;
    ctx.drawImage(sheet.canvas, x, 0, period, skyH);
    ctx.drawImage(sheet.canvas, x - period, 0, period, skyH);
  }

  return time => {
    ctx.clearRect(0, 0, w, skyH);
    drift(clouds, time * min(4.5, w / 125));
    drift(wisps, time * min(7, w / 80));
  };
}

export function paintLandscape(canvas, button) {
  const ctx = canvas.getContext('2d');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const spruce = makeSpruce(ctx);
  const ground = button.parentElement;
  const events = new AbortController();
  const { signal } = events;
  let frame, sky, last = 0, previous;
  const start = performance.now();

  function paint(now) {
    if (!sky) return;
    const reduced = motion.matches;
    const time = reduced ? 0 : (now - start) / 1000;
    const dt = min(.05, max(0, now - last) / 1000);
    last = now;
    sky(time);
    spruce.draw(time, dt, reduced);
  }

  function tick(now) {
    if (spruce.active || now - last >= 1000 / 30) paint(now);
    frame = requestAnimationFrame(tick);
  }

  function resize() {
    cancelAnimationFrame(frame);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const scale = min(devicePixelRatio, 2);
    canvas.width = Math.ceil(w * scale);
    canvas.height = Math.ceil(h * scale);
    ctx.scale(scale, scale);
    sky = composeSky(ctx, w, h, scale);
    button.style.setProperty('--cell', spruce.resize(w, h) + 'px');
    previous = null;
    paint(performance.now());
    if (!motion.matches) frame = requestAnimationFrame(tick);
  }

  button.addEventListener('click', () => {
    spruce.toggle();
    button.toggleAttribute('data-bare', spruce.bare);
    button.setAttribute('aria-label', spruce.bare ? 'Restore the spruce leaves' : 'Shake the spruce to drop its leaves');
    paint(performance.now());
  }, { signal });

  function sweep(event) {
    if (!spruce.bare || !event.isPrimary) return;
    const next = { x: event.clientX, y: event.clientY, time: event.timeStamp };
    const connected = event.type === 'pointermove' && previous && next.time - previous.time < 100;
    spruce.scatter(connected ? previous : next, next, event.pointerType === 'touch' ? 48 : 36);
    previous = next;
    if (motion.matches) paint(performance.now());
  }
  ground.addEventListener('pointermove', sweep, { signal });
  ground.addEventListener('pointerdown', sweep, { signal });
  ground.addEventListener('pointerleave', () => { previous = null; }, { signal });

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  motion.addEventListener('change', resize, { signal });
  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    events.abort();
  };
}
