import type { SeatNo } from './types';

/**
 * The given seats in clockwise order starting with the first seat after
 * `from`. Clockwise means increasing seat number, wrapping round. If `from` is
 * itself in the list it comes last.
 */
export function clockwiseAfter(seats: readonly SeatNo[], from: SeatNo): SeatNo[] {
  const sorted = [...seats].sort((a, b) => a - b);
  return [...sorted.filter((seat) => seat > from), ...sorted.filter((seat) => seat <= from)];
}

/** The first of `seats` clockwise after `from` (never `from` itself unless it is the only seat). */
export function nextSeatAfter(seats: readonly SeatNo[], from: SeatNo): SeatNo | null {
  const order = clockwiseAfter(seats, from);
  return order[0] ?? null;
}
