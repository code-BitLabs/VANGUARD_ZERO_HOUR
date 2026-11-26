import type { WeaponConfig } from '@/src/schemas/weapon.schema';
import type { WeaponReloadStage } from '@/src/gameplay/contracts/WeaponViewContracts';
import {
  computeCurrentReloadStage,
  createInitialReloadState,
  interruptWeaponReload,
  startWeaponReload,
  tickWeaponReload,
  type WeaponReloadState,
} from './WeaponActionFsm';

export interface ReloadTickHandlers {
  onShellLoaded?: () => void;
  onStageChanged?: (nextStage: WeaponReloadStage) => void;
  onReloadComplete?: (loadedAmmo: number) => void;
}

export interface ReloadTickResult {
  ammoInMag: number;
  reserveAmmo: number;
  completed: boolean;
}

/**
 * Sole owner of the active weapon's reload lifecycle. WeaponSystem supplies the
 * live ammo/equip values each call and keeps the resulting ammo; every timer,
 * stage and shotgun-shell accumulator lives here so no second copy can drift.
 */
export class ReloadCycle {
  private readonly state: WeaponReloadState = createInitialReloadState();

  get isReloading(): boolean {
    return this.state.isReloading;
  }

  get isTactical(): boolean {
    return this.state.isReloading && this.state.isTacticalReload;
  }

  /** True while a reload is running or its stage machine has not returned to READY. */
  get hasActiveReload(): boolean {
    return this.state.isReloading || this.state.lastReloadStage !== 'READY';
  }

  begin(
    cfg: WeaponConfig,
    ammoInMag: number,
    magSize: number,
    reserveAmmo: number,
    equipTimer: number
  ): boolean {
    return startWeaponReload({
      state: this.state,
      cfg,
      ammoInMag,
      magSize,
      reserveAmmo,
      equipTimer,
    });
  }

  progress(fallbackTotalSec: number): number {
    if (!this.state.isReloading) return 0;
    const total = Math.max(0.05, this.state.activeReloadTotalSec || fallbackTotalSec);
    return Math.min(1, Math.max(0, 1 - this.state.reloadTimer / total));
  }

  stage(): WeaponReloadStage {
    return computeCurrentReloadStage(this.state);
  }

  /** Clears timers and returns the stage that was interrupted. */
  interrupt(): WeaponReloadStage {
    return interruptWeaponReload(this.state);
  }

  tick(
    dt: number,
    weaponId: WeaponConfig['id'],
    ammoInMag: number,
    magSize: number,
    reserveAmmo: number,
    handlers?: ReloadTickHandlers
  ): ReloadTickResult {
    return tickWeaponReload({
      state: this.state,
      dt,
      weaponId,
      ammoInMag,
      magSize,
      reserveAmmo,
      onShellLoaded: handlers?.onShellLoaded,
      onStageChanged: handlers?.onStageChanged,
      onReloadComplete: handlers?.onReloadComplete,
    });
  }

  reset(): void {
    interruptWeaponReload(this.state);
  }
}
