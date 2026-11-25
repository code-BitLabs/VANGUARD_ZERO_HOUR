/**
 * Pure touch-control math shared by the mobile HUD controls.
 *
 * Kept free of React, DOM and input-manager state so the ergonomics rules
 * (deadzone, response curve, knob clamp, auto-sprint sector, wheel steer)
 * can be unit-tested without a device or pointer capture.
 */

export interface StickVector {
  knobX: number;
  knobY: number;
  forward: number;
  right: number;
  /** Raw normalized magnitude before the deadzone, in [0, 1]. */
  magnitude: number;
  /** False when the stick is inside the deadzone (axes are zeroed). */
  engaged: boolean;
}

export function resolveStickVector(
  dx: number,
  dy: number,
  radius: number,
  deadzone: number
): StickVector {
  const dist = Math.hypot(dx, dy);
  const clampedDist = Math.min(radius, dist);
  const angle = Math.atan2(dy, dx);
  const knobX = dist > 0.001 ? Math.cos(angle) * clampedDist : 0;
  const knobY = dist > 0.001 ? Math.sin(angle) * clampedDist : 0;

  const magnitude = Math.min(1, dist / Math.max(1, radius));
  const dz = Math.max(0.05, Math.min(0.28, deadzone));
  if (magnitude < dz) {
    return { knobX, knobY, forward: 0, right: 0, magnitude, engaged: false };
  }

  const linear = (magnitude - dz) / Math.max(0.01, 1 - dz);
  const curved = Math.min(1, Math.pow(linear, 1.15));
  const dirX = dist > 0.001 ? dx / dist : 0;
  const dirY = dist > 0.001 ? dy / dist : 0;
  return {
    knobX,
    knobY,
    right: dirX * curved,
    forward: -dirY * curved,
    magnitude,
    engaged: true,
  };
}

export function shouldEngageAutoSprint(input: {
  magnitude: number;
  threshold: number;
  forward: number;
  right: number;
  inVehicle: boolean;
  autoSprintEnabled: boolean;
}): boolean {
  return (
    !input.inVehicle &&
    input.autoSprintEnabled &&
    input.magnitude >= input.threshold &&
    input.forward >= input.threshold * 0.72 &&
    Math.abs(input.right) <= input.forward * 0.95
  );
}

export function resolveWheelSteer(dx: number, radius: number): number {
  const norm = Math.max(-1, Math.min(1, dx / Math.max(24, radius * 0.82)));
  const deadzone = 0.06;
  if (Math.abs(norm) < deadzone) return 0;
  return ((Math.abs(norm) - deadzone) / (1 - deadzone)) * Math.sign(norm);
}
