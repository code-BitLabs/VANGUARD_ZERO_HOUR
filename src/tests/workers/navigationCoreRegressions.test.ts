import { describe, expect, it } from 'vitest';
import {
  NAV_GRID_DEFAULTS,
  NavigationSolver,
  worldToCellIndex,
  type NavGridState,
} from '@/src/workers/navigationCore';

function emptyGrid(): NavGridState {
  return {
    width: NAV_GRID_DEFAULTS.width,
    height: NAV_GRID_DEFAULTS.height,
    cellSize: NAV_GRID_DEFAULTS.cellSize,
    originX: NAV_GRID_DEFAULTS.originX,
    originZ: NAV_GRID_DEFAULTS.originZ,
    blocked: new Uint8Array(NAV_GRID_DEFAULTS.width * NAV_GRID_DEFAULTS.height),
  };
}

function blockCell(g: NavGridState, wx: number, wz: number): number {
  const idx = worldToCellIndex(wx, wz, g);
  if (idx !== -1) g.blocked[idx] = 1;
  return idx;
}

describe('navigationCore regressions', () => {
  it('rejects cell updates for an unregistered surface instead of corrupting ground', () => {
    const g = emptyGrid();
    const blockedIdx = blockCell(g, 10, 10);
    const solver = new NavigationSolver();
    solver.initGrid(g.width, g.height, g.cellSize, g.originX, g.originZ, g.blocked);

    const updates = new Uint16Array([blockedIdx, 0]);
    expect(solver.applyCellUpdates(updates, 7)).toBe(0);
    expect(solver.rejectedCellUpdates).toBe(1);
    expect(g.blocked[blockedIdx]).toBe(1);
  });

  it('never returns the raw blocked goal coordinate after snapping', () => {
    const g = emptyGrid();
    for (let z = 4; z <= 12; z += 2) {
      for (let x = 4; x <= 12; x += 2) blockCell(g, x, z);
    }
    const solver = new NavigationSolver();
    solver.initGrid(g.width, g.height, g.cellSize, g.originX, g.originZ, g.blocked);

    const ok = solver.computeNextWaypoint(0, 0, 8, 8, 4096);
    expect(ok).toBe(true);
    const wx = solver.outWaypoint[0];
    const wz = solver.outWaypoint[1];
    expect(Math.abs(wx - 8) < 0.01 && Math.abs(wz - 8) < 0.01).toBe(false);
    expect(wx >= 4 && wx < 13 && wz >= 4 && wz < 13).toBe(false);
  });

  it('solves a cross-elevation portal chain without pruning the vertical leg', () => {
    const ground = emptyGrid();
    const solver = new NavigationSolver();
    solver.initMultiSurfaceNavigation(
      {
        width: ground.width,
        height: ground.height,
        cellSize: ground.cellSize,
        originX: ground.originX,
        originZ: ground.originZ,
        blocked: ground.blocked,
      },
      [
        {
          surfaceId: 1,
          name: 'deck',
          width: 32,
          height: 32,
          cellSize: 2,
          originX: -8,
          originZ: -8,
          elevationY: 6,
          minY: 5.4,
          maxY: 7.4,
          blocked: new Uint8Array(32 * 32),
        },
      ],
      [
        {
          portalId: 9,
          portalKey: 'lift_a',
          kind: 'cargo_lift',
          fromSurfaceId: 0,
          toSurfaceId: 1,
          fromX: 0,
          fromY: 0,
          fromZ: 0,
          toX: 0,
          toY: 6,
          toZ: 0,
          fromFloorIndex: 0,
          toFloorIndex: 1,
          width: 2,
          clearanceHeight: 2.5,
          slopeDeg: 0,
          baseCost: 1,
          dynamicWaitCost: 0,
          allowedProfilesMask: 0xffff,
          maxConcurrentOccupants: 1,
          activeOccupants: 0,
          enabled: true,
          bidirectional: true,
        },
      ]
    );

    const coords = new Float32Array(3);
    const meta = new Int32Array(4);
    const ok = solver.computeNextWaypoint3D(0, 0, -10, 0, 6, 0, 1, coords, meta, 4096);
    expect(ok).toBe(true);
    expect(meta[0]).toBe(0);
  });
});
