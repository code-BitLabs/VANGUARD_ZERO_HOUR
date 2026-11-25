import * as THREE from 'three';
import { PresentationCueBuffer, VfxCue } from '@/src/gameplay/simulation/PresentationCueBuffer';
import { VFXPool } from '@/src/effects/VFXPool';
import { WeaponViewPresenter } from './viewmodels/WeaponViewPresenter';
import { CargoLiftManager } from '@/src/gameplay/interactables/CargoLiftManager';

/**
 * Concrete Presentation Adapter for 3D Scene Visuals.
 * Drains presentation VFX cues into VFXPool, coordinates viewmodels,
 * and synchronizes world entity transforms (cargo lifts, telegraph lasers).
 */
export class WorldScenePresenter {
  public readonly weaponPresenter: WeaponViewPresenter;

  constructor(viewModelScene: THREE.Scene) {
    this.weaponPresenter = new WeaponViewPresenter(viewModelScene);
  }

  /**
   * Drains visual effect cues from deterministic simulation buffer into GPU particle systems.
   */
  public drainPresentationVfx(
    cueBuffer: PresentationCueBuffer,
    vfxPool: VFXPool
  ): number {
    return cueBuffer.drainVfx((cue: VfxCue) => {
      if (!cue.kind) return;
      switch (cue.kind) {
        case 'tracer':
          vfxPool.spawnTracer(cue.x, cue.y, cue.z, cue.dx, cue.dy, cue.dz);
          break;
        case 'muzzle':
          vfxPool.spawnMuzzleLight(cue.x, cue.y, cue.z);
          break;
        case 'explosion':
          vfxPool.spawnExplosion(cue.x, cue.y, cue.z, cue.scale ?? 1.0);
          break;
        case 'smoke':
          vfxPool.spawnExhaustSmoke(cue.x, cue.y, cue.z, cue.scale ?? 1.0);
          break;
        case 'blood':
        case 'metal':
        case 'concrete':
        case 'dirt':
          vfxPool.spawnImpact(cue.x, cue.y, cue.z, cue.kind);
          break;
        default:
          vfxPool.spawnImpact(cue.x, cue.y, cue.z, 'metal');
          break;
      }
    });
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
