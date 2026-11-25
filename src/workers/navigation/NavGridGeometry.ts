/**
 * Pure navigation grid geometry: defaults, cell addressing, Bresenham grid LOS,
 * and dynamic blocked-cell updates.
 *
 * Zero Three.js, DOM or worker globals. Shared by `navigationCore`, the navigation
 * worker and unit/benchmark suites.
 */

export const NAV_GRID_DEFAULTS = {
  width: 160,
  height: 160,
  cellSize: 2,
  originX: -160,
  originZ: -160,
  maxIter: 4096,
} as const;

export interface NavGridState {
  width: number;
  height: number;
  cellSize: number;
  originX: number;
  originZ: number;
  blocked: Uint8Array;
}

/**
 * Maps world (wx, wz) onto a linear grid index on the half-open domain
 * [originX, originX + width * cellSize) x [originZ, originZ + height * cellSize).
 * Returns -1 when coordinates are non-finite or outside bounds (never clamps silently).
 */
export function worldToCellIndex(wx: number, wz: number, g: NavGridState): number {
  if (!Number.isFinite(wx) || !Number.isFinite(wz)) return -1;
  const cx = Math.floor((wx - g.originX) / g.cellSize);
  const cz = Math.floor((wz - g.originZ) / g.cellSize);
  if (cx < 0 || cx >= g.width || cz < 0 || cz >= g.height) {
    return -1;
  }
  return cz * g.width + cx;
}

export function cellIndexToWorld(cellIdx: number, g: NavGridState, out: Float32Array): void {
  const cx = cellIdx % g.width;
  const cz = (cellIdx / g.width) | 0;
  out[0] = g.originX + (cx + 0.5) * g.cellSize;
  out[1] = g.originZ + (cz + 0.5) * g.cellSize;
}

/**
 * Checks grid-cell line-of-sight between (x0, z0) and (x1, z1) using integer Bresenham
 * stepping, rejecting any step that passes through a blocked cell or cuts diagonally
 * across a blocked orthogonal neighbor.
 */
export function hasGridLineOfSight(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  g: NavGridState
): boolean {
  const w = g.width;
  const blocked = g.blocked;
  let cx = x0;
  let cz = z0;

  if (cx < 0 || cx >= w || cz < 0 || cz >= g.height) return false;
  if (x1 < 0 || x1 >= w || z1 < 0 || z1 >= g.height) return false;
  if (blocked[cz * w + cx] === 1 || blocked[z1 * w + x1] === 1) return false;

  const dx = Math.abs(x1 - x0);
  const dz = Math.abs(z1 - z0);
  const sx = x0 < x1 ? 1 : -1;
  const sz = z0 < z1 ? 1 : -1;
  let err = dx - dz;

  while (cx !== x1 || cz !== z1) {
    const e2 = err * 2;
    const stepX = e2 > -dz;
    const stepZ = e2 < dx;

    if (stepX && stepZ) {
      const n1 = cz * w + (cx + sx);
      const n2 = (cz + sz) * w + cx;
      if (blocked[n1] === 1 || blocked[n2] === 1) return false;
      err -= dz;
      err += dx;
      cx += sx;
      cz += sz;
    } else if (stepX) {
      err -= dz;
      cx += sx;
    } else if (stepZ) {
      err += dx;
      cz += sz;
    }

    if (blocked[cz * w + cx] === 1) return false;
  }

  return true;
}

/**
 * Applies compact [cellIndex, blockedFlag] pair updates in place after dynamic destruction.
 */
export function applyCellUpdates(updates: Uint16Array, g: NavGridState): number {
  let applied = 0;
  const maxIdx = g.blocked.length;
  for (let i = 0; i + 1 < updates.length; i += 2) {
    const cellIdx = updates[i];
    if (cellIdx < maxIdx) {
      g.blocked[cellIdx] = updates[i + 1] !== 0 ? 1 : 0;
      applied++;
    }
  }
  return applied;
}
