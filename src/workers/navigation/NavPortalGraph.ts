import type { NavGridState } from './NavGridGeometry';
import type { NavSurfaceRegistry } from './NavSurfaceRegistry';
import type { NavLocalSearch } from './NavLocalSearch';
import type { NavPortalInput } from '@/src/navigation/NavContracts';
import type { PortalKind } from '@/src/navigation/AgentTraversalProfile';

export interface DirectedPortalEdge {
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

export interface PortalSearchResult {
  bestFinalCost: number;
  bestFinalEdge: number;
  bestClosestHeuristic: number;
  bestClosestEdge: number;
}

const OCCUPANCY_PENALTY = 14;
const INTRA_SURFACE_SEARCH_BUDGET = 2400;

/**
 * Abstract portal graph: directed edges derived from portal inputs, per-surface intra-portal
 * distance tables, and the cross-portal Dijkstra relaxation.
 *
 * Extracted from `NavigationSolver` so edge ownership and the distance-table invalidation policy
 * (dirty surfaces) live together. Intra-surface distances are produced by `NavLocalSearch`, so this
 * class depends on the search rather than duplicating it.
 *
 * The candidate/scratch arrays are intentionally exposed: the 3D orchestrator fills them per query
 * to keep allocation out of the hot path.
 */
export class NavPortalGraph {
  public portalInputs: NavPortalInput[] = [];
  public directedEdges: DirectedPortalEdge[] = [];
  public edgesByPortalId = new Map<number, DirectedPortalEdge[]>();
  public edgePairDist = new Float32Array(0);

  public edgeCompatible = new Uint8Array(0);
  public edgeStartDist = new Float32Array(0);
  public edgeGoalDist = new Float32Array(0);
  public edgeBestCost = new Float32Array(0);
  public edgePrev = new Int32Array(0);
  public edgeClosed = new Uint8Array(0);
  public edgeStartCandIdx = new Int32Array(0);
  public edgeStartCandDistSq = new Float32Array(0);
  public edgeGoalCandIdx = new Int32Array(0);
  public edgeGoalCandDistSq = new Float32Array(0);
  public edgeStartEvaluated = new Uint8Array(0);
  public edgeGoalEvaluated = new Uint8Array(0);

  public lastPortalAStarCalls = 0;

  private readonly dirtySurfaces = new Set<number>();
  private readonly searchResult: PortalSearchResult = {
    bestFinalCost: Infinity,
    bestFinalEdge: -1,
    bestClosestHeuristic: Infinity,
    bestClosestEdge: -1,
  };

  constructor(
    private readonly registry: NavSurfaceRegistry,
    private readonly search: NavLocalSearch
  ) {}

  get result(): PortalSearchResult {
    return this.searchResult;
  }

  get edgeCount(): number {
    return this.directedEdges.length;
  }

  reset(): void {
    this.portalInputs = [];
    this.directedEdges = [];
    this.edgesByPortalId.clear();
    this.dirtySurfaces.clear();
    this.edgePairDist = new Float32Array(0);
    this.lastPortalAStarCalls = 0;
  }

  build(portals: NavPortalInput[]): void {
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
    this.recomputeIntraSurfaceDistances(null);
  }

  flushDirtySurfaceDistances(): void {
    if (this.dirtySurfaces.size === 0 || this.directedEdges.length === 0) {
      this.dirtySurfaces.clear();
      return;
    }
    for (const surfaceId of this.dirtySurfaces) {
      this.recomputeIntraSurfaceDistances(surfaceId);
    }
    this.dirtySurfaces.clear();
  }

  recomputeIntraSurfaceDistances(onlySurfaceId: number | null): void {
    const E = this.directedEdges.length;
    const surfaces = this.registry.surfaces;
    for (let i = 0; i < E; i++) {
      const a = this.directedEdges[i];
      if (onlySurfaceId !== null && a.exitSurfaceId !== onlySurfaceId) continue;
      const surf = surfaces.get(a.exitSurfaceId);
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
        const ok = this.search.run(
          surf,
          a.exitX,
          a.exitZ,
          b.entryX,
          b.entryZ,
          INTRA_SURFACE_SEARCH_BUDGET,
          true
        );
        this.edgePairDist[i * E + j] =
          ok && this.search.lastGoalReached ? this.search.lastPathDistanceMeters : Infinity;
      }
    }
  }

  /** Marks a surface's intra-portal distances stale so they are recomputed lazily. */
  invalidateSurfaceDistances(surfaceId: number): void {
    if (this.directedEdges.length === 0) return;
    this.dirtySurfaces.add(surfaceId);
  }

  getPairDistance(fromEdgeIdx: number, toEdgeIdx: number): number {
    const E = this.directedEdges.length;
    if (fromEdgeIdx < 0 || fromEdgeIdx >= E || toEdgeIdx < 0 || toEdgeIdx >= E) {
      return Infinity;
    }
    return this.edgePairDist[fromEdgeIdx * E + toEdgeIdx];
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

  /** Partially sorts the first `k` candidates by ascending distance. Returns the usable count. */
  selectKNearest(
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

  evaluateStartRange(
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
      const ok = this.search.run(startSurf, sx, sz, edge.entryX, edge.entryZ, budget, true);
      if (ok && this.search.lastGoalReached) {
        this.edgeStartDist[i] = this.search.lastPathDistanceMeters;
      }
    }
  }

  evaluateGoalRange(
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
      const ok = this.search.run(goalSurf, edge.exitX, edge.exitZ, tx, tz, budget, true);
      if (ok && this.search.lastGoalReached) {
        this.edgeGoalDist[i] = this.search.lastPathDistanceMeters;
      }
    }
  }

  relax(E: number, tx: number, ty: number, tz: number): void {
    const result = this.searchResult;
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
          ? OCCUPANCY_PENALTY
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
            ? OCCUPANCY_PENALTY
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

  /** Bytes held by edge tables and per-edge scratch. */
  memoryBytes(): number {
    return (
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
      this.edgeGoalEvaluated.byteLength
    );
  }
}
