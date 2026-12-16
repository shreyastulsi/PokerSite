/** The feed is a wall of tiles: this many across, this far apart, each this much taller than it is wide. */
export const WALL_COLUMNS = 3;
export const WALL_GAP = 2;
export const WALL_SHAPE = 1.4;

export interface WallShape { columns: number; gap: number; tileWidth: number; tileHeight: number }

/**
 * The size of one tile for a screen this wide. The wall runs edge to edge, so the tiles and the gaps
 * between them never add up to more than the width. Nothing is drawn (0 by 0) until the width is known.
 */
export function wallShape(width: number): WallShape {
  const room = Math.floor(width) - WALL_GAP * (WALL_COLUMNS - 1);
  const tileWidth = room > 0 ? Math.floor(room / WALL_COLUMNS) : 0;
  return { columns: WALL_COLUMNS, gap: WALL_GAP, tileWidth, tileHeight: Math.round(tileWidth * WALL_SHAPE) };
}

/** How many tiles fit on a screen this tall: the ones that move before the list says which are in view. */
export function wallFirstScreen(shape: WallShape, height: number): number {
  if (shape.tileHeight <= 0 || height <= 0) return shape.columns * 3;
  return Math.ceil(height / (shape.tileHeight + shape.gap)) * shape.columns;
}
