/**
 * VANGUARD: ZERO HOUR — Ranged Combatant Execution Cycle
 * Shared burst cadence, reload triggers, and fire rate timing across EnemyManager,
 * VehicleManager, and AirCombatManager.
 */

export interface IRangedCombatant {
  id: string;
  squadId: string;
  domain: 'ground' | 'vehicle' | 'air';
  ammoInMag: number;
  magSize: number;
  fireTimer: number;
  burstShotsRemaining: number;
  burstShotIndex: number;
  isReloading: boolean;
  reloadTimerSec: number;
}

export interface RangedBurstParams {
  combatant: IRangedCombatant;
  dt: number;
  rpm: number;
  burstSize: number;
  burstPauseSec: number;
  burstPauseMultiplier?: number;
  canFireCondition: boolean;
  onFireShot: (burstIndex: number) => void;
  onBurstComplete?: () => void;
  onReloadStart?: () => void;
}

/**
 * Steps the authoritative burst fire and cadence timing for a ranged combatant.
 * Returns true if a shot was fired during this step.
 */
export function stepRangedCombatantCycle(params: RangedBurstParams): boolean {
  const {
    combatant,
    dt,
    rpm,
    burstSize,
    burstPauseSec,
    burstPauseMultiplier = 1.0,
    canFireCondition,
    onFireShot,
    onBurstComplete,
    onReloadStart,
  } = params;

  combatant.fireTimer = Math.max(0, combatant.fireTimer - dt);

  // 1. Advance active reload
  if (combatant.isReloading) {
    combatant.reloadTimerSec -= dt;
    if (combatant.reloadTimerSec <= 0) {
      combatant.isReloading = false;
      combatant.ammoInMag = combatant.magSize;
    }
    return false;
  }

  // 2. Trigger auto-reload if empty
  if (combatant.ammoInMag <= 0) {
    if (!combatant.isReloading) {
      combatant.isReloading = true;
      onReloadStart?.();
    }
    return false;
  }

  // 3. Check gating conditions and timer
  if (!canFireCondition || combatant.fireTimer > 0) {
    return false;
  }

  // 4. Initialize burst cycle if new burst
  if (combatant.burstShotsRemaining <= 0) {
    combatant.burstShotsRemaining = Math.min(combatant.ammoInMag, burstSize);
    combatant.burstShotIndex = 0;
  }

  // 5. Fire single shot
  onFireShot(combatant.burstShotIndex);
  combatant.ammoInMag--;
  combatant.burstShotsRemaining--;
  combatant.burstShotIndex++;

  // 6. Check ammo exhaustion
  if (combatant.ammoInMag <= 0) {
    combatant.burstShotsRemaining = 0;
    combatant.isReloading = true;
    onReloadStart?.();
    return true;
  }

  // 7. Schedule next cadence step
  if (combatant.burstShotsRemaining > 0) {
    combatant.fireTimer = 60 / Math.max(1, rpm);
  } else {
    combatant.fireTimer = burstPauseSec * burstPauseMultiplier;
    onBurstComplete?.();
  }

  return true;
}

/**
 * Calculates stochastic spread cone offset with seed-deterministic RNG.
 */
export function computeDispersionAngles(
  spreadRad: number,
  rngNext: () => number
): { pitchOffset: number; yawOffset: number } {
  if (spreadRad <= 1e-5) {
    return { pitchOffset: 0, yawOffset: 0 };
  }
  const u1 = Math.max(1e-6, rngNext());
  const u2 = rngNext();
  const r = spreadRad * Math.sqrt(-2.0 * Math.log(u1));
  const theta = 2.0 * Math.PI * u2;
  return {
    yawOffset: r * Math.cos(theta),
    pitchOffset: r * Math.sin(theta),
  };
}
