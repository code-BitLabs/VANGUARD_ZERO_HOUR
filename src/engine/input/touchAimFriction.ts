import type * as THREE from 'three';

export interface AimAssistUnitView {
  alive: boolean;
  hasLos: boolean;
  position: { x: number; y: number; z: number };
}

export interface TouchAimFrictionParams {
  aimAssistEnabled: boolean;
  aimAssistStrength: number;
  isTouchDevice: boolean;
  cameraPos: { x: number; y: number; z: number };
  cameraForward: THREE.Vector3 | { x: number; y: number; z: number };
  units: readonly AimAssistUnitView[];
}

const FRICTION_CONE_COS = Math.cos(0.115);

export function computeTouchAimFrictionScale(params: TouchAimFrictionParams): number {
  if (!params.aimAssistEnabled || !params.isTouchDevice) return 1.0;

  const { cameraPos, cameraForward } = params;
  let bestProximity = 0;
  for (let i = 0; i < params.units.length; i++) {
    const u = params.units[i];
    if (!u.alive || !u.hasLos) continue;
    const dx = u.position.x - cameraPos.x;
    const dy = u.position.y + 1.15 - cameraPos.y;
    const dz = u.position.z - cameraPos.z;
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq < 1.0 || distSq > 65 * 65) continue;
    const invDist = 1 / Math.sqrt(distSq);
    const dot =
      (dx * cameraForward.x + dy * cameraForward.y + dz * cameraForward.z) * invDist;
    if (dot >= FRICTION_CONE_COS) {
      const prox = (dot - FRICTION_CONE_COS) / (1 - FRICTION_CONE_COS);
      if (prox > bestProximity) bestProximity = prox;
    }
  }

  if (bestProximity <= 0) return 1.0;
  const strength = Math.max(0.1, Math.min(0.75, params.aimAssistStrength));
  return Math.max(0.55, Math.min(1.0, 1 - strength * 0.65 * bestProximity));
}
