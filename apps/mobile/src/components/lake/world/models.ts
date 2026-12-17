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

  // Sweep a tapered strand along a quadratic curve. Carry one side vector
  // down the curve to avoid twisting at the crown or part.
  lock(a: V, b: V, c: V, width: number, color: number, tip = 0.13) {
    const start = this.vertices.length / stride;
    const sides = 8,
      segments = 7;
    const delta: V = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const reference: V = Math.abs(unit(delta)[2]) > 0.84 ? up : forward;
    const world = (p: V, i: number) => this.right[i] * p[0] + this.front[i] * p[2] + up[i] * p[1];
    const base = [(color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255];
    for (let j = 0; j <= segments; j++) {
      const t = j / segments,
        u = 1 - t;
      const center = [0, 1, 2].map((i) => u * u * a[i] + 2 * u * t * b[i] + t * t * c[i]);
      const tangent = unit([0, 1, 2].map((i) => u * (b[i] - a[i]) + t * (c[i] - b[i])) as V);
      const side = unit(cross(tangent, reference)),
        binormal = cross(tangent, side);
      const radius = width * (j === 0 ? 0 : Math.pow(Math.sin(t * Math.PI), 0.65) * (1 - 0.4 * t) + tip * t);
      for (let k = 0; k < sides; k++) {
        const phase = (tau * k) / sides;
        const n = [0, 1, 2].map((i) => side[i] * Math.cos(phase) + binormal[i] * Math.sin(phase)) as V;
        const p = center.map((v, i) => v + n[i] * radius) as V;
        p[0] += Math.max(0, p[1] - 1.02) * this.tilt;
        p[2] += Math.max(0, p[1] - 0.68) * this.lean;
        const v = this.vertices;
        v.push(
          this.origin[0] + world(p, 0),
          p[1],
          this.origin[2] + world(p, 2),
          world(n, 0),
          n[1],
          world(n, 2),
          base[0],
          base[1],
          base[2],
          0.13,
        );
        if (j) {
          const l = start + j * sides + k,
            r = start + j * sides + ((k + 1) % sides);
          this.indices.push(l - sides, l, r, r, r - sides, l - sides);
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
// Each look is a complete outfit. Guests alternate in seating order, so
// even a heads-up table gets two distinct silhouettes. No account data.
const guests = [
  { style: 'waves', skin: 0xffc59f, hair: 0x682c1c, shine: 0xb86035, jacket: 0x167e76, trim: 0xb3e3cf },
  { style: 'quiff', skin: 0xca8558, hair: 0x29191e, shine: 0x5b3830, jacket: 0x253c64, trim: 0xd7e7ef },
  { style: 'coil', skin: 0x97543b, hair: 0x281723, shine: 0x553335, jacket: 0xe2ae61, trim: 0xffecce },
  { style: 'beard', skin: 0xf0ab79, hair: 0x64331f, shine: 0x984729, jacket: 0x285556, trim: 0xf4dcab },
  { style: 'pony', skin: 0xefac82, hair: 0x211923, shine: 0x49303a, jacket: 0xb4254d, trim: 0xf4c1af },
  { style: 'crop', skin: 0x82452d, hair: 0x201820, shine: 0x423031, jacket: 0xf5e5cb, trim: 0x2b2435 },
  { style: 'bob', skin: 0xffcba5, hair: 0xce8b40, shine: 0xffda91, jacket: 0x43669b, trim: 0xe8eef9 },
  { style: 'swept', skin: 0xe9a275, hair: 0x201722, shine: 0x473034, jacket: 0x812d42, trim: 0xffebd0 },
  { style: 'waves', skin: 0xb56d4a, hair: 0x2e1a20, shine: 0x704435, jacket: 0xe6d8c8, trim: 0x8d4041 },
  { style: 'beard', skin: 0xae6042, hair: 0x231820, shine: 0x593932, jacket: 0x49516a, trim: 0xe8c67f },
  { style: 'pony', skin: 0xffbb93, hair: 0x9a4021, shine: 0xe48742, jacket: 0x763a70, trim: 0xffd59f },
  { style: 'quiff', skin: 0xfac398, hair: 0x91603c, shine: 0xe5b676, jacket: 0x26465a, trim: 0xcca065 },
] as const;
type Guest = (typeof guests)[number];

function portrait(m: Model, look: Guest, feminine: boolean) {
  const { skin, hair, shine, style } = look;
  const brow = hair === 0xce8b40 ? 0x79482d : hair;
  const lips = feminine ? 0xac2945 : 0x6d302e;
  m.gloss = 0.04;
  // Tapered jaw and chin, cheekbones, forehead.
  m.shape(
    [0, 0, 0.097],
    feminine ? 0.14 : 0.15,
    0.155,
    [
      [1.074, 0],
      [1.082, 0.46],
      [1.112, feminine ? 0.72 : 0.84],
      [1.175, 0.985],
      [1.207, 1],
      [1.258, 0.988],
      [1.309, 0.96],
      [1.366, 0.78],
      [1.404, 0.5],
      [1.421, 0],
    ],
    skin,
    22,
    up,
    0.92,
  );
  m.limb([0, 1.215, 0.242], [0, 1.176, 0.256], 0.012, skin, 1.2);
  m.ball([0, 1.173, 0.258], 0.016, 0.012, 0.013, skin);
  for (const s of [-1, 1]) {
    const ear = feminine ? 0.14 : 0.15;
    m.ball([s * ear, 1.188, 0.089], 0.023, 0.041, 0.022, skin, 8);
    if (feminine) {
      m.ball([s * (ear + 0.013), 1.161, 0.104], 0.014, 0.015, 0.014, brass, 8);
      m.ball([s * (ear + 0.014), 1.138, 0.105], 0.012, 0.018, 0.012, 0xffefcd, 8);
    }
    // Whites, dark iris, reflected sky, upper lid and arched brow.
    m.ball([s * 0.059, 1.218, 0.238], 0.032, 0.015, 0.009, 0xffeee0, 10);
    m.ball([s * 0.054, 1.218, 0.245], 0.015, 0.015, 0.008, 0x171423, 10);
    m.ball([s * 0.054 - 0.004, 1.221, 0.253], 0.004, 0.004, 0.003, 0xeaffff, 6);
    m.limb([s * 0.031, 1.225, 0.249], [s * 0.067, 1.23, 0.243], 0.006, brow);
    m.limb([s * 0.067, 1.23, 0.243], [s * (feminine ? 0.105 : 0.093), 1.232, 0.221], 0.006, brow, 0.5);
    m.limb([s * 0.027, 1.265, 0.252], [s * 0.073, 1.269, 0.238], feminine ? 0.007 : 0.01, brow, 0.85);
    m.limb([s * 0.073, 1.269, 0.238], [s * 0.107, 1.255, 0.207], 0.007, brow, 0.4);
    m.limb([0, 1.135, 0.234], [s * 0.043, 1.145, 0.225], feminine ? 0.009 : 0.006, lips, 0.45);
  }
  if (style === 'beard') {
    m.shape(
      [0, 0, 0.094],
      0.149,
      0.153,
      [
        [1.045, 0],
        [1.058, 0.56],
        [1.092, 0.845],
        [1.128, 0.91],
      ],
      hair,
      18,
      up,
      0.77,
    );
    for (const s of [-1, 1]) {
      m.limb([s * 0.119, 1.117, 0.147], [s * 0.144, 1.193, 0.1], 0.036, hair, 0.42);
      m.limb([s * 0.006, 1.154, 0.244], [s * 0.055, 1.143, 0.228], 0.011, hair, 0.75);
    }
  }

  // Layer locks around the skull rather than placing a cap over the eyes.
  m.gloss = 0.14;
  m.ball([0, 1.268, 0.008], 0.167, 0.173, 0.137, hair, 16);
  m.ball([0, 1.36, 0.079], 0.162, 0.096, 0.163, hair, 18);
  for (const s of [-1, 1]) {
    m.ball([s * 0.131, 1.291, 0.079], 0.036, 0.09, 0.081, hair);
  }
  if (style === 'coil' || style === 'crop') {
    const puff = style === 'coil';
    for (let k = 0; k < 12; k++) {
      const a = (tau * k) / 12;
      m.ball(
        [Math.cos(a) * 0.135, 1.356 + 0.02 * Math.cos(a * 3), 0.075 + Math.sin(a) * 0.132],
        0.051,
        0.071,
        0.054,
        hair,
        8,
      );
      if (puff)
        m.ball(
          [0.095 * Math.cos(a), 1.467 + 0.045 * Math.sin(a * 3), -0.037 + 0.092 * Math.sin(a)],
          0.089,
          0.086,
          0.082,
          k % 4 === 0 ? shine : hair,
          8,
        );
    }
    if (puff) m.ball([0, 1.498, -0.023], 0.138, 0.097, 0.138, hair);
  } else if (feminine) {
    const long = style === 'waves',
      pony = style === 'pony';
    if (pony) {
      m.ball([0, 1.395, -0.096], 0.075, 0.074, 0.078, brass);
      m.limb([0, 1.426, -0.112], [-0.049, 1.298, -0.193], 0.083, hair, 1.12);
      m.limb([-0.049, 1.298, -0.193], [0.042, 0.912, -0.198], 0.093, hair, 0.46);
    } else {
      m.shape(
        [0, 0, -0.058],
        0.176,
        0.125,
        [
          [long ? 0.88 : 1.062, 0],
          [long ? 0.909 : 1.078, 0.89],
          [1.19, 1],
          [1.317, 0.9],
          [1.402, 0.63],
        ],
        hair,
        18,
      );
    }
    for (const side of [-1, 1]) {
      const root: V = [-0.034, 1.418, 0.112],
        temple: V = [side * 0.154, 1.259, 0.138];
      m.lock(root, [side * 0.135, 1.421, 0.22], temple, 0.066, hair);
      m.lock([-0.021, 1.424, 0.124], [side * 0.125, 1.462, 0.236], temple, 0.012, shine);
      if (!pony) {
        const end: V = [side * 0.165, long ? 1.047 : 1.084, 0.101];
        m.lock([side * 0.072, 1.393, 0.101], [side * 0.229, 1.28, 0.178], end, 0.065, hair);
        m.lock([side * 0.121, 1.369, 0.102], [side * 0.238, 1.25, 0.224], end, 0.012, shine);
        if (long) {
          m.lock(
            [side * 0.169, 1.209, 0.151],
            [side * 0.23, 1.074, 0.142],
            [side * 0.109, 0.931, 0.239],
            0.055,
            hair,
          );
          m.lock(
            [side * 0.164, 1.26, 0.063],
            [side * 0.241, 1.08, 0.021],
            [side * 0.231, 0.937, 0.109],
            0.044,
            hair,
          );
        }
      }
    }
  } else {
    const dir = style === 'swept' ? -1 : 1;
    for (let k = 0; k < 5; k++) {
      const z = 0.19 - k * 0.047;
      const h = 1.33 + k * 0.009;
      m.lock(
        [-0.147 * dir, h - 0.052, z - 0.035],
        [0.041 * dir, 1.574 - k * 0.009, z + 0.058],
        [0.16 * dir, h - 0.061, z - 0.065],
        0.077,
        hair,
      );
      if (k < 3)
        m.lock(
          [-0.141 * dir, h - 0.04, z],
          [0.031 * dir, 1.628 - k * 0.012, z + 0.119],
          [0.154 * dir, h - 0.017, z - 0.023],
          0.012,
          shine,
        );
    }
  }
  m.gloss = 0.05;
}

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
function guest(m: Model, variant: number) {
  const look = guests[variant];
  const { skin: face, jacket: coat, trim } = look;
  const feminine = variant % 2 === 0;
  const shoulder = feminine ? 0.208 : 0.251;
  const pants = 0x202738;
  m.lean = 0.015 + (variant % 4) * 0.046;
  m.tilt = Math.sin(variant) * 0.09;
  for (const s of [-1, 1]) {
    m.limb([s * 0.108, 0.53, 0], [s * 0.154, 0.505, 0.43], 0.112, pants);
    m.limb([s * 0.154, 0.505, 0.43], [s * 0.153, 0.136, 0.32], 0.083, pants);
    m.ball([s * 0.153, 0.097, 0.393], 0.086, 0.072, 0.159, 0x1b1820);
  }
  m.shape(
    [0, 0, 0.035],
    shoulder,
    0.16,
    [
      [0.49, 0.84],
      [0.681, feminine ? 0.77 : 0.86],
      [0.87, 0.93],
      [0.958, 1],
      [1.003, 0.85],
      [1.035, 0.52],
    ],
    coat,
    16,
  );
  m.disc(0, 0.998, 0.068, feminine ? 0.064 : 0.079, 0.153, face);
  m.shape(
    [0, 0, 0.063],
    0.114,
    0.118,
    [
      [1.004, 1],
      [1.054, 0.89],
      [1.061, 0.63],
    ],
    trim,
    14,
  );
  for (const s of [-1, 1]) {
    m.limb([s * 0.105, 1.021, 0.117], [s * 0.012, 0.854, 0.201], 0.03, trim, 0.56);
    m.limb([s * 0.14, 0.995, 0.141], [s * 0.031, 0.831, 0.199], 0.032, coat, 0.49);
  }
  m.ball([0, 0.914, 0.202], 0.017, 0.021, 0.014, brass);
  portrait(m, look, feminine);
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
    m.ball([s * shoulder * 0.72, 0.94, 0.056], feminine ? 0.083 : 0.101, 0.093, 0.105, coat);
    m.limb([s * shoulder * 0.74, 0.944, 0.069], elbow, feminine ? 0.085 : 0.099, coat, 0.81);
    m.ball(elbow, 0.081, 0.08, 0.081, coat, 12);
    m.limb(elbow, at(0.87), 0.08, coat, 0.78);
    m.limb(at(0.81), at(0.99), 0.065, trim, 0.91);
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
    const index = order.indexOf(i);
    if (index < occupied) guest(m, (seed + index * 5) % guests.length);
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
