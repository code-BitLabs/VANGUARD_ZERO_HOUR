import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResourceManager } from '@/src/core/ResourceManager';
import type { NavPortalInput } from '@/src/navigation/NavContracts';
import { SpatialHash } from '@/src/physics/SpatialHash';
import { WorkerBridge } from '@/src/workers/WorkerBridge';

class RecordingWorker {
  static instances: RecordingWorker[] = [];
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  readonly posted: Array<Record<string, unknown>> = [];

  constructor(_url: URL, _options?: { type?: string }) {
    RecordingWorker.instances.push(this);
  }

  postMessage(message: unknown): void {
    this.posted.push(message as Record<string, unknown>);
  }

  terminate(): void {}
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

describe('WorkerBridge recovery and overflow consistency', () => {
  beforeEach(() => {
    RecordingWorker.instances = [];
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('retains surfaces and portals when recovery cannot start during uploadNavigationSurfaces', () => {
    // No `Worker` global here: the bridge starts unhealthy and tryRecoverWorker() cannot start one.
    const bridge = new WorkerBridge(new ResourceManager(), 'mission:upload-no-worker');
    expect(bridge.isHealthy()).toBe(false);

    bridge.uploadNavigationSurfaces(new SpatialHash(), [], [liftPortal()]);
    expect(RecordingWorker.instances).toHaveLength(0);

    // First moment a worker can exist it must receive the surfaces/portals from that upload,
    // not a ground grid with no navigation layers.
    vi.stubGlobal('Worker', RecordingWorker);
    expect(bridge.tryRecoverWorker()).toBe(true);

    const recovered = RecordingWorker.instances[0];
    const replayed = recovered.posted.find((m) => m.type === 'init_navigation_surfaces');
    expect(replayed).toBeDefined();
    const portals: unknown = replayed?.portals;
    expect(Array.isArray(portals)).toBe(true);
    expect((portals as Array<Record<string, unknown>>)[0].portalId).toBe(7);
    bridge.dispose();
  });

  it('posts cancel_before exactly once when the pending path queue overflows', () => {
    vi.stubGlobal('Worker', RecordingWorker);
    const bridge = new WorkerBridge(new ResourceManager(), 'mission:overflow-cancel');
    const worker = RecordingWorker.instances[0];
    const query = [{ sx: 0, sz: 0, tx: 4, tz: 4 }];

    for (let i = 0; i < 64; i++) {
      void bridge.requestPaths(query);
    }
    expect(bridge.getRecoveryDiagnostics().pendingJobs).toBe(64);
    expect(worker.posted.filter((m) => m.type === 'cancel_before')).toHaveLength(0);

    // The 65th job overflows the queue: the worker must drop the superseded generation once.
    void bridge.requestPaths(query);
    expect(bridge.getRecoveryDiagnostics().pendingJobs).toBe(1);
    expect(worker.posted.filter((m) => m.type === 'cancel_before')).toHaveLength(1);

    // A second overflow must not be triggered by a queue that is already drained.
    void bridge.requestPaths(query);
    expect(worker.posted.filter((m) => m.type === 'cancel_before')).toHaveLength(1);
    bridge.dispose();
  });
});
