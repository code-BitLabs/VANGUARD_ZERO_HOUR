import * as THREE from 'three';
import type { WeaponConfig } from '@/src/schemas/weapon.schema';

export interface RecoilKickState {
  recoilKickZ: number;
  recoilKickPitch: number;
  recoilKickRoll: number;
  recoilRollSign?: number;
}

export function createInitialRecoilKickState(): RecoilKickState {
  return {
    recoilKickZ: 0,
    recoilKickPitch: 0,
    recoilKickRoll: 0,
    recoilRollSign: 1,
  };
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
 * Applies procedural viewmodel recoil kick impulses upon firing a shot.
 */
export function applyWeaponRecoilKick(
  state: RecoilKickState,
  cfg: WeaponConfig,
  isAds: boolean
): void {
  const adsDamp = isAds ? 0.58 : 1.0;
  const sign = state.recoilRollSign ?? 1;
  state.recoilKickZ = Math.min(0.12, state.recoilKickZ + 0.04 * adsDamp);
  state.recoilKickPitch = Math.min(
    0.28,
    state.recoilKickPitch + cfg.recoilPitch * (Math.PI / 180) * 0.42 * adsDamp
  );
  state.recoilKickRoll = THREE.MathUtils.clamp(
    state.recoilKickRoll + 0.016 * sign * adsDamp,
    -0.08,
    0.08
  );
  state.recoilRollSign = -sign;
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
