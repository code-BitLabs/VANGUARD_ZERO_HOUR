import { describe, expect, it } from 'vitest';
import {
  MAX_CONTROL_OPACITY,
  MIN_TOUCH_TARGET_PX,
  isLeftMoveZoneTouch,
  keepsStickBaseAnchored,
  resolveBoxCenter,
  resolveContextPromptBottomPx,
  resolveControlOpacity,
  resolveFireActions,
  resolveFiringDisplay,
  resolveKnobSize,
  resolveLayoutStickRadius,
  resolveStickHitRadius,
  resolveWheelHitRadius,
} from '@/src/ui/features/touch/touchControlMath';

describe('touchControlMath', () => {
  it('rounds the knob to 40% of the pad size', () => {
    expect(resolveKnobSize(124)).toBe(50);
    expect(resolveKnobSize(90)).toBe(36);
  });

  it('uses the layout centre only for the axes a measured box does not report', () => {
    const fallback = { centerX: 100, centerY: 200 };
    expect(resolveBoxCenter({ left: 36, top: 230, width: 124, height: 124 }, fallback)).toEqual({
      x: 98,
      y: 292,
    });
    expect(resolveBoxCenter({ left: 0, top: 0, width: 0, height: 60 }, fallback)).toEqual({
      x: 100,
      y: 30,
    });
    expect(resolveBoxCenter({ left: 0, top: 0, width: 0, height: 0 }, fallback)).toEqual({
      x: 100,
      y: 200,
    });
  });

  it('derives the stick hit radius from the smaller box dimension, falling back to the pad size', () => {
    // 124 * 0.44 = 54.56 — the radius the mobile gesture tests assume.
    expect(resolveStickHitRadius(124, 124, 200)).toBeCloseTo(54.56, 5);
    expect(resolveStickHitRadius(0, 0, 200)).toBeCloseTo(88, 5);
    // An unmeasured width falls back to the pad size, and the smaller dimension still wins.
    expect(resolveStickHitRadius(0, 124, 200)).toBeCloseTo(54.56, 5);
    // Small boxes are lifted to the 44px minimum target.
    expect(resolveStickHitRadius(0, 60, 200)).toBe(MIN_TOUCH_TARGET_PX);
    expect(resolveStickHitRadius(60, 60, 200)).toBe(MIN_TOUCH_TARGET_PX);
    expect(resolveStickHitRadius(0, 0, 10)).toBe(MIN_TOUCH_TARGET_PX);
  });

  it('never returns a layout stick radius below the minimum touch target', () => {
    expect(resolveLayoutStickRadius(124)).toBeCloseTo(54.56, 5);
    expect(resolveLayoutStickRadius(40)).toBe(MIN_TOUCH_TARGET_PX);
  });

  it('anchors the stick base inside the 1.45x radius corridor only', () => {
    const radius = 54.56;
    expect(keepsStickBaseAnchored(0, 0, radius)).toBe(true);
    expect(keepsStickBaseAnchored(radius * 1.44, 0, radius)).toBe(true);
    expect(keepsStickBaseAnchored(radius * 1.46, 0, radius)).toBe(false);
    // Euclidean distance, not per-axis extent: (1.1r, 1.1r) is 1.556r away, outside the corridor.
    expect(keepsStickBaseAnchored(radius * 1.1, radius * 1.1, radius)).toBe(false);
    // While (r, r) is only 1.414r away and stays inside it.
    expect(keepsStickBaseAnchored(radius, radius, radius)).toBe(true);
  });

  it('sizes the steering wheel hit radius with a measured-width fallback', () => {
    expect(resolveWheelHitRadius(200)).toBe(100);
    expect(resolveWheelHitRadius(0)).toBe(60);
    expect(resolveWheelHitRadius(20)).toBe(48);
  });

  it('claims only the left 42% of the viewport for the touch movement fallback', () => {
    expect(isLeftMoveZoneTouch(0, 1000)).toBe(true);
    expect(isLeftMoveZoneTouch(420, 1000)).toBe(true);
    expect(isLeftMoveZoneTouch(421, 1000)).toBe(false);
  });

  it('clamps ambient control opacity and honours the vehicle override', () => {
    expect(resolveControlOpacity(false, 0.5, 0.8)).toBe(0.8);
    expect(resolveControlOpacity(true, 0.5, 0.8)).toBe(0.5);
    expect(resolveControlOpacity(true, undefined, 0.8)).toBe(0.8);
    expect(resolveControlOpacity(false, 0.5, 0.1)).toBe(0.35);
    expect(resolveControlOpacity(false, 0.5, 2)).toBe(MAX_CONTROL_OPACITY);
  });

  it('adds ADS to the fire press only in ads_on_fire mode on foot', () => {
    expect(resolveFireActions('dedicated', false)).toEqual(['fire']);
    expect(resolveFireActions('dedicated', true)).toEqual(['fire']);
    expect(resolveFireActions('ads_on_fire', false)).toEqual(['ads', 'fire']);
    expect(resolveFireActions('ads_on_fire', true)).toEqual(['fire']);
  });

  it('lights whichever fire button is the only one available while fire is held', () => {
    const base = {
      heldFire: false,
      leftFiringSide: false,
      rightFiringSide: false,
      leftFireVisible: true,
      rightFireVisible: true,
    };
    expect(resolveFiringDisplay({ ...base, leftFiringSide: true })).toEqual({
      isLeftFiring: true,
      isRightFiring: false,
    });
    // Right fire disabled: a held fire is shown on the remaining left button.
    expect(
      resolveFiringDisplay({ ...base, heldFire: true, rightFireVisible: false })
    ).toEqual({ isLeftFiring: true, isRightFiring: false });
    expect(
      resolveFiringDisplay({ ...base, heldFire: true, leftFireVisible: false })
    ).toEqual({ isLeftFiring: false, isRightFiring: true });
    expect(resolveFiringDisplay({ ...base, heldFire: true })).toEqual({
      isLeftFiring: false,
      isRightFiring: false,
    });
  });

  it('keeps the contextual prompt band above the weapon bar and off the bottom edge', () => {
    expect(resolveContextPromptBottomPx(390, 300)).toBe(98);
    expect(resolveContextPromptBottomPx(390, 380)).toBe(66);
    expect(resolveContextPromptBottomPx(340, 400)).toBe(66);
  });
});
