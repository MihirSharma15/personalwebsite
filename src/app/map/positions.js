import { project } from '@/lib/map/projection';

const homes = [
  { name: 'Bangalore', region: 'India', story: 'Born here', ...project(12.9716, 77.5946) },
  { name: 'Salt Lake City', region: 'Utah', story: 'Lived here, 2009–2013', ...project(40.7608, -111.891) },
  { name: 'Bellevue', region: 'Washington', story: 'Moved here, 2013–present', ...project(47.6101, -122.2015) }
];

const clamp = (x, low, high) => Math.min(high, Math.max(low, x));

export function positions(width, height, here) {
  const compact = width < 760;
  const inset = compact ? 80 : 90;
  const pins = homes.map((home, index) => {
    const x = home.x * width, y = home.y * height;
    const targets = compact ? [
      [width * 0.65, height * 0.72],
      [width * 0.13, height * 0.66],
      [width * 0.14, -34]
    ] : [
      [x - width * 0.06, y + width * 0.06],
      [x - width * 0.09, y + width * 0.054],
      [x - width * 0.085, y - width * 0.042]
    ];
    const [tx, ty] = targets[index];
    return { ...home, x, y, tx: clamp(tx, inset, width - inset), ty };
  });
  if (here) {
    const point = project(...here);
    const x = point.x * width, y = point.y * height;
    // The reader can be in one of the three homes. Keep a separate label
    // and surround a shared dot with a ring instead of hiding the home.
    const shared = pins.some(pin => Math.hypot(pin.x - x, pin.y - y) < 12);
    const options = [];
    const right = x < width / 2 ? 1 : -1;
    const above = y < height * 0.7 ? -1 : 1;
    const dx = compact ? 58 : 85, dy = compact ? 46 : 55;
    for (const side of [above, -above]) {
      for (const direction of [right, -right, 0]) {
        options.push([x + direction * dx, y + side * dy]);
      }
    }
    if (compact) options.push([Math.max(205, width / 2), -34], [width / 2, height + 23]);
    const choices = options.map(([u, v]) => {
      const tx = clamp(u, 48, width - 48);
      const ty = clamp(v, compact ? -34 : -12, height + (compact ? 23 : 10));
      let cost = Math.hypot(tx - x, ty - y);
      for (const pin of pins) {
        if (Math.abs(pin.tx - tx) < (compact ? 112 : 148) && Math.abs(pin.ty - ty) < 50) cost += 800;
        if (Math.abs(pin.x - tx) < 65 && Math.abs(pin.y - ty) < 25) cost += 400;
      }
      if (Math.hypot(tx - x, ty - y) < 35) cost += 200;
      return { tx, ty, cost };
    });
    const best = choices.sort((a, b) => a.cost - b.cost)[0];
    pins.push({ x, y, ...best, name: 'You are here', viewer: true, shared });
  }
  return pins;
}
