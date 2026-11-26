import {
  applyCellUpdates,
  worldToCellIndex,
  type NavGridState,
} from '@/src/workers/navigation/NavGridGeometry';
import { DIRS_DX, DIRS_DZ } from './NavGridGeometryConstants';
import type { ElevatedNavSurfaceInput, NavSurfaceState } from './NavSurfaceTypes';

export class NavSurfaceRegistry {
  public grid: NavSurfaceState | null = null;
  public readonly surfaces = new Map<number, NavSurfaceState>();
  public elevatedSurfaceList: NavSurfaceState[] = [];
  public rejectedCellUpdates = 0;

  get elevatedSurfaceCount(): number {
    return this.elevatedSurfaceList.length;
  }

  initGround(
    width: number,
    height: number,
    cellSize: number,
    originX: number,
    originZ: number,
    blocked: Uint8Array
  ): number {
    const ground: NavSurfaceState = {
      surfaceId: 0,
      name: 'ground',
      width,
      height,
      cellSize,
      originX,
      originZ,
      elevationY: 0,
      minY: -4,
      maxY: 2.5,
      blocked,
    };
    this.grid = ground;
    this.surfaces.clear();
    this.surfaces.set(0, ground);
    this.elevatedSurfaceList = [];
    return width * height;
  }

  addElevatedSurfaces(surfaces: readonly ElevatedNavSurfaceInput[]): number {
    let maxCells = this.grid ? this.grid.width * this.grid.height : 0;
    for (let i = 0; i < surfaces.length; i++) {
      const s = surfaces[i];
      if (s.surfaceId <= 0) continue;
      const surfaceState: NavSurfaceState = {
        surfaceId: s.surfaceId,
        name: s.name,
        width: s.width,
        height: s.height,
        cellSize: s.cellSize,
        originX: s.originX,
        originZ: s.originZ,
        elevationY: s.elevationY,
        minY: s.minY,
        maxY: s.maxY,
        blocked: s.blocked,
      };
      this.surfaces.set(s.surfaceId, surfaceState);
      this.elevatedSurfaceList.push(surfaceState);
      const cells = s.width * s.height;
      if (cells > maxCells) maxCells = cells;
    }
    return maxCells;
  }

  getGrid(): NavGridState | null {
    return this.grid;
  }

  getSurface(surfaceId: number): NavSurfaceState | null {
    return this.surfaces.get(surfaceId) ?? null;
  }

  getSurfaceCount(): number {
    return this.surfaces.size;
  }

  applyCellUpdates(updates: Uint16Array, surfaceId = 0): number {
    const surf = this.surfaces.get(surfaceId);
    if (!surf) {
      this.rejectedCellUpdates++;
      return 0;
    }
    return applyCellUpdates(updates, surf);
  }

  resolveSurfaceId(wx: number, wy: number, wz: number): number {
    if (!Number.isFinite(wx) || !Number.isFinite(wy) || !Number.isFinite(wz)) return 0;
    let bestId = 0;
    let bestDiff = Math.abs(wy);

    for (let i = 0; i < this.elevatedSurfaceList.length; i++) {
      const s = this.elevatedSurfaceList[i];
      if (wy < s.minY - 0.65 || wy > s.maxY + 2.4) continue;
      if (
        wx < s.originX ||
        wx >= s.originX + s.width * s.cellSize ||
        wz < s.originZ ||
        wz >= s.originZ + s.height * s.cellSize
      ) {
        continue;
      }
      const idx = worldToCellIndex(wx, wz, s);
      if (idx === -1) continue;
      if (s.blocked[idx] === 1 && !this.hasUnblockedNeighborCell(idx, s)) {
        continue;
      }
      const diff = Math.abs(wy - s.elevationY);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestId = s.surfaceId;
      }
    }

    return bestId;
  }

  private hasUnblockedNeighborCell(cellIdx: number, g: NavGridState): boolean {
    const cx = cellIdx % g.width;
    const cz = (cellIdx / g.width) | 0;
    for (let d = 0; d < 8; d++) {
      const nx = cx + DIRS_DX[d];
      const nz = cz + DIRS_DZ[d];
      if (nx < 0 || nx >= g.width || nz < 0 || nz >= g.height) continue;
      if (g.blocked[nz * g.width + nx] === 0) return true;
    }
    return false;
  }
}
