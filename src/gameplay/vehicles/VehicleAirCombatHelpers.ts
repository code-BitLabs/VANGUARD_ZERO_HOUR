import { normalizeAngleRad } from '@/src/core/math/scalar';

/**
 * Calculates radial explosion damage falloff with linear decay and clamped minimum floor.
 */
export function computeRadialDamageFalloff(
  dist: number,
  radius: number,
  padding: number = 2.0,
  minFalloff: number = 0.25
): number {
  return Math.max(minFalloff, 1 - dist / (radius + padding));
}

/**
 * Converts weapon spread in radians to display degrees formatted to 2 decimals.
 */
export function formatSpreadDeg(spreadRad: number): number {
  return Number(((spreadRad * 180) / Math.PI).toFixed(2));
}

export { normalizeAngleRad };
