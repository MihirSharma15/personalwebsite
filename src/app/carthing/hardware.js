// All dimensions share the 700 × 374 faceplate coordinates of the HTML
// display. +y points down the page. The cover glass sits at z = 0.
export function hardware() {
  const vertices = [];
  const indices = [];

  // A rounded rectangle swept along a profile of [depth, radius, slope].
  // Zero straight sections give us a turned part, e.g. the dial. Supplying
  // the surface normal at each ring keeps the tiny bevels smooth.
  function part(material, x, y, halfX, halfY, profile, top = false, depth = 0) {
    const segments = halfX || halfY ? 16 : 40;
    const count = 4 * (segments + 1);
    const point = (u, v, z, nx, ny, nz) => {
      if (top) vertices.push(x + u - 350, y - z - 187, depth + v, material, nx, -nz, ny);
      else vertices.push(x + u - 350, y + v - 187, z, material, nx, ny, nz);
    };
    for (const [row, [z, radius, slope]] of profile.entries()) {
      const angle = (slope * Math.PI) / 180;
      const side = Math.cos(angle);
      const first = vertices.length / 7;
      for (let i = 0; i < count; i++) {
        const corner = Math.floor(i / (segments + 1));
        const t = ((corner + (i % (segments + 1)) / segments) * Math.PI) / 2;
        const a = Math.cos(t),
          b = Math.sin(t);
        point(
          (corner === 0 || corner === 3 ? halfX : -halfX) + radius * a,
          (corner < 2 ? halfY : -halfY) + radius * b,
          z,
          a * side,
          b * side,
          Math.sin(angle),
        );
        if (row) {
          const j = first + i,
            k = first + ((i + 1) % count);
          indices.push(j - count, k - count, k, j - count, k, j);
        }
      }
    }
    const center = vertices.length / 7;
    point(0, 0, profile.at(-1)[0], 0, 0, 1);
    for (let i = 0; i < count; i++) {
      indices.push(center, center - count + i, center - count + ((i + 1) % count));
    }
  }

  // Injection-molded case, edge seam and polished glass.
  part(0, 350, 188, 291, 142, [
    [-34, 23, -90],
    [-33, 27, -60],
    [-30, 30, -35],
    [-26, 32, 0],
    [-12, 32, 0],
    [-8, 31, 23],
    [-5, 29, 43],
    [-2, 25, 60],
    [-1.5, 23, 90],
  ]);
  part(1, 350, 189, 291, 142, [
    [-2, 24, 0],
    [-1, 23.6, 50],
    [-0.8, 23, 90],
  ]);
  part(2, 350, 189, 291, 142, [
    [-1, 22.8, 0],
    [-0.35, 22.4, 48],
    [0, 21.5, 90],
  ]);

  // Four presets, a shorter settings key and the microphone openings.
  for (const x of [114, 235.5, 357, 478.5, 604]) {
    const preset = x !== 604;
    const h = preset ? 3.65 : 1.65;
    part(
      3,
      x,
      14,
      preset ? 21 : 17,
      preset ? 1 : 3,
      [
        [-1, 5, 0],
        [h - 1, 4.6, 28],
        [h, 3.4, 90],
      ],
      true,
      -18,
    );
  }
  for (const x of [175, 296, 418, 540]) {
    part(
      1,
      x,
      14,
      0,
      0,
      [
        [-0.2, 3.1, 0],
        [0.2, 2.8, 90],
      ],
      true,
      -18,
    );
  }

  // Hub, tapered rotary encoder cap and front key.
  part(1, 605, 138, 0, 0, [
    [0, 74, 0],
    [6, 74, 0],
    [7, 72, 90],
  ]);
  part(4, 605, 138, 0, 0, [
    [4, 84, -75],
    [7, 88, -48],
    [12, 93, -37],
    [15, 94.2, -8],
    [32, 94.2, 0],
    [39, 93.6, 10],
    [41, 92.9, 28],
    [42.6, 91.3, 58],
    [43, 89.6, 82],
    [43.1, 87, 90],
  ]);
  part(1, 603, 293, 0, 0, [
    [0, 32, 0],
    [1.5, 32, 30],
    [2, 31, 90],
  ]);
  part(5, 603, 293, 0, 0, [
    [1.5, 30.8, 0],
    [5.5, 30.7, 5],
    [6.7, 30, 48],
    [7, 29.1, 90],
  ]);
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
}
