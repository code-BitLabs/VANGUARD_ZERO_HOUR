import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResourceManager } from '@/src/core/ResourceManager';
import { WorkerBridge } from '@/src/workers/WorkerBridge';
import type { SpatialAABB, SpatialBroadphasePort } from '@/src/physics/SpatialHash';
import { NavigationSolver } from '@/src/workers/navigationCore';

class TransferDetachingWorker {
  static instances: TransferDetachingWorker[] = [];
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  readonly posted: Array<Record<string, unknown>> = [];
  readonly transferredLengths: number[] = [];
  terminated = false;

  constructor(_url: URL, _options?: { type?: string }) {
    TransferDetachingWorker.instances.push(this);
  }

  postMessage(message: unknown, transfer?: Transferable[]): void {
    if (transfer && transfer.length > 0) {
      this.transferredLengths.push(...transfer.map((item) => (item as ArrayBuffer).byteLength));
      structuredClone(message, { transfer });
    }
    this.posted.push(message as Record<string, unknown>);
  }

  terminate(): void {
    this.terminated = true;
  }
}

function blockingPort(): SpatialBroadphasePort {
  const box: SpatialAABB = {
    id: 'wall',
    minX: -160,
    minZ: -160,
    maxX: 160,
    maxZ: 160,
    minY: -4,
    maxY: 8,
    layer: 1,
  } as SpatialAABB;
  return {
    insert: () => undefined,
    remove: () => false,
    update: () => undefined,
    getBox: () => undefined,
    hasBox: () => false,
    queryAABB: (_minX, _minZ, _maxX, _maxZ, _mask, out) => {
      out.length = 0;
      out.push(box);
      return out;
    },
    queryRadius: (_cx, _cz, _r, _mask, out) => {
      out.length = 0;
      out.push(box);
      return out;
    },
    getAllBoxes: () => [box],
    getBoxCount: () => 1,
    clear: () => undefined,
  };
}

describe('WorkerBridge lifecycle invariants', () => {
  beforeEach(() => {
    TransferDetachingWorker.instances = [];
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('reports healthy in headless synchronous mode', () => {
    const bridge = new WorkerBridge(new ResourceManager(), 'mission:headless');
    expect(bridge.isHealthy()).toBe(false);

    bridge.setSynchronousMode(true);
    expect(bridge.isHealthy()).toBe(true);
    bridge.dispose();
  });

  it('does not detach the grid buffer held by the sync solver when a worker is also live', () => {
    vi.stubGlobal('Worker', TransferDetachingWorker);
    const bridge = new WorkerBridge(new ResourceManager(), 'mission:dual');
    bridge.setSynchronousMode(true);

    const initGridSpy = vi.spyOn(NavigationSolver.prototype, 'initGrid');
    const port = blockingPort();
    bridge.uploadCollisionGrid(port);

    const syncBlocked = initGridSpy.mock.calls[0][5];
    expect(syncBlocked.byteLength).toBeGreaterThan(0);

    const worker = TransferDetachingWorker.instances[0];
    const initMessage = worker.posted.find((m) => m.type === 'init_grid');
    expect(initMessage).toBeDefined();
    expect(worker.transferredLengths[0]).toBeGreaterThan(0);
    initGridSpy.mockRestore();

    const pending = bridge.requestPaths([{ sx: 0, sz: 0, tx: 40, tz: 40 }]);
    return expect(pending).resolves.not.toBeNull().then(() => bridge.dispose());
  });

  it('replays retained topology to a restarted worker before answering queries', async () => {
    vi.stubGlobal('Worker', TransferDetachingWorker);
    const bridge = new WorkerBridge(new ResourceManager(), 'mission:replay');
    bridge.uploadCollisionGrid(blockingPort());
    const first = TransferDetachingWorker.instances[0];
    expect(first.posted[0].type).toBe('init_grid');

    for (let attempt = 0; attempt < 3; attempt++) {
      const pending = bridge.requestPaths([{ sx: 0, sz: 0, tx: 4, tz: 4 }]);
      await vi.advanceTimersByTimeAsync(250);
      await expect(pending).resolves.toBeNull();
    }
    expect(bridge.isHealthy()).toBe(false);

    await vi.advanceTimersByTimeAsync(120);
    expect(TransferDetachingWorker.instances).toHaveLength(2);
    const recovered = TransferDetachingWorker.instances[1];
    expect(recovered.posted[0].type).toBe('init_grid');
    expect(recovered.transferredLengths[0]).toBeGreaterThan(0);
    expect(bridge.getRecoveryDiagnostics().recoveries).toBe(1);
    bridge.dispose();
  });

  it('treats setup acknowledgements as non-stale and surfaces worker errors for pending queries', async () => {
    vi.stubGlobal('Worker', TransferDetachingWorker);
    const bridge = new WorkerBridge(new ResourceManager(), 'mission:acks');
    const worker = TransferDetachingWorker.instances[0];

    worker.onmessage?.({ data: { jobId: 999, jobVersion: 1, type: 'grid_ready' } } as MessageEvent);
    expect(bridge.getRecoveryDiagnostics().staleResponses).toBe(0);

    const pending = bridge.requestPaths([{ sx: 0, sz: 0, tx: 4, tz: 4 }]);
    const message = worker.posted[worker.posted.length - 1];
    worker.onmessage?.({
      data: {
        jobId: message.jobId,
        jobVersion: message.jobVersion,
        type: 'worker_error',
        errorMessage: 'boom',
      },
    } as MessageEvent);
    await expect(pending).resolves.toBeNull();
    expect(bridge.getRecoveryDiagnostics().consecutiveTimeouts).toBe(0);
    bridge.dispose();
  });
});
