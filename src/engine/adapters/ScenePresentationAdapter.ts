import * as THREE from 'three';
import { BattlefieldVfxSystem } from '@/src/effects/BattlefieldVfxSystem';
import { SurfaceDecalManager } from '@/src/effects/SurfaceDecalManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { PresentationCueBuffer, VfxCue } from '@/src/gameplay/simulation/PresentationCueBuffer';

export class ScenePresentationAdapter {
  private readonly _tmpDir = new THREE.Vector3();
  private readonly _tmpPos = new THREE.Vector3();

  constructor(
    private readonly vfxPool: VFXPool,
    private readonly battlefieldVfx: BattlefieldVfxSystem,
    private readonly decalManager?: SurfaceDecalManager
  ) {}

  public drainPresentationVfx(
    cueBuffer: PresentationCueBuffer,
    findDecalTargetMesh?: (colliderId?: string) => THREE.Mesh | null
  ): void {
    cueBuffer.drainVfx((cue: VfxCue) => {
      this._tmpPos.set(cue.x, cue.y, cue.z);
      this._tmpDir.set(cue.dx, cue.dy, cue.dz);

      if (cue.kind === 'barrel_smoke' || cue.kind === 'shell_casings') {
        this.battlefieldVfx.emitEffect(cue.kind, this._tmpPos, this._tmpDir, cue.scale);
      } else if (cue.kind === 'blood') {
        this.vfxPool.spawnImpact(cue.x, cue.y, cue.z, 'blood');
      } else if (cue.kind === 'metal') {
        this.battlefieldVfx.emitSurfaceImpact('metal', this._tmpPos, this._tmpDir);
      } else if (cue.kind === 'decal' && this.decalManager && findDecalTargetMesh) {
        const mesh = findDecalTargetMesh(cue.extraId);
        if (mesh) {
          this.decalManager.spawnImpactDecal({
            targetMesh: mesh,
            point: this._tmpPos,
            normal: this._tmpDir,
            surface: 'metal',
            destructibleId: cue.extraId ?? null,
          });
        }
      } else {
        this.vfxPool.spawnImpact(cue.x, cue.y, cue.z, 'metal');
      }
    });
  }

  public updatePresentationEffects(dt: number, cameraPosition?: THREE.Vector3): void {
    this.battlefieldVfx.update(dt, cameraPosition);
  }
}
