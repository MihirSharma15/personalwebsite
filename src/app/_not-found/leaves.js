// Distances are in character cells, measured up from the foot of the tree.
// A column of settled leaves is a collision surface for the next arrival.
const thickness = .42;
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
  const stacks = new Map();
  let edge = Math.floor(halfWidth - 1);
  let moving = 0;

  function release(char, x, y, impulse) {
    leaves.push({
      x, y, vx: impulse + random(-65, 65), vy: random(-32, 10),
      angle: 0, spin: random(-11, 11), drag: random(.8, 1.7),
      char, tint: Math.floor(Math.random() * autumn.length),
      resting: false
    });
    moving++;
  }

  function depth(column) {
    return stacks.get(column)?.length ?? 0;
  }

  function settle(leaf) {
    let col = clamp(Math.round(leaf.x), -edge, edge);
    // Spill down steep slopes instead of building towers at the trunk.
    while (true) {
      const left = col > -edge ? depth(col - 1) : Infinity;
      const right = col < edge ? depth(col + 1) : Infinity;
      if (depth(col) <= Math.min(left, right) + 2) break;
      col += left < right ? -1 : 1;
    }
    leaf.x = col + random(-.4, .4);
    leaf.y = floor + thickness * depth(col);
    leaf.resting = true;
    if (!stacks.has(col)) stacks.set(col, []);
    stacks.get(col).push(leaf);
  }

  function resize(halfWidth) {
    const limit = Math.max(1, Math.floor(halfWidth - 1));
    const shrinking = limit < edge;
    edge = limit;
    if (!shrinking) return;
    const extent = Math.max(...leaves.map(leaf => Math.abs(leaf.x)));
    if (extent <= limit) return;
    stacks.clear();
    for (const leaf of leaves) {
      leaf.x *= limit / extent;
      if (leaf.resting) settle(leaf);
    }
  }

  function advance(seconds) {
    while (moving && seconds > 0) {
      const dt = Math.min(seconds, 1 / 90);
      seconds -= dt;
      for (const leaf of leaves) {
        if (leaf.resting) continue;
        leaf.vy -= (440 + leaf.vy * leaf.drag) * dt;
        leaf.vx += (12 * Math.sin(leaf.angle) - leaf.vx * leaf.drag) * dt;
        leaf.angle += leaf.spin * dt;
        leaf.y += leaf.vy * dt;
        leaf.x += leaf.vx * dt;
        if (Math.abs(leaf.x) > edge) {
          leaf.x = Math.sign(leaf.x) * edge;
          leaf.vx *= -.45;
        }
        const surface = floor + thickness * depth(Math.round(leaf.x));
        if (leaf.y > surface || leaf.vy > 0) continue;
        if (leaf.vy < -38) {
          leaf.y = surface;
          leaf.vy *= -.17;
          leaf.vx *= .53;
        } else {
          settle(leaf);
          moving--;
        }
      }
    }
  }

  // Sweep the entire pointer segment, including the gaps between fast events.
  function scatter(from, to, radius) {
    const dx = to.x - from.x, dy = to.y - from.y;
    const length2 = dx * dx + dy * dy;
    for (const [col, stack] of stacks) {
      if (col < Math.min(from.x, to.x) - radius || col > Math.max(from.x, to.x) + radius) continue;
      for (let i = stack.length - 1; i >= 0; i--) {
        const leaf = stack[i];
        const t = clamp(((leaf.x - from.x) * dx + (leaf.y - from.y) * dy) / (length2 || 1), 0, 1);
        const offset = leaf.x - from.x - dx * t;
        const distance = Math.hypot(offset, leaf.y - from.y - dy * t);
        if (distance >= radius) continue;
        const force = 1 - .52 * distance / radius;
        leaf.vx = force * (Math.sign(offset) * random(35, 135) + clamp(dx * 9, -100, 100));
        leaf.vy = force * random(90, 222);
        leaf.spin = random(-18, 18);
        leaf.resting = false;
        moving++;
        stack.splice(i, 1);
      }
      stack.forEach((leaf, i) => { leaf.y = floor + thickness * i; });
    }
  }

  return { leaves, release, scatter, advance, resize, get moving() { return moving > 0; } };
}
