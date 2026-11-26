import { describe, expect, it } from 'vitest';
import { NavPortalGraph } from '@/src/workers/navigation/NavPortalGraph';
import type { NavPortalInput } from '@/src/navigation/NavContracts';
import { NavLocalSearch } from '@/src/workers/navigation/NavLocalSearch';
import { NavSurfaceRegistry } from '@/src/workers/navigation/NavSurfaceRegistry';

function makeGraph(groundBlocked: Uint8Array = new Uint8Array(64 * 64)) {
  const registry = new NavSurfaceRegistry();
  registry.initGround(64, 64, 2, -64, -64, groundBlocked);
  const search = new NavLocalSearch();
  search.resize(64 * 64);
  const graph = new NavPortalGraph(registry, search);
  return { registry, search, graph };
}

function portal(overrides: Partial<NavPortalInput> = {}): NavPortalInput {
  return {
    portalId: 1,
    portalKey: 'bridge_a',
    kind: 'door' as never,
    fromSurfaceId: 0,
    toSurfaceId: 1,
    fromX: -20,
    fromY: 0,
    fromZ: -20,
    toX: -20,
    toY: 4,
    toZ: -20,
    fromFloorIndex: 0,
    toFloorIndex: 1,
    width: 3,
    clearanceHeight: 2.5,
    slopeDeg: 0,
    baseCost: 2,
    dynamicWaitCost: 0,
    allowedProfilesMask: 0xffff,
    maxConcurrentOccupants: 1,
    activeOccupants: 0,
    enabled: true,
    bidirectional: true,
    ...overrides,
  };
}

describe('NavPortalGraph', () => {
  it('creates forward and reverse edges for a bidirectional portal', () => {
    const { graph } = makeGraph();
    graph.build([portal()]);

    expect(graph.edgeCount).toBe(2);
    expect(graph.directedEdges[0].entrySurfaceId).toBe(0);
    expect(graph.directedEdges[0].exitSurfaceId).toBe(1);
    expect(graph.directedEdges[1].entrySurfaceId).toBe(1);
    expect(graph.directedEdges[1].exitSurfaceId).toBe(0);
    expect(graph.edgesByPortalId.get(1)?.length).toBe(2);
  });

  it('creates only the forward edge for a one-way portal', () => {
    const { graph } = makeGraph();
    graph.build([portal({ bidirectional: false })]);
    expect(graph.edgeCount).toBe(1);
  });

  it('resets all edge state on rebuild', () => {
    const { graph } = makeGraph();
    graph.build([portal()]);
    graph.reset();
    expect(graph.edgeCount).toBe(0);
    expect(graph.edgesByPortalId.size).toBe(0);
    expect(graph.lastPortalAStarCalls).toBe(0);
  });

  it('rejects malformed portal-state updates instead of corrupting edges', () => {
    const { graph } = makeGraph();
    graph.build([portal()]);

    expect(graph.updatePortalState(999)).toBe(false);
    expect(graph.updatePortalState(1, undefined, -5)).toBe(false);
    expect(graph.updatePortalState(1, undefined, undefined, 1.5)).toBe(false);

    expect(graph.updatePortalState(1, false)).toBe(true);
    expect(graph.directedEdges.every((e) => !e.enabled)).toBe(true);
    expect(graph.portalInputs[0].enabled).toBe(false);
  });

  it('returns Infinity for out-of-range pair distance queries', () => {
    const { graph } = makeGraph();
    graph.build([portal()]);
    expect(graph.getPairDistance(-1, 0)).toBe(Infinity);
    expect(graph.getPairDistance(0, 99)).toBe(Infinity);
  });

  it('applies an occupancy penalty that can steer relaxation to another edge', () => {
    const { graph } = makeGraph();
    graph.build([
      portal({ portalId: 1, baseCost: 1, maxConcurrentOccupants: 1, activeOccupants: 1 }),
      portal({ portalId: 2, baseCost: 5, maxConcurrentOccupants: 1, activeOccupants: 0 }),
    ]);

    graph.edgeCompatible.fill(1);
    graph.edgeStartDist.fill(0);
    graph.edgeGoalDist.fill(0);
    graph.relax(graph.edgeCount, graph.directedEdges[0].exitX, 0, graph.directedEdges[0].exitZ);

    expect(graph.result.bestFinalEdge).toBeGreaterThanOrEqual(0);
    expect(graph.result.bestFinalCost).toBeGreaterThan(0);
  });

  it('keeps candidate ordering stable when selecting the k nearest', () => {
    const { graph } = makeGraph();
    const indices = new Int32Array([0, 1, 2, 3]);
    const distSq = new Float32Array([9, 4, 1, 16]);

    const usable = graph.selectKNearest(indices, distSq, 4, 2);

    expect(usable).toBe(2);
    expect(Array.from(indices.slice(0, 2))).toEqual([2, 1]);
  });

  it('reports edge-table memory for budget diagnostics', () => {
    const { graph } = makeGraph();
    graph.build([portal()]);
    expect(graph.memoryBytes()).toBeGreaterThan(0);
  });
});
