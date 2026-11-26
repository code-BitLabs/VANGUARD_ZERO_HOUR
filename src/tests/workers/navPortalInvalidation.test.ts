import { describe, expect, it } from 'vitest';
import type { NavPortalInput } from '@/src/navigation/NavContracts';
import {
  NAV_GRID_DEFAULTS,
  NavigationSolver,
  type NavGridState,
} from '@/src/workers/navigationCore';

const WALL_WORLD_X = 0;
const LEFT_PORTAL_X = -28;
const RIGHT_PORTAL_X = 28;

function walledGroundGrid(): NavGridState {
  const g: NavGridState = {
    width: NAV_GRID_DEFAULTS.width,
    height: NAV_GRID_DEFAULTS.height,
    cellSize: NAV_GRID_DEFAULTS.cellSize,
    originX: NAV_GRID_DEFAULTS.originX,
    originZ: NAV_GRID_DEFAULTS.originZ,
    blocked: new Uint8Array(NAV_GRID_DEFAULTS.width * NAV_GRID_DEFAULTS.height),
  };
  const wallCx = Math.floor((WALL_WORLD_X - g.originX) / g.cellSize);
  for (let cz = 0; cz < g.height; cz++) {
    g.blocked[cz * g.width + wallCx] = 1;
  }
  return g;
}

function portal(
  portalId: number,
  portalKey: string,
  fromX: number,
  fromZ: number
): NavPortalInput {
  return {
    portalId,
    portalKey,
    kind: 'stair',
    fromSurfaceId: 0,
    toSurfaceId: 1,
    fromX,
    fromY: 0,
    fromZ,
    toX: fromX,
    toY: 6,
    toZ: fromZ,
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
  };
}

describe('NavigationSolver portal-distance invalidation', () => {
  it('recomputes intra-surface portal distances after barrier cells are cleared', () => {
    const ground = walledGroundGrid();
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
          originX: -32,
          originZ: -32,
          elevationY: 6,
          minY: 5.4,
          maxY: 7.4,
          blocked: new Uint8Array(32 * 32),
        },
      ],
      [
        portal(1, 'left_door', LEFT_PORTAL_X, 0),
        portal(2, 'right_door', RIGHT_PORTAL_X, 0),
      ]
    );

    // Directed edges: 0 = left forward, 1 = left reverse (exit on ground), 2 = right forward
    // (entry on ground), 3 = right reverse. The pair distance 1 -> 2 is a ground-surface route
    // from the left portal's ground anchor to the right portal's ground anchor.
    const FROM_EDGE = 1;
    const TO_EDGE = 2;
    expect(solver.getPortalPairDistanceForTest(FROM_EDGE, TO_EDGE)).toBe(Infinity);

    const wallCx = Math.floor((WALL_WORLD_X - ground.originX) / ground.cellSize);
    const openWall = new Uint16Array(ground.height * 2);
    let ptr = 0;
    for (let cz = 0; cz < ground.height; cz++) {
      openWall[ptr++] = cz * ground.width + wallCx;
      openWall[ptr++] = 0;
    }
    expect(solver.applyCellUpdates(openWall, 0)).toBe(ground.height);

    // The distance table is recomputed lazily on the next 3D solve; a cross-surface query makes
    // sure the solver reaches the portal graph stage instead of short-circuiting on one surface.
    const coords = new Float32Array(3);
    const meta = new Int32Array(4);
    solver.computeNextWaypoint3D(LEFT_PORTAL_X, 0, 0, 0, 6, 0, 1, coords, meta, 512);

    expect(solver.getPortalPairDistanceForTest(FROM_EDGE, TO_EDGE)).toBeLessThan(Infinity);
  });
});
