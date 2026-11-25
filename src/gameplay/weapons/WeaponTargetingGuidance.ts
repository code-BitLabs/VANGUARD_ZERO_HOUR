import * as THREE from 'three';
import { AudioManager } from '@/src/audio/AudioManager';
import { HomingTarget } from '@/src/gameplay/combat/ProjectileManager';
import { LockOnState } from '@/src/schemas/events.schema';
import { WeaponConfig } from '@/src/schemas/weapon.schema';

export class WeaponTargetingGuidance {
  public lockStatus: LockOnState['status'] = 'none';
  public lockProgress = 0;
  public lockTarget: (HomingTarget & { label: string }) | null = null;
  private lockBeepTimer = 0;

  private readonly _rayDir = new THREE.Vector3();
  private readonly _hitPoint = new THREE.Vector3();

  constructor(private readonly audio: AudioManager) {}

  public reset(): void {
    this.lockStatus = 'none';
    this.lockProgress = 0;
    this.lockTarget = null;
    this.lockBeepTimer = 0;
  }

  public getLockOnState(): LockOnState {
    return {
      status: this.lockStatus,
      progress: this.lockProgress,
      targetLabel: this.lockTarget?.label ?? '',
    };
  }

  public update(
    dt: number,
    cfg: WeaponConfig,
    camera: THREE.PerspectiveCamera,
    candidates: Array<HomingTarget & { label: string }>
  ): void {
    if (cfg.projectileType !== 'guided_missile') {
      this.lockStatus = 'none';
      this.lockProgress = 0;
      this.lockTarget = null;
      return;
    }

    camera.getWorldDirection(this._rayDir);
    let bestTarget: (HomingTarget & { label: string }) | null = null;
    let bestDot = 0.88; // ~28 deg seeker cone

    for (const c of candidates) {
      if (!c.alive) continue;
      const to = this._hitPoint.subVectors(c.position, camera.position);
      const dist = to.length();
      if (dist <= 1e-4 || dist > cfg.rangeMeters) continue;
      to.divideScalar(dist);
      const dot = to.dot(this._rayDir);
      if (dot > bestDot) {
        bestDot = dot;
        bestTarget = c;
      }
    }

    if (!bestTarget) {
      this.lockTarget = null;
      this.lockProgress = Math.max(0, this.lockProgress - dt * 2);
      this.lockStatus = 'scanning';
      return;
    }

    if (this.lockTarget && this.lockTarget.id !== bestTarget.id) {
      this.lockProgress = 0;
    }
    this.lockTarget = bestTarget;
    this.lockProgress = Math.min(1, this.lockProgress + dt * 0.95);
    this.lockStatus = this.lockProgress >= 1 ? 'locked' : 'acquiring';

    this.lockBeepTimer -= dt;
    if (this.lockBeepTimer <= 0) {
      this.lockBeepTimer = this.lockStatus === 'locked' ? 0.16 : 0.34;
      this.audio.play2D(this.lockStatus === 'locked' ? 'lock_ready' : 'lock_beep', 4, 0.4);
    }
  }
}
