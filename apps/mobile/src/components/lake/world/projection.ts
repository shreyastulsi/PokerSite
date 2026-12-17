// The camera looks down across the lake. Depth controls the perspective
// scale and the distance each layer moves per unit of camera travel.
const marks = [
  [[0.5, 0.45, 1]],
  [
    [0.36, 0.228, 0.68],
    [0.62, 0.645, 0.82],
  ],
  [
    [0.33, 0.178, 0.465],
    [0.689, 0.443, 0.546],
    [0.335, 0.735, 0.64],
  ],
  [
    [0.26, 0.228, 0.38],
    [0.743, 0.335, 0.405],
    [0.257, 0.579, 0.452],
    [0.737, 0.689, 0.47],
  ],
];
export function compose(width: number, height: number, capacity: number) {
  const count = Math.min(4, Math.max(1, capacity));
  // Reserve room for the fixed-height controls even on shorter phones.
  const limit = (height - 150) * [1.46, 1.04, 0.8, 0.8][count - 1];
  const near = Math.min(width * 0.932, limit);
  return marks[count - 1].map(([x, y, depth]) => ({
    x: x * width,
    y: y * height,
    depth,
    size: near * depth,
    angle: (x - 0.5) * 0.46,
  }));
}
