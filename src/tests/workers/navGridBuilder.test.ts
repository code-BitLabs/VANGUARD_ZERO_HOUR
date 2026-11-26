import { describe, expect, it } from 'vitest';
import type { ElevatedNavSurfaceDescriptor, NavPortalInput } from '@/src/navigation/NavContracts';
import type { SpatialAABB, SpatialBroadphasePort } from '@/src/physics/SpatialHash';
import {
  buildElevatedSurfaceGrids,
  buildGroundBlockedGrid,
  isNavCellBlockedAtElevation,
  openGroundPortalCells,
} from '@/src/workers/navigation/NavGridBuilder';

function fakeHash(boxes: SpatialAABB[] = []): SpatialBroadphasePort {
  return {
    insert: () => {},
    remove: () => false,
    update: () => {},
    getBox: () => undefined,
    hasBox: () => false,
    queryAABB: (_minX, _minZ, _maxX, _maxZ, _mask, out) => {
      out.length = 0;
      for (const b of boxes) out.push(b);
      return out;
    },
    queryRadius: (_cx, _cz, _r, _mask, out) => {
      out.length = 0;
      return out;
    },
    getAllBoxes: () => boxes,
    getBoxCount: () => boxes.length,
    clear: () => {},
  };
}

function box(tag: SpatialAABB['tag'], minY: number, maxY: number): SpatialAABB {
  return {
    id: `b_${tag}_${minY}`,
    minX: 0,
    maxX: 1,
    minY,
    maxY,
    minZ: 0,
    maxZ: 1,
    layer: 1,
    tag,
  };
}

const groundScratch: SpatialAABB[] = [];

function portal(overrides: Partial<NavPortalInput>): NavPortalInput {
  return {
    portalId: 1,
    portalKey: 'p1',
    kind: 'stair',
    fromSurfaceId: 0,
    toSurfaceId: 1,
    fromX: 0,
    fromY: 0,
    fromZ: 0,
    toX: 0,
    toY: 0,
    toZ: 0,
    fromFloorIndex: 0,
    toFloorIndex: 0,
    width: 1,
    clearanceHeight: 2,
    slopeDeg: 30,
    baseCost: 1,
    dynamicWaitCost: 0,
    allowedProfilesMask: 0xffffffff,
    maxConcurrentOccupants: 1,
    activeOccupants: 0,
    enabled: true,
    bidirectional: false,
    ...overrides,
  };
}

describe('NavGridBuilder', () => {
  it('opens every ground cell when nothing blocks it', () => {
    const grid = buildGroundBlockedGrid(fakeHash(), groundScratch);
    expect(grid.width).toBe(160);
    expect(grid.height).toBe(160);
    expect(grid.blocked.length).toBe(160 * 160);
    expect(grid.blocked.some((v) => v === 1)).toBe(false);
  });

  it('marks cells blocked by an obstacle inside the capsule band', () => {
    const grid = buildGroundBlockedGrid(fakeHash([box('building_wall', 0.5, 1.6)]), groundScratch);
    expect(grid.blocked.some((v) => v === 1)).toBe(true);
  });

  it('ignores cargo lift gates, which are dynamic portals', () => {
    const grid = buildGroundBlockedGrid(fakeHash([box('cargo_lift_gate', 0.5, 1.6)]), groundScratch);
    expect(grid.blocked.some((v) => v === 1)).toBe(false);
  });

  it('blocks cells below the world floor even without geometry', () => {
    const blocked = isNavCellBlockedAtElevation(
      fakeHash(),
      0,
      0,
      0,
      groundScratch,
      () => -1
    );
    expect(blocked).toBe(1);
  });

  it('does not block terrain dips for elevated surfaces', () => {
    const blocked = isNavCellBlockedAtElevation(
      fakeHash(),
      0,
      0,
      6,
      groundScratch,
      () => -1
    );
    expect(blocked).toBe(0);
  });

  it('clears ground portal entry and exit cells', () => {
    const grid = buildGroundBlockedGrid(fakeHash([box('building_wall', 0.5, 1.6)]), groundScratch);
    expect(grid.blocked.some((v) => v === 1)).toBe(true);

    const p = portal({
      fromX: grid.originX + grid.cellSize * 0.5,
      fromZ: grid.originZ + grid.cellSize * 0.5,
      toX: grid.originX + grid.cellSize * 0.5,
      toY: 3,
      toZ: grid.originZ + grid.cellSize * 0.5,
    });
    openGroundPortalCells(grid, [p]);

    // The single cell covering the portal origin must now be open.
    const cx = Math.floor((p.fromX - grid.originX) / grid.cellSize);
    const cz = Math.floor((p.fromZ - grid.originZ) / grid.cellSize);
    expect(grid.blocked[cz * grid.width + cx]).toBe(0);
  });

  it('keeps cells outside an elevated walkable bound blocked', () => {
    const descriptor: ElevatedNavSurfaceDescriptor = {
      surfaceId: 1,
      name: 'roof',
      minX: 4,
      maxX: 8,
      minZ: 4,
      maxZ: 8,
      elevationY: 4,
      walkableBounds: [{ minX: 4, maxX: 5, minZ: 4, maxZ: 5 }],
    };
    const { wireSurfaces, syncSurfaces } = buildElevatedSurfaceGrids(
      fakeHash(),
      groundScratch,
      [descriptor],
      []
    );

    expect(wireSurfaces.length).toBe(1);
    expect(syncSurfaces.length).toBe(1);
    // Some cells fall outside the narrow walkable bound and must be blocked.
    expect(syncSurfaces[0].blocked.some((v) => v === 1)).toBe(true);
    expect(wireSurfaces[0].blockedBuffer.byteLength).toBe(
      syncSurfaces[0].blocked.buffer.byteLength
    );
  });

  it('clears elevated portal anchor cells', () => {
    const descriptor: ElevatedNavSurfaceDescriptor = {
      surfaceId: 2,
      name: 'deck',
      minX: 0,
      maxX: 4,
      minZ: 0,
      maxZ: 4,
      elevationY: 4,
      walkableBounds: [{ minX: 0, maxX: 2, minZ: 0, maxZ: 2 }],
    };
    const toDeck = portal({
      portalId: 7,
      portalKey: 'p7',
      toSurfaceId: 2,
      fromX: 3.5,
      fromZ: 3.5,
      toX: 3.5,
      toY: 4,
      toZ: 3.5,
    });
    const { syncSurfaces } = buildElevatedSurfaceGrids(
      fakeHash(),
      groundScratch,
      [descriptor],
      [toDeck]
    );
    const surf = syncSurfaces[0];
    const cx = Math.floor((toDeck.toX - surf.originX) / surf.cellSize);
    const cz = Math.floor((toDeck.toZ - surf.originZ) / surf.cellSize);
    expect(surf.blocked[cz * surf.width + cx]).toBe(0);
  });
});
