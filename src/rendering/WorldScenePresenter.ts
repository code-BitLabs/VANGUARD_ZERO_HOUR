import * as THREE from 'three';
import { WeaponViewPresenter } from './viewmodels/WeaponViewPresenter';

/**
 * Concrete Presentation Adapter for 3D Scene Visuals.
 *
 * Owns the first-person weapon viewmodel presenter. World visuals update themselves: cargo-lift
 * platforms are driven by `CargoLiftManager.syncLiftCollidersAndGates`, and VFX are spawned directly
 * against `VFXPool` by the systems that own the effect.
 */
export class WorldScenePresenter {
  public readonly weaponPresenter: WeaponViewPresenter;

  constructor(viewModelScene: THREE.Scene) {
    this.weaponPresenter = new WeaponViewPresenter(viewModelScene);
  }

  public reset(): void {
    this.weaponPresenter.reset();
  }

  public dispose(): void {
    this.weaponPresenter.dispose();
  }
}
