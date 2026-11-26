import { describe, expect, it } from 'vitest';
import { EnginePerfProbe } from '@/src/engine/telemetry/EnginePerfProbe';

describe('EnginePerfProbe', () => {
  it('caps the sample ring at 360 entries and reports percentiles', () => {
    const probe = new EnginePerfProbe();
    for (let i = 0; i < 400; i++) probe.record(10 + (i % 10));
    const snap = probe.getSnapshot();
    expect(snap.sampleCount).toBe(360);
    expect(snap.frameMsP50).toBeGreaterThanOrEqual(10);
    expect(snap.frameMsP50).toBeLessThanOrEqual(19);
    expect(snap.frameMsP99).toBeGreaterThanOrEqual(snap.frameMsP95);
  });

  it('clears samples on reset and ignores invalid frames', () => {
    const probe = new EnginePerfProbe();
    probe.record(12);
    probe.record(Number.NaN);
    probe.record(-1);
    expect(probe.getSnapshot().sampleCount).toBe(1);
    probe.reset();
    expect(probe.getSnapshot().sampleCount).toBe(0);
  });

  it('merges live context into the snapshot', () => {
    const probe = new EnginePerfProbe();
    probe.record(16);
    const snap = probe.getSnapshot({
      screen: 'playing',
      missionId: 3,
      gpuFrameMs: 7,
      drawInfo: null,
      postProcess: null,
      occludedSpatialAudioCount: 2,
      resourceCounts: { shared: 1, mission: 2, pooled: 3, total: 6 },
    });
    expect(snap.screen).toBe('playing');
    expect(snap.missionId).toBe(3);
    expect(snap.sampleCount).toBe(1);
  });
});
