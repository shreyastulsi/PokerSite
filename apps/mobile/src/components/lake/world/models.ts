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
export type Geometry = { vertices: Float32Array; indices: Uint16Array };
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
  leather = 0x45282a,
  walnut = 0x854632;
const fabrics = [0xbc4838, 0x1b526a, 0xd59032, 0x668095, 0x4f8573, 0x7e456a, 0x294078, 0xe2ccad, 0x2d777a];
const skin = [0xcf8556, 0xffc597, 0x975235, 0xe2a273, 0xf5b67d, 0x804632];
const hair = [0x271827, 0x633321, 0xe2ac62, 0x2b2021, 0x412328, 0xae4d29];

function chair(m: Model) {
  m.gloss = 0.32;
  for (const x of [-0.18, 0.18])
    for (const z of [-0.14, 0.16]) {
      m.limb([x * 1.14, 0.04, z * 1.15], [x, 0.43, z], 0.033, leather);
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
  m.gloss = 0.08;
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
  m.disc(0, 1.016, 0.068, 0.097, 0.16, face);
  m.ball([0, 1.214, 0.1], 0.155, 0.187, 0.166, face, 14);
  m.limb([-0.028, 1.133, 0.242], [0.028, 1.133, 0.242], 0.006, 0x7b4635);
  m.ball([0, 1.186, 0.258], 0.032, 0.031, 0.029, face, 7);
  for (const s of [-1, 1]) {
    m.ball([s * 0.148, 1.2, 0.095], 0.028, 0.042, 0.028, face, 7);
    m.ball([s * 0.061, 1.224, 0.252], 0.012, 0.016, 0.008, 0x21191b, 6);
    m.limb([s * 0.04, 1.254, 0.253], [s * 0.085, 1.255, 0.239], 0.009, locks);
  }
  m.ball([0, 1.26, 0.042], 0.17, 0.189, 0.165, locks, 14);
  m.ball([-0.026, 1.361, 0.141], 0.158, 0.103, 0.137, locks, 12);
  if (hat === 0 || hat === 3) {
    m.ball([0, 1.384, 0.09], 0.183, 0.15, 0.198, hat === 0 ? 0x204353 : 0x904039);
    m.shape(
      [0, 0, 0.09],
      0.188,
      0.199,
      [
        [1.313, 0.96],
        [1.34, 1],
        [1.38, 0.98],
      ],
      hat === 0 ? 0x408591 : 0xec975c,
    );
    if (hat === 3) m.ball([0, 1.534, 0.06], 0.056, 0.057, 0.06, 0xffdeb0, 8);
  } else if (hat === 2) {
    m.ball([0, 1.22, -0.093], 0.141, 0.21, 0.096, locks);
    m.ball([0, 1.428, -0.021], 0.112, 0.105, 0.103, locks);
  } else if (hat === 4) {
    m.ball([0, 1.116, 0.177], 0.132, 0.096, 0.099, locks);
  }
  for (const s of [-1, 1]) {
    m.limb([s * 0.192, 0.937, 0.066], [s * 0.27, 0.857, 0.322], 0.097, coat);
    m.ball([s * 0.26, 0.868, 0.32], 0.079, 0.079, 0.079, coat, 8);
    m.limb([s * 0.26, 0.869, 0.32], [s * 0.173, 0.849, 0.573], 0.078, coat, 0.71);
    m.limb([s * 0.173, 0.849, 0.555], [s * 0.16, 0.847, 0.596], 0.058, 0xd6cdbf);
    m.ball([s * 0.146, 0.847, 0.646], 0.057, 0.037, 0.083, face, 8);
    m.ball([s * 0.104, 0.858, 0.637], 0.026, 0.022, 0.04, face, 6);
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
    m.disc(x, 0.801, z, 0.034, h, j === 0 ? 0xe05239 : j === 1 ? 0xeab144 : 0x426eb9, 8);
    m.disc(x, 0.801 + h * 0.65, z, 0.035, 0.008, 0xffe8c1, 8);
  }
  m.disc(-0.135, 0.802, 0.767, 0.038, 0.016, 0xeaa347, 9);
}

function buildRoom(seats: number, occupied: number, seed: number) {
  const m = new Model();
  // Plinth, brushed gold footrest, upholstered rail and baize.
  m.gloss = 0.35;
  // A chamfered ice platform with an illuminated reveal below the rim.
  m.shape(
    zero,
    2.074,
    1.55,
    [
      [0.005, 0.96],
      [0.035, 1],
      [0.071, 0.992],
      [0.085, 0.98],
      [0.085, 0],
    ],
    0x507e82,
    48,
    up,
    0.84,
  );
  m.shape(
    zero,
    2.074,
    1.55,
    [
      [0.037, 1.003],
      [0.055, 1.003],
    ],
    0x91e4ea,
    48,
    up,
    0.84,
  );
  m.shape(
    zero,
    1.2,
    0.68,
    [
      [0.085, 1],
      [0.18, 0.86],
      [0.64, 0.82],
      [0.7, 1],
    ],
    leather,
    40,
    up,
    0.82,
  );
  m.shape(
    zero,
    1.23,
    0.72,
    [
      [0.15, 1],
      [0.19, 1],
    ],
    brass,
    40,
    up,
    0.82,
  );
  const rim = (profile: Ring[], color: number) => m.shape(zero, 1.45, 0.875, profile, color, 56, up, 0.77);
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
    0x442a2b,
  );
  rim(
    [
      [0.825, 0.916],
      [0.825, 0.901],
      [0.8, 0.896],
    ],
    brass,
  );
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
      [0.806, 0.812],
      [0.806, 0.793],
    ],
    0xdabc83,
  );
  // Short burnished lanterns cast a warm light on the ice and rail.
  for (const s of [-1, 1]) {
    const x = s * 1.49,
      z = -0.95;
    m.disc(x, 0.075, z, 0.105, 0.095, leather);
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
  const order = seats === 9 ? [1, 4, 8, 6, 2, 7, 3, 0, 5] : seats === 2 ? [0, 1] : [0, 2, 5, 3, 1, 4];
  layout.forEach(([x, z], i) => {
    m.seat(x, z, Math.atan2(-x / 1.23, -z));
    chair(m);
    if (order.indexOf(i) < occupied) guest(m, (seed + i * 7) % 53, i);
  });
  if (m.vertices.length / stride > 65535) throw Error('Lake model exceeds index range');
  return { vertices: new Float32Array(m.vertices), indices: new Uint16Array(m.indices) };
}

export function roomModel(seats: number, occupied: number, id: string): Geometry {
  let seed = 0;
  for (const letter of id) seed = (seed * 31 + letter.charCodeAt(0)) % 251;
  return buildRoom(seats, occupied, seed);
}
