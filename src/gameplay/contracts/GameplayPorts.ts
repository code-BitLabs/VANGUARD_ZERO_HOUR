import { ExtendedInputAction } from '@/src/schemas/settings.schema';
import { ProgressionSave } from '@/src/schemas/save.schema';
import { WeaponId, WeaponUpgradeKey } from '@/src/schemas/weapon.schema';

/**
 * Interface Segregation: Input polling contract for simulation entities.
 * Decouples player, weapons, and vehicles from the concrete DOM/WebGL InputManager.
 */
export interface InputQueryPort {
  isActionHeld(action: ExtendedInputAction): boolean;
  wasActionPressed(action: ExtendedInputAction): boolean;
  hasPendingLookDelta(): boolean;
  hadManualLookInput?(): boolean;
  /** @deprecated Use semantic actions via isActionHeld. Optional for simulation/replay. */
  isKeyHeld?(code: string): boolean;
  /** @deprecated Use semantic actions or consumeQueuedWeaponSlot. Optional for simulation/replay. */
  wasKeyPressed?(code: string): boolean;
  /** @deprecated Use fire/ads semantic actions. Optional for simulation/replay. */
  isMouseHeld?(button: number): boolean;
  /** @deprecated Use fire/ads semantic actions. Optional for simulation/replay. */
  wasMousePressed?(button: number): boolean;
  hasPendingLookDelta(): boolean;
  consumeLookDelta(
    isAds: boolean,
    touchAimFrictionScale?: number,
    dt?: number
  ): { yawDelta: number; pitchDelta: number };
  getMoveAxes(): { forward: number; right: number };
  getVehicleControls(): {
    gas: number;
    brakeReverse: number;
    steer: number;
    handbrake: boolean;
  };
  consumeWheelDelta(): number;
  consumeQueuedWeaponSlot(): number | null;
}

/**
 * Interface Segregation: Weapon progression query and spend boundary.
 * Decouples WeaponSystem from progressionStore.
 */
export interface WeaponProgressionPort {
  getSaveSnapshot(): Pick<ProgressionSave, 'weaponUpgrades' | 'weaponAttachments'>;
  getUpgradeLevel(weaponId: WeaponId, key: WeaponUpgradeKey): number;
  spendRequisition(amount: number): boolean;
}

/**
 * Performance measurement sink for gameplay phases.
 * Decouples BallisticSolver and CombatDamageResolver from PerformanceMonitor.
 */
export interface PhasePerfRecorder {
  nowMs?(): number;
  recordPhase(
    phase:
      | 'ai'
      | 'ballistics'
      | 'physics'
      | 'projectilesFlight'
      | 'explosions'
      | 'render'
      | 'audio'
      | 'ui',
    durationMs: number
  ): void;
  recordScopedPhase?(phase: string, fn: () => void): void;
}

/**
 * Camera motion and accessibility scaling configuration.
 * Decouples CombatFeedbackDirector and WeaponSystem from settingsStore.
 */
export interface MotionScaleSettings {
  readonly cameraShakeIntensity: number;
  readonly reducedMotion: boolean;
  readonly screenShakeReduction: boolean;
}

export const DEFAULT_MOTION_SCALE_SETTINGS: MotionScaleSettings = Object.freeze({
  cameraShakeIntensity: 1.0,
  reducedMotion: false,
  screenShakeReduction: false,
});

/**
 * Hold-vs-toggle and empty-magazine policy.
 * Decouples PlayerMotor and WeaponSystem from settingsStore.
 */
export interface GameplayPreferences {
  readonly holdToAds: boolean;
  readonly holdToSprint: boolean;
  readonly holdToCrouch: boolean;
  readonly autoReloadOnEmpty: boolean;
  readonly autoSwitchOnEmpty: boolean;
  readonly showDamageNumbers: boolean;
}

export const DEFAULT_GAMEPLAY_PREFERENCES: GameplayPreferences = Object.freeze({
  holdToAds: true,
  holdToSprint: false,
  holdToCrouch: false,
  autoReloadOnEmpty: true,
  autoSwitchOnEmpty: false,
  showDamageNumbers: false,
});

/**
 * Tactical hint dismissal state query boundary.
 * Decouples TacticalGuidanceSystem from missionSelectionStore.
 */
export interface TacticalHintDismissalQuery {
  isHintDismissed(hintId: string): boolean;
}
