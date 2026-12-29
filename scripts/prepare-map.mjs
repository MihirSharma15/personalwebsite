// node scripts/prepare-map.mjs /path/to/ne_50m_land.geojson
// Natural Earth 1:50m, public domain. Only the compact rows of dots ship.
// https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_50m_land.geojson
import { readFileSync, writeFileSync } from 'node:fs';
import { aspect, project } from '../src/lib/map/projection.js';

const { features } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const polygons = features.flatMap(({ geometry }) =>
  geometry.type === 'MultiPolygon' ? geometry.coordinates : [geometry.coordinates]
);

function grid(columns) {
  const height = Math.round(columns / aspect);
  const rows = Array.from({ length: height }, () => new Uint8Array(columns));
  for (const polygon of polygons) {
    // Intersect the projected coast with horizontal scanlines through the dot centers.
    const crossings = new Map();
    for (const ring of polygon) {
      let last;
      for (const [lon, lat] of ring) {
        const point = project(lat, lon);
        const next = { x: point.x * columns - 0.5, y: point.y * height - 0.5 };
        if (last) {
          const [a, b] = next.y < last.y ? [next, last] : [last, next];
          for (let row = Math.ceil(a.y); row < b.y; row++) {
            if (!crossings.has(row)) crossings.set(row, []);
            crossings.get(row).push(a.x + ((row - a.y) / (b.y - a.y)) * (b.x - a.x));
          }
        }
        last = next;
      }
    }
    let filled = false;
    for (const [row, xs] of crossings) {
      xs.sort((a, b) => a - b);
      for (let i = 0; i < xs.length; i += 2) {
        const start = Math.ceil(xs[i]), end = Math.ceil(xs[i + 1]);
        if (start < end) {
          rows[row].fill(1, start, end);
          filled = true;
        }
      }
    }
    // Keep even islands narrower than a grid cell.
    if (!filled) {
      const [lon, lat] = polygon[0][0];
      const { x, y } = project(lat, lon);
      rows[Math.min(height - 1, Math.floor(y * height))][Math.min(columns - 1, Math.floor(x * columns))] = 1;
    }
  }
  return { columns, rows: rows.map(row => {
    const runs = [];
    for (let i = 0; i <= columns; i++) {
      if ((row[i] || 0) !== (row[i - 1] || 0)) runs.push(i);
    }
    return runs;
  }) };
}

const grids = [grid(156), grid(300)];
writeFileSync(new URL('../src/data/world-dots.json', import.meta.url), JSON.stringify(grids) + '\n');
