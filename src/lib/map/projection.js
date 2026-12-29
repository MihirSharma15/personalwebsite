// Natural Earth I projection in normalized coordinates, north at the top.
// The same transform places the coastline grid, the life pins and visits.
const radians = Math.PI / 180;
function northing(phi) {
  const s = phi ** 2;
  return phi * (1.007226 + s * (0.015085 + s ** 2 * (-0.044475 + s * (0.028874 - s * 0.005916))));
}
const pole = northing(Math.PI / 2);
export const aspect = (0.8707 * Math.PI) / pole;

export function project(lat, lon) {
  const phi = lat * radians;
  const s = phi ** 2;
  const scale = 0.8707 - 0.131979 * s - 0.013791 * s ** 2 + 0.003971 * s ** 5 - 0.001529 * s ** 6;
  return { x: 0.5 + (lon * scale) / (360 * 0.8707), y: 0.5 - northing(phi) / (2 * pole) };
}
