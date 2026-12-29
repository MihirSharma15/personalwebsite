import grids from '@/data/world-dots.json';
import { project } from '@/lib/map/projection';

// Accumulate nearby areas on the projected grid, so a cluster gets darker
// without ever drawing a colored patch across open water.
function density(grid, visits) {
  const { columns, rows } = grid;
  const heat = new Float32Array(columns * rows.length);
  const radius = columns / 52;
  for (const [lat, lon, count] of visits) {
    const point = project(lat, lon);
    const cx = point.x * columns - 0.5, cy = point.y * rows.length - 0.5;
    for (let y = Math.max(0, Math.ceil(cy - radius)); y <= Math.min(rows.length - 1, cy + radius); y++) {
      for (let x = Math.max(0, Math.ceil(cx - radius)); x <= Math.min(columns - 1, cx + radius); x++) {
        const d = ((x - cx) ** 2 + (y - cy) ** 2) / radius ** 2;
        if (d < 1) heat[y * columns + x] += count * (1 - d) ** 8;
      }
    }
  }
  return heat;
}

export const inks = ['#ae9e86', '#988469', '#846e50', '#735b40', '#60492e', '#48311d', '#2a1a0a'];

export function drawDots(canvas, width, height, visits) {
  const grid = grids[width < 680 ? 0 : 1];
  const { columns, rows } = grid;
  const heat = density(grid, visits);
  const scale = Math.max(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  const layers = inks.map(() => new Path2D());
  const dx = width / columns, dy = height / rows.length;
  rows.forEach((runs, row) => {
    for (let i = 0; i < runs.length; i += 2) {
      for (let column = runs[i]; column < runs[i + 1]; column++) {
        const value = heat[row * columns + column];
        const level = Math.min(inks.length - 1, Math.round(Math.log2(1 + 4 * value)));
        const x = (column + 0.5) * dx, y = (row + 0.5) * dy;
        const r = dx * ((width < 500 ? 0.32 : 0.283) + level * 0.024);
        layers[level].moveTo(x + r, y);
        layers[level].arc(x, y, r, 0, 2 * Math.PI);
      }
    }
  });
  layers.forEach((dots, index) => {
    ctx.fillStyle = inks[index];
    ctx.fill(dots);
  });
}
