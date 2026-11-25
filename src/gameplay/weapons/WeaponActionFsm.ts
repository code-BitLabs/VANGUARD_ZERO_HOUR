import type { WeaponConfig, WeaponId } from '@/src/schemas/weapon.schema';
import type { WeaponReloadStage } from '@/src/gameplay/contracts/WeaponViewContracts';

export interface WeaponActionState {
  isReloading: boolean;
  reloadTimer: number;
  activeReloadTotalSec: number;
  isTacticalReload: boolean;
  shotgunShellIntervalSec: number;
  shotgunShellAccumSec: number;
  lastReloadStage: WeaponReloadStage;
  equipTimer: number;
  burstRemaining: number;
  sprintToFireTimer: number;
}

export function createInitialWeaponActionState(): WeaponActionState {
  return {
    isReloading: false,
    reloadTimer: 0,
    activeReloadTotalSec: 0,
    isTacticalReload: false,
    shotgunShellIntervalSec: 0,
    shotgunShellAccumSec: 0,
    lastReloadStage: 'READY',
    equipTimer: 0,
    burstRemaining: 0,
    sprintToFireTimer: 0,
  };
}

export interface StartReloadParams {
  state: WeaponActionState;
  cfg: WeaponConfig;
  ammoInMag: number;
  magSize: number;
  reserveAmmo: number;
}

/**
 * Initiates a tactical or empty reload, calculating exact stage durations
 * and setting up shotgun shell-by-shell intervals if applicable.
 */
export function startWeaponReload(params: StartReloadParams): boolean {
  const { state, cfg, ammoInMag, magSize, reserveAmmo } = params;
  if (
    state.isReloading ||
    state.equipTimer > 0 ||
    ammoInMag >= magSize ||
    reserveAmmo <= 0
  ) {
    return false;
  }

  state.isReloading = true;
  const isShotgunShellReload = cfg.id === 'shotgun';
  const tactical = ammoInMag > 0 && cfg.category !== 'launcher' && !isShotgunShellReload;
  state.isTacticalReload = tactical;

  if (isShotgunShellReload) {
    const needed = Math.max(1, magSize - ammoInMag);
    const toLoad = Math.max(1, Math.min(needed, reserveAmmo));
    const totalShotgunSec = Math.max(
      0.55,
      cfg.reloadTimeSec * (toLoad / Math.max(1, magSize))
    );
    state.activeReloadTotalSec = totalShotgunSec;
    state.reloadTimer = totalShotgunSec;
    state.shotgunShellIntervalSec = totalShotgunSec / toLoad;
    state.shotgunShellAccumSec = 0;
  } else {
    const totalMagSec = tactical ? cfg.reloadTimeSec * 0.8 : cfg.reloadTimeSec * 1.05;
    state.activeReloadTotalSec = totalMagSec;
    state.reloadTimer = totalMagSec;
    state.shotgunShellIntervalSec = 0;
    state.shotgunShellAccumSec = 0;
  }

  state.burstRemaining = 0;
  state.lastReloadStage = 'MAG_OUT';
  return true;
}

export interface TickReloadParams {
  state: WeaponActionState;
  dt: number;
  weaponId: WeaponId;
  ammoInMag: number;
  magSize: number;
  reserveAmmo: number;
  onShellLoaded?: () => void;
  onStageChanged?: (nextStage: WeaponReloadStage) => void;
  onReloadComplete?: (loadedAmmo: number) => void;
}

/**
 * Steps the active reload timer, processes incremental shotgun shells,
 * updates Foley stages, and completes the reload on timer expiry.
 */
export function tickWeaponReload(params: TickReloadParams): {
  ammoInMag: number;
  reserveAmmo: number;
  completed: boolean;
} {
  const { state, dt, weaponId, onShellLoaded, onStageChanged, onReloadComplete } = params;
  let ammoInMag = params.ammoInMag;
  let reserveAmmo = params.reserveAmmo;

  if (!state.isReloading) {
    return { ammoInMag, reserveAmmo, completed: false };
  }

  state.reloadTimer -= dt;

  // Shotgun incremental shell feed
  if (weaponId === 'shotgun' && state.shotgunShellIntervalSec > 0) {
    state.shotgunShellAccumSec += dt;
    while (
      state.shotgunShellAccumSec >= state.shotgunShellIntervalSec &&
      ammoInMag < params.magSize &&
      reserveAmmo > 0
    ) {
      state.shotgunShellAccumSec -= state.shotgunShellIntervalSec;
      ammoInMag++;
      reserveAmmo--;
      onShellLoaded?.();
    }
  }

  if (state.reloadTimer <= 0) {
    const needed = params.magSize - ammoInMag;
    const transfer = Math.min(needed, reserveAmmo);
    ammoInMag += transfer;
    reserveAmmo -= transfer;

    state.isReloading = false;
    state.activeReloadTotalSec = 0;
    state.isTacticalReload = false;
    state.shotgunShellIntervalSec = 0;
    state.shotgunShellAccumSec = 0;
    state.lastReloadStage = 'READY';

    onReloadComplete?.(transfer);
    return { ammoInMag, reserveAmmo, completed: true };
  }

  // Update current stage
  const curStage = computeCurrentReloadStage(state);
  if (curStage !== state.lastReloadStage && curStage !== 'READY') {
    state.lastReloadStage = curStage;
    onStageChanged?.(curStage);
  }

  return { ammoInMag, reserveAmmo, completed: false };
}

/**
 * Maps remaining reload progress to standard 3-phase magazine stages.
 */
export function computeCurrentReloadStage(state: WeaponActionState): WeaponReloadStage {
  if (!state.isReloading || state.activeReloadTotalSec <= 0) return 'READY';
  const prog = 1 - Math.max(0, Math.min(1, state.reloadTimer / state.activeReloadTotalSec));
  if (prog < 0.38) return 'MAG_OUT';
  if (prog < 0.76) return 'MAG_IN';
  return 'CHAMBER';
}

/**
 * Interrupts reload cleanly (e.g. on weapon swap, sprint cancel, or shotgun fire tap).
 */
export function interruptWeaponReload(state: WeaponActionState): WeaponReloadStage {
  const interruptedStage = state.lastReloadStage;
  state.isReloading = false;
  state.reloadTimer = 0;
  state.activeReloadTotalSec = 0;
  state.isTacticalReload = false;
  state.shotgunShellIntervalSec = 0;
  state.shotgunShellAccumSec = 0;
  state.lastReloadStage = 'READY';
  return interruptedStage;
}
