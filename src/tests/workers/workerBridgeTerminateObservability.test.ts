import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ResourceManager } from '@/src/core/ResourceManager';
import { WorkerBridge } from '@/src/workers/WorkerBridge';
import { getIgnoredFailureCount, resetIgnoredFailureTracking } from '@/src/core/safeIgnore';

class ThrowingTerminateWorker {
  static instances: ThrowingTerminateWorker[] = [];
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  readonly terminateAttempts: string[] = [];

  constructor(_url: URL, _options?: { type?: string }) {
    ThrowingTerminateWorker.instances.push(this);
  }

  postMessage(): void {
    // no-op: this test never exercises the navigation protocol
  }

  terminate(): void {
    this.terminateAttempts.push('terminate');
    throw new Error('worker already terminated');
  }
}

describe('WorkerBridge termination', () => {
  beforeEach(() => {
    resetIgnoredFailureTracking();
    ThrowingTerminateWorker.instances.length = 0;
  });

  it('completes disposal when the worker terminate call throws', () => {
    vi.stubGlobal('Worker', ThrowingTerminateWorker as unknown as typeof Worker);
    const bridge = new WorkerBridge(new ResourceManager(), 'mission:nav');
    const worker = ThrowingTerminateWorker.instances[0];

    expect(() => bridge.dispose()).not.toThrow();

    expect(worker.terminateAttempts).toEqual(['terminate']);
    expect(bridge.isHealthy()).toBe(false);
    expect(getIgnoredFailureCount('worker:terminate')).toBe(1);
  });
});
