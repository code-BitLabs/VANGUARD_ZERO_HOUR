import { describe, expect, it, vi } from 'vitest';
import { createSpatialOcclusionProbe } from '@/src/engine/audio/spatialOcclusionProbe';

describe('createSpatialOcclusionProbe', () => {
  it('skips the sweep when the listener is effectively inside the source', () => {
    const sweep = vi.fn((_ox: number, _oy: number, _oz: number, _dx: number, _dy: number, _dz: number, _max: number) => true);
    const probe = createSpatialOcclusionProbe(sweep);
    expect(probe(0, 0, 0, 1, 0, 0)).toBe(false);
    expect(sweep).not.toHaveBeenCalled();
  });

  it('sweeps along a normalized direction with an inset maximum distance', () => {
    const sweep = vi.fn((_ox: number, _oy: number, _oz: number, _dx: number, _dy: number, _dz: number, _max: number) => true);
    const probe = createSpatialOcclusionProbe(sweep);
    expect(probe(0, 0, 0, 0, 0, 10)).toBe(true);

    const [ox, oy, oz, dx, dy, dz, maxDistance] = sweep.mock.calls[0];
    expect([ox, oy, oz]).toEqual([0, 0, 0]);
    expect([dx, dy, dz]).toEqual([0, 0, 1]);
    expect(maxDistance).toBeCloseTo(9.35, 5);
  });

  it('never sweeps a negative or tiny distance', () => {
    const sweep = vi.fn((_ox: number, _oy: number, _oz: number, _dx: number, _dy: number, _dz: number, _max: number) => false);
    const probe = createSpatialOcclusionProbe(sweep);
    probe(0, 0, 0, 0, 0, 2.3);
    expect(sweep.mock.calls[0][6]).toBe(1.65);
  });

  it('reports unoccluded when the sweep finds nothing', () => {
    const probe = createSpatialOcclusionProbe(() => false);
    expect(probe(0, 0, 0, 20, 0, 0)).toBe(false);
  });
});
