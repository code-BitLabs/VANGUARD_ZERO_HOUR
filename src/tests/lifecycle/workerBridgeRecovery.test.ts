import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResourceManager } from '@/src/core/ResourceManager';
import { WorkerBridge } from '@/src/workers/WorkerBridge';

class FakeWorker {
  static instances: FakeWorker[] = [];

  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  readonly posted: Array<Record<string, unknown>> = [];
  terminated = false;

  constructor(_url: URL, _options?: { type?: string }) {
    FakeWorker.instances.push(this);
  }

  postMessage(message: unknown): void {
    this.posted.push(message as Record<string, unknown>);
  }

  terminate(): void {
    this.terminated = true;
  }

  respond(response: unknown): void {
    this.onmessage?.({ data: response } as MessageEvent);
  }
}

class FailingWorker extends FakeWorker {
  static attempts = 0;
  static allowConstruction = false;

  constructor(url: URL, options?: { type?: string }) {
    super(url, options);
    FailingWorker.attempts++;
    if (!FailingWorker.allowConstruction) {
      throw new Error('worker boot failure');
    }
  }
}

const QUERY = [{ sx: 0, sz: 0, tx: 4, tz: 4 }];

function postedJob(worker: FakeWorker, index: number): { jobId: number; jobVersion: number } {
  const message = worker.posted[index];
  return { jobId: message.jobId as number, jobVersion: message.jobVersion as number };
}

describe('WorkerBridge automatic worker recovery', () => {
  beforeEach(() => {
    FakeWorker.instances = [];
    FailingWorker.attempts = 0;
    FailingWorker.allowConstruction = false;
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('restarts the worker after consecutive timeouts and resumes answering path queries', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const bridge = new WorkerBridge(new ResourceManager(), 'mission:recovery');
    const original = FakeWorker.instances[0];
    expect(original).toBeDefined();

    for (let attempt = 0; attempt < 3; attempt++) {
      const pending = bridge.requestPaths(QUERY);
      await vi.advanceTimersByTimeAsync(250);
      await expect(pending).resolves.toBeNull();
    }

    expect(bridge.isHealthy()).toBe(false);
    expect(original.terminated).toBe(true);
    expect(bridge.getRecoveryDiagnostics().recoveryScheduled).toBe(true);

    await vi.advanceTimersByTimeAsync(120);
    expect(FakeWorker.instances).toHaveLength(2);
    expect(bridge.isHealthy()).toBe(true);
    expect(bridge.getRecoveryDiagnostics().recoveries).toBe(1);

    const recovered = FakeWorker.instances[1];
    const pending = bridge.requestPaths(QUERY);
    const job = postedJob(recovered, 0);
    const buffer = new Float32Array([1.5, 2.5]);
    recovered.respond({
      jobId: job.jobId,
      jobVersion: job.jobVersion,
      type: 'paths_result',
      computeMs: 0.1,
      resultBuffer: buffer.buffer,
      resultCount: 1,
    });

    await expect(pending).resolves.toEqual([{ wx: 1.5, wz: 2.5 }]);
    const diagnostics = bridge.getRecoveryDiagnostics();
    expect(diagnostics.consecutiveTimeouts).toBe(0);
    expect(diagnostics.recoveryAttempts).toBe(0);
    expect(diagnostics.recoveryScheduled).toBe(false);
    expect(bridge.isHealthy()).toBe(true);

    bridge.dispose();
  });

  it('backs off exponentially between restart attempts while worker construction keeps failing', async () => {
    vi.stubGlobal('Worker', FailingWorker);
    const bridge = new WorkerBridge(new ResourceManager(), 'mission:backoff');
    expect(bridge.isHealthy()).toBe(false);
    expect(FailingWorker.attempts).toBe(1);

    await expect(bridge.requestPaths(QUERY)).resolves.toBeNull();
    expect(bridge.getRecoveryDiagnostics().recoveryScheduled).toBe(true);

    await vi.advanceTimersByTimeAsync(120);
    expect(FailingWorker.attempts).toBe(2);
    expect(bridge.isHealthy()).toBe(false);

    await vi.advanceTimersByTimeAsync(239);
    expect(FailingWorker.attempts).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(FailingWorker.attempts).toBe(3);

    FailingWorker.allowConstruction = true;
    await vi.advanceTimersByTimeAsync(480);
    expect(FailingWorker.attempts).toBe(4);
    expect(bridge.isHealthy()).toBe(true);
    expect(bridge.getRecoveryDiagnostics().recoveryScheduled).toBe(false);

    bridge.dispose();
  });

  it('rejects malformed result payloads and drops stale responses instead of throwing', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const bridge = new WorkerBridge(new ResourceManager(), 'mission:validation');
    const worker = FakeWorker.instances[0];

    const malformed = bridge.requestPaths(QUERY);
    const malformedJob = postedJob(worker, 0);
    const misaligned = new Float32Array(2).buffer.slice(0, 6);
    worker.respond({
      jobId: malformedJob.jobId,
      jobVersion: malformedJob.jobVersion,
      type: 'paths_result',
      resultBuffer: misaligned,
      resultCount: 1,
    });
    await expect(malformed).resolves.toBeNull();
    expect(bridge.getRecoveryDiagnostics().rejectedPayloads).toBe(1);

    worker.respond({ jobId: -1, jobVersion: 0, type: 'paths_result', resultCount: 1 });
    expect(bridge.getRecoveryDiagnostics().rejectedPayloads).toBe(2);

    worker.respond(null);
    expect(bridge.getRecoveryDiagnostics().rejectedPayloads).toBe(3);

    const stale = bridge.requestPaths(QUERY);
    const staleJob = postedJob(worker, 1);
    bridge.invalidatePending();
    await expect(stale).resolves.toBeNull();

    worker.respond({
      jobId: staleJob.jobId,
      jobVersion: staleJob.jobVersion,
      type: 'paths_result',
      resultBuffer: new Float32Array([9, 9]).buffer,
      resultCount: 1,
    });
    expect(bridge.getRecoveryDiagnostics().staleResponses).toBeGreaterThanOrEqual(1);
    expect(bridge.isHealthy()).toBe(true);

    bridge.dispose();
    expect(bridge.getRecoveryDiagnostics().pendingJobs).toBe(0);
  });
});
