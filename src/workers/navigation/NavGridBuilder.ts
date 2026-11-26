import type { ElevatedNavSurfaceDescriptor, NavPortalInput } from '@/src/navigation/NavContracts';
import { COLLISION_LAYER, type SpatialAABB, type SpatialBroadphasePort } from '@/src/physics/SpatialHash';
import { NAV_GRID_DEFAULTS, type ElevatedNavSurfaceInput } from '../navigationCore';

const NAV_OBSTACLE_MASK =
  COLLISION_LAYER.WORLD |
  COLLISION_LAYER.COVER |
  COLLISION_LAYER.WINDOW_SILL |
  COLLISION_LAYER.DESTRUCTIBLE;

export interface GroundGridDescriptor {
  width: number;
  height: number;
  cellSize: number;
  originX: number;
  originZ: number;
}

export interface GroundBlockedGrid extends GroundGridDescriptor {
  blocked: Uint8Array;
}

export interface ElevatedSurfaceGrids {
  /** Wire form: `blockedBuffer` is transferred or copied by the caller. */
  wireSurfaces: Array<Omit<ElevatedNavSurfaceInput, 'blocked'> & { blockedBuffer: ArrayBuffer }>;
  /** Synchronous-solver form with a live `blocked` array. */
  syncSurfaces: ElevatedNavSurfaceInput[];
}

export function isNavCellBlockedAtElevation(
  spatialHash: SpatialBroadphasePort,
  wx: number,
  wz: number,
  elevationY: number,
  scratch: SpatialAABB[],
  groundHeightFn?: (x: number, z: number) => number,
  walkableBounds?: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }>
): 0 | 1 {
  if (walkableBounds && walkableBounds.length > 0) {
    let insideAny = false;
    for (let i = 0; i < walkableBounds.length; i++) {
      const b = walkableBounds[i];
      if (wx >= b.minX - 0.15 && wx <= b.maxX + 0.15 && wz >= b.minZ - 0.15 && wz <= b.maxZ + 0.15) {
        insideAny = true;
        break;
      }
    }
    if (!insideAny) return 1;
  }

  const hits = spatialHash.queryAABB(
    wx - 0.52,
    wz - 0.52,
    wx + 0.52,
    wz + 0.52,
    NAV_OBSTACLE_MASK,
    scratch
  );

  let hasBridge = false;
  const bandMinY = elevationY + 0.42;
  const bandMaxY = elevationY + 1.85;

  for (let i = 0; i < hits.length; i++) {
    const box = hits[i];
    if (box.tag === 'bridge' || box.tag === 'catwalk' || box.tag === 'elevated_deck') {
      hasBridge = true;
    }
    // Cargo lift gates are dynamic portals, never permanently block navigation
    if (box.tag === 'cargo_lift_gate' || box.tag === 'cargo_lift_platform') {
      continue;
    }
    if (box.minY < bandMaxY && box.maxY > bandMinY) {
      return 1;
    }
  }

  if (elevationY <= 0.4 && !hasBridge && groundHeightFn && groundHeightFn(wx, wz) <= -0.5) {
    return 1;
  }

  return 0;
}

/** Ground-surface navigation grid at elevation 0, from world collision. */
export function buildGroundBlockedGrid(
  spatialHash: SpatialBroadphasePort,
  scratch: SpatialAABB[],
  groundHeightFn?: (x: number, z: number) => number
): GroundBlockedGrid {
  const { width, height, cellSize, originX, originZ } = NAV_GRID_DEFAULTS;
  const blocked = new Uint8Array(width * height);

  for (let cz = 0; cz < height; cz++) {
    const wz = originZ + (cz + 0.5) * cellSize;
    for (let cx = 0; cx < width; cx++) {
      const wx = originX + (cx + 0.5) * cellSize;
      if (isNavCellBlockedAtElevation(spatialHash, wx, wz, 0, scratch, groundHeightFn) === 1) {
        blocked[cz * width + cx] = 1;
      }
    }
  }

  return { width, height, cellSize, originX, originZ, blocked };
}

/** Clears ground portal entry/exit cells so a blocked cell cannot orphan a portal. */
export function openGroundPortalCells(
  grid: GroundBlockedGrid,
  portals: readonly NavPortalInput[]
): void {
  const { blocked, width, height, cellSize, originX, originZ } = grid;
  for (let i = 0; i < portals.length; i++) {
    const p = portals[i];
    if (p.fromSurfaceId === 0) {
      const cx = Math.floor((p.fromX - originX) / cellSize);
      const cz = Math.floor((p.fromZ - originZ) / cellSize);
      if (cx >= 0 && cx < width && cz >= 0 && cz < height) {
        blocked[cz * width + cx] = 0;
      }
    }
    if (p.bidirectional && p.toSurfaceId === 0) {
      const cx = Math.floor((p.toX - originX) / cellSize);
      const cz = Math.floor((p.toZ - originZ) / cellSize);
      if (cx >= 0 && cx < width && cz >= 0 && cz < height) {
        blocked[cz * width + cx] = 0;
      }
    }
  }
}

/** Per-surface elevated grids, with portal anchor cells guaranteed clear. */
export function buildElevatedSurfaceGrids(
  spatialHash: SpatialBroadphasePort,
  scratch: SpatialAABB[],
  descriptors: readonly ElevatedNavSurfaceDescriptor[],
  portals: readonly NavPortalInput[]
): ElevatedSurfaceGrids {
  const wireSurfaces: ElevatedSurfaceGrids['wireSurfaces'] = [];
  const syncSurfaces: ElevatedSurfaceGrids['syncSurfaces'] = [];

  for (let i = 0; i < descriptors.length; i++) {
    const d = descriptors[i];
    const sCell = Math.max(0.75, d.cellSize ?? 1.25);
    const sWidth = Math.max(2, Math.ceil((d.maxX - d.minX) / sCell));
    const sHeight = Math.max(2, Math.ceil((d.maxZ - d.minZ) / sCell));
    const sBlocked = new Uint8Array(sWidth * sHeight);

    for (let cz = 0; cz < sHeight; cz++) {
      const wz = d.minZ + (cz + 0.5) * sCell;
      for (let cx = 0; cx < sWidth; cx++) {
        const wx = d.minX + (cx + 0.5) * sCell;
        if (
          isNavCellBlockedAtElevation(
            spatialHash,
            wx,
            wz,
            d.elevationY,
            scratch,
            undefined,
            d.walkableBounds
          ) === 1
        ) {
          sBlocked[cz * sWidth + cx] = 1;
        }
      }
    }

    // Guarantee portal anchor cells on this elevated surface remain clear
    for (let pIdx = 0; pIdx < portals.length; pIdx++) {
      const p = portals[pIdx];
      if (p.fromSurfaceId === d.surfaceId) {
        const cx = Math.floor((p.fromX - d.minX) / sCell);
        const cz = Math.floor((p.fromZ - d.minZ) / sCell);
        if (cx >= 0 && cx < sWidth && cz >= 0 && cz < sHeight) {
          sBlocked[cz * sWidth + cx] = 0;
        }
      }
      if (p.toSurfaceId === d.surfaceId) {
        const cx = Math.floor((p.toX - d.minX) / sCell);
        const cz = Math.floor((p.toZ - d.minZ) / sCell);
        if (cx >= 0 && cx < sWidth && cz >= 0 && cz < sHeight) {
          sBlocked[cz * sWidth + cx] = 0;
        }
      }
    }

    wireSurfaces.push({
      surfaceId: d.surfaceId,
      name: d.name,
      width: sWidth,
      height: sHeight,
      cellSize: sCell,
      originX: d.minX,
      originZ: d.minZ,
      elevationY: d.elevationY,
      minY: d.elevationY - 0.6,
      maxY: d.elevationY + 2.0,
      blockedBuffer: sBlocked.buffer,
    });

    syncSurfaces.push({
      surfaceId: d.surfaceId,
      name: d.name,
      width: sWidth,
      height: sHeight,
      cellSize: sCell,
      originX: d.minX,
      originZ: d.minZ,
      elevationY: d.elevationY,
      minY: d.elevationY - 0.6,
      maxY: d.elevationY + 2.0,
      blocked: sBlocked,
    });
  }

  return { wireSurfaces, syncSurfaces };
}
