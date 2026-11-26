import * as THREE from 'three';
import type { WeaponConfig } from '@/src/schemas/weapon.schema';

export interface RecoilKickState {
  recoilKickZ: number;
  recoilKickPitch: number;
  recoilKickRoll: number;
  recoilRollSign?: number;
}

/**
 * Computes stance, movement, and ADS-aware weapon spread radius in radians.
 */
export function computeWeaponSpreadRad(
  cfg: WeaponConfig,
  isAds: boolean,
  isCrouching: boolean,
  currentSpeed: number
): number {
  const stanceSpreadFactor = isCrouching ? 0.8 : 1.0;
  const movementFactor = currentSpeed > 4.0 ? 1.35 : 1.0;
  const baseSpread = isAds ? cfg.spreadAdsRad : cfg.spreadHipRad;
  return baseSpread * movementFactor * stanceSpreadFactor;
}

/**
 * Ticks exponential spring recovery for viewmodel recoil offsets.
 */
export function tickRecoilDecay(state: RecoilKickState, dt: number): void {
  const kickZAlpha = 1 - Math.exp(-18 * dt);
  const rotAlpha = 1 - Math.exp(-15 * dt);

  state.recoilKickZ = THREE.MathUtils.lerp(state.recoilKickZ, 0, kickZAlpha);
  state.recoilKickPitch = THREE.MathUtils.lerp(state.recoilKickPitch, 0, rotAlpha);
  state.recoilKickRoll = THREE.MathUtils.lerp(state.recoilKickRoll, 0, rotAlpha);

  if (Math.abs(state.recoilKickZ) < 1e-4) state.recoilKickZ = 0;
  if (Math.abs(state.recoilKickPitch) < 1e-4) state.recoilKickPitch = 0;
  if (Math.abs(state.recoilKickRoll) < 1e-4) state.recoilKickRoll = 0;
}
