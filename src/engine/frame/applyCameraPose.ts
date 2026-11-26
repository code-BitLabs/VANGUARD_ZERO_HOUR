import type * as THREE from 'three';

/** A camera pose produced by the fixed tick. Read-only; the simulation owns it. */
export interface CameraPoseSnapshot {
  readonly position: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
  readonly fov: number;
}

/**
 * Copies the interpolated simulation pose into the render camera, in place.
 *
 * The simulation is the single authority for camera pose. Rendering only smooths between the two most
 * recent ticks so a 60 Hz simulation looks correct at any refresh rate. Keeping this pure makes the
 * interpolation testable without constructing the frame orchestrator.
 */
export function applyCameraPose(
  target: THREE.PerspectiveCamera,
  previous: CameraPoseSnapshot,
  current: CameraPoseSnapshot,
  alpha: number
): void {
  // A non-finite alpha would write NaN into the camera, poisoning VFX, audio panning and chunk
  // visibility for the rest of the frame. Degrade to "no interpolation" instead.
  const t = Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : 0;
  target.position.lerpVectors(previous.position, current.position, t);
  target.quaternion.slerpQuaternions(previous.quaternion, current.quaternion, t);
  const fov = previous.fov + (current.fov - previous.fov) * t;
  if (Math.abs(target.fov - fov) > 1e-4) {
    target.fov = fov;
    target.updateProjectionMatrix();
  }
}
