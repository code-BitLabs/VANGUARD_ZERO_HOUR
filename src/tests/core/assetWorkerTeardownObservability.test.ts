import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetManager, ALL_PROCEDURAL_PATTERNS } from '@/src/core/AssetManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import { getIgnoredFailureCount, resetIgnoredFailureTracking } from '@/src/core/safeIgnore';

interface WorkerInternals {
  synthWorker: Worker | null;
}

/** A module worker whose synthesis replies always fail, exercising the synchronous fallback path. */
function alwaysFailingSynthWorker(): Worker {
  const worker = {
    onmessage: null as ((ev: MessageEvent) => void) | null,
    onerror: null as (() => void) | null,
    postMessage(message: { requestId: number }) {
      queueMicrotask(() => {
        worker.onmessage?.({
          data: { requestId: message.requestId, error: 'synth failed' },
        } as MessageEvent);
      });
    },
    terminate() {
      // no-op
    },
  };
  return worker as unknown as Worker;
}

describe('AssetManager best-effort worker paths', () => {
  beforeEach(() => {
    resetIgnoredFailureTracking();
  });

  it('keeps the CPU fallback available when off-thread pattern synthesis fails', async () => {
    vi.stubGlobal('Worker', class {} as unknown as typeof Worker);
    const manager = new AssetManager(new ResourceManager());
    (manager as unknown as WorkerInternals).synthWorker = alwaysFailingSynthWorker();

    await expect(
      manager.prewarmPatternsOffThread([ALL_PROCEDURAL_PATTERNS[0]])
    ).resolves.toBeUndefined();

    expect(getIgnoredFailureCount('assets:pattern-prewarm')).toBe(1);
    // The worker produced no pixels, so nothing was registered as a GPU source.
    expect(manager.getSynthesizedPixelProfileCount()).toBe(0);
  });

  it('releases the synth worker handle even when terminate() throws', async () => {
    class ThrowingTerminateWorker {
      static instances: ThrowingTerminateWorker[] = [];
      onmessage: ((ev: MessageEvent) => void) | null = null;
      onerror: (() => void) | null = null;
      terminateAttempted = false;
      constructor() {
        ThrowingTerminateWorker.instances.push(this);
      }
      postMessage() {
        // Never replies: the prewarm timeout releases the wait.
      }
      terminate() {
        this.terminateAttempted = true;
        throw new Error('already terminated');
      }
    }
    vi.stubGlobal('Worker', ThrowingTerminateWorker as unknown as typeof Worker);
    const manager = new AssetManager(new ResourceManager());

    const prewarm = manager.prewarmPatternsOffThread([ALL_PROCEDURAL_PATTERNS[0]], undefined, 0);
    const worker = ThrowingTerminateWorker.instances[0];
    worker.onerror?.();
    await prewarm;

    expect(worker.terminateAttempted).toBe(true);
    expect(getIgnoredFailureCount('assets:synth-worker-terminate')).toBe(1);
    // The handle was dropped, so the next prewarm can build a fresh worker instead of reusing a dead one.
    expect((manager as unknown as WorkerInternals).synthWorker).toBeNull();
  });
});
