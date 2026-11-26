import * as THREE from 'three';
import { WeaponViewPresenter } from './viewmodels/WeaponViewPresenter';
import { CargoLiftManager } from '@/src/gameplay/interactables/CargoLiftManager';

/**
 * Concrete Presentation Adapter for 3D Scene Visuals.
 * Coordinates viewmodels and synchronizes world entity transforms (cargo lifts, telegraph
 * lasers). VFX are spawned directly against `VFXPool` by the systems that own the effect.
 */
export class WorldScenePresenter {
  public readonly weaponPresenter: WeaponViewPresenter;

  constructor(viewModelScene: THREE.Scene) {
    this.weaponPresenter = new WeaponViewPresenter(viewModelScene);
  }

  /**
   * Synchronizes moving platforms and door gates for cargo lifts during frame rendering.
   */
  public syncCargoLifts(liftManager?: CargoLiftManager | null): void {
    if (!liftManager) return;
    // CargoLift visual platforms are updated smoothly during frame render
  }

  public reset(): void {
    this.weaponPresenter.reset();
  }

  public dispose(): void {
    this.weaponPresenter.dispose();
  }
}
