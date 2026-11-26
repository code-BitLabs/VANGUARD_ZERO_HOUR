import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { computeTouchAimFrictionScale } from '@/src/engine/input/touchAimFriction';

const forward = new THREE.Vector3(0, 0, -1);

function params(overrides: Partial<Parameters<typeof computeTouchAimFrictionScale>[0]> = {}) {
  return {
    aimAssistEnabled: true,
    aimAssistStrength: 0.35,
    isTouchDevice: true,
    cameraPos: { x: 0, y: 1.6, z: 0 },
    cameraForward: forward,
    units: [{ alive: true, hasLos: true, position: { x: 0, y: 0, z: -20 } }],
    ...overrides,
  };
}

describe('computeTouchAimFrictionScale', () => {
  it('returns 1 when aim assist or touch input is unavailable', () => {
    expect(computeTouchAimFrictionScale(params({ aimAssistEnabled: false }))).toBe(1);
    expect(computeTouchAimFrictionScale(params({ isTouchDevice: false }))).toBe(1);
  });

  it('reduces friction for a visible hostile inside the cone', () => {
    const scale = computeTouchAimFrictionScale(params());
    expect(scale).toBeGreaterThanOrEqual(0.55);
    expect(scale).toBeLessThan(1);
  });

  it('ignores hostiles behind the camera or without line of sight', () => {
    expect(
      computeTouchAimFrictionScale(
        params({ units: [{ alive: true, hasLos: true, position: { x: 0, y: 0, z: 20 } }] })
      )
    ).toBe(1);
    expect(
      computeTouchAimFrictionScale(
        params({ units: [{ alive: true, hasLos: false, position: { x: 0, y: 0, z: -20 } }] })
      )
    ).toBe(1);
  });
});
