/** Height of the ground in metres above sea level, or null where it isn't known. */
export type TerrainLookup = (latitude: number, longitude: number) => number | null;

/**
 * A LiDAR grid of the park (data/json/park_terrain.json, built by
 * evals/tracking/build_app_terrain.mjs). Each row is stored as its first height plus one printable
 * character per cell, holding the step to the next cell.
 */
export interface TerrainGrid {
  south: number;
  west: number;
  latStep: number;
  lonStep: number;
  rows: number;
  cols: number;
  /** Metres per step. */
  quantum: number;
  firstColumn: number[];
  deltas: string;
}

/** Character code of "no change". */
export const DELTA_ZERO = 78;
/** Skipped by the encoder, so that the string needs no JSON escaping. */
const BACKSLASH = 92;

function decode({ rows, cols, quantum, firstColumn, deltas }: TerrainGrid): Float32Array {
  const heights = new Float32Array(rows * cols);
  let d = 0;
  for (let row = 0; row < rows; row++) {
    let steps = firstColumn[row]!;
    heights[row * cols] = steps * quantum;
    for (let col = 1; col < cols; col++) {
      const code = deltas.charCodeAt(d++);
      steps += (code > BACKSLASH ? code - 1 : code) - DELTA_ZERO;
      heights[row * cols + col] = steps * quantum;
    }
  }
  return heights;
}

export function createTerrainLookup(grid: TerrainGrid): TerrainLookup {
  const { south, west, latStep, lonStep, rows, cols } = grid;
  let heights: Float32Array | null = null; // decoded on first use

  return (latitude, longitude) => {
    const y = (latitude - south) / latStep;
    const x = (longitude - west) / lonStep;
    const row = Math.floor(y);
    const col = Math.floor(x);
    if (!(row >= 0 && col >= 0 && row < rows - 1 && col < cols - 1)) return null;

    heights ??= decode(grid);
    const i = row * cols + col;
    const v = y - row;
    const u = x - col;
    const lower = heights[i]! * (1 - u) + heights[i + 1]! * u;
    const upper = heights[i + cols]! * (1 - u) + heights[i + cols + 1]! * u;
    return lower * (1 - v) + upper * v;
  };
}
