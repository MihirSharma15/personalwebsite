// Distances are in character cells, measured up from the foot of the tree.
// Each leaf adds a little height to the ground beneath its landing spot.
const thickness = .27;
const floor = .65;
const random = (lo, hi) => lo + Math.random() * (hi - lo);
const clamp = (n, min, max) => Math.max(min, Math.min(n, max));
const autumn = ['#70301e', '#ad4420', '#c65c1e', '#b5721d', '#d99228', '#914421'];

// Baking the glyphs once avoids rasterizing a different rotated font
// for every leaf on every frame. Rows are ink colors, columns are ASCII.
export function makeLeafRenderer(chars) {
  const sheet = document.createElement('canvas');
  const size = 32;
  sheet.width = 96 * size;
  sheet.height = autumn.length * size;
  const ctx = sheet.getContext('2d');
  ctx.font = 'bold 23px ui-monospace, Menlo, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const glyphs = new Set(chars);
  autumn.forEach((ink, i) => {
    ctx.fillStyle = ink;
    for (const char of glyphs) {
      ctx.fillText(char, (char.charCodeAt(0) - 32 + .5) * size, (i + .5) * size);
    }
  });
  return (target, scale, leaves) => {
    const r = scale * 1.32;
    for (const leaf of leaves) {
      target.save();
      target.translate(leaf.x * scale, -leaf.y * scale);
      target.rotate(leaf.angle);
      target.drawImage(sheet, (leaf.char.charCodeAt(0) - 32) * size, leaf.tint * size, size, size, -r, -r, r * 2, r * 2);
      target.restore();
    }
  };
}

export function makeLeaves(halfWidth) {
  const leaves = [];
  const depths = new Map();
  let edge = halfWidth - 1;
  let elapsed = 0;
  let moving = 0;

  function release(char, x, y) {
    leaves.push({
      char, x, y, speed: 0, angle: 0,
      terminal: random(12, 18), frequency: random(3.1, 5.2),
      phase: random(0, Math.PI * 2), drift: random(-2, 2),
      tint: Math.floor(Math.random() * autumn.length),
      resting: false
    });
    moving++;
  }

  function surface(x) {
    const left = Math.floor(x);
    const t = x - left;
    return floor + (1 - t) * (depths.get(left) ?? 0) + t * (depths.get(left + 1) ?? 0);
  }

  function settle(leaf) {
    const column = Math.round(leaf.x);
    leaf.y = surface(leaf.x);
    leaf.resting = true;
    // Spread the supporting height over a few neighbors. A single high
    // column would otherwise catch drifting leaves and grow into a spike.
    const radius = 7;
    for (let i = 1 - radius; i < radius; i++) {
      const weight = (radius - Math.abs(i)) / (radius * radius);
      const col = column + i;
      depths.set(col, (depths.get(col) ?? 0) + thickness * weight);
    }
  }

  function resize(halfWidth) {
    edge = halfWidth - 1;
    const extent = Math.max(...leaves.map(leaf => Math.abs(leaf.x)));
    if (extent <= edge) return;
    depths.clear();
    for (const leaf of leaves) {
      leaf.x *= edge / extent;
      if (leaf.resting) settle(leaf);
    }
  }

  function advance(seconds) {
    while (moving && seconds > 0) {
      const dt = Math.min(seconds, 1 / 60);
      seconds -= dt;
      elapsed += dt;
      for (const leaf of leaves) {
        if (leaf.resting) continue;
        // A slow breeze passes through the whole canopy. Each leaf rolls
        // independently, slowing its descent as it turns broadside.
        leaf.phase += dt * leaf.frequency;
        const breeze = Math.sin(elapsed * 1.75 - leaf.y * .033);
        const flutter = Math.sin(leaf.phase);
        const down = leaf.terminal * (1 + .28 * Math.cos(2 * leaf.phase));
        leaf.speed += (down - leaf.speed) * 5 * dt;
        const sideways = 5 * breeze + 6.5 * flutter + leaf.drift;
        leaf.x = clamp(leaf.x + sideways * dt, -edge, edge);
        leaf.y -= leaf.speed * dt;
        leaf.angle += (.9 * flutter + .35 * breeze - leaf.angle) * 7 * dt;
        if (leaf.y <= surface(leaf.x)) {
          settle(leaf);
          moving--;
        }
      }
    }
  }

  return { leaves, release, advance, resize, get moving() { return moving > 0; } };
}
