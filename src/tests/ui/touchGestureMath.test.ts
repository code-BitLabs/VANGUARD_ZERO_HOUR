import { describe, expect, it } from 'vitest';
import {
  resolveStickVector,
  resolveWheelSteer,
  shouldEngageAutoSprint,
} from '@/src/ui/features/touch/touchGestureMath';

describe('touchGestureMath', () => {
  it('returns zero axes inside the deadzone but still reports the knob offset', () => {
    const v = resolveStickVector(4, 0, 60, 0.1);
    expect(v.engaged).toBe(false);
    expect(v.forward).toBe(0);
    expect(v.right).toBe(0);
    expect(v.knobX).toBe(4);
  });

  it('clamps the knob to the pad radius and normalizes magnitude to 1', () => {
    const v = resolveStickVector(500, 0, 60, 0.1);
    expect(v.knobX).toBe(60);
    expect(v.magnitude).toBe(1);
    expect(v.right).toBe(1);
    expect(v.forward).toBeCloseTo(0, 5);
  });

  it('applies the deadzone-rescaled response curve without exceeding 1', () => {
    const v = resolveStickVector(0, -60, 60, 0.1);
    expect(v.forward).toBe(1);
    expect(Math.abs(v.right)).toBeLessThan(1e-6);
  });

  it('engages auto-sprint only in the forward sector outside vehicles', () => {
    const base = {
      magnitude: 0.9,
      threshold: 0.7,
      forward: 0.9,
      right: 0.1,
      inVehicle: false,
      autoSprintEnabled: true,
    };
    expect(shouldEngageAutoSprint(base)).toBe(true);
    expect(shouldEngageAutoSprint({ ...base, inVehicle: true })).toBe(false);
    expect(shouldEngageAutoSprint({ ...base, right: 0.95 })).toBe(false);
    expect(shouldEngageAutoSprint({ ...base, magnitude: 0.5 })).toBe(false);
  });

  it('maps wheel travel to a deadzoned steer axis in [-1, 1]', () => {
    expect(resolveWheelSteer(4, 100)).toBe(0);
    expect(resolveWheelSteer(41, 100)).toBeCloseTo(0.468, 3);
    expect(resolveWheelSteer(82, 100)).toBeCloseTo(1, 5);
    expect(resolveWheelSteer(-82, 100)).toBeCloseTo(-1, 5);
    expect(resolveWheelSteer(1000, 100)).toBe(1);
  });
});
