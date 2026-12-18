// Model coordinates: X points towards the nose, Y is up, Z separates the legs.
// Each cross-section is [x, y, z, radius in the side view, half-width].
const { sin, cos, PI } = Math;
const turn = 2 * PI;

// Catmull-Rom interpolation keeps both the silhouette and the stride smooth.
export function curve(a, b, c, d, t) {
  return b.map((v, i) => v + 0.5 * t * (c[i] - a[i] +
    t * ((2 * a[i] - 5 * v + 4 * c[i] - d[i]) +
      t * (3 * (v - c[i]) + d[i] - a[i]))));
}

// One gallop, sampled at equal time intervals starting in extended flight.
// The first two numbers locate the paw relative to the shoulder/hip and ground.
// The other two point from the paw to the wrist/hock.
const front = [
  [99, 51, -20, 5], [83, 27, -17, 12], [47, 6, -10, 17],
  [1, 6, -3, 19], [-45, 6, 4, 19], [-70, 19, 13, 17],
  [-61, 37, 19, 6], [-26, 41, 17, 7], [5, 40, 4, 19],
  [39, 44, -12, 17], [71, 52, -19, 9], [92, 55, -21, 3]
];
const rear = [
  [-103, 36, 26, 8], [-94, 48, 27, 4], [-68, 44, 24, 9],
  [-40, 34, 14, 21], [-3, 26, -7, 25], [38, 23, -21, 17],
  [73, 18, -23, 14], [49, 6, -18, 20], [6, 6, -9, 25],
  [-38, 6, 3, 26], [-78, 11, 17, 21], [-93, 21, 24, 14]
];

function leg(sweep, phase, side, isFront, x, y) {
  const path = isFront ? front : rear;
  const p = (1 + phase) % 1 * path.length;
  const key = i => path[(Math.floor(p) + i + path.length) % path.length];
  const [px, py, dx, dy] = curve(key(-1), key(0), key(1), key(2), p % 1);
  const z = side * (isFront ? 16 : 20);
  const wristX = x + px + dx;
  const wristY = py + dy;

  // Solve the two bones above the wrist. The elbow folds backwards and
  // the hind knee folds forwards, even as the paws pass under the chest.
  const u = wristX - x;
  const v = wristY - y;
  const length = Math.hypot(u, v);
  const bone = isFront ? 42 : 41;
  const bend = (isFront ? -1 : 1) * Math.sqrt(Math.max(36, bone ** 2 - length ** 2 / 4)) / length;
  const jointX = x + u / 2 - bend * v;
  const jointY = y + v / 2 + bend * u;

  const thigh = isFront ? 14 : 19;
  sweep('coat', [
    [x, y + 17, z * .6, 0, 0],
    [x, y + 8, z * .7, thigh * .8, 10],
    [x, y - 5, z * .85, thigh + 2, 13],
    [(x + jointX) / 2, (y + jointY) / 2, z, thigh * .86, 11],
    [jointX, jointY, z, isFront ? 9 : 12, 8],
    [jointX, jointY - 10, z, 0, 0]
  ]);
  sweep('coat', [
    [jointX, jointY, z, 7, 7],
    [jointX * .8 + wristX * .2, jointY * .8 + wristY * .2, z, isFront ? 8 : 10, 7],
    [jointX * .35 + wristX * .65, jointY * .35 + wristY * .65, z, 5.4, 5],
    [wristX, wristY, z, 5.7, 5.2],
    [wristX - dx * .16, wristY - dy * .16, z, 5, 5]
  ]);
  const footX = x + px;
  const footY = Math.max(6, py);
  const flex = isFront ? Math.max(0, (dx - 4) / 15) : Math.min(1, Math.max(0, dx / 23));
  const angle = -flex * (isFront ? 2.5 : 2.88);
  const fx = cos(angle), fy = sin(angle);
  sweep('coat', [
    [wristX, wristY, z, 5.6, 5],
    [footX + dx * .55, footY + dy * .55, z, 4.6, 4.8],
    [footX, footY, z, 6, 6.5]
  ]);
  sweep('sock', [
    [footX - fx * 7, footY - fy * 7, z, 0, 0],
    [footX, footY, z, 6.5, 7],
    [footX + fx * 8, footY + fy * 8, z, 5.5, 7.4],
    [footX + fx * 13, footY + fy * 13, z, 0, 0]
  ], angle);
}

export function drawDog(phase, sweep) {
  const a = turn * phase;
  const stretch = cos(a);
  const reach = 55 + 6 * stretch;
  const bounce = 96 + 8 * cos(2 * a) + 4 * stretch;
  const shoulder = bounce - 7 * sin(a);
  const hip = bounce + 7 * sin(a);
  const arch = bounce + 6 * (1 - stretch);

  sweep('back', [
    [-reach - 32, hip, 0, 0, 0],
    [-reach - 24, hip + 1, 0, 20, 19],
    [-reach - 5, hip + 2, 0, 29, 25],
    [-reach + 19, (hip + arch) / 2 + 4, 0, 27, 22],
    [-10, arch + 2, 0, 30, 22],
    [20, (arch + shoulder) / 2, 0, 36, 28],
    [reach - 7, shoulder - 1, 0, 40, 30],
    [reach + 16, shoulder, 0, 33, 24],
    [reach + 32, shoulder + 1, 0, 15, 13],
    [reach + 36, shoulder + 2, 0, 0, 0]
  ], 0);

  for (const side of [-1, 1]) {
    leg(sweep, phase - side * .065, side, true, reach, shoulder);
    leg(sweep, phase + side * .065, side, false, -reach, hip);
  }

  // A tapering tail with a travelling wave and a white tip.
  const tail = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const x = -reach - 18 - 118 * t + 14 * t ** 4;
    const y = hip + 10 + 48 * t + 6 * sin(t * turn) + 13 * t * sin(a - 3 * t);
    const r = 11 * (1 - t ** 3) + 1.5 * sin(t * PI);
    tail.push([x, y, 24 * t * sin(a * .5 - 3 * t), r, r * .8]);
  }
  sweep('tail', tail);

  const headX = reach + 57;
  const headY = 149 + (shoulder - 96) * .46;
  const neckX = headX - 24;
  const neckY = headY - 23;
  sweep('chest', [
    [reach - 7, shoulder - 6, 0, 29, 25],
    [reach + 10, shoulder + 11, 0, 34, 28],
    [neckX, neckY, 0, 26, 23],
    [headX, headY, 0, 21, 19]
  ]);
  sweep('collar', [
    [neckX - 8, neckY - 8, 0, 29, 26],
    [neckX - 7, neckY - 7, 0, 31, 28],
    [neckX + 2, neckY + 2, 0, 28.5, 26],
    [neckX + 3, neckY + 3, 0, 25, 22]
  ], PI / 4);

  const tagX = neckX + 17 - 4 * sin(a - .4);
  sweep('tag', [
    [neckX + 17, neckY - 21, 0, 3, 3],
    [tagX, neckY - 28, 0, 2, 2],
    [tagX, neckY - 34, 0, 6, 3],
    [tagX, neckY - 40, 0, 0, 0]
  ], PI / 2);

  // The skull, bridge of the nose and upper muzzle share one continuous profile.
  const head = (material, rings, angle = 0) =>
    sweep(material, rings.map(([x, y, z, r, w]) => [headX + x, headY + y, z, r, w]), angle);
  head('face', [
    [-32, 1, 0, 0, 0], [-26, 2, 0, 21, 20], [-13, 2, 0, 30, 28],
    [3, 2, 0, 32, 30], [17, 1, 0, 28, 26], [25, -2, 0, 20, 22],
    [30, -4, 0, 14, 19], [44, -3, 0, 12, 17], [54, -2, 0, 10, 14],
    [58, -2, 0, 0, 0]
  ]);
  head('nose', [
    [49, 5, 0, 0, 0], [52, 5, 0, 7, 12], [57, 5, 0, 8, 13],
    [63, 5, 0, 6, 10], [65, 6, 0, 0, 0]
  ]);
  head('mouth', [
    [7, -10, 0, 1, 5], [22, -16, 0, 9, 19.5], [34, -19, 0, 8, 14],
    [46, -20, 0, 8, 10], [51, -21, 0, 0, 0]
  ]);
  head('chin', [
    [-6, -16, 0, 6, 8], [13, -21, 0, 8.5, 17], [27, -27, 0, 6, 13],
    [43, -30, 0, 5, 11], [49, -30, 0, 0, 0]
  ]);
  const flap = sin(a - .6);
  head('tongue', [
    [33, -19, 0, 3, 10], [47, -20, 0, 4, 10],
    [54, -26, 0, 4, 10], [54 + 3 * flap, -36, 0, 3.5, 9],
    [50 + 6 * flap, -44 + 3 * flap, 0, 3, 7], [46 + 6 * flap, -47 + 3 * flap, 0, 0, 0]
  ], null);

  for (const side of [-1, 1]) {
    head('eye', [
      [12, 10, 23 * side, 0, 0], [17, 10, 23 * side, 6.7, 5.8],
      [23, 10, 21 * side, 7, 6], [28, 10, 18 * side, 0, 0]
    ]);
    const lift = 13 * sin(a - 1.2 + side * .3);
    head('ear', [
      [5, 17, side * 20, 0, 0], [-6, 15, side * 25, 12, 7],
      [-18, 11, side * 31, 19, 6], [-33, 6 + lift * .6, side * 35, 21, 6],
      [-49, 6 + lift, side * 38, 17, 5], [-63, 10 + lift, side * 37, 10, 4],
      [-69, 15 + lift, side * 35, 0, 0]
    ]);
  }
  return { headX, headY, reach, arch };
}
