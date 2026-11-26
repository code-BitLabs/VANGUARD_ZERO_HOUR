import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResourceManager } from '@/src/core/ResourceManager';
import {
  COLLISION_LAYER,
  type SpatialAABB,
  type SpatialBroadphasePort,
} from '@/src/physics/SpatialHash';
import { WorkerBridge } from '@/src/workers/WorkerBridge';
import { NAV_GRID_DEFAULTS } from '@/src/workers/navigationCore';
import type { NavPortalInput } from '@/src/navigation/NavContracts';

class TransferDetachingWorker {
  static instances: TransferDetachingWorker[] = [];
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  readonly posted: Array<Record<string, unknown>> = [];
  terminated = false;

  constructor(_url: URL, _options?: { type?: string }) {
    TransferDetachingWorker.instances.push(this);
  }

  postMessage(message: unknown, transfer?: Transferable[]): void {
    const delivered =
      transfer && transfer.length > 0
        ? structuredClone(message, { transfer })
        : message;
    this.posted.push(delivered as Record<string, unknown>);
  }

  terminate(): void {
    this.terminated = true;
  }
}

/** Broadphase stub whose collider set can change between upload and a destruction update. */
class MutableBroadphase implements SpatialBroadphasePort {
  boxes: SpatialAABB[] = [];

  insert(box: SpatialAABB): void {
    this.boxes.push(box);
  }

  remove(boxOrId: SpatialAABB | string): boolean {
    const index =
      typeof boxOrId === 'string'
        ? this.boxes.findIndex((box) => box.id === boxOrId)
        : this.boxes.indexOf(boxOrId);
    if (index === -1) return false;
    this.boxes.splice(index, 1);
    return true;
  }

  update(_box: SpatialAABB): void {}

  getBox(id: string): SpatialAABB | undefined {
    return this.boxes.find((box) => box.id === id);
  }

  hasBox(id: string): boolean {
    return this.boxes.some((box) => box.id === id);
  }

  queryAABB(
    minX: number,
    minZ: number,
    maxX: number,
    maxZ: number,
    layerMask: number,
    out: SpatialAABB[]
  ): SpatialAABB[] {
    out.length = 0;
    for (const box of this.boxes) {
      if ((box.layer & layerMask) === 0) continue;
      if (box.maxX < minX || box.minX > maxX || box.maxZ < minZ || box.minZ > maxZ) continue;
      out.push(box);
    }
    return out;
  }

  queryRadius(
    cxWorld: number,
    czWorld: number,
    radius: number,
    layerMask: number,
    out: SpatialAABB[]
  ): SpatialAABB[] {
    return this.queryAABB(
      cxWorld - radius,
      czWorld - radius,
      cxWorld + radius,
      czWorld + radius,
      layerMask,
      out
    );
  }

  getAllBoxes(): readonly SpatialAABB[] {
    return this.boxes;
  }

  getBoxCount(): number {
    return this.boxes.length;
  }

  clear(): void {
    this.boxes = [];
  }
}

function coverBox(): SpatialAABB {
  return {
    id: 'cover_a',
    minX: -1,
    minY: 0,
    minZ: -1,
    maxX: 1,
    maxY: 2,
    maxZ: 1,
    layer: COLLISION_LAYER.COVER,
  };
}

function liftPortal(): NavPortalInput {
  return {
    portalId: 7,
    portalKey: 'lift_a',
    kind: 'cargo_lift',
    fromSurfaceId: 0,
    toSurfaceId: 1,
    fromX: 20,
    fromY: 0,
    fromZ: 20,
    toX: 20,
    toY: 6,
    toZ: 20,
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

/** Cell whose centre is (1, 1) under the shared NAV grid defaults. */
const COVERED_CELL_INDEX = 80 * NAV_GRID_DEFAULTS.width + 80;

function readBlockedByte(
  message: Record<string, unknown> | undefined,
  cellIndex: number
): number | undefined {
  if (!message) return undefined;
  const buffer = message.blockedBuffer;
  if (!(buffer instanceof ArrayBuffer)) return undefined;
  return new Uint8Array(buffer)[cellIndex];
}

async function recoverWorker(
  bridge: WorkerBridge,
  worker: TransferDetachingWorker
): Promise<TransferDetachingWorker> {
  const instanceCount = TransferDetachingWorker.instances.length;
  worker.onerror?.(new Event('error'));
  expect(bridge.isHealthy()).toBe(false);
  await vi.advanceTimersByTimeAsync(120);
  expect(TransferDetachingWorker.instances.length).toBe(instanceCount + 1);
  return TransferDetachingWorker.instances[instanceCount];
}

describe('WorkerBridge retained collision topology', () => {
  beforeEach(() => {
    TransferDetachingWorker.instances = [];
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('replays a destroyed ground cell to a recovered worker after uploadNavigationSurfaces', async () => {
    vi.stubGlobal('Worker', TransferDetachingWorker);
    const port = new MutableBroadphase();
    port.boxes = [coverBox()];
    const bridge = new WorkerBridge(new ResourceManager(), 'mission:retained-nav');
    bridge.uploadNavigationSurfaces(port, [], []);

    const first = TransferDetachingWorker.instances[0];
    const initial = first.posted.find((m) => m.type === 'init_navigation_surfaces');
    expect(readBlockedByte(initial, COVERED_CELL_INDEX)).toBe(1);

    port.boxes = [];
    bridge.updateCollisionRegion(port, -2, -2, 2, 2);

    const recovered = await recoverWorker(bridge, first);
    const replayed = recovered.posted.find((m) => m.type === 'init_navigation_surfaces');
    expect(readBlockedByte(replayed, COVERED_CELL_INDEX)).toBe(0);
    bridge.dispose();
  });

  it('replays a destroyed ground cell to a recovered worker after uploadCollisionGrid', async () => {
    vi.stubGlobal('Worker', TransferDetachingWorker);
    const port = new MutableBroadphase();
    port.boxes = [coverBox()];
    const bridge = new WorkerBridge(new ResourceManager(), 'mission:retained-grid');
    bridge.uploadCollisionGrid(port);

    const first = TransferDetachingWorker.instances[0];
    const initial = first.posted.find((m) => m.type === 'init_grid');
    expect(readBlockedByte(initial, COVERED_CELL_INDEX)).toBe(1);

    port.boxes = [];
    bridge.updateCollisionRegion(port, -2, -2, 2, 2);

    const recovered = await recoverWorker(bridge, first);
    const replayed = recovered.posted.find((m) => m.type === 'init_grid');
    expect(readBlockedByte(replayed, COVERED_CELL_INDEX)).toBe(0);
    bridge.dispose();
  });

  it('keeps a pending collision region when the worker is unhealthy and applies it after recovery', async () => {
    vi.stubGlobal('Worker', TransferDetachingWorker);
    const port = new MutableBroadphase();
    const bridge = new WorkerBridge(new ResourceManager(), 'mission:pending-region');
    bridge.uploadCollisionGrid(port);

    const first = TransferDetachingWorker.instances[0];
    bridge.scheduleCollisionRegionUpdate(-4, -4, 4, 4);
    expect(bridge.hasPendingCollisionRegionUpdate()).toBe(true);

    first.onerror?.(new Event('error'));
    expect(bridge.isHealthy()).toBe(false);
    expect(bridge.flushCollisionRegionUpdates(port)).toBe(false);
    expect(bridge.hasPendingCollisionRegionUpdate()).toBe(true);

    await vi.advanceTimersByTimeAsync(120);
    expect(bridge.isHealthy()).toBe(true);
    const recovered = TransferDetachingWorker.instances[1];
    expect(bridge.flushCollisionRegionUpdates(port)).toBe(true);
    expect(bridge.hasPendingCollisionRegionUpdate()).toBe(false);
    expect(recovered.posted.some((m) => m.type === 'update_cells')).toBe(true);
    bridge.dispose();
  });

  it('replays a disabled portal to a recovered worker', async () => {
    vi.stubGlobal('Worker', TransferDetachingWorker);
    const port = new MutableBroadphase();
    const bridge = new WorkerBridge(new ResourceManager(), 'mission:retained-portal');
    bridge.uploadNavigationSurfaces(port, [], [liftPortal()]);

    bridge.updatePortalState(7, false);

    const first = TransferDetachingWorker.instances[0];
    const recovered = await recoverWorker(bridge, first);
    const replayed = recovered.posted.find((m) => m.type === 'init_navigation_surfaces');
    expect(replayed).toBeDefined();
    const portals: unknown = replayed?.portals;
    expect(Array.isArray(portals)).toBe(true);
    const replayedPortal = (portals as Array<Record<string, unknown>>)[0];
    expect(replayedPortal.portalId).toBe(7);
    expect(replayedPortal.enabled).toBe(false);
    bridge.dispose();
  });
});
