export interface PerfProbeResourceCounts {
  shared: number;
  mission: number;
  pooled: number;
  total: number;
}

export interface PerfProbeContext {
  screen: string;
  missionId: number | null;
  gpuFrameMs: number;
  drawInfo: unknown;
  postProcess: unknown;
  occludedSpatialAudioCount: number;
  resourceCounts: PerfProbeResourceCounts;
}

export interface PerfProbeSnapshot extends PerfProbeContext {
  sampleCount: number;
  frameMsP50: number;
  frameMsP95: number;
  frameMsP99: number;
}

const EMPTY_CONTEXT: PerfProbeContext = {
  screen: 'unknown',
  missionId: null,
  gpuFrameMs: 0,
  drawInfo: null,
  postProcess: null,
  occludedSpatialAudioCount: 0,
  resourceCounts: { shared: 0, mission: 0, pooled: 0, total: 0 },
};

export class EnginePerfProbe {
  private static readonly MAX_SAMPLES = 360;
  private readonly samples: number[] = [];

  record(frameMs: number): void {
    if (!Number.isFinite(frameMs) || frameMs <= 0) return;
    if (this.samples.length < EnginePerfProbe.MAX_SAMPLES) {
      this.samples.push(frameMs);
      return;
    }
    this.samples.shift();
    this.samples.push(frameMs);
  }

  reset(): void {
    this.samples.length = 0;
  }

  getSnapshot(context: PerfProbeContext = EMPTY_CONTEXT): PerfProbeSnapshot {
    const sorted = [...this.samples].sort((a, b) => a - b);
    const percentile = (p: number): number =>
      sorted.length === 0
        ? 0
        : sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
    return {
      ...context,
      sampleCount: sorted.length,
      frameMsP50: Number(percentile(0.5).toFixed(2)),
      frameMsP95: Number(percentile(0.95).toFixed(2)),
      frameMsP99: Number(percentile(0.99).toFixed(2)),
    };
  }

  registerWindowApi(
    getContext: () => PerfProbeContext,
    isAllowed: () => boolean,
    extraApi: () => Record<string, unknown> = () => ({})
  ): void {
    if (typeof window === 'undefined') return;
    if (!isAllowed()) return;
    const win = window as unknown as Record<string, unknown>;
    win.__VANGUARD_PERF_PROBE__ = {
      getSnapshot: () => this.getSnapshot(getContext()),
      resetSamples: () => this.reset(),
      ...extraApi(),
    };
  }
}
