import { NavBinaryHeap, type NavHeapState } from './NavBinaryHeap';
import { DIRS_COST, DIRS_DX, DIRS_DZ } from './NavGridGeometryConstants';
import {
  cellIndexToWorld,
  hasGridLineOfSight,
  worldToCellIndex,
  type NavGridState,
} from './NavGridGeometry';

/**
 * Local 2D A* search over a single nav surface: persistent typed buffers, a 1-indexed binary
 * min-heap, generation-counter search state and Bresenham line-of-sight string pulling.
 *
 * Extracted from `NavigationSolver` so the search scratch and its result contract (waypoint,
 * iteration/exhaustion counters, chain length, path distance) have one owner. The solver and the
 * portal-graph distance table both drive this search, so it is shared rather than duplicated.
 *
 * Allocation rule: `resize` is the only place buffers are allocated; every query reuses them.
 */
export class NavLocalSearch {
  private totalCells = 0;

  public gScore = new Float32Array(0);
  public fScore = new Float32Array(0);
  public parent = new Int32Array(0);
  public visitedGen = new Uint32Array(0);
  public closedGen = new Uint32Array(0);
  public pathChainScratch = new Int32Array(0);

  // 1-indexed binary min-heap: valid positions [1 .. totalCells]
  public readonly heapState: NavHeapState = {
    nodes: new Int32Array(1),
    pos: new Int32Array(0),
    gen: new Uint32Array(0),
    g: new Float32Array(0),
    f: new Float32Array(0),
    size: 0,
    generation: 0,
    capacity: 0,
  };
  public readonly heap = new NavBinaryHeap(this.heapState);

  public readonly outWaypoint = new Float32Array(2);

  public currentSearchId = 0;
  public oobQueryCount = 0;
  public lastIterations = 0;
  public lastExhaustedBudget = false;
  public lastGoalReached = false;
  public lastChainLength = 0;
  public lastPathDistanceMeters = 0;

  get cellCapacity(): number {
    return this.totalCells;
  }

  /** Grows the scratch buffers to the largest surface, or clears generation state in place. */
  resize(total: number): void {
    if (total > this.totalCells) {
      this.totalCells = total;
      this.gScore = new Float32Array(total);
      this.fScore = new Float32Array(total);
      this.parent = new Int32Array(total);
      this.visitedGen = new Uint32Array(total);
      this.closedGen = new Uint32Array(total);
      this.heapState.nodes = new Int32Array(total + 1);
      this.heapState.pos = new Int32Array(total);
      this.heapState.gen = new Uint32Array(total);
      this.heapState.g = this.gScore;
      this.heapState.f = this.fScore;
      this.heapState.capacity = total;
      this.pathChainScratch = new Int32Array(total);
    } else {
      this.visitedGen.fill(0);
      this.closedGen.fill(0);
      this.heapState.gen.fill(0);
    }
    this.currentSearchId = 0;
    this.heapState.generation = 0;
    this.heap.reset();
  }

  setSearchGenerationForTest(gen: number): void {
    this.currentSearchId = gen >>> 0;
  }

  getSearchGeneration(): number {
    return this.currentSearchId;
  }

  inspectHeapForTest(): {
    size: number;
    nodes: number[];
    heapPosMatches: boolean;
    hasDuplicates: boolean;
  } {
    return this.heap.inspect();
  }

  isNodeOpenForTest(nodeIdx: number): boolean {
    return this.heap.isOpen(nodeIdx);
  }

  private beginSearchGeneration(): number {
    this.currentSearchId = (this.currentSearchId + 1) >>> 0;
    if (this.currentSearchId === 0) {
      this.visitedGen.fill(0);
      this.closedGen.fill(0);
      this.heapState.gen.fill(0);
      this.currentSearchId = 1;
    }
    this.heap.reset();
    this.heapState.generation = this.currentSearchId;
    return this.currentSearchId;
  }

  private findNearestWalkableCell(cellIdx: number, g: NavGridState): number {
    if (cellIdx !== -1 && g.blocked[cellIdx] === 0) return cellIdx;
    if (cellIdx === -1) return -1;
    const cx = cellIdx % g.width;
    const cz = (cellIdx / g.width) | 0;
    let bestIdx = -1;
    let bestDistSq = Infinity;
    for (let rz = -2; rz <= 2; rz++) {
      for (let rx = -2; rx <= 2; rx++) {
        const nx = cx + rx;
        const nz = cz + rz;
        if (nx < 0 || nx >= g.width || nz < 0 || nz >= g.height) continue;
        const idx = nz * g.width + nx;
        if (g.blocked[idx] === 0) {
          const dSq = rx * rx + rz * rz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestIdx = idx;
          }
        }
      }
    }
    return bestIdx;
  }

  /** Runs the search and writes the next waypoint into `outWaypoint`. Returns false on OOB. */
  run(
    g: NavGridState,
    sx: number,
    sz: number,
    tx: number,
    tz: number,
    maxIter: number,
    allowNearestStartSnap: boolean
  ): boolean {
    // Guard: an undersized buffer would silently no-op writes and return a no-progress path.
    // The solver sizes this once per surface set, so this branch is false in steady state.
    if (this.totalCells < g.width * g.height) {
      this.resize(g.width * g.height);
    }

    let startIdx = worldToCellIndex(sx, sz, g);
    let goalIdx = worldToCellIndex(tx, tz, g);
    const requestedGoalIdx = goalIdx;
    if (startIdx === -1 || goalIdx === -1) {
      this.oobQueryCount++;
      this.outWaypoint[0] = tx;
      this.outWaypoint[1] = tz;
      this.lastIterations = 0;
      this.lastExhaustedBudget = false;
      this.lastGoalReached = false;
      this.lastChainLength = 0;
      this.lastPathDistanceMeters = Infinity;
      return false;
    }

    if (allowNearestStartSnap) {
      if (g.blocked[startIdx] === 1) {
        const snapped = this.findNearestWalkableCell(startIdx, g);
        if (snapped !== -1) startIdx = snapped;
      }
      if (g.blocked[goalIdx] === 1) {
        const snappedGoal = this.findNearestWalkableCell(goalIdx, g);
        if (snappedGoal !== -1) goalIdx = snappedGoal;
      }
    }

    const goalWasSnapped = goalIdx !== requestedGoalIdx;
    if (goalWasSnapped) {
      cellIndexToWorld(goalIdx, g, this.outWaypoint);
    } else {
      this.outWaypoint[0] = tx;
      this.outWaypoint[1] = tz;
    }

    if (startIdx === goalIdx) {
      this.lastIterations = 0;
      this.lastExhaustedBudget = false;
      this.lastGoalReached = g.blocked[goalIdx] === 0;
      this.lastChainLength = 1;
      this.lastPathDistanceMeters = Math.hypot(tx - sx, tz - sz);
      return true;
    }

    const w = g.width;
    const h = g.height;
    const blocked = g.blocked;

    const scx = startIdx % w;
    const scz = (startIdx / w) | 0;
    const tcx = goalIdx % w;
    const tcz = (goalIdx / w) | 0;

    const searchId = this.beginSearchGeneration();
    const startH = Math.hypot(tcx - scx, tcz - scz);

    this.visitedGen[startIdx] = searchId;
    this.gScore[startIdx] = 0;
    this.fScore[startIdx] = startH;
    this.parent[startIdx] = -1;
    this.heap.push(startIdx);

    let bestHeuristicNode = startIdx;
    let bestH = startH;
    let bestGAtH = 0;
    let goalReached = false;
    let iterations = 0;

    while (this.heap.size > 0 && iterations < maxIter) {
      iterations++;
      const curr = this.heap.pop();
      if (curr === goalIdx) {
        bestHeuristicNode = curr;
        goalReached = true;
        break;
      }

      this.closedGen[curr] = searchId;

      const cx = curr % w;
      const cz = (curr / w) | 0;
      const dGoal = Math.hypot(tcx - cx, tcz - cz);
      const currG = this.gScore[curr];
      if (dGoal < bestH - 1e-4 || (Math.abs(dGoal - bestH) <= 1e-4 && currG < bestGAtH)) {
        bestH = dGoal;
        bestGAtH = currG;
        bestHeuristicNode = curr;
      }

      for (let d = 0; d < 8; d++) {
        const dx = DIRS_DX[d];
        const dz = DIRS_DZ[d];
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nx >= w || nz < 0 || nz >= h) continue;

        const nIdx = nz * w + nx;
        if (this.closedGen[nIdx] === searchId) continue;
        if (blocked[nIdx] === 1) continue;

        if (dx !== 0 && dz !== 0) {
          const adj1 = cz * w + (cx + dx);
          const adj2 = (cz + dz) * w + cx;
          if (blocked[adj1] === 1 || blocked[adj2] === 1) continue;
        }

        const tentativeG = currG + DIRS_COST[d];
        if (this.visitedGen[nIdx] !== searchId) {
          this.visitedGen[nIdx] = searchId;
          this.parent[nIdx] = curr;
          this.gScore[nIdx] = tentativeG;
          this.fScore[nIdx] = tentativeG + Math.hypot(tcx - nx, tcz - nz);
          this.heap.push(nIdx);
        } else if (tentativeG < this.gScore[nIdx]) {
          this.parent[nIdx] = curr;
          this.gScore[nIdx] = tentativeG;
          this.fScore[nIdx] = tentativeG + Math.hypot(tcx - nx, tcz - nz);
          if (this.heap.isOpen(nIdx)) {
            this.heap.update(nIdx);
          } else {
            this.heap.push(nIdx);
          }
        }
      }
    }

    this.lastIterations = iterations;
    this.lastExhaustedBudget = !goalReached && iterations >= maxIter;
    this.lastGoalReached = goalReached;

    const targetNode = goalReached ? goalIdx : bestHeuristicNode;
    this.lastPathDistanceMeters = this.gScore[targetNode] * g.cellSize;

    if (targetNode === startIdx) {
      cellIndexToWorld(startIdx, g, this.outWaypoint);
      this.lastChainLength = 1;
      return true;
    }

    let len = 0;
    let trace = targetNode;
    const maxLen = w * h;
    while (trace !== -1 && len < maxLen) {
      this.pathChainScratch[len++] = trace;
      if (trace === startIdx) break;
      trace = this.parent[trace];
    }

    if (len <= 1) {
      cellIndexToWorld(startIdx, g, this.outWaypoint);
      this.lastChainLength = len;
      return true;
    }

    for (let lo = 0, hi = len - 1; lo < hi; lo++, hi--) {
      const tmp = this.pathChainScratch[lo];
      this.pathChainScratch[lo] = this.pathChainScratch[hi];
      this.pathChainScratch[hi] = tmp;
    }
    this.lastChainLength = len;

    let chosenIdx = this.pathChainScratch[1];
    for (let i = len - 1; i >= 2; i--) {
      const cand = this.pathChainScratch[i];
      const ccx = cand % w;
      const ccz = (cand / w) | 0;
      if (hasGridLineOfSight(scx, scz, ccx, ccz, g)) {
        chosenIdx = cand;
        break;
      }
    }

    if (goalReached && chosenIdx === goalIdx && !goalWasSnapped) {
      this.outWaypoint[0] = tx;
      this.outWaypoint[1] = tz;
    } else {
      cellIndexToWorld(chosenIdx, g, this.outWaypoint);
    }
    return true;
  }
}
