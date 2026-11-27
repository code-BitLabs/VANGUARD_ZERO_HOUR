import * as THREE from 'three';
import type { IMaterialPrewarmProbe } from '@/src/gameplay/contracts/MaterialPrewarmContracts';

/**
 * Off-screen mesh used to force a material's shader program to compile during mission prewarm.
 *
 * The probe is parked far below the play space and marked `frustumCulled = false` +
 * `matrixAutoUpdate = false`: it must be submitted exactly once for the renderer to build the
 * program, and it must never move or be culled afterwards. Only the probe geometry is owned here;
 * the material belongs to a shared cache and is disposed by its owner.
 */
export class MaterialPrewarmProbe implements IMaterialPrewarmProbe {
  private mesh: THREE.Mesh | null = null;

  constructor(private readonly scene: THREE.Scene) {}

  /** Adds the probe for `material` on first call; later calls are no-ops. */
  public ensure(material: THREE.Material): void {
    if (this.mesh) return;
    const geometry = new THREE.BoxGeometry(0.05, 0.05, 0.05);
    const probe = new THREE.Mesh(geometry, material);
    probe.position.set(0, -1000, 0);
    probe.frustumCulled = false;
    probe.matrixAutoUpdate = false;
    probe.updateMatrix();
    this.scene.add(probe);
    this.mesh = probe;
  }

  /** Removes the probe and disposes its geometry. Safe to call more than once. */
  public dispose(): void {
    if (!this.mesh) return;
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh = null;
  }
}
