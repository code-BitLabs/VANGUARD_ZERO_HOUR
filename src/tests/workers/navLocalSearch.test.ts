import { describe, expect, it } from 'vitest';
import { NavLocalSearch } from '@/src/workers/navigation/NavLocalSearch';
import { worldToCellIndex, type NavGridState } from '@/src/workers/navigation/NavGridGeometry';

function grid(size = 32, block: Array<[number, number]> = []): NavGridState {
  const g: NavGridState = {
    width: size,
    height: size,
    cellSize: 2,
    originX: -size,
    originZ: -size,
    blocked: new Uint8Array(size * size),
  };
  for (const [cx, cz] of block) {
    g.blocked[cz * size + cx] = 1;
  }
  return g;
}

function worldOf(cx: number, cz: number, g: NavGridState) {
  return {
    x: g.originX + (cx + 0.5) * g.cellSize,
    z: g.originZ + (cz + 0.5) * g.cellSize,
  };
}

describe('NavLocalSearch', () => {
  it('allocates once and reuses the typed buffers on resize', () => {
    const search = new NavLocalSearch();
    search.resize(64);
    const buffers = search.gScore;
    search.resize(32);
    expect(search.gScore).toBe(buffers);
    expect(search.cellCapacity).toBe(64);
  });

  it('reports an out-of-bounds query and echoes the target', () => {
    const search = new NavLocalSearch();
    const g = grid();
    search.resize(g.width * g.height);
    expect(search.run(g, 999, 999, 1, 1, 128, false)).toBe(false);
    expect(search.oobQueryCount).toBe(1);
    expect(search.outWaypoint[0]).toBe(1);
    expect(search.lastPathDistanceMeters).toBe(Infinity);
  });

  it('finds a straight path on an open grid and reports its distance', () => {
    const search = new NavLocalSearch();
    const g = grid();
    search.resize(g.width * g.height);
    const start = worldOf(4, 4, g);
    const goal = worldOf(10, 4, g);

    expect(search.run(g, start.x, start.z, goal.x, goal.z, 512, false)).toBe(true);
    expect(search.lastGoalReached).toBe(true);
    expect(search.lastChainLength).toBeGreaterThan(1);
    expect(search.lastPathDistanceMeters).toBeCloseTo(12, 5);
    expect(search.outWaypoint[0]).toBeCloseTo(goal.x, 5);
  });

  it('snaps a blocked goal when allowed and never returns the blocked cell', () => {
    const search = new NavLocalSearch();
    const g = grid(32, [[10, 4]]);
    search.resize(g.width * g.height);
    const start = worldOf(4, 4, g);
    const goal = worldOf(10, 4, g);

    expect(search.run(g, start.x, start.z, goal.x, goal.z, 512, true)).toBe(true);
    const blockedGoalIdx = 4 * g.width + 10;
    const returnedIdx = worldToCellIndex(
      search.outWaypoint[0],
      search.outWaypoint[1],
      g
    );
    expect(returnedIdx).not.toBe(blockedGoalIdx);
    expect(g.blocked[returnedIdx]).toBe(0);
  });

  it('reports budget exhaustion while still returning the best partial waypoint', () => {
    const search = new NavLocalSearch();
    const g = grid();
    search.resize(g.width * g.height);
    const start = worldOf(2, 2, g);
    const goal = worldOf(28, 28, g);

    expect(search.run(g, start.x, start.z, goal.x, goal.z, 5, false)).toBe(true);
    expect(search.lastExhaustedBudget).toBe(true);
    expect(search.lastGoalReached).toBe(false);
    expect(search.lastIterations).toBe(5);
  });

  it('keeps heap inspection and generation hooks working for callers', () => {
    const search = new NavLocalSearch();
    search.resize(16);
    search.setSearchGenerationForTest(7);
    expect(search.getSearchGeneration()).toBe(7);
    const inspection = search.inspectHeapForTest();
    expect(inspection.size).toBe(0);
    expect(inspection.hasDuplicates).toBe(false);
  });
});
