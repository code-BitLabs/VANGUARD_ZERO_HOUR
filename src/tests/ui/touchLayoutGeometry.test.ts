import { describe, expect, it } from 'vitest';
import {
  doRectsOverlap,
  updateRectFromCenter,
} from '@/src/ui/features/hud/touchLayoutGeometry';

function rect(width = 48, height = 48) {
  return {
    width,
    height,
    centerX: 0,
    centerY: 0,
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
  };
}

const bounds = { left: 0, top: 0, right: 400, bottom: 800 };

describe('touchLayoutGeometry', () => {
  it('centres a rect and derives its edges', () => {
    const r = rect();
    updateRectFromCenter(r, 200, 400, bounds);
    expect(r.centerX).toBe(200);
    expect(r.centerY).toBe(400);
    expect(r.left).toBe(176);
    expect(r.right).toBe(224);
    expect(r.top).toBe(376);
    expect(r.bottom).toBe(424);
  });

  it('clamps a rect that would leave the safe bounds', () => {
    const r = rect();
    updateRectFromCenter(r, -500, 5000, bounds);
    expect(r.left).toBeGreaterThanOrEqual(bounds.left);
    expect(r.top).toBeGreaterThanOrEqual(bounds.top);
    expect(r.right).toBeLessThanOrEqual(bounds.right);
    expect(r.bottom).toBeLessThanOrEqual(bounds.bottom);
  });

  it('survives bounds narrower than the rect without producing inverted edges', () => {
    const r = rect(200, 200);
    updateRectFromCenter(r, 10, 10, { left: 0, top: 0, right: 40, bottom: 40 });
    expect(Number.isFinite(r.left)).toBe(true);
    expect(r.left).toBeLessThanOrEqual(r.right);
    expect(r.top).toBeLessThanOrEqual(r.bottom);
  });

  it('honours a minTopOverride so controls stay below the HUD header', () => {
    const r = rect();
    updateRectFromCenter(r, 200, 0, bounds, 200);
    expect(r.top).toBeGreaterThanOrEqual(200);
  });

  it('detects overlap and respects a minimum gap', () => {
    const a = { left: 0, top: 0, right: 50, bottom: 50 };
    const b = { left: 40, top: 40, right: 90, bottom: 90 };
    expect(doRectsOverlap(a, b)).toBe(true);
    expect(doRectsOverlap(a, a, 4)).toBe(true);

    const apart = { left: 60, top: 0, right: 100, bottom: 50 };
    expect(doRectsOverlap(a, apart)).toBe(false);
    expect(doRectsOverlap(a, apart, 20)).toBe(true);
  });

  it('treats touching edges as non-overlapping', () => {
    const a = { left: 0, top: 0, right: 50, bottom: 50 };
    const b = { left: 50, top: 0, right: 100, bottom: 50 };
    expect(doRectsOverlap(a, b)).toBe(false);
  });
});
