// Pure tactical A* navigation core with persistent typed buffers, 1-indexed binary min-heap,
// explicit out-of-bounds sentinel handling, generation-counter search state, Bresenham LOS string-pulling,
// and Hierarchical Hybrid Multi-Elevation Surface + Portal Graph A* search.
// Zero Three.js, DOM, or Web Worker globals so both navigation.worker.ts and Vitest unit/benchmark suites share one implementation.

import { NavSurfaceRegistry } from './navigation/NavSurfaceRegistry';
import { NavLocalSearch } from './navigation/NavLocalSearch';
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
import {
  canAgentUsePortal,
  getAgentProfileByCode,
  PortalKind,
} from '@/src/navigation/AgentTraversalProfile';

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

interface DirectedPortalEdge {
  edgeIdx: number;
  portalId: number;
  portalKey: string;
  kind: PortalKind;
  liftId?: string;
  entrySurfaceId: number;
  exitSurfaceId: number;
  entryX: number;
  entryY: number;
  entryZ: number;
  exitX: number;
  exitY: number;
  exitZ: number;
  fromFloorIndex: number;
  toFloorIndex: number;
  width: number;
  clearanceHeight: number;
  slopeDeg: number;
  baseCost: number;
  dynamicWaitCost: number;
  allowedProfilesMask: number;
  maxConcurrentOccupants: number;
  activeOccupants: number;
  enabled: boolean;
}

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
  private portalInputs: NavPortalInput[] = [];
  private directedEdges: DirectedPortalEdge[] = [];
  private edgesByPortalId = new Map<number, DirectedPortalEdge[]>();
  private edgePairDist = new Float32Array(0);
  private readonly search = new NavLocalSearch();

  // Persistent abstract portal-graph Dijkstra buffers (sized to directedEdges.length)
  private edgeCompatible = new Uint8Array(0);
  private edgeStartDist = new Float32Array(0);
  private edgeGoalDist = new Float32Array(0);
  private edgeBestCost = new Float32Array(0);
  private edgePrev = new Int32Array(0);
  private edgeClosed = new Uint8Array(0);
  private edgeStartCandIdx = new Int32Array(0);
  private edgeStartCandDistSq = new Float32Array(0);
  private edgeGoalCandIdx = new Int32Array(0);
  private edgeGoalCandDistSq = new Float32Array(0);
  private edgeStartEvaluated = new Uint8Array(0);
  private edgeGoalEvaluated = new Uint8Array(0);
  private readonly dirtySurfaces = new Set<number>();
  private readonly _portalSearchResult = {
    bestFinalCost: Infinity,
    bestFinalEdge: -1,
    bestClosestHeuristic: Infinity,
    bestClosestEdge: -1,
  };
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
  public lastPortalAStarCalls = 0;

  initGrid(
    width: number,
    height: number,
    cellSize: number,
    originX: number,
    originZ: number,
    blocked: Uint8Array
  ): void {
    const cells = this.registry.initGround(width, height, cellSize, originX, originZ, blocked);
    this.portalInputs = [];
    this.directedEdges = [];
    this.edgesByPortalId.clear();
    this.dirtySurfaces.clear();
    this.edgePairDist = new Float32Array(0);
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
    this.rebuildPortalGraph(portals);
  }

  private ensureCellScratchCapacity(total: number): void {
    this.search.resize(total);
  }

  private rebuildPortalGraph(portals: NavPortalInput[]): void {
    this.portalInputs = portals.slice();
    this.directedEdges = [];
    this.edgesByPortalId.clear();

    for (let i = 0; i < portals.length; i++) {
      const p = portals[i];
      const forward: DirectedPortalEdge = {
        edgeIdx: this.directedEdges.length,
        portalId: p.portalId,
        portalKey: p.portalKey,
        kind: p.kind,
        liftId: p.liftId,
        entrySurfaceId: p.fromSurfaceId,
        exitSurfaceId: p.toSurfaceId,
        entryX: p.fromX,
        entryY: p.fromY,
        entryZ: p.fromZ,
        exitX: p.toX,
        exitY: p.toY,
        exitZ: p.toZ,
        fromFloorIndex: p.fromFloorIndex,
        toFloorIndex: p.toFloorIndex,
        width: p.width,
        clearanceHeight: p.clearanceHeight,
        slopeDeg: p.slopeDeg,
        baseCost: p.baseCost,
        dynamicWaitCost: p.dynamicWaitCost,
        allowedProfilesMask: p.allowedProfilesMask,
        maxConcurrentOccupants: p.maxConcurrentOccupants,
        activeOccupants: p.activeOccupants,
        enabled: p.enabled,
      };
      this.directedEdges.push(forward);
      const list = [forward];

      if (p.bidirectional) {
        const reverse: DirectedPortalEdge = {
          edgeIdx: this.directedEdges.length,
          portalId: p.portalId,
          portalKey: p.portalKey,
          kind: p.kind,
          liftId: p.liftId,
          entrySurfaceId: p.toSurfaceId,
          exitSurfaceId: p.fromSurfaceId,
          entryX: p.toX,
          entryY: p.toY,
          entryZ: p.toZ,
          exitX: p.fromX,
          exitY: p.fromY,
          exitZ: p.fromZ,
          fromFloorIndex: p.toFloorIndex,
          toFloorIndex: p.fromFloorIndex,
          width: p.width,
          clearanceHeight: p.clearanceHeight,
          slopeDeg: p.slopeDeg,
          baseCost: p.baseCost,
          dynamicWaitCost: p.dynamicWaitCost,
          allowedProfilesMask: p.allowedProfilesMask,
          maxConcurrentOccupants: p.maxConcurrentOccupants,
          activeOccupants: p.activeOccupants,
          enabled: p.enabled,
        };
        this.directedEdges.push(reverse);
        list.push(reverse);
      }

      this.edgesByPortalId.set(p.portalId, list);
    }

    const E = this.directedEdges.length;
    this.edgePairDist = new Float32Array(E * E);
    this.edgePairDist.fill(Infinity);
    this.edgeCompatible = new Uint8Array(E);
    this.edgeStartDist = new Float32Array(E);
    this.edgeGoalDist = new Float32Array(E);
    this.edgeBestCost = new Float32Array(E);
    this.edgePrev = new Int32Array(E);
    this.edgeClosed = new Uint8Array(E);
    this.edgeStartCandIdx = new Int32Array(E);
    this.edgeStartCandDistSq = new Float32Array(E);
    this.edgeGoalCandIdx = new Int32Array(E);
    this.edgeGoalCandDistSq = new Float32Array(E);
    this.edgeStartEvaluated = new Uint8Array(E);
    this.edgeGoalEvaluated = new Uint8Array(E);

    this.dirtySurfaces.clear();
    this.recomputeIntraSurfacePortalDistances(null);
  }

  private flushDirtySurfaceDistances(): void {
    if (this.dirtySurfaces.size === 0 || this.directedEdges.length === 0) {
      this.dirtySurfaces.clear();
      return;
    }
    for (const surfaceId of this.dirtySurfaces) {
      this.recomputeIntraSurfacePortalDistances(surfaceId);
    }
    this.dirtySurfaces.clear();
  }

  private recomputeIntraSurfacePortalDistances(onlySurfaceId: number | null): void {
    const E = this.directedEdges.length;
    for (let i = 0; i < E; i++) {
      const a = this.directedEdges[i];
      if (onlySurfaceId !== null && a.exitSurfaceId !== onlySurfaceId) continue;
      const surf = this.surfaces.get(a.exitSurfaceId);
      if (!surf) continue;
      for (let j = 0; j < E; j++) {
        const b = this.directedEdges[j];
        if (b.entrySurfaceId !== a.exitSurfaceId) {
          this.edgePairDist[i * E + j] = Infinity;
          continue;
        }
        if (i === j || (a.portalId === b.portalId && a.exitSurfaceId === b.entrySurfaceId)) {
          const dEuclid = Math.hypot(b.entryX - a.exitX, b.entryZ - a.exitZ);
          if (dEuclid < 0.5) {
            this.edgePairDist[i * E + j] = 0;
            continue;
          }
        }
        const ok = this.runLocalAStar(surf, a.exitX, a.exitZ, b.entryX, b.entryZ, 2400, true);
        this.edgePairDist[i * E + j] =
          ok && this.lastGoalReached ? this.lastPathDistanceMeters : Infinity;
      }
    }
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
    const E = this.directedEdges.length;
    if (fromEdgeIdx < 0 || fromEdgeIdx >= E || toEdgeIdx < 0 || toEdgeIdx >= E) {
      return Infinity;
    }
    return this.edgePairDist[fromEdgeIdx * E + toEdgeIdx];
  }

  applyCellUpdates(updates: Uint16Array, surfaceId = 0): number {
    return this.registry.applyCellUpdates(updates, surfaceId);
  }

  updatePortalState(
    portalId: number,
    enabled?: boolean,
    dynamicWaitCost?: number,
    activeOccupants?: number
  ): boolean {
    const edges = this.edgesByPortalId.get(portalId);
    if (!edges || edges.length === 0) return false;
    if (enabled !== undefined && typeof enabled !== 'boolean') return false;
    if (dynamicWaitCost !== undefined && (!Number.isFinite(dynamicWaitCost) || dynamicWaitCost < 0)) {
      return false;
    }
    if (activeOccupants !== undefined && (!Number.isInteger(activeOccupants) || activeOccupants < 0)) {
      return false;
    }
    for (let i = 0; i < edges.length; i++) {
      const edge = edges[i];
      if (enabled !== undefined) edge.enabled = enabled;
      if (dynamicWaitCost !== undefined) edge.dynamicWaitCost = dynamicWaitCost;
      if (activeOccupants !== undefined) edge.activeOccupants = activeOccupants;
    }
    if (enabled !== undefined) {
      for (let i = 0; i < this.portalInputs.length; i++) {
        if (this.portalInputs[i].portalId === portalId) {
          this.portalInputs[i].enabled = enabled;
        }
      }
    }
    return true;
  }

  getNavigationMemoryStats(): NavigationMemoryStats {
    const groundGridBytes = this.registry.grid ? this.registry.grid.blocked.byteLength : 0;
    let elevatedSurfacesBytes = 0;
    const elevated = this.registry.elevatedSurfaceList;
    for (let i = 0; i < elevated.length; i++) {
      elevatedSurfacesBytes += elevated[i].blocked.byteLength + 64;
    }
    const portalGraphBytes =
      this.edgePairDist.byteLength +
      this.edgeStartDist.byteLength +
      this.edgeGoalDist.byteLength +
      this.edgeCompatible.byteLength +
      this.edgeBestCost.byteLength +
      this.edgePrev.byteLength +
      this.edgeClosed.byteLength +
      this.edgeStartCandIdx.byteLength +
      this.edgeStartCandDistSq.byteLength +
      this.edgeGoalCandIdx.byteLength +
      this.edgeGoalCandDistSq.byteLength +
      this.edgeStartEvaluated.byteLength +
      this.edgeGoalEvaluated.byteLength;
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
      portalCount: this.portalInputs.length,
      directedEdgeCount: this.directedEdges.length,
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
    this.lastPortalAStarCalls = 0;
    const E = this.directedEdges.length;
    if (E > 0) {
      this.flushDirtySurfaceDistances();
      const profile = getAgentProfileByCode(profileCode);
      let startCandCount = 0;
      let goalCandCount = 0;
      for (let i = 0; i < E; i++) {
        const edge = this.directedEdges[i];
        const compat = canAgentUsePortal(profile, edge) ? 1 : 0;
        this.edgeCompatible[i] = compat;
        this.edgeStartDist[i] = Infinity;
        this.edgeGoalDist[i] = Infinity;
        this.edgeStartEvaluated[i] = 0;
        this.edgeGoalEvaluated[i] = 0;
        if (compat === 0) continue;
        if (edge.entrySurfaceId === startSurfId) {
          const dxs = edge.entryX - sx;
          const dzs = edge.entryZ - sz;
          this.edgeStartCandIdx[startCandCount] = i;
          this.edgeStartCandDistSq[startCandCount] = dxs * dxs + dzs * dzs;
          startCandCount++;
        }
        if (edge.exitSurfaceId === goalSurfId) {
          const dxg = edge.exitX - tx;
          const dzg = edge.exitZ - tz;
          this.edgeGoalCandIdx[goalCandCount] = i;
          this.edgeGoalCandDistSq[goalCandCount] = dxg * dxg + dzg * dzg;
          goalCandCount++;
        }
      }

      const K_NEAREST_PORTALS = 4;
      const localBudget = Math.min(maxIter, 1600);
      const startInitialK = this.selectKNearestPortals(
        this.edgeStartCandIdx,
        this.edgeStartCandDistSq,
        startCandCount,
        K_NEAREST_PORTALS
      );
      const goalInitialK = this.selectKNearestPortals(
        this.edgeGoalCandIdx,
        this.edgeGoalCandDistSq,
        goalCandCount,
        K_NEAREST_PORTALS
      );

      this.evaluateStartPortalRange(startSurf, sx, sz, 0, startInitialK, localBudget);
      this.evaluateGoalPortalRange(goalSurf, tx, tz, 0, goalInitialK, localBudget);

      this.relaxPortalGraph(E, tx, ty, tz);
      let portalResult = this._portalSearchResult;

      // Automatic fallback expansion when K-nearest portals are blocked or yield a severe detour (>2.5x direct 3D distance)
      const direct3D = Math.hypot(tx - sx, ty - sy, tz - sz);
      const hasRemainingPortals = startCandCount > startInitialK || goalCandCount > goalInitialK;
      if (
        hasRemainingPortals &&
        (portalResult.bestFinalEdge === -1 ||
          portalResult.bestFinalCost > Math.max(12, direct3D * 2.5))
      ) {
        this.evaluateStartPortalRange(startSurf, sx, sz, startInitialK, startCandCount, localBudget);
        this.evaluateGoalPortalRange(goalSurf, tx, tz, goalInitialK, goalCandCount, localBudget);
        this.relaxPortalGraph(E, tx, ty, tz);
        portalResult = this._portalSearchResult;
      }

      const chosenTerminalEdge =
        portalResult.bestFinalEdge !== -1
          ? portalResult.bestFinalEdge
          : portalResult.bestClosestEdge;
      const isComplete = portalResult.bestFinalEdge !== -1;

      if (chosenTerminalEdge !== -1) {
        let firstEdgeIdx = chosenTerminalEdge;
        while (this.edgePrev[firstEdgeIdx] !== -1) {
          firstEdgeIdx = this.edgePrev[firstEdgeIdx];
        }
        const firstEdge = this.directedEdges[firstEdgeIdx];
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

  private selectKNearestPortals(
    indices: Int32Array,
    distSq: Float32Array,
    count: number,
    k: number
  ): number {
    const limit = Math.min(count, k);
    for (let a = 0; a < limit; a++) {
      let best = a;
      let bestD = distSq[a];
      for (let b = a + 1; b < count; b++) {
        if (distSq[b] < bestD) {
          bestD = distSq[b];
          best = b;
        }
      }
      if (best !== a) {
        const tmpIdx = indices[a];
        indices[a] = indices[best];
        indices[best] = tmpIdx;
        const tmpD = distSq[a];
        distSq[a] = distSq[best];
        distSq[best] = tmpD;
      }
    }
    return limit;
  }

  private evaluateStartPortalRange(
    startSurf: NavGridState,
    sx: number,
    sz: number,
    fromIdx: number,
    toIdx: number,
    budget: number
  ): void {
    for (let c = fromIdx; c < toIdx; c++) {
      const i = this.edgeStartCandIdx[c];
      if (this.edgeStartEvaluated[i] === 1) continue;
      this.edgeStartEvaluated[i] = 1;
      const edge = this.directedEdges[i];
      this.lastPortalAStarCalls++;
      const ok = this.runLocalAStar(startSurf, sx, sz, edge.entryX, edge.entryZ, budget, true);
      if (ok && this.lastGoalReached) {
        this.edgeStartDist[i] = this.lastPathDistanceMeters;
      }
    }
  }

  private evaluateGoalPortalRange(
    goalSurf: NavGridState,
    tx: number,
    tz: number,
    fromIdx: number,
    toIdx: number,
    budget: number
  ): void {
    for (let c = fromIdx; c < toIdx; c++) {
      const i = this.edgeGoalCandIdx[c];
      if (this.edgeGoalEvaluated[i] === 1) continue;
      this.edgeGoalEvaluated[i] = 1;
      const edge = this.directedEdges[i];
      this.lastPortalAStarCalls++;
      const ok = this.runLocalAStar(goalSurf, edge.exitX, edge.exitZ, tx, tz, budget, true);
      if (ok && this.lastGoalReached) {
        this.edgeGoalDist[i] = this.lastPathDistanceMeters;
      }
    }
  }

  private relaxPortalGraph(E: number, tx: number, ty: number, tz: number): void {
    const result = this._portalSearchResult;
    result.bestFinalCost = Infinity;
    result.bestFinalEdge = -1;
    result.bestClosestHeuristic = Infinity;
    result.bestClosestEdge = -1;

    for (let i = 0; i < E; i++) {
      this.edgeBestCost[i] = Infinity;
      this.edgePrev[i] = -1;
      this.edgeClosed[i] = 0;
      if (this.edgeCompatible[i] === 0 || this.edgeStartDist[i] === Infinity) continue;
      const edge = this.directedEdges[i];
      const occPenalty =
        edge.maxConcurrentOccupants > 0 && edge.activeOccupants >= edge.maxConcurrentOccupants
          ? 14
          : 0;
      this.edgeBestCost[i] = this.edgeStartDist[i] + edge.baseCost + edge.dynamicWaitCost + occPenalty;
    }

    for (let step = 0; step < E; step++) {
      let pick = -1;
      let pickF = Infinity;
      for (let i = 0; i < E; i++) {
        if (this.edgeClosed[i] === 1 || this.edgeBestCost[i] === Infinity) continue;
        const edge = this.directedEdges[i];
        const h = Math.hypot(tx - edge.exitX, tz - edge.exitZ);
        const f = this.edgeBestCost[i] + h;
        if (f < pickF) {
          pickF = f;
          pick = i;
        }
      }
      if (pick === -1) break;
      if (pickF >= result.bestFinalCost) break;

      this.edgeClosed[pick] = 1;
      const pickedEdge = this.directedEdges[pick];
      const exitH = Math.hypot(tx - pickedEdge.exitX, ty - pickedEdge.exitY, tz - pickedEdge.exitZ);
      if (exitH < result.bestClosestHeuristic) {
        result.bestClosestHeuristic = exitH;
        result.bestClosestEdge = pick;
      }

      if (this.edgeGoalDist[pick] < Infinity) {
        const candidateTotal = this.edgeBestCost[pick] + this.edgeGoalDist[pick];
        if (candidateTotal < result.bestFinalCost) {
          result.bestFinalCost = candidateTotal;
          result.bestFinalEdge = pick;
        }
      }

      for (let nxt = 0; nxt < E; nxt++) {
        if (this.edgeCompatible[nxt] === 0 || this.edgeClosed[nxt] === 1) continue;
        const pairDist = this.edgePairDist[pick * E + nxt];
        if (!Number.isFinite(pairDist)) continue;
        const nxtEdge = this.directedEdges[nxt];
        const occPenalty =
          nxtEdge.maxConcurrentOccupants > 0 &&
          nxtEdge.activeOccupants >= nxtEdge.maxConcurrentOccupants
            ? 14
            : 0;
        const cand =
          this.edgeBestCost[pick] +
          pairDist +
          nxtEdge.baseCost +
          nxtEdge.dynamicWaitCost +
          occPenalty;
        if (cand < this.edgeBestCost[nxt]) {
          this.edgeBestCost[nxt] = cand;
          this.edgePrev[nxt] = pick;
        }
      }
    }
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
