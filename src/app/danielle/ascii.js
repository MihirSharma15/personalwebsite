import { curve, drawDog } from './dog';

const { sin, cos, PI, abs, min, max, round, hypot } = Math;
const segments = 20;
const circle = Array.from({ length: segments }, (_, i) => {
  const a = 2 * PI * i / segments;
  return [cos(a), sin(a)];
});

// Rasterize directly into a grid of characters. The depth buffer lets the far
// legs disappear behind the body, and doubles as a height map for lighting.
function fillTriangle(depth, parts, width, height, part, a, b, c) {
  if (a[1] > b[1]) [a, b] = [b, a];
  if (b[1] > c[1]) [b, c] = [c, b];
  if (a[1] > b[1]) [a, b] = [b, a];
  for (let y = max(0, Math.ceil(a[1])); y < min(height, c[1]); y++) {
    const lower = y < b[1] ? a : b;
    const upper = y < b[1] ? b : c;
    const t = (y - a[1]) / (c[1] - a[1]);
    const s = (y - lower[1]) / (upper[1] - lower[1]);
    let x1 = a[0] + (c[0] - a[0]) * t;
    let x2 = lower[0] + (upper[0] - lower[0]) * s;
    let z1 = a[2] + (c[2] - a[2]) * t;
    let z2 = lower[2] + (upper[2] - lower[2]) * s;
    if (x1 > x2) {
      [x1, x2] = [x2, x1];
      [z1, z2] = [z2, z1];
    }
    const slope = (z2 - z1) / (x2 - x1);
    for (let x = max(0, Math.ceil(x1)); x < min(width, x2); x++) {
      const i = x + y * width;
      const z = z1 + (x - x1) * slope;
      if (z > depth[i]) {
        depth[i] = z;
        parts[i] = part;
      }
    }
  }
}

const digits = '0123456789';
const inks = ['#241609', '#bd321d', '#df5c48', '#76624b', '#b27218'];

// Store three weights of each digit so the lighting can stay steady as the numbers change.
function makeType(w, h) {
  const sheet = document.createElement('canvas');
  sheet.width = w * digits.length * 3;
  sheet.height = h * inks.length;
  const ctx = sheet.getContext('2d');
  ctx.lineWidth = w * .085;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';
  inks.forEach((ink, row) => {
    ctx.fillStyle = ctx.strokeStyle = ink;
    for (let weight = 0; weight < 3; weight++) {
      ctx.font = `${weight ? 'bold' : 'normal'} ${w * 1.56}px "Courier New", monospace`;
      const y = row * h + round(h * .86);
      for (let n = 0; n < digits.length; n++) {
        const x = w * (weight * digits.length + n + .5);
        ctx.fillText(digits[n], x, y);
        if (weight === 2) ctx.strokeText(digits[n], x, y);
      }
    }
  });
  return sheet;
}

export function createPrinter(canvas) {
  const ctx = canvas.getContext('2d');
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const ratio = min(3, max(window.devicePixelRatio || 1, width < 650 ? 2 : 1));
  canvas.width = round(width * ratio);
  canvas.height = round(height * ratio);

  // Use fewer, larger characters on small displays to keep each glyph legible.
  const size = max(2, min(width / 108, height / 70, max(5, width / 180, height / 120)));
  const w = max(2, round(size * ratio));
  const h = round(w * 1.45);
  const sheet = makeType(w, h);
  const cols = Math.ceil(canvas.width / w);
  const rows = Math.ceil(canvas.height / h);
  const depth = new Float32Array(cols * rows);
  const parts = new Array(depth.length);
  const grain = Float32Array.from(depth, () => Math.random());

  // Each cell has its own starting digit and refresh time. Staggering the
  // changes keeps the whole dog from flashing at once.
  const offsets = Float32Array.from(depth, () => Math.random() * digits.length);
  let tick = 0;

  function print(x, y, value, ink = 0) {
    const digit = Math.floor(offsets[y * cols + x] + tick) % digits.length;
    const weight = value < .38 ? 0 : value < .8 ? 1 : 2;
    const char = weight * digits.length + digit;
    ctx.globalAlpha = ink === 3 ? value * .76 : min(1, .035 + value * 1.14);
    ctx.drawImage(sheet, w * char, h * ink, w, h, x * w, y * h, w, h);
  }

  return (phase, yaw, pitch, elapsedMs) => {
    tick = elapsedMs / 240;
    const cy = cos(yaw), sy = sin(yaw), cp = cos(pitch), sp = sin(pitch);
    // Ease the change in framing as the rotating dog passes through a head-on view.
    const halfWidth = hypot(180 * cy, 14 * sy) + 42 * abs(sy);
    const halfHeight = 97 * cp + (175 * abs(sy) + 32) * abs(sp);
    const scale = min(canvas.width * .46 / halfWidth, canvas.height * .425 / halfHeight);
    const gridX = scale / w, gridY = scale / h;
    const cx = canvas.width / (2 * w) - .5;
    const oy = canvas.height / (2 * h) - .5;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    depth.fill(-Infinity);

    // Join adjacent elliptical rings into a surface, then project each vertex
    // through the same orbit camera, including the animated face and ears.
    function sweep(part, path, angle = null) {
      let previous;
      const last = path.length - 1;
      for (let k = 0; k <= last * 3; k++) {
        const i = min(last - 1, Math.floor(k / 3));
        const a = path[max(0, i - 1)], b = path[i], c = path[i + 1], d = path[min(last, i + 2)];
        const t = k / 3 - i;
        const [x, y, z, r, rz] = curve(a, b, c, d, t);
        let direction = angle;
        if (direction === null) {
          const next = curve(a, b, c, d, t + .001);
          direction = Math.atan2(next[1] - y, next[0] - x);
        }
        const dx = -sin(direction) * r, dy = cos(direction) * r;
        const ring = circle.map(([u, v]) => {
          const X = x + u * dx, Y = y + u * dy - 90, Z = z + v * rz;
          const distance = sy * X + cy * Z;
          return [
            cx + gridX * (cy * X - sy * Z),
            oy - gridY * (cp * Y - sp * distance),
            sp * Y + cp * distance
          ];
        });
        if (previous) {
          for (let j = 0; j < segments; j++) {
            const n = (j + 1) % segments;
            fillTriangle(depth, parts, cols, rows, part, previous[j], ring[j], ring[n]);
            fillTriangle(depth, parts, cols, rows, part, previous[j], previous[n], ring[n]);
          }
        }
        previous = ring;
      }
    }

    const { headX, headY, reach, arch } = drawDog(phase, sweep);
    const ground = oy + 90 * cp * gridY;
    const shadowWidth = hypot(132 * cy, 38 * sy);
    const shadowHeight = max(9, 38 * 132 * abs(sp) / shadowWidth);
    const skew = (132 ** 2 - 38 ** 2) * cy * sy * sp / shadowWidth ** 2;

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const i = row * cols + col;
        const z = depth[i];
        const X = (col - cx) / gridX;
        if (z === -Infinity) {
          // A soft, stippled footprint follows the orientation of the runner.
          const v = (row - ground) / gridY - X * skew;
          const d = (X / shadowWidth) ** 2 + (v / shadowHeight) ** 2;
          if (d < 2 && grain[i] < 1 - d * .5) {
            print(col, row, .08 + .19 * grain[i] * (2 - d), 3);
          }
          continue;
        }
        // Return to model space so coat markings travel with the dog.
        const Y = (oy - row) / gridY;
        const x = cy * X + sy * (cp * z - sp * Y);
        const y = cp * Y + sp * z + 90;
        const side = abs(cy * (cp * z - sp * Y) - sy * X);
        const part = parts[i];
        const left = depth[i - 1], right = depth[i + 1];
        const top = depth[i - cols], bottom = depth[i + cols];
        const nx = (left - right) * gridX / 2;
        const ny = (bottom - top) * gridY / 2;
        const edge = !Number.isFinite(nx + ny) || max(abs(nx), abs(ny)) > 4;
        const light = edge ? .13 : (.3 * nx + .82 * ny + .48) / hypot(nx, ny, 1);
        const occluded = max(left, right, top, bottom) - z > 10;
        let value = .57 - .45 * light + (occluded ? .19 : 0);
        let ink = 0;
        if (part === 'back' && y > arch - 7 + 10 * sin(x / 21)) value += .31;
        if (part === 'tail' && x > -reach - 93) value += .32;
        if (part === 'ear') value = 1.01 - .37 * light;
        if (part === 'chest' || part === 'chin') value -= .13;
        if (part === 'sock') value = .57 - .34 * light;
        if (part === 'face') {
          const dx = x - headX, dy = y - headY;
          if (dx < 27 && side > 9 + dx * .12 && dy > -6 - 10 * cos(dx / 11)) value += .08;
          else value -= .17;
          if (hypot(dx - 21, dy - 10) < 11) value = .23;
        }
        if (part === 'collar') { ink = 1; value = 1 - .1 * light; }
        if (part === 'tag') { ink = 4; value = .95 - .15 * light; }
        if (part === 'tongue') { ink = 2; value = .88 - .18 * light; }
        if (part === 'mouth') value = .99;
        if (part === 'nose') value = 1 - .13 * light - .25 * max(0, light) ** 9;
        if (part === 'eye') {
          if (hypot(x - headX - 23, y - headY - 12, side - 26.5) < 2) continue;
          value = 1;
        }
        if ((part === 'coat' || part === 'sock') && z < sy * x - 3) value += .27;
        value += .15 * (grain[i] - .5);
        print(col, row, max(edge ? .44 : .1, value), ink);
      }
    }
  };
}
