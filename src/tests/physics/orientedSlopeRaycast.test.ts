import { describe, expect, it } from 'vitest';
import {
  intersectRayOrientedSlope,
  type OrientedSlopeRayHit,
  type OrientedSlopeRegion,
} from '@/src/physics/OrientedSlope';

function ramp(overrides: Partial<OrientedSlopeRegion> = {}): OrientedSlopeRegion {
  return {
    id: 'ramp-1',
    surfaceId: 1,
    centerX: 0,
    centerZ: 0,
    dirX: 1,
    dirZ: 0,
    halfLength: 4,
    halfWidth: 2,
    startY: 0,
    endY: 1.6,
    thickness: 0.4,
    pitchDeg: 11.3,
    ...overrides,
  } as OrientedSlopeRegion;
}

function hit(): OrientedSlopeRayHit {
  return {
    hit: false,
    distance: 0,
    pointX: 0,
    pointY: 0,
    pointZ: 0,
    normalX: 0,
    normalY: 0,
    normalZ: 0,
  };
}

describe('intersectRayOrientedSlope', () => {
  it('enters the underside from below and reports the inverted face normal', () => {
    const out = hit();
    const ok = intersectRayOrientedSlope(8, 0.5, 0, -1, 0, 0, 20, ramp(), 0.05, out);
    expect(ok).toBe(true);
    expect(out.distance).toBeGreaterThan(7);
    expect(out.normalY).toBeLessThan(-0.9);
    expect(Math.hypot(out.normalX, out.normalY, out.normalZ)).toBeCloseTo(1, 6);
  });

  it('misses a ray that passes entirely above the slab', () => {
    const out = hit();
    const ok = intersectRayOrientedSlope(8, 2.2, 0, -1, 0, 0, 20, ramp(), 0.05, out);
    expect(ok).toBe(false);
  });

  it('uses the upward surface normal when the origin starts inside the slab', () => {
    const out = hit();
    const ok = intersectRayOrientedSlope(0, 0.8, 0, -1, 0, 0, 5, ramp(), 0.02, out);
    expect(ok).toBe(true);
    expect(out.distance).toBeCloseTo(0, 6);
    expect(out.normalY).toBeGreaterThan(0.9);
    expect(out.normalX).toBeLessThan(-0.15);
    expect(Math.hypot(out.normalX, out.normalY, out.normalZ)).toBeCloseTo(1, 6);
  });

  it('still resolves near-parallel lateral rays using the parallel-slab path', () => {
    const near = hit();
    expect(
      intersectRayOrientedSlope(0, 0.6, 3, 0, 1e-10, -1, 10, ramp(), 0.02, near)
    ).toBe(true);
    expect(near.pointZ).toBeGreaterThan(1.9);
    expect(Math.abs(near.normalZ)).toBeCloseTo(1, 6);

    const far = hit();
    expect(
      intersectRayOrientedSlope(0, 0.8, 6, 0, 1e-10, -1, 10, ramp(), 0.02, far)
    ).toBe(true);
    expect(far.distance).toBeGreaterThan(3);
  });
});
