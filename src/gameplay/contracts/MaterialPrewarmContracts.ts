import type * as THREE from 'three';

/**
 * Port for forcing a material's shader program to compile before first combat use.
 *
 * `VehicleManager.prewarm()` returns a shared material that only reaches the renderer when a wreck
 * first appears; the probe makes the renderer build that program during mission load instead of
 * mid-fight. The manager owns no render objects, so the probe is injected by the composition root.
 */
export interface IMaterialPrewarmProbe {
  /** Adds the off-screen probe for `material` on first call; later calls are no-ops. */
  ensure(material: THREE.Material): void;
  /** Removes the probe and releases its geometry. Safe to call more than once. */
  dispose(): void;
}
