// Coordinates in metres. Y is up, +Z faces the dock. Every mesh in a
// cardroom shares one indexed buffer, including the seated players.
type V = [number, number, number];
const tau = Math.PI * 2;
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function unit(p: V): V {
  const n = Math.sqrt(dot(p, p)) || 1;
  return [p[0] / n, p[1] / n, p[2] / n];
}
const up: V = [0, 1, 0];
const zero: V = [0, 0, 0];
const forward: V = [0, 0, 1];

export const stride = 10;
export type Geometry = { vertices: Float32Array; indices: Uint16Array; groundIndices: number; solidEnd: number };
type Ring = [height: number, radius: number];

class Model {
  vertices: number[] = [];
  indices: number[] = [];
  // A local frame for each seat. A player looks along local +Z.
  origin: V = zero;
  right: V = [1, 0, 0];
  front: V = forward;
  lean = 0;
  tilt = 0;
  gloss = 0.1;

  seat(x: number, z: number, angle: number) {
    this.origin = [x, 0, z];
    const c = Math.cos(angle),
      s = Math.sin(angle);
    this.right = [c, 0, -s];
    this.front = [s, 0, c];
    this.lean = 0;
    this.tilt = 0;
  }
  // Radial light and shadow decals on ice and felt. Their vertices reuse the
  // normal channels for local UV and intensity in the ground pass.
  pool(x: number, z: number, rx: number, rz: number, strength: number, color = 0x001227, height = 0) {
    const start = this.vertices.length / stride;
    for (const u of [-1, 1])
      for (const v of [-1, 1]) {
        this.vertices.push(
          x + rx * u,
          height,
          z + rz * v,
          u,
          v,
          strength,
          ((color >> 16) & 255) / 255,
          ((color >> 8) & 255) / 255,
          (color & 255) / 255,
          0,
        );
      }
    this.indices.push(start, start + 1, start + 2, start + 2, start + 1, start + 3);
  }

  readonly feltShadows: [number, number, number, number][] = [];
  shade(p: V, radius: number, strength: number) {
    const z = p[2] + Math.max(0, p[1] - 0.68) * this.lean;
    this.feltShadows.push([
      this.origin[0] + this.right[0] * p[0] + this.front[0] * z,
      this.origin[2] + this.right[2] * p[0] + this.front[2] * z,
      radius,
      strength,
    ]);
  }

  // Sweep elliptical rings along a local axis. Vary the normals through
  // rounded edges; repeated radii form straight sides and flat caps.
  shape(p: V, rx: number, rz: number, rings: Ring[], color: number, n = 12, axis = up, exponent = 1) {
    const u = unit(cross(axis, Math.abs(axis[2]) > 0.95 ? up : forward));
    const v = cross(u, axis);
    const r = this.right,
      f = this.front,
      o = this.origin;
    const red = (color >> 16) / 255,
      green = ((color >> 8) & 255) / 255,
      blue = (color & 255) / 255;
    const base = this.vertices.length / stride;
    for (let j = 0; j < n; j++) {
      const angle = (j * tau) / n;
      const a = Math.cos(angle),
        b = Math.sin(angle);
      const pow = (x: number, e: number) => Math.sign(x) * Math.pow(Math.abs(x), e);
      const x = pow(a, exponent) * rx,
        z = pow(b, exponent) * rz;
      const nx = pow(a, 2 - exponent) / rx,
        nz = pow(b, 2 - exponent) / rz;
      for (let k = 0; k < rings.length; k++) {
        const [h, s] = rings[k];
        const prev = rings[Math.max(0, k - 1)],
          next = rings[Math.min(rings.length - 1, k + 1)];
        const dr = next[1] - prev[1],
          dh = next[0] - prev[0];
        const pos = (i: number) => p[i] + axis[i] * h + s * (u[i] * x + v[i] * z);
        const norm = (i: number) => dh * (u[i] * nx + v[i] * nz) - axis[i] * dr;
        const normal = unit([norm(0), norm(1), norm(2)]);
        // Vary the seated posture once while building the geometry.
        const py = pos(1);
        const px = pos(0) + Math.max(0, py - 1.02) * this.tilt;
        const pz = pos(2) + Math.max(0, py - 0.68) * this.lean;
        this.vertices.push(
          o[0] + r[0] * px + f[0] * pz,
          py,
          o[2] + r[2] * px + f[2] * pz,
          r[0] * normal[0] + f[0] * normal[2],
          normal[1],
          r[2] * normal[0] + f[2] * normal[2],
          red,
          green,
          blue,
          this.gloss,
        );
        if (k) {
          const i = base + j * rings.length + k,
            l = base + ((j + 1) % n) * rings.length + k;
          this.indices.push(i - 1, i, l, l, l - 1, i - 1);
        }
      }
    }
  }

  ball(p: V, x: number, y: number, z: number, color: number, n = 10, axis = up) {
    this.shape(
      p,
      x,
      z,
      [
        [-y, 0],
        [-0.81 * y, 0.59],
        [-0.31 * y, 0.95],
        [0.31 * y, 0.95],
        [0.81 * y, 0.59],
        [y, 0],
      ],
      color,
      n,
      axis,
    );
  }

  limb(a: V, b: V, radius: number, color: number, taper = 0.82) {
    const d: V = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const length = Math.sqrt(dot(d, d));
    this.shape(
      a,
      radius,
      radius,
      [
        [-radius * 0.6, 0],
        [0, 1],
        [length, taper],
        [length + radius * 0.5, 0],
      ],
      color,
      9,
      unit(d),
    );
  }

  disc(x: number, y: number, z: number, radius: number, h: number, color: number, n = 12) {
    this.shape(
      [x, y, z],
      radius,
      radius,
      [
        [0, 0],
        [0, 1],
        [h, 1],
        [h, 0],
      ],
      color,
      n,
    );
  }
}

const brass = 0xe8b16d,
  leather = 0x44262a,
  walnut = 0x854632;
const fabrics = [0xbc4838, 0x1b526a, 0xd59032, 0x668095, 0x4f8573, 0x7e456a, 0x294078, 0xe2ccad, 0x2d777a];
const skin = [0xcf8556, 0xffc597, 0x975235, 0xe2a273, 0xf5b67d, 0x804632];
const hair = [0x271827, 0x633321, 0xe2ac62, 0x2b2021, 0x412328, 0xae4d29];

function chair(m: Model) {
  m.gloss = 0.32;
  for (const x of [-0.18, 0.18])
    for (const z of [-0.14, 0.16]) {
      m.limb([x * 1.14, 0.0, z * 1.15], [x, 0.43, z], 0.033, leather);
    }
  m.shape(
    zero,
    0.265,
    0.25,
    [
      [0.38, 0],
      [0.39, 0.93],
      [0.43, 1],
      [0.47, 0.92],
      [0.48, 0],
    ],
    walnut,
    12,
    up,
    0.5,
  );
  m.shape(
    [0, 0, -0.213],
    0.255,
    0.061,
    [
      [0.42, 0.82],
      [0.75, 1],
      [0.94, 0.97],
      [0.99, 0.86],
      [1, 0],
    ],
    leather,
    12,
    up,
    0.45,
  );
  m.shape(
    [0, 0, -0.213],
    0.258,
    0.063,
    [
      [0.92, 0.99],
      [0.954, 0.97],
    ],
    brass,
    12,
    up,
    0.45,
  );
  // Brass feet, padded leather back and piped seat cushion.
  for (const x of [-0.205, 0.205]) for (const z of [-0.161, 0.184]) m.disc(x, 0, z, 0.033, 0.066, brass, 8);
  m.shape(
    [0, 0, -0.26],
    0.211,
    0.035,
    [
      [0.54, 0],
      [0.55, 0.93],
      [0.82, 1],
      [0.9, 0.91],
      [0.905, 0],
    ],
    0x6a3830,
    16,
    up,
    0.45,
  );
  m.shape(
    zero,
    0.25,
    0.232,
    [
      [0.45, 0.92],
      [0.48, 1],
      [0.505, 0.9],
      [0.506, 0],
    ],
    0x65302a,
    16,
    up,
    0.45,
  );
  for (const x of [-0.16, 0, 0.16]) m.ball([x, 0.847, -0.292], 0.012, 0.012, 0.012, brass, 6);
  m.gloss = 0.045;
}

// Chairs are populated from the public count. No player identifiers, private
// cards, or betting actions are used to generate these ambient poses.
function guest(m: Model, variant: number, seat: number) {
  const coat = fabrics[(variant + seat * 3) % fabrics.length],
    face = skin[variant % skin.length];
  const locks = hair[(variant * 5 + 1) % hair.length];
  const hat = variant % 5;
  const pants = 0x233140;
  m.lean = (variant % 4) * 0.058;
  m.tilt = Math.sin(variant) * 0.1;
  for (const s of [-1, 1]) {
    m.limb([s * 0.108, 0.53, 0], [s * 0.154, 0.505, 0.43], 0.112, pants);
    m.limb([s * 0.154, 0.505, 0.43], [s * 0.153, 0.136, 0.32], 0.083, pants);
    m.ball([s * 0.153, 0.097, 0.393], 0.086, 0.072, 0.159, 0x1b1820);
  }
  m.shape(
    [0, 0, 0.035],
    0.239,
    0.167,
    [
      [0.49, 0.75],
      [0.65, 0.83],
      [0.84, 0.98],
      [0.95, 1],
      [1.032, 0.79],
      [1.064, 0.48],
    ],
    coat,
    14,
  );
  m.ball([0, 1.015, 0.045], 0.181, 0.099, 0.169, hat === 1 ? 0xe6cda3 : coat);
  // Folded collars, edge of the knit and ribbed cuffs.
  m.shape(
    [0, 0, 0.055],
    0.166,
    0.156,
    [
      [1.038, 0.89],
      [1.077, 1],
      [1.094, 0.93],
      [1.095, 0.62],
    ],
    hat === 1 ? 0xc09359 : 0x27313e,
    16,
  );
  m.disc(0, 1.016, 0.068, 0.097, 0.16, face);
  m.ball([0, 1.214, 0.1], 0.155, 0.187, 0.166, face, 14);
  m.limb([-0.028, 1.133, 0.242], [0.028, 1.133, 0.242], 0.006, 0x7b4635);
  m.ball([0, 1.186, 0.258], 0.032, 0.031, 0.029, face, 7);
  for (const s of [-1, 1]) {
    m.ball([s * 0.148, 1.2, 0.095], 0.028, 0.042, 0.028, face, 7);
    m.ball([s * 0.061, 1.224, 0.252], 0.012, 0.016, 0.008, 0x21191b, 6);
    m.limb([s * 0.04, 1.254, 0.253], [s * 0.085, 1.255, 0.239], 0.009, locks);
  }
  const beanie = hat === 0 || hat === 3;
  m.ball([0, 1.242, 0.035], 0.169, beanie ? 0.122 : 0.189, 0.16, locks, 16);
  if (beanie) {
    const wool = hat === 0 ? 0x23506a : 0x903734;
    const band = hat === 0 ? 0x388392 : 0xdd814b;
    m.shape(
      [0, 0, 0.073],
      0.18,
      0.207,
      [
        [1.274, 0.86],
        [1.32, 1],
        [1.38, 0.99],
        [1.448, 0.87],
        [1.5, 0.56],
        [1.525, 0.23],
        [1.526, 0],
      ],
      wool,
      20,
    );
    m.shape(
      [0, 0, 0.073],
      0.19,
      0.217,
      [
        [1.28, 0.89],
        [1.288, 1],
        [1.339, 1],
        [1.347, 0.93],
      ],
      band,
      20,
    );
    m.shape(
      [0, 0, 0.073],
      0.191,
      0.218,
      [
        [1.3, 1],
        [1.311, 1],
      ],
      0xf4d9a0,
      20,
    );
    if (hat === 3) m.ball([0, 1.543, 0.061], 0.054, 0.055, 0.057, 0xffdeb0);
  } else {
    m.ball([-0.028, 1.358, 0.132], 0.155, 0.109, 0.14, locks, 16);
    if (hat === 2) {
      m.ball([0, 1.212, -0.096], 0.136, 0.21, 0.096, locks, 14);
      m.ball([0, 1.428, -0.021], 0.112, 0.105, 0.103, locks, 14);
    } else if (hat === 4) {
      m.ball([0, 1.116, 0.177], 0.132, 0.096, 0.099, locks, 14);
    }
  }
  for (const s of [-1, 1]) {
    // One forearm rests across the rail while the other reaches toward
    // the chips. Keep the elbow, cuff and fingers on the same axis.
    const reach = s === (variant % 2 ? -1 : 1);
    const elbow: V = [s * (reach ? 0.284 : 0.306), 0.879, reach ? 0.338 : 0.295];
    const wrist: V = [s * (reach ? 0.178 : 0.119), 0.862, reach ? 0.562 : 0.473];
    const at = (k: number): V => [
      elbow[0] + (wrist[0] - elbow[0]) * k,
      elbow[1] + (wrist[1] - elbow[1]) * k,
      elbow[2] + (wrist[2] - elbow[2]) * k,
    ];
    m.ball([s * 0.168, 0.94, 0.056], 0.101, 0.093, 0.105, coat);
    m.limb([s * 0.177, 0.944, 0.069], elbow, 0.099, coat, 0.81);
    m.ball(elbow, 0.081, 0.08, 0.081, coat, 12);
    m.limb(elbow, at(0.87), 0.08, coat, 0.78);
    m.limb(at(0.81), at(0.99), 0.065, hat === 1 ? 0xead8b9 : 0x283145, 0.91);
    m.limb(at(0.98), at(1.06), 0.055, 0xeedec7);
    m.shade(at(1.19), 0.155, 0.61);
    m.shade(at(0.69), 0.18, 0.44);
    m.ball(at(1.19), 0.059, 0.036, 0.07, face);
    m.ball([at(1.16)[0] - s * 0.042, 0.871, at(1.16)[2] + 0.016], 0.023, 0.019, 0.038, face, 7);
  }
  // Face-down backs. These are props, with no playing-card data.
  for (const i of [-1, 1]) {
    m.shape(
      [i * 0.04, 0, 0.684],
      0.035,
      0.052,
      [
        [0.803, 1],
        [0.809, 1],
        [0.809, 0],
      ],
      0xf7e3b3,
      8,
      up,
      0.23,
    );
    m.shape(
      [i * 0.04, 0, 0.684],
      0.03,
      0.046,
      [
        [0.811, 1],
        [0.811, 0],
      ],
      0x294970,
      8,
      up,
      0.23,
    );
  }
  for (let j = 0; j < 3; j++) {
    const x = 0.208 + j * 0.065,
      z = 0.674 - j * 0.035;
    const h = 0.055 + ((j + variant) % 3) * 0.034;
    m.shade([x, 0.801, z], 0.088, 0.72);
    m.disc(x, 0.801, z, 0.034, h, j === 0 ? 0xe05239 : j === 1 ? 0xeab144 : 0x426eb9, 8);
    m.disc(x, 0.801 + h * 0.65, z, 0.035, 0.008, 0xffe8c1, 8);
  }
  m.disc(-0.135, 0.802, 0.767, 0.038, 0.016, 0xeaa347, 9);
}

function buildRoom(seats: number, occupied: number, seed: number) {
  const m = new Model();
  const layout =
    seats === 2
      ? [
          [-1.73, 0],
          [1.73, 0],
        ]
      : seats === 9
        ? [
            [-0.97, -1],
            [0, -1.17],
            [0.97, -1],
            [1.72, -0.28],
            [1.48, 0.702],
            [0.56, 1.14],
            [-0.56, 1.14],
            [-1.48, 0.702],
            [-1.72, -0.28],
          ]
        : [
            [-0.68, -1.11],
            [0.68, -1.11],
            [1.74, 0],
            [0.68, 1.11],
            [-0.68, 1.11],
            [-1.74, 0],
          ];
  m.pool(0, 0, 2.22, 1.46, 0.86);
  m.pool(0, 0, 1.64, 0.99, 0.96);
  for (const [x, z] of layout) {
    m.pool(x, z, 0.53, 0.47, 0.71);
    const angle = Math.atan2(-x / 1.23, -z);
    const cos = Math.cos(angle),
      sin = Math.sin(angle);
    for (const a of [-0.205, 0.205])
      for (const b of [-0.161, 0.184]) {
        m.pool(x + a * cos + b * sin, z - a * sin + b * cos, 0.122, 0.108, 0.88);
      }
  }
  for (const side of [-1, 1]) {
    m.pool(1.49 * side, -0.95, 0.53, 0.6, 0.48, 0xffaa49);
    m.pool(1.49 * side, -0.95, 0.19, 0.18, 0.87);
  }
  const groundIndices = m.indices.length;
  m.gloss = 0.33;
  m.shape(
    zero,
    1.2,
    0.68,
    [
      [0, 1],
      [0.058, 1],
      [0.11, 0.95],
      [0.19, 0.86],
      [0.54, 0.82],
      [0.62, 0.9],
      [0.664, 1.095],
    ],
    leather,
    40,
    up,
    0.82,
  );
  m.shape(
    zero,
    1.17,
    0.67,
    [
      [0.089, 0.99],
      [0.1, 1],
      [0.132, 0.98],
      [0.146, 0.93],
    ],
    brass,
    40,
    up,
    0.82,
  );
  // Join the pedestal to the underside of the rail.
  m.shape(
    zero,
    1.4,
    0.84,
    [
      [0.63, 0],
      [0.63, 0.94],
      [0.665, 1],
      [0.707, 1],
    ],
    walnut,
    64,
    up,
    0.77,
  );
  const rim = (profile: Ring[], color: number) => m.shape(zero, 1.45, 0.875, profile, color, 96, up, 0.77);
  rim(
    [
      [0.65, 0.94],
      [0.72, 1],
      [0.766, 1],
    ],
    walnut,
  );
  rim(
    [
      [0.717, 1.004],
      [0.743, 1.004],
    ],
    brass,
  );
  rim(
    [
      [0.745, 1],
      [0.8, 1.008],
      [0.834, 0.984],
      [0.844, 0.945],
      [0.82, 0.907],
      [0.79, 0.9],
    ],
    0x301f24,
  );
  rim(
    [
      [0.825, 0.916],
      [0.825, 0.901],
      [0.8, 0.896],
    ],
    brass,
  );
  // Discrete inlays on the rail follow the same superellipse as the cushion.
  for (let i = 0; i < 24; i++) {
    const a = (tau * i) / 24;
    const rail = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 0.77) * 0.952;
    m.disc(1.45 * rail(Math.cos(a)), 0.841, 0.875 * rail(Math.sin(a)), 0.017, 0.006, brass, 8);
  }
  m.gloss = -1;
  rim(
    [
      [0.8, 0.905],
      [0.8, 0],
    ],
    0x0d6961,
  );
  m.gloss = 0.3;
  rim(
    [
      [0.805, 0.811],
      [0.805, 0.797],
    ],
    0xae8851,
  );
  // Short burnished lanterns cast a warm light on the ice and rail.
  for (const s of [-1, 1]) {
    const x = s * 1.49,
      z = -0.95;
    m.disc(x, 0, z, 0.105, 0.17, leather);
    m.disc(x, 0.17, z, 0.039, 0.39, brass);
    m.disc(x, 0.55, z, 0.095, 0.047, leather);
    m.disc(x, 0.59, z, 0.074, 0.16, 0xffe096);
    m.shape(
      [x, 0, z],
      0.125,
      0.125,
      [
        [0.75, 1],
        [0.777, 1],
        [0.885, 0],
      ],
      0x5a3221,
      8,
    );
    m.ball([x, 0.88, z], 0.029, 0.028, 0.029, brass, 7);
  }
  // Brass lamp housings just below the rail.
  for (const s of [-1, 1]) {
    m.ball([s * 0.89, 0.71, 0.764], 0.085, 0.023, 0.027, 0xffde94);
    m.ball([s * 1.34, 0.71, 0.375], 0.056, 0.023, 0.027, 0xffde94);
  }
  const order = seats === 9 ? [1, 4, 8, 6, 2, 7, 3, 0, 5] : seats === 2 ? [0, 1] : [0, 2, 5, 3, 1, 4];
  layout.forEach(([x, z], i) => {
    m.seat(x, z, Math.atan2(-x / 1.23, -z));
    chair(m);
    if (order.indexOf(i) < occupied) guest(m, (seed + i * 7) % 53, i);
  });
  const solidEnd = m.indices.length;
  for (const [x, z, radius, strength] of m.feltShadows) {
    m.pool(x, z, radius, radius, strength, 0x001014, 0.802);
  }
  if (m.vertices.length / stride > 65535) throw Error('Lake model exceeds index range');
  return { groundIndices, solidEnd, vertices: new Float32Array(m.vertices), indices: new Uint16Array(m.indices) };
}

export function roomModel(seats: number, occupied: number, id: string): Geometry {
  let seed = 0;
  for (const letter of id) seed = (seed * 31 + letter.charCodeAt(0)) % 251;
  return buildRoom(seats, occupied, seed);
}
