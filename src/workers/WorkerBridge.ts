import { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import {
  AgentProfileId,
  getAgentProfileCode,
  PortalKind,
} from '@/src/navigation/AgentTraversalProfile';
import {
  SpatialAABB,
  COLLISION_LAYER,
  type SpatialBroadphasePort,
} from '@/src/physics/SpatialHash';
import { WorkerJobRequestSchema, WorkerJobResponseSchema } from '@/src/schemas/worker.schema';
import {
  decodeResultFloats,
  decodeResultInts,
  isAlignedCellUpdateBuffer,
  readResultCount,
} from './bridge/NavigationPayloadCodec';
import {
  ElevatedNavSurfaceInput,
  NAV_GRID_DEFAULTS,
  NavigationSolver,
  TRAVERSAL_FLAGS,
} from './navigationCore';

export interface PathQuery {
  sx: number;
  sz: number;
  tx: number;
  tz: number;
}

export interface PathWaypoint {
  wx: number;
  wz: number;
}

export interface PathQuery3D {
  sx: number;
  sy: number;
  sz: number;
  tx: number;
  ty: number;
  tz: number;
  profileId?: AgentProfileId;
}

export interface PathWaypoint3D {
  wx: number;
  wy: number;
  wz: number;
  surfaceId: number;
  portalId: number;
  portalKey: string | null;
  portalKind: PortalKind | null;
  liftId: string | null;
  traversalFlags: number;
  targetFloorIndex: number;
}

import {
  ElevatedNavSurfaceDescriptor,
  NavPortalInput,
} from '@/src/navigation/NavContracts';

export type { ElevatedNavSurfaceDescriptor, NavPortalInput };

interface PendingJob {
  version: number;
  timerId: ReturnType<typeof setTimeout>;
  mode: '2d' | '3d';
  resolve2d?: (waypoints: PathWaypoint[] | null) => void;
  resolve3d?: (waypoints: PathWaypoint3D[] | null) => void;
}

interface WorkerResponseWire {
  jobId?: unknown;
  jobVersion?: unknown;
  type?: unknown;
  computeMs?: unknown;
  errorMessage?: unknown;
  resultBuffer?: unknown;
  resultCoordsBuffer?: unknown;
  resultMetaBuffer?: unknown;
  resultCount?: unknown;
}

const NAV_OBSTACLE_MASK =
  COLLISION_LAYER.WORLD |
  COLLISION_LAYER.COVER |
  COLLISION_LAYER.WINDOW_SILL |
  COLLISION_LAYER.DESTRUCTIBLE;

function isNavCellBlockedAtElevation(
  spatialHash: SpatialBroadphasePort,
  wx: number,
  wz: number,
  elevationY: number,
  scratch: SpatialAABB[],
  groundHeightFn?: (x: number, z: number) => number,
  walkableBounds?: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }>
): 0 | 1 {
  if (walkableBounds && walkableBounds.length > 0) {
    let insideAny = false;
    for (let i = 0; i < walkableBounds.length; i++) {
      const b = walkableBounds[i];
      if (wx >= b.minX - 0.15 && wx <= b.maxX + 0.15 && wz >= b.minZ - 0.15 && wz <= b.maxZ + 0.15) {
        insideAny = true;
        break;
      }
    }
    if (!insideAny) return 1;
  }

  const hits = spatialHash.queryAABB(
    wx - 0.52,
    wz - 0.52,
    wx + 0.52,
    wz + 0.52,
    NAV_OBSTACLE_MASK,
    scratch
  );

  let hasBridge = false;
  const bandMinY = elevationY + 0.42;
  const bandMaxY = elevationY + 1.85;

  for (let i = 0; i < hits.length; i++) {
    const box = hits[i];
    if (box.tag === 'bridge' || box.tag === 'catwalk' || box.tag === 'elevated_deck') {
      hasBridge = true;
    }
    // Cargo lift gates are dynamic portals, never permanently block navigation
    if (box.tag === 'cargo_lift_gate' || box.tag === 'cargo_lift_platform') {
      continue;
    }
    if (box.minY < bandMaxY && box.maxY > bandMinY) {
      return 1;
    }
  }

  if (elevationY <= 0.4 && !hasBridge && groundHeightFn && groundHeightFn(wx, wz) <= -0.5) {
    return 1;
  }

  return 0;
}

export class WorkerBridge {
  private worker: Worker | null = null;
  private currentVersion = 1;
  private nextJobId = 1;
  private groundHeightFn?: (x: number, z: number) => number;
  private readonly cellQueryScratch: SpatialAABB[] = [];
  private portalMetaById = new Map<number, NavPortalInput>();
  private portalIdByKey = new Map<string, number>();
  private elevatedDescriptors: ElevatedNavSurfaceDescriptor[] = [];
  private synchronousMode = false;
  private syncSolver: NavigationSolver | null = null;

  private pendingResolvers = new Map<number, PendingJob>();
  private healthy = true;
  private disposed = false;
  private consecutiveTimeouts = 0;
  private workerRecoveryAttempts = 0;
  private recoveryTimerId: ReturnType<typeof setTimeout> | null = null;
  private readonly bridgeDiagnostics = {
    recoveries: 0,
    staleResponses: 0,
    rejectedPayloads: 0,
    workerErrors: 0,
  };
  private static readonly TIMEOUTS_BEFORE_RECOVERY = 3;
  private static readonly REQUEST_TIMEOUT_MS = 250;
  private static readonly RECOVERY_BASE_DELAY_MS = 120;
  private static readonly RECOVERY_MAX_DELAY_MS = 30_000;
  private static readonly RECOVERY_MAX_DOUBLINGS = 8;
  private static readonly MAX_PENDING_JOBS = 64;
  private retainedGrid: {
    width: number;
    height: number;
    cellSize: number;
    originX: number;
    originZ: number;
    blocked: Uint8Array;
  } | null = null;
  private retainedNav: {
    ground: {
      width: number;
      height: number;
      cellSize: number;
      originX: number;
      originZ: number;
      blocked: Uint8Array;
    };
    elevated: ElevatedNavSurfaceInput[];
    portals: NavPortalInput[];
  } | null = null;
  private pendingRegionDirty = false;
  private pendingMinX = Infinity;
  private pendingMinZ = Infinity;
  private pendingMaxX = -Infinity;
  private pendingMaxZ = -Infinity;

  constructor(
    private readonly resourceManager: ResourceManager,
    private readonly scope: ResourceScope
  ) {
    this.initWorker();
  }

  /**
   * Enables or disables synchronous execution via NavigationSolver.
   * In synchronous mode, path queries bypass Web Workers for deterministic headless replay tests.
   */
  public setSynchronousMode(enabled: boolean): void {
    this.synchronousMode = enabled;
    if (enabled && !this.syncSolver) {
      this.syncSolver = new NavigationSolver();
    }
  }

  public isSynchronousMode(): boolean {
    return this.synchronousMode;
  }

  private initWorker(): void {
    this.clearRecoveryTimer();
    this.terminateWorker();
    const workerKey = `nav_worker_${this.scope}`;
    this.resourceManager.release(workerKey);

    if (typeof Worker === 'undefined') {
      this.healthy = false;
      return;
    }
    try {
      const worker = new Worker(new URL('./navigation.worker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = this.handleMessage;
      worker.onerror = () => {
        this.enterRecovery();
      };
      this.worker = worker;
      this.healthy = true;
      this.resourceManager.registerWorker(worker, this.scope, workerKey);
    } catch {
      this.healthy = false;
    }
  }

  private terminateWorker(): void {
    const worker = this.worker;
    if (!worker) return;
    this.worker = null;
    worker.onmessage = null;
    worker.onerror = null;
    try {
      worker.terminate();
    } catch {
      // Worker already terminated
    }
  }

  /**
   * Marks the bridge unhealthy, fails every in-flight job, drops the wedged worker and schedules a
   * bounded exponential-backoff restart so a transient hang can never strand navigation permanently.
   */
  private enterRecovery(): void {
    if (this.disposed) return;
    this.healthy = false;
    this.flushPendingWithFallback();
    this.terminateWorker();
    this.scheduleRecoveryAttempt();
  }

  private scheduleRecoveryAttempt(): void {
    if (this.disposed || this.recoveryTimerId !== null) return;
    if (typeof Worker === 'undefined') return;

    const doubling = Math.min(this.workerRecoveryAttempts, WorkerBridge.RECOVERY_MAX_DOUBLINGS);
    const delayMs = Math.min(
      WorkerBridge.RECOVERY_MAX_DELAY_MS,
      WorkerBridge.RECOVERY_BASE_DELAY_MS * 2 ** doubling
    );
    this.workerRecoveryAttempts = Math.min(
      this.workerRecoveryAttempts + 1,
      WorkerBridge.RECOVERY_MAX_DOUBLINGS
    );

    this.recoveryTimerId = setTimeout(() => {
      this.recoveryTimerId = null;
      if (this.disposed) return;
      this.initWorker();
      if (this.healthy && this.worker) {
        this.workerRecoveryAttempts = 0;
        this.consecutiveTimeouts = 0;
        this.bridgeDiagnostics.recoveries++;
        this.replayRetainedTopology();
        return;
      }
      this.scheduleRecoveryAttempt();
    }, delayMs);
  }

  private clearRecoveryTimer(): void {
    if (this.recoveryTimerId === null) return;
    clearTimeout(this.recoveryTimerId);
    this.recoveryTimerId = null;
  }

  /**
   * Re-sends the retained grid/surface/portal topology to a freshly started worker so a
   * recovered process never answers path queries from an empty solver.
   */
  private replayRetainedTopology(): void {
    if (!this.worker || !this.healthy) return;

    const grid = this.retainedGrid;
    if (grid) {
      const blockedCopy = grid.blocked.slice();
      const header = WorkerJobRequestSchema.parse({
        jobId: this.nextJobId++,
        jobVersion: this.currentVersion,
        type: 'init_grid',
        gridWidth: grid.width,
        gridHeight: grid.height,
        cellSize: grid.cellSize,
        originX: grid.originX,
        originZ: grid.originZ,
      });
      this.postJobMessage({ ...header, blockedBuffer: blockedCopy.buffer }, [blockedCopy.buffer]);
    }

    const nav = this.retainedNav;
    if (!nav) return;

    const groundCopy = nav.ground.blocked.slice();
    const transferables: Transferable[] = [groundCopy.buffer];
    const elevated = nav.elevated.map((surf) => {
      const blockedCopy = surf.blocked.slice();
      transferables.push(blockedCopy.buffer);
      return {
        surfaceId: surf.surfaceId,
        name: surf.name,
        width: surf.width,
        height: surf.height,
        cellSize: surf.cellSize,
        originX: surf.originX,
        originZ: surf.originZ,
        elevationY: surf.elevationY,
        minY: surf.minY,
        maxY: surf.maxY,
        blockedBuffer: blockedCopy.buffer,
      };
    });
    const header = WorkerJobRequestSchema.parse({
      jobId: this.nextJobId++,
      jobVersion: this.currentVersion,
      type: 'init_navigation_surfaces',
      gridWidth: nav.ground.width,
      gridHeight: nav.ground.height,
      cellSize: nav.ground.cellSize,
      originX: nav.ground.originX,
      originZ: nav.ground.originZ,
    });
    this.postJobMessage(
      {
        ...header,
        blockedBuffer: groundCopy.buffer,
        elevatedSurfaces: elevated,
        portals: nav.portals,
      },
      transferables
    );
  }

  public tryRecoverWorker(): boolean {
    if (this.worker && this.healthy) return true;
    if (this.disposed || typeof Worker === 'undefined') return false;
    this.initWorker();
    if (this.healthy && this.worker) {
      this.workerRecoveryAttempts = 0;
      this.consecutiveTimeouts = 0;
      this.bridgeDiagnostics.recoveries++;
      this.replayRetainedTopology();
      return true;
    }
    this.scheduleRecoveryAttempt();
    return false;
  }

  public getRecoveryDiagnostics(): {
    healthy: boolean;
    consecutiveTimeouts: number;
    recoveryAttempts: number;
    recoveryScheduled: boolean;
    recoveries: number;
    staleResponses: number;
    rejectedPayloads: number;
    workerErrors: number;
    pendingJobs: number;
  } {
    return {
      healthy: this.healthy,
      consecutiveTimeouts: this.consecutiveTimeouts,
      recoveryAttempts: this.workerRecoveryAttempts,
      recoveryScheduled: this.recoveryTimerId !== null,
      recoveries: this.bridgeDiagnostics.recoveries,
      staleResponses: this.bridgeDiagnostics.staleResponses,
      rejectedPayloads: this.bridgeDiagnostics.rejectedPayloads,
      workerErrors: this.bridgeDiagnostics.workerErrors,
      pendingJobs: this.pendingResolvers.size,
    };
  }

  uploadCollisionGrid(
    spatialHash: SpatialBroadphasePort,
    getGroundHeightAt?: (x: number, z: number) => number
  ): void {
    this.groundHeightFn = getGroundHeightAt;
    this.elevatedDescriptors = [];
    this.portalMetaById.clear();
    this.portalIdByKey.clear();

    const gridWidth = NAV_GRID_DEFAULTS.width;
    const gridHeight = NAV_GRID_DEFAULTS.height;
    const cellSize = NAV_GRID_DEFAULTS.cellSize;
    const originX = NAV_GRID_DEFAULTS.originX;
    const originZ = NAV_GRID_DEFAULTS.originZ;
    const blocked = new Uint8Array(gridWidth * gridHeight);

    for (let cz = 0; cz < gridHeight; cz++) {
      const wz = originZ + (cz + 0.5) * cellSize;
      for (let cx = 0; cx < gridWidth; cx++) {
        const wx = originX + (cx + 0.5) * cellSize;
        if (isNavCellBlockedAtElevation(spatialHash, wx, wz, 0, this.cellQueryScratch, this.groundHeightFn) === 1) {
          blocked[cz * gridWidth + cx] = 1;
        }
      }
    }

    this.retainedGrid = {
      width: gridWidth,
      height: gridHeight,
      cellSize,
      originX,
      originZ,
      blocked: blocked.slice(),
    };

    if (this.synchronousMode) {
      if (!this.syncSolver) this.syncSolver = new NavigationSolver();
      this.syncSolver.initGrid(gridWidth, gridHeight, cellSize, originX, originZ, blocked);
    }

    if (!this.worker || !this.healthy) return;
    const wireBlocked = this.synchronousMode ? blocked.slice() : blocked;

    const header = WorkerJobRequestSchema.parse({
      jobId: this.nextJobId++,
      jobVersion: this.currentVersion,
      type: 'init_grid',
      gridWidth,
      gridHeight,
      cellSize,
      originX,
      originZ,
    });

    this.postJobMessage({ ...header, blockedBuffer: wireBlocked.buffer }, [wireBlocked.buffer]);
  }

  /**
   * Uploads ground surface 0 + all bounded elevated navigation surfaces (1..M) + typed portals
   * to the navigation worker for Hierarchical Hybrid Multi-Elevation A*.
   */
  uploadNavigationSurfaces(
    spatialHash: SpatialBroadphasePort,
    elevatedDescriptors: ElevatedNavSurfaceDescriptor[],
    portals: NavPortalInput[],
    getGroundHeightAt?: (x: number, z: number) => number
  ): void {
    this.groundHeightFn = getGroundHeightAt;
    this.elevatedDescriptors = elevatedDescriptors.slice();
    this.portalMetaById.clear();
    this.portalIdByKey.clear();
    for (let i = 0; i < portals.length; i++) {
      const p = portals[i];
      this.portalMetaById.set(p.portalId, p);
      this.portalIdByKey.set(p.portalKey, p.portalId);
    }

    if (!this.synchronousMode && (!this.worker || !this.healthy)) {
      if (!this.tryRecoverWorker()) return;
    }

    const gridWidth = NAV_GRID_DEFAULTS.width;
    const gridHeight = NAV_GRID_DEFAULTS.height;
    const cellSize = NAV_GRID_DEFAULTS.cellSize;
    const originX = NAV_GRID_DEFAULTS.originX;
    const originZ = NAV_GRID_DEFAULTS.originZ;
    const blocked = new Uint8Array(gridWidth * gridHeight);

    for (let cz = 0; cz < gridHeight; cz++) {
      const wz = originZ + (cz + 0.5) * cellSize;
      for (let cx = 0; cx < gridWidth; cx++) {
        const wx = originX + (cx + 0.5) * cellSize;
        if (
          isNavCellBlockedAtElevation(
            spatialHash,
            wx,
            wz,
            0,
            this.cellQueryScratch,
            this.groundHeightFn
          ) === 1
        ) {
          blocked[cz * gridWidth + cx] = 1;
        }
      }
    }

    // Ensure ground portal entry/exit cells are open
    for (let i = 0; i < portals.length; i++) {
      const p = portals[i];
      if (p.fromSurfaceId === 0) {
        const cx = Math.floor((p.fromX - originX) / cellSize);
        const cz = Math.floor((p.fromZ - originZ) / cellSize);
        if (cx >= 0 && cx < gridWidth && cz >= 0 && cz < gridHeight) {
          blocked[cz * gridWidth + cx] = 0;
        }
      }
      if (p.bidirectional && p.toSurfaceId === 0) {
        const cx = Math.floor((p.toX - originX) / cellSize);
        const cz = Math.floor((p.toZ - originZ) / cellSize);
        if (cx >= 0 && cx < gridWidth && cz >= 0 && cz < gridHeight) {
          blocked[cz * gridWidth + cx] = 0;
        }
      }
    }

    const transferables: Transferable[] = [];
    const wireSurfaces: Array<Omit<ElevatedNavSurfaceInput, 'blocked'> & { blockedBuffer: ArrayBuffer }> = [];
    const syncSurfaces: ElevatedNavSurfaceInput[] = [];

    for (let i = 0; i < elevatedDescriptors.length; i++) {
      const d = elevatedDescriptors[i];
      const sCell = Math.max(0.75, d.cellSize ?? 1.25);
      const sWidth = Math.max(2, Math.ceil((d.maxX - d.minX) / sCell));
      const sHeight = Math.max(2, Math.ceil((d.maxZ - d.minZ) / sCell));
      const sBlocked = new Uint8Array(sWidth * sHeight);

      for (let cz = 0; cz < sHeight; cz++) {
        const wz = d.minZ + (cz + 0.5) * sCell;
        for (let cx = 0; cx < sWidth; cx++) {
          const wx = d.minX + (cx + 0.5) * sCell;
          if (
            isNavCellBlockedAtElevation(
              spatialHash,
              wx,
              wz,
              d.elevationY,
              this.cellQueryScratch,
              undefined,
              d.walkableBounds
            ) === 1
          ) {
            sBlocked[cz * sWidth + cx] = 1;
          }
        }
      }

      // Guarantee portal anchor cells on this elevated surface remain clear
      for (let pIdx = 0; pIdx < portals.length; pIdx++) {
        const p = portals[pIdx];
        if (p.fromSurfaceId === d.surfaceId) {
          const cx = Math.floor((p.fromX - d.minX) / sCell);
          const cz = Math.floor((p.fromZ - d.minZ) / sCell);
          if (cx >= 0 && cx < sWidth && cz >= 0 && cz < sHeight) {
            sBlocked[cz * sWidth + cx] = 0;
          }
        }
        if (p.toSurfaceId === d.surfaceId) {
          const cx = Math.floor((p.toX - d.minX) / sCell);
          const cz = Math.floor((p.toZ - d.minZ) / sCell);
          if (cx >= 0 && cx < sWidth && cz >= 0 && cz < sHeight) {
            sBlocked[cz * sWidth + cx] = 0;
          }
        }
      }

      wireSurfaces.push({
        surfaceId: d.surfaceId,
        name: d.name,
        width: sWidth,
        height: sHeight,
        cellSize: sCell,
        originX: d.minX,
        originZ: d.minZ,
        elevationY: d.elevationY,
        minY: d.elevationY - 0.6,
        maxY: d.elevationY + 2.0,
        blockedBuffer: sBlocked.buffer,
      });

      syncSurfaces.push({
          surfaceId: d.surfaceId,
          name: d.name,
          width: sWidth,
          height: sHeight,
          cellSize: sCell,
          originX: d.minX,
          originZ: d.minZ,
          elevationY: d.elevationY,
          minY: d.elevationY - 0.6,
          maxY: d.elevationY + 2.0,
        blocked: sBlocked,
      });
    }

    this.retainedNav = {
      ground: {
        width: gridWidth,
        height: gridHeight,
        cellSize,
        originX,
        originZ,
        blocked: blocked.slice(),
      },
      elevated: syncSurfaces.map((surf) => ({ ...surf, blocked: surf.blocked.slice() })),
      portals: portals.map((portal) => ({ ...portal })),
    };

    if (this.synchronousMode) {
      if (!this.syncSolver) this.syncSolver = new NavigationSolver();
      this.syncSolver.initMultiSurfaceNavigation(
        {
          width: gridWidth,
          height: gridHeight,
          cellSize,
          originX,
          originZ,
          blocked,
        },
        syncSurfaces,
        portals
      );
    }

    if (!this.worker || !this.healthy) return;

    const wireBlocked = this.synchronousMode ? blocked.slice() : blocked;
    const wireElevated = wireSurfaces.map((surf) => {
      if (!this.synchronousMode) {
        transferables.push(surf.blockedBuffer);
        return surf;
      }
      const copy = new Uint8Array(surf.blockedBuffer.byteLength);
      copy.set(new Uint8Array(surf.blockedBuffer));
      transferables.push(copy.buffer);
      return { ...surf, blockedBuffer: copy.buffer };
    });
    transferables.push(wireBlocked.buffer);

    const header = WorkerJobRequestSchema.parse({
      jobId: this.nextJobId++,
      jobVersion: this.currentVersion,
      type: 'init_navigation_surfaces',
      gridWidth,
      gridHeight,
      cellSize,
      originX,
      originZ,
    });

    this.postJobMessage(
      {
        ...header,
        blockedBuffer: wireBlocked.buffer,
        elevatedSurfaces: wireElevated,
        portals,
      },
      transferables
    );
  }

  updatePortalState(
    portalKeyOrId: string | number,
    enabled?: boolean,
    dynamicWaitCost?: number,
    activeOccupants?: number
  ): void {
    const portalId =
      typeof portalKeyOrId === 'number'
        ? portalKeyOrId
        : this.portalIdByKey.get(portalKeyOrId);
    if (portalId === undefined) return;

    if (enabled !== undefined && typeof enabled !== 'boolean') return;
    if (dynamicWaitCost !== undefined && (!Number.isFinite(dynamicWaitCost) || dynamicWaitCost < 0)) {
      return;
    }
    if (activeOccupants !== undefined && (!Number.isInteger(activeOccupants) || activeOccupants < 0)) {
      return;
    }

    const header = WorkerJobRequestSchema.parse({
      jobId: this.nextJobId++,
      jobVersion: this.currentVersion,
      type: 'update_portal_state',
      portalId,
      portalEnabled: enabled,
      dynamicWaitCost,
      activeOccupants,
    });

    const meta = this.portalMetaById.get(portalId);
    if (meta) {
      if (enabled !== undefined) meta.enabled = enabled;
      if (dynamicWaitCost !== undefined) meta.dynamicWaitCost = dynamicWaitCost;
      if (activeOccupants !== undefined) meta.activeOccupants = activeOccupants;
    }

    if (this.synchronousMode && this.syncSolver) {
      this.syncSolver.updatePortalState(portalId, enabled, dynamicWaitCost, activeOccupants);
    }

    if (!this.worker || !this.healthy) return;
    this.postJobMessage(header);
  }

  /**
   * Queues an obstacle AABB update to be coalesced with any other chain-explosion
   * updates during the current frame and flushed once via flushCollisionRegionUpdates().
   */
  scheduleCollisionRegionUpdate(minX: number, minZ: number, maxX: number, maxZ: number): void {
    if (!this.synchronousMode && (!this.worker || !this.healthy)) return;
    if (!this.pendingRegionDirty) {
      this.pendingRegionDirty = true;
      this.pendingMinX = minX;
      this.pendingMinZ = minZ;
      this.pendingMaxX = maxX;
      this.pendingMaxZ = maxZ;
    } else {
      if (minX < this.pendingMinX) this.pendingMinX = minX;
      if (minZ < this.pendingMinZ) this.pendingMinZ = minZ;
      if (maxX > this.pendingMaxX) this.pendingMaxX = maxX;
      if (maxZ > this.pendingMaxZ) this.pendingMaxZ = maxZ;
    }
  }

  hasPendingCollisionRegionUpdate(): boolean {
    return this.pendingRegionDirty;
  }

  flushCollisionRegionUpdates(spatialHash: SpatialBroadphasePort): boolean {
    if (!this.pendingRegionDirty) return false;
    const minX = this.pendingMinX;
    const minZ = this.pendingMinZ;
    const maxX = this.pendingMaxX;
    const maxZ = this.pendingMaxZ;
    this.pendingRegionDirty = false;
    this.pendingMinX = Infinity;
    this.pendingMinZ = Infinity;
    this.pendingMaxX = -Infinity;
    this.pendingMaxZ = -Infinity;
    this.updateCollisionRegion(spatialHash, minX, minZ, maxX, maxZ);
    return true;
  }

  /**
   * Re-rasterizes only the grid cells overlapping a modified/destroyed collider region
   * and pushes compact [cellIndex, blockedFlag] pairs to the worker.
   */
  updateCollisionRegion(
    spatialHash: SpatialBroadphasePort,
    minX: number,
    minZ: number,
    maxX: number,
    maxZ: number
  ): void {
    if (!this.synchronousMode && (!this.worker || !this.healthy)) return;

    const gridWidth = NAV_GRID_DEFAULTS.width;
    const gridHeight = NAV_GRID_DEFAULTS.height;
    const cellSize = NAV_GRID_DEFAULTS.cellSize;
    const originX = NAV_GRID_DEFAULTS.originX;
    const originZ = NAV_GRID_DEFAULTS.originZ;
    const maxWorldX = originX + gridWidth * cellSize;
    const maxWorldZ = originZ + gridHeight * cellSize;

    if (maxX < originX || minX >= maxWorldX || maxZ < originZ || minZ >= maxWorldZ) {
      return;
    }

    const cxMin = Math.max(0, Math.min(gridWidth - 1, Math.floor((minX - originX) / cellSize)));
    const cxMax = Math.max(0, Math.min(gridWidth - 1, Math.floor((maxX - originX) / cellSize)));
    const czMin = Math.max(0, Math.min(gridHeight - 1, Math.floor((minZ - originZ) / cellSize)));
    const czMax = Math.max(0, Math.min(gridHeight - 1, Math.floor((maxZ - originZ) / cellSize)));

    const cellCount = (cxMax - cxMin + 1) * (czMax - czMin + 1);
    if (cellCount > 0) {
      const updates = new Uint16Array(cellCount * 2);
      let ptr = 0;
      for (let cz = czMin; cz <= czMax; cz++) {
        const wz = originZ + (cz + 0.5) * cellSize;
        for (let cx = cxMin; cx <= cxMax; cx++) {
          const wx = originX + (cx + 0.5) * cellSize;
          updates[ptr++] = cz * gridWidth + cx;
          updates[ptr++] = isNavCellBlockedAtElevation(
            spatialHash,
            wx,
            wz,
            0,
            this.cellQueryScratch,
            this.groundHeightFn
          );
        }
      }

      if (this.synchronousMode && this.syncSolver) {
        this.syncSolver.applyCellUpdates(updates, 0);
      }

      if (this.worker && this.healthy) {
        const wireUpdates = this.synchronousMode ? updates.slice() : updates;
        if (!isAlignedCellUpdateBuffer(wireUpdates.buffer)) {
          this.bridgeDiagnostics.rejectedPayloads++;
        } else {
          const header = WorkerJobRequestSchema.parse({
            jobId: this.nextJobId++,
            jobVersion: this.currentVersion,
            type: 'update_cells',
          });

          this.postJobMessage({ ...header, cellUpdatesBuffer: wireUpdates.buffer }, [
            wireUpdates.buffer,
          ]);
        }
      }
    }

    // LIFE-10: Synchronize any elevated navigation surfaces overlapping the modified region
    if (this.elevatedDescriptors.length > 0) {
      for (let i = 0; i < this.elevatedDescriptors.length; i++) {
        const d = this.elevatedDescriptors[i];
        if (maxX < d.minX || minX > d.maxX || maxZ < d.minZ || minZ > d.maxZ) {
          continue;
        }

        const sCell = Math.max(0.75, d.cellSize ?? 1.25);
        const sWidth = Math.max(2, Math.ceil((d.maxX - d.minX) / sCell));
        const sHeight = Math.max(2, Math.ceil((d.maxZ - d.minZ) / sCell));

        const sCxMin = Math.max(0, Math.min(sWidth - 1, Math.floor((minX - d.minX) / sCell)));
        const sCxMax = Math.max(0, Math.min(sWidth - 1, Math.floor((maxX - d.minX) / sCell)));
        const sCzMin = Math.max(0, Math.min(sHeight - 1, Math.floor((minZ - d.minZ) / sCell)));
        const sCzMax = Math.max(0, Math.min(sHeight - 1, Math.floor((maxZ - d.minZ) / sCell)));
        const sCellCount = (sCxMax - sCxMin + 1) * (sCzMax - sCzMin + 1);
        if (sCellCount <= 0) continue;

        const sUpdates = new Uint16Array(sCellCount * 2);
        let sPtr = 0;
        for (let cz = sCzMin; cz <= sCzMax; cz++) {
          const wz = d.minZ + (cz + 0.5) * sCell;
          for (let cx = sCxMin; cx <= sCxMax; cx++) {
            const wx = d.minX + (cx + 0.5) * sCell;
            sUpdates[sPtr++] = cz * sWidth + cx;
            sUpdates[sPtr++] = isNavCellBlockedAtElevation(
              spatialHash,
              wx,
              wz,
              d.elevationY,
              this.cellQueryScratch,
              undefined,
              d.walkableBounds
            );
          }
        }

        if (this.synchronousMode && this.syncSolver) {
          this.syncSolver.applyCellUpdates(sUpdates, d.surfaceId);
        }

        if (this.worker && this.healthy) {
          const wireSurfaceUpdates = this.synchronousMode ? sUpdates.slice() : sUpdates;
          if (!isAlignedCellUpdateBuffer(wireSurfaceUpdates.buffer)) {
            this.bridgeDiagnostics.rejectedPayloads++;
          } else {
            const sHeader = WorkerJobRequestSchema.parse({
              jobId: this.nextJobId++,
              jobVersion: this.currentVersion,
              type: 'update_surface_cells',
              surfaceId: d.surfaceId,
            });

            this.postJobMessage(
              { ...sHeader, cellUpdatesBuffer: wireSurfaceUpdates.buffer },
              [wireSurfaceUpdates.buffer]
            );
          }
        }
      }
    }
  }

  requestPaths(queries: PathQuery[]): Promise<PathWaypoint[] | null> {
    if (queries.length === 0) {
      return Promise.resolve(null);
    }

    if (this.synchronousMode && this.syncSolver) {
      const out: PathWaypoint[] = [];
      for (let i = 0; i < queries.length; i++) {
        this.syncSolver.computeNextWaypoint(queries[i].sx, queries[i].sz, queries[i].tx, queries[i].tz);
        out.push({ wx: this.syncSolver.outWaypoint[0], wz: this.syncSolver.outWaypoint[1] });
      }
      return Promise.resolve(out);
    }

    if (!this.worker || !this.healthy) {
      this.scheduleRecoveryAttempt();
      return Promise.resolve(null);
    }
    if (this.pendingResolvers.size >= WorkerBridge.MAX_PENDING_JOBS) {
      this.currentVersion++;
      this.flushPendingWithFallback();
    }

    const jobId = this.nextJobId++;
    const jobVersion = this.currentVersion;
    const header = WorkerJobRequestSchema.parse({
      jobId,
      jobVersion,
      type: 'compute_paths',
    });

    const buf = new Float32Array(queries.length * 4);
    for (let i = 0; i < queries.length; i++) {
      buf[i * 4] = queries[i].sx;
      buf[i * 4 + 1] = queries[i].sz;
      buf[i * 4 + 2] = queries[i].tx;
      buf[i * 4 + 3] = queries[i].tz;
    }

    return new Promise((resolve) => {
      const timerId = setTimeout(() => {
        const pending = this.pendingResolvers.get(jobId);
        if (!pending) return;
        this.pendingResolvers.delete(jobId);
        this.consecutiveTimeouts++;
        this.rejectPending(pending);
        if (this.consecutiveTimeouts >= WorkerBridge.TIMEOUTS_BEFORE_RECOVERY) {
          this.enterRecovery();
        }
      }, WorkerBridge.REQUEST_TIMEOUT_MS);

      this.pendingResolvers.set(jobId, { version: jobVersion, timerId, mode: '2d', resolve2d: resolve });
      if (
        !this.postJobMessage(
          {
            ...header,
            queriesBuffer: buf.buffer,
            queryCount: queries.length,
          },
          [buf.buffer]
        )
      ) {
        this.pendingResolvers.delete(jobId);
        clearTimeout(timerId);
        resolve(null);
      }
    });
  }

  requestPaths3D(queries: PathQuery3D[]): Promise<PathWaypoint3D[] | null> {
    if (queries.length === 0) {
      return Promise.resolve(null);
    }

    if (this.synchronousMode && this.syncSolver) {
      const out: PathWaypoint3D[] = [];
      for (let i = 0; i < queries.length; i++) {
        const q = queries[i];
        const profileCode = getAgentProfileCode(q.profileId ?? 'standard_infantry');
        this.syncSolver.computeNextWaypoint3D(q.sx, q.sy, q.sz, q.tx, q.ty, q.tz, profileCode);
        const portalId = this.syncSolver.outMeta3D[1];
        const portal = portalId >= 0 ? this.portalMetaById.get(portalId) ?? null : null;
        out.push({
          wx: this.syncSolver.outWaypoint3D[0],
          wy: this.syncSolver.outWaypoint3D[1],
          wz: this.syncSolver.outWaypoint3D[2],
          surfaceId: this.syncSolver.outMeta3D[0],
          portalId,
          portalKey: portal?.portalKey ?? null,
          portalKind: portal?.kind ?? null,
          liftId: portal?.liftId ?? null,
          traversalFlags: this.syncSolver.outMeta3D[2] ?? TRAVERSAL_FLAGS.NONE,
          targetFloorIndex: this.syncSolver.outMeta3D[3] ?? -1,
        });
      }
      return Promise.resolve(out);
    }

    if (!this.worker || !this.healthy) {
      this.scheduleRecoveryAttempt();
      return Promise.resolve(null);
    }
    if (this.pendingResolvers.size >= WorkerBridge.MAX_PENDING_JOBS) {
      this.flushPendingWithFallback();
    }

    const jobId = this.nextJobId++;
    const jobVersion = this.currentVersion;
    const header = WorkerJobRequestSchema.parse({
      jobId,
      jobVersion,
      type: 'compute_paths',
    });

    const coords = new Float32Array(queries.length * 6);
    const meta = new Int32Array(queries.length * 2);
    for (let i = 0; i < queries.length; i++) {
      const q = queries[i];
      coords[i * 6] = q.sx;
      coords[i * 6 + 1] = q.sy;
      coords[i * 6 + 2] = q.sz;
      coords[i * 6 + 3] = q.tx;
      coords[i * 6 + 4] = q.ty;
      coords[i * 6 + 5] = q.tz;
      meta[i * 2] = getAgentProfileCode(q.profileId ?? 'standard_infantry');
      meta[i * 2 + 1] = 0;
    }

    return new Promise((resolve) => {
      const timerId = setTimeout(() => {
        const pending = this.pendingResolvers.get(jobId);
        if (!pending) return;
        this.pendingResolvers.delete(jobId);
        this.consecutiveTimeouts++;
        this.rejectPending(pending);
        if (this.consecutiveTimeouts >= WorkerBridge.TIMEOUTS_BEFORE_RECOVERY) {
          this.enterRecovery();
        }
      }, WorkerBridge.REQUEST_TIMEOUT_MS);

      this.pendingResolvers.set(jobId, { version: jobVersion, timerId, mode: '3d', resolve3d: resolve });
      if (
        !this.postJobMessage(
          {
            ...header,
            queriesCoordsBuffer: coords.buffer,
            queriesMetaBuffer: meta.buffer,
            queryCount: queries.length,
          },
          [coords.buffer, meta.buffer]
        )
      ) {
        this.pendingResolvers.delete(jobId);
        clearTimeout(timerId);
        resolve(null);
      }
    });
  }

  getPortalById(portalId: number): NavPortalInput | null {
    return this.portalMetaById.get(portalId) ?? null;
  }

  getElevatedDescriptors(): readonly ElevatedNavSurfaceDescriptor[] {
    return this.elevatedDescriptors;
  }

  invalidatePending(): void {
    this.currentVersion++;
    if (this.worker && this.healthy) {
      const header = WorkerJobRequestSchema.parse({
        jobId: this.nextJobId++,
        jobVersion: this.currentVersion,
        type: 'cancel_before',
      });
      this.postJobMessage(header);
    }
    this.flushPendingWithFallback();
  }

  isHealthy(): boolean {
    return this.healthy || (this.synchronousMode && !this.disposed);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.healthy = false;
    this.clearRecoveryTimer();
    this.flushPendingWithFallback();
    this.pendingRegionDirty = false;
    this.groundHeightFn = undefined;
    this.retainedGrid = null;
    this.retainedNav = null;
    this.portalMetaById.clear();
    this.portalIdByKey.clear();
    this.elevatedDescriptors = [];
    this.syncSolver = null;
    this.terminateWorker();
  }

  private rejectPending(pending: PendingJob): void {
    if (pending.mode === '3d') pending.resolve3d?.(null);
    else pending.resolve2d?.(null);
  }

  private static hasValidJobId(message: unknown): boolean {
    if (typeof message !== 'object' || message === null) return false;
    const jobId = (message as { jobId?: unknown }).jobId;
    return typeof jobId === 'number' && Number.isInteger(jobId) && jobId >= 0;
  }


  private postJobMessage(message: unknown, transfer: Transferable[] = []): boolean {
    const worker = this.worker;
    if (this.disposed || !worker || !this.healthy) return false;
    if (!WorkerBridge.hasValidJobId(message)) {
      this.bridgeDiagnostics.rejectedPayloads++;
      return false;
    }
    try {
      worker.postMessage(message, transfer);
      return true;
    } catch (err) {
      this.bridgeDiagnostics.rejectedPayloads++;
      const isCloneError = err instanceof DOMException && err.name === 'DataCloneError';
      if (!isCloneError) this.enterRecovery();
      return false;
    }
  }


  private handleMessage = (ev: MessageEvent): void => {
    const raw = ev.data as WorkerResponseWire | null;
    if (!raw || typeof raw !== 'object') {
      this.bridgeDiagnostics.rejectedPayloads++;
      return;
    }

    const parsed = WorkerJobResponseSchema.safeParse(raw);
    if (!parsed.success) {
      this.bridgeDiagnostics.rejectedPayloads++;
      return;
    }
    const response = parsed.data;

    const pending = this.pendingResolvers.get(response.jobId);

    if (response.type === 'worker_error') {
      // Worker-reported failure is not staleness: keeping them separate lets diagnostics tell a
      // crashed/misbehaving worker from a response rejected by a newer job generation.
      this.bridgeDiagnostics.workerErrors++;
      if (pending) {
        clearTimeout(pending.timerId);
        this.pendingResolvers.delete(response.jobId);
        this.rejectPending(pending);
      }
      return;
    }

    if (response.jobVersion < this.currentVersion) {
      this.bridgeDiagnostics.staleResponses++;
      if (pending) {
        clearTimeout(pending.timerId);
        this.pendingResolvers.delete(response.jobId);
        this.rejectPending(pending);
      }
      return;
    }

    if (!pending) {
      // A reply for a job nobody is waiting on (timed out, superseded or disposed) proves nothing
      // about health: treating it as a liveness signal would mask a dead worker.
      return;
    }

    this.consecutiveTimeouts = 0;
    this.workerRecoveryAttempts = 0;
    if (this.worker) this.healthy = true;

    clearTimeout(pending.timerId);
    this.pendingResolvers.delete(response.jobId);

    if (response.jobVersion !== pending.version) {
      this.bridgeDiagnostics.staleResponses++;
      this.rejectPending(pending);
      return;
    }

    if (pending.mode === '3d' && response.type === 'paths_result') {
      const count = readResultCount(raw);
      const coords = count === null ? null : decodeResultFloats(raw.resultCoordsBuffer, 3, count);
      const meta = count === null ? null : decodeResultInts(raw.resultMetaBuffer, 4, count);
      if (count === null || !coords || !meta) {
        this.bridgeDiagnostics.rejectedPayloads++;
        this.rejectPending(pending);
        return;
      }
      const out: PathWaypoint3D[] = [];
      for (let i = 0; i < count; i++) {
        const portalId = meta[i * 4 + 1];
        const portal = portalId >= 0 ? this.portalMetaById.get(portalId) ?? null : null;
        out.push({
          wx: coords[i * 3],
          wy: coords[i * 3 + 1],
          wz: coords[i * 3 + 2],
          surfaceId: meta[i * 4],
          portalId,
          portalKey: portal?.portalKey ?? null,
          portalKind: portal?.kind ?? null,
          liftId: portal?.liftId ?? null,
          traversalFlags: meta[i * 4 + 2] ?? TRAVERSAL_FLAGS.NONE,
          targetFloorIndex: meta[i * 4 + 3] ?? -1,
        });
      }
      pending.resolve3d?.(out);
      return;
    }

    if (pending.mode === '2d' && response.type === 'paths_result') {
      const count = readResultCount(raw);
      const arr = count === null ? null : decodeResultFloats(raw.resultBuffer, 2, count);
      if (count === null || !arr) {
        this.bridgeDiagnostics.rejectedPayloads++;
        this.rejectPending(pending);
        return;
      }
      const out: PathWaypoint[] = [];
      for (let i = 0; i < count; i++) {
        out.push({ wx: arr[i * 2], wz: arr[i * 2 + 1] });
      }
      pending.resolve2d?.(out);
      return;
    }

    this.bridgeDiagnostics.rejectedPayloads++;
    this.rejectPending(pending);
  };

  private flushPendingWithFallback(): void {
    for (const entry of this.pendingResolvers.values()) {
      clearTimeout(entry.timerId);
      this.rejectPending(entry);
    }
    this.pendingResolvers.clear();
  }
}
