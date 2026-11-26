// Pure tactical A* navigation core with persistent typed buffers, 1-indexed binary min-heap,
// explicit out-of-bounds sentinel handling, generation-counter search state, Bresenham LOS string-pulling,
// and Hierarchical Hybrid Multi-Elevation Surface + Portal Graph A* search.
// Zero Three.js, DOM, or Web Worker globals so both navigation.worker.ts and Vitest unit/benchmark suites share one implementation.

import { NavSurfaceRegistry } from './navigation/NavSurfaceRegistry';
import { NavLocalSearch } from './navigation/NavLocalSearch';
import { NavPortalGraph } from './navigation/NavPortalGraph';
import type {
  ElevatedNavSurfaceInput,
  NavigationMemoryStats,
  NavSurfaceState,
} from './navigation/NavSurfaceTypes';
export type {
  ElevatedNavSurfaceInput,
  NavigationMemoryStats,
  NavSurfaceState,
} from './navigation/NavSurfaceTypes';
import { canAgentUsePortal, getAgentProfileByCode } from '@/src/navigation/AgentTraversalProfile';

import {
  applyCellUpdates,
  cellIndexToWorld,
  hasGridLineOfSight,
  NAV_GRID_DEFAULTS,
  worldToCellIndex,
  type NavGridState,
} from './navigation/NavGridGeometry';

export {
  applyCellUpdates,
  cellIndexToWorld,
  hasGridLineOfSight,
  NAV_GRID_DEFAULTS,
  worldToCellIndex,
};
export type { NavGridState };
export const TRAVERSAL_FLAGS = {
  NONE: 0,
  PORTAL_APPROACH: 1 << 0,
  PORTAL_TRAVERSE: 1 << 1,
  LIFT_WAIT_BOARD: 1 << 2,
  LIFT_RIDE: 1 << 3,
  PARTIAL_PATH: 1 << 4,
} as const;

import { NavPortalInput } from '@/src/navigation/NavContracts';

export type { NavPortalInput };

/**
 * Zero-allocation A* solver over single NavGridState + Hierarchical Hybrid Multi-Elevation
 * surface graph with precomputed intra-surface portal distance table and capability profiles.
 */
export class NavigationSolver {
  private readonly registry = new NavSurfaceRegistry();
  private get grid(): NavGridState | null {
    return this.registry.grid;
  }
  private get surfaces(): ReadonlyMap<number, NavSurfaceState> {
    return this.registry.surfaces;
  }
  private readonly search = new NavLocalSearch();
  private readonly portal = new NavPortalGraph(this.registry, this.search);
  /** Cell updates naming a surface this solver never registered. */
  public get rejectedCellUpdates(): number {
    return this.registry.rejectedCellUpdates;
  }

  public get outWaypoint(): Float32Array {
    return this.search.outWaypoint;
  }
  public readonly outWaypoint3D = new Float32Array(3);
  public readonly outMeta3D = new Int32Array(4);

  public get oobQueryCount(): number {
    return this.search.oobQueryCount;
  }
  public get lastIterations(): number {
    return this.search.lastIterations;
  }
  public get lastExhaustedBudget(): boolean {
    return this.search.lastExhaustedBudget;
  }
  public get lastGoalReached(): boolean {
    return this.search.lastGoalReached;
  }
  public get lastChainLength(): number {
    return this.search.lastChainLength;
  }
  public get lastPathDistanceMeters(): number {
    return this.search.lastPathDistanceMeters;
  }
  public get lastPortalAStarCalls(): number {
    return this.portal.lastPortalAStarCalls;
  }

  initGrid(
    width: number,
    height: number,
    cellSize: number,
    originX: number,
    originZ: number,
    blocked: Uint8Array
  ): void {
    const cells = this.registry.initGround(width, height, cellSize, originX, originZ, blocked);
    this.portal.reset();
    this.ensureCellScratchCapacity(cells);
  }

  initMultiSurfaceNavigation(
    groundGrid: {
      width: number;
      height: number;
      cellSize: number;
      originX: number;
      originZ: number;
      blocked: Uint8Array;
    },
    elevatedSurfaces: ElevatedNavSurfaceInput[],
    portals: NavPortalInput[]
  ): void {
    this.registry.initGround(
      groundGrid.width,
      groundGrid.height,
      groundGrid.cellSize,
      groundGrid.originX,
      groundGrid.originZ,
      groundGrid.blocked
    );
    const maxCells = this.registry.addElevatedSurfaces(elevatedSurfaces);
    this.ensureCellScratchCapacity(maxCells);
    this.portal.build(portals);
  }

  private ensureCellScratchCapacity(total: number): void {
    this.search.resize(total);
  }

  getGrid(): NavGridState | null {
    return this.registry.getGrid();
  }

  getSurface(surfaceId: number): NavSurfaceState | null {
    return this.registry.getSurface(surfaceId);
  }

  getSurfaceCount(): number {
    return this.registry.getSurfaceCount();
  }

  getPortalPairDistanceForTest(fromEdgeIdx: number, toEdgeIdx: number): number {
    return this.portal.getPairDistance(fromEdgeIdx, toEdgeIdx);
  }

  applyCellUpdates(updates: Uint16Array, surfaceId = 0): number {
    const applied = this.registry.applyCellUpdates(updates, surfaceId);
    // Destroyed or restored barriers change intra-surface portal distances. Without this the portal
    // graph keeps pre-destruction distances and 3D routing silently uses the old topology.
    if (applied > 0) this.portal.invalidateSurfaceDistances(surfaceId);
    return applied;
  }

  updatePortalState(
    portalId: number,
    enabled?: boolean,
    dynamicWaitCost?: number,
    activeOccupants?: number
  ): boolean {
    return this.portal.updatePortalState(portalId, enabled, dynamicWaitCost, activeOccupants);
  }

  getNavigationMemoryStats(): NavigationMemoryStats {
    const groundGridBytes = this.registry.grid ? this.registry.grid.blocked.byteLength : 0;
    let elevatedSurfacesBytes = 0;
    const elevated = this.registry.elevatedSurfaceList;
    for (let i = 0; i < elevated.length; i++) {
      elevatedSurfacesBytes += elevated[i].blocked.byteLength + 64;
    }
    const portalGraphBytes =
      this.portal.edgePairDist.byteLength +
      this.portal.edgeStartDist.byteLength +
      this.portal.edgeGoalDist.byteLength +
      this.portal.edgeCompatible.byteLength +
      this.portal.edgeBestCost.byteLength +
      this.portal.edgePrev.byteLength +
      this.portal.edgeClosed.byteLength +
      this.portal.edgeStartCandIdx.byteLength +
      this.portal.edgeStartCandDistSq.byteLength +
      this.portal.edgeGoalCandIdx.byteLength +
      this.portal.edgeGoalCandDistSq.byteLength +
      this.portal.edgeStartEvaluated.byteLength +
      this.portal.edgeGoalEvaluated.byteLength;
    const scratchBytes =
      this.search.gScore.byteLength +
      this.search.fScore.byteLength +
      this.search.parent.byteLength +
      this.search.visitedGen.byteLength +
      this.search.closedGen.byteLength +
      this.search.heapState.nodes.byteLength +
      this.search.heapState.pos.byteLength +
      this.search.heapState.gen.byteLength +
      this.search.pathChainScratch.byteLength +
      this.outWaypoint.byteLength +
      this.outWaypoint3D.byteLength +
      this.outMeta3D.byteLength;
    return {
      groundGridBytes,
      elevatedSurfacesBytes,
      elevatedSurfaceCount: elevated.length,
      portalGraphBytes,
      portalCount: this.portal.portalInputs.length,
      directedEdgeCount: this.portal.directedEdges.length,
      scratchBytes,
      totalBytes: groundGridBytes + elevatedSurfacesBytes + portalGraphBytes + scratchBytes,
    };
  }

  resolveSurfaceId(wx: number, wy: number, wz: number): number {
    return this.registry.resolveSurfaceId(wx, wy, wz);
  }

  setSearchGenerationForTest(gen: number): void {
    this.search.setSearchGenerationForTest(gen);
  }

  getSearchGeneration(): number {
    return this.search.getSearchGeneration();
  }

  inspectHeapForTest(): {
    size: number;
    nodes: number[];
    heapPosMatches: boolean;
    hasDuplicates: boolean;
  } {
    return this.search.inspectHeapForTest();
  }

  isNodeOpenForTest(nodeIdx: number): boolean {
    return this.search.isNodeOpenForTest(nodeIdx);
  }

  /**
   * Computes the next smooth waypoint from (sx, sz) toward (tx, tz) on surface 0 into `this.outWaypoint`.
   * Preserves exact Stage 1–4B 2D contract for all existing callers and tests.
   */
  computeNextWaypoint(
    sx: number,
    sz: number,
    tx: number,
    tz: number,
    maxIter: number = NAV_GRID_DEFAULTS.maxIter
  ): boolean {
    const g = this.grid;
    if (!g) {
      this.outWaypoint[0] = tx;
      this.outWaypoint[1] = tz;
      this.search.lastIterations = 0;
      this.search.lastExhaustedBudget = false;
      this.search.lastGoalReached = false;
      this.search.lastChainLength = 0;
      this.search.lastPathDistanceMeters = 0;
      return false;
    }
    return this.runLocalAStar(g, sx, sz, tx, tz, maxIter, false);
  }

  /**
   * Hierarchical Hybrid Multi-Elevation A*:
   * Routes across ground surface `0` and any number of bounded elevated surfaces `1..M`
   * through capability-validated portals with precomputed intra-surface portal distances,
   * dynamic cargo lift wait costs, and admissible 3D Euclidean heuristic.
   * Writes lossless results into `outCoords` ([wx, wy, wz]) and `outMeta` ([surfaceId, portalId, traversalFlags, targetFloorIndex]).
   */
  computeNextWaypoint3D(
    sx: number,
    sy: number,
    sz: number,
    tx: number,
    ty: number,
    tz: number,
    profileCode = 1,
    outCoords: Float32Array = this.outWaypoint3D,
    outMeta: Int32Array = this.outMeta3D,
    maxIter: number = NAV_GRID_DEFAULTS.maxIter
  ): boolean {
    const startSurfId = this.resolveSurfaceId(sx, sy, sz);
    const goalSurfId = this.resolveSurfaceId(tx, ty, tz);
    const startSurf = this.surfaces.get(startSurfId) ?? this.grid;
    const goalSurf = this.surfaces.get(goalSurfId) ?? this.grid;

    if (!startSurf || !goalSurf) {
      outCoords[0] = tx;
      outCoords[1] = ty;
      outCoords[2] = tz;
      outMeta[0] = 0;
      outMeta[1] = -1;
      outMeta[2] = TRAVERSAL_FLAGS.PARTIAL_PATH;
      outMeta[3] = -1;
      return false;
    }

    const startSurfY =
      'elevationY' in startSurf && typeof startSurf.elevationY === 'number'
        ? startSurf.elevationY
        : 0;

    // 1. Same-surface fast path
    let savedSameSurfaceWx = tx;
    let savedSameSurfaceWz = tz;
    let savedSameSurfacePartial = false;

    if (startSurfId === goalSurfId) {
      const ok = this.runLocalAStar(startSurf, sx, sz, tx, tz, maxIter, true);
      if (ok && this.lastGoalReached) {
        outCoords[0] = this.outWaypoint[0];
        outCoords[1] = startSurfY;
        outCoords[2] = this.outWaypoint[1];
        outMeta[0] = startSurfId;
        outMeta[1] = -1;
        outMeta[2] = TRAVERSAL_FLAGS.NONE;
        outMeta[3] = -1;
        return true;
      }
      if (ok) {
        savedSameSurfaceWx = this.outWaypoint[0];
        savedSameSurfaceWz = this.outWaypoint[1];
        savedSameSurfacePartial = true;
      }
    }

    // 2. Hierarchical Portal Graph Search (handles cross-elevation AND disconnected same-surface detours)
    const savedGoalReached = this.lastGoalReached;
    const savedIterations = this.lastIterations;
    const savedPathDistance = this.lastPathDistanceMeters;
    const savedChainLength = this.lastChainLength;
    this.portal.lastPortalAStarCalls = 0;
    const E = this.portal.directedEdges.length;
    if (E > 0) {
      this.portal.flushDirtySurfaceDistances();
      const profile = getAgentProfileByCode(profileCode);
      let startCandCount = 0;
      let goalCandCount = 0;
      for (let i = 0; i < E; i++) {
        const edge = this.portal.directedEdges[i];
        const compat = canAgentUsePortal(profile, edge) ? 1 : 0;
        this.portal.edgeCompatible[i] = compat;
        this.portal.edgeStartDist[i] = Infinity;
        this.portal.edgeGoalDist[i] = Infinity;
        this.portal.edgeStartEvaluated[i] = 0;
        this.portal.edgeGoalEvaluated[i] = 0;
        if (compat === 0) continue;
        if (edge.entrySurfaceId === startSurfId) {
          const dxs = edge.entryX - sx;
          const dzs = edge.entryZ - sz;
          this.portal.edgeStartCandIdx[startCandCount] = i;
          this.portal.edgeStartCandDistSq[startCandCount] = dxs * dxs + dzs * dzs;
          startCandCount++;
        }
        if (edge.exitSurfaceId === goalSurfId) {
          const dxg = edge.exitX - tx;
          const dzg = edge.exitZ - tz;
          this.portal.edgeGoalCandIdx[goalCandCount] = i;
          this.portal.edgeGoalCandDistSq[goalCandCount] = dxg * dxg + dzg * dzg;
          goalCandCount++;
        }
      }

      const K_NEAREST_PORTALS = 4;
      const localBudget = Math.min(maxIter, 1600);
      const startInitialK = this.portal.selectKNearest(
        this.portal.edgeStartCandIdx,
        this.portal.edgeStartCandDistSq,
        startCandCount,
        K_NEAREST_PORTALS
      );
      const goalInitialK = this.portal.selectKNearest(
        this.portal.edgeGoalCandIdx,
        this.portal.edgeGoalCandDistSq,
        goalCandCount,
        K_NEAREST_PORTALS
      );

      this.portal.evaluateStartRange(startSurf, sx, sz, 0, startInitialK, localBudget);
      this.portal.evaluateGoalRange(goalSurf, tx, tz, 0, goalInitialK, localBudget);

      this.portal.relax(E, tx, ty, tz);
      let portalResult = this.portal.result;

      // Automatic fallback expansion when K-nearest portals are blocked or yield a severe detour (>2.5x direct 3D distance)
      const direct3D = Math.hypot(tx - sx, ty - sy, tz - sz);
      const hasRemainingPortals = startCandCount > startInitialK || goalCandCount > goalInitialK;
      if (
        hasRemainingPortals &&
        (portalResult.bestFinalEdge === -1 ||
          portalResult.bestFinalCost > Math.max(12, direct3D * 2.5))
      ) {
        this.portal.evaluateStartRange(startSurf, sx, sz, startInitialK, startCandCount, localBudget);
        this.portal.evaluateGoalRange(goalSurf, tx, tz, goalInitialK, goalCandCount, localBudget);
        this.portal.relax(E, tx, ty, tz);
        portalResult = this.portal.result;
      }

      const chosenTerminalEdge =
        portalResult.bestFinalEdge !== -1
          ? portalResult.bestFinalEdge
          : portalResult.bestClosestEdge;
      const isComplete = portalResult.bestFinalEdge !== -1;

      if (chosenTerminalEdge !== -1) {
        let firstEdgeIdx = chosenTerminalEdge;
        while (this.portal.edgePrev[firstEdgeIdx] !== -1) {
          firstEdgeIdx = this.portal.edgePrev[firstEdgeIdx];
        }
        const firstEdge = this.portal.directedEdges[firstEdgeIdx];
        const distToEntryXZ = Math.hypot(firstEdge.entryX - sx, firstEdge.entryZ - sz);
        const distToEntryY = Math.abs(firstEdge.entryY - sy);
        const partialMask = isComplete ? 0 : TRAVERSAL_FLAGS.PARTIAL_PATH;

        const entryCellIdx = worldToCellIndex(firstEdge.entryX, firstEdge.entryZ, startSurf);
        const startCellIdx = worldToCellIndex(sx, sz, startSurf);
        const portalLosClear =
          entryCellIdx === -1 ||
          startCellIdx === -1 ||
          hasGridLineOfSight(
            startCellIdx % startSurf.width,
            (startCellIdx / startSurf.width) | 0,
            entryCellIdx % startSurf.width,
            (entryCellIdx / startSurf.width) | 0,
            startSurf
          );

        // If at portal entry (within 1.5m), emit portal traversal or lift boarding instruction
        if (portalLosClear && distToEntryXZ <= 1.55 && distToEntryY <= 1.3) {
          outCoords[0] = firstEdge.exitX;
          outCoords[1] = firstEdge.exitY;
          outCoords[2] = firstEdge.exitZ;
          outMeta[0] = firstEdge.exitSurfaceId;
          outMeta[1] = firstEdge.portalId;
          outMeta[2] =
            (firstEdge.kind === 'cargo_lift'
              ? TRAVERSAL_FLAGS.LIFT_WAIT_BOARD | TRAVERSAL_FLAGS.PORTAL_TRAVERSE
              : TRAVERSAL_FLAGS.PORTAL_TRAVERSE) | partialMask;
          outMeta[3] = firstEdge.toFloorIndex;
          return true;
        }

        // Route along current surface toward first portal entry
        this.runLocalAStar(startSurf, sx, sz, firstEdge.entryX, firstEdge.entryZ, maxIter, true);
        outCoords[0] = this.outWaypoint[0];
        outCoords[1] = startSurfY;
        outCoords[2] = this.outWaypoint[1];
        outMeta[0] = startSurfId;
        outMeta[1] = firstEdge.portalId;
        outMeta[2] = TRAVERSAL_FLAGS.PORTAL_APPROACH | partialMask;
        outMeta[3] = firstEdge.fromFloorIndex;
        return true;
      }
    }

    // 3. Partial fallback on start surface
    if (savedSameSurfacePartial) {
      this.search.lastGoalReached = savedGoalReached;
      this.search.lastIterations = savedIterations;
      this.search.lastPathDistanceMeters = savedPathDistance;
      this.search.lastChainLength = savedChainLength;
      outCoords[0] = savedSameSurfaceWx;
      outCoords[1] = startSurfY;
      outCoords[2] = savedSameSurfaceWz;
      outMeta[0] = startSurfId;
      outMeta[1] = -1;
      outMeta[2] = TRAVERSAL_FLAGS.PARTIAL_PATH;
      outMeta[3] = -1;
      return true;
    }

    this.runLocalAStar(startSurf, sx, sz, tx, tz, maxIter, true);
    outCoords[0] = this.outWaypoint[0];
    outCoords[1] = startSurfY;
    outCoords[2] = this.outWaypoint[1];
    outMeta[0] = startSurfId;
    outMeta[1] = -1;
    outMeta[2] = this.lastGoalReached ? TRAVERSAL_FLAGS.NONE : TRAVERSAL_FLAGS.PARTIAL_PATH;
    outMeta[3] = -1;
    return this.lastGoalReached;
  }

  private runLocalAStar(
    g: NavGridState,
    sx: number,
    sz: number,
    tx: number,
    tz: number,
    maxIter: number,
    allowNearestStartSnap: boolean
  ): boolean {
    return this.search.run(g, sx, sz, tx, tz, maxIter, allowNearestStartSnap);
  }
}
