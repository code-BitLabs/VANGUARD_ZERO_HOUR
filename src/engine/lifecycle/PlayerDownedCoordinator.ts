import type * as THREE from 'three';
import type {
  DamageTelemetryRecord,
  FatalDamageAttribution,
} from '@/src/core/contracts/telemetry';

export interface DownedHudState {
  active: boolean;
  remainingSec: number;
  fatalSource: FatalDamageAttribution | null;
  lastHits: DamageTelemetryRecord[];
  canRestartCheckpoint: boolean;
  canUseSoloTraumaRevive: boolean;
}

export interface PlayerDownedCoordinatorDeps {
  player: { alive: boolean; position: { x: number; y: number; z: number } };
  camera: THREE.PerspectiveCamera;
  hudPublisher: {
    publishDownedState(state: DownedHudState | null, dt: number, immediate?: boolean): void;
  };
  telemetry: {
    recordPlayerDeath(): void;
    getFatalDamageAttribution(): FatalDamageAttribution | null;
    getLastFiveDamageEvents(): DamageTelemetryRecord[];
  };
  playtestTracker: {
    recordDeathLocation(entry: {
      elapsedSec: number;
      x: number;
      y: number;
      z: number;
      attackerArchetype: string;
      weaponLabel: string;
    }): void;
  };
  soloDirector: { canUseTraumaSelfRecovery(): boolean };
  input: { clearAllInputs(): void };
  releasePointerLock(): void;
  getMissionDirector(): { elapsedSec: number } | null;
  getDeploymentMode(): 'solo' | 'fireteam';
  getModifierEffects(): { disableCheckpoints: boolean };
  getCheckpointSnapshot(): unknown | null;
  onDefeated(): void;
}

export type DownedStepResult = 'alive' | 'downed' | 'defeated';

const DEFAULT_DOWNED_WINDOW_SEC = 2.4;
const SOLO_TRAUMA_WINDOW_SEC = 4.8;

export class PlayerDownedCoordinator {
  private active = false;
  private timer = 0;
  /** A downed window owns exactly one defeat dispatch, however many steps follow it. */
  private defeatDispatched = false;

  constructor(private readonly deps: PlayerDownedCoordinatorDeps) {}

  get isDowned(): boolean {
    return this.active;
  }

  get timerSec(): number {
    return this.timer;
  }

  step(dt: number): DownedStepResult {
    if (this.deps.player.alive) return 'alive';

    const canUseSoloTraumaRevive =
      this.deps.getDeploymentMode() === 'solo' &&
      this.deps.soloDirector.canUseTraumaSelfRecovery();
    const windowSec = canUseSoloTraumaRevive
      ? SOLO_TRAUMA_WINDOW_SEC
      : DEFAULT_DOWNED_WINDOW_SEC;

    if (!this.active) {
      this.active = true;
      this.timer = windowSec;
      this.deps.input.clearAllInputs();
      this.deps.releasePointerLock();
      this.deps.telemetry.recordPlayerDeath();
      const fatal = this.deps.telemetry.getFatalDamageAttribution() as
        | { attackerArchetype?: string; weaponLabel?: string }
        | null;
      this.deps.playtestTracker.recordDeathLocation({
        elapsedSec: this.deps.getMissionDirector()?.elapsedSec ?? 0,
        x: this.deps.player.position.x,
        y: this.deps.player.position.y,
        z: this.deps.player.position.z,
        attackerArchetype: fatal?.attackerArchetype ?? 'hazard',
        weaponLabel: fatal?.weaponLabel ?? 'Environment',
      });
    } else {
      this.timer = Math.max(0, this.timer - dt);
    }

    const progress = Math.min(1, 1 - this.timer / windowSec);
    this.deps.camera.position.y = Math.max(
      this.deps.player.position.y + 0.35,
      this.deps.camera.position.y - progress * 0.85
    );
    this.deps.camera.rotation.z = progress * 0.22;

    this.deps.hudPublisher.publishDownedState(
      {
        active: true,
        remainingSec: Number(this.timer.toFixed(1)),
        fatalSource: this.deps.telemetry.getFatalDamageAttribution(),
        lastHits: this.deps.telemetry.getLastFiveDamageEvents(),
        canRestartCheckpoint:
          !this.deps.getModifierEffects().disableCheckpoints &&
          this.deps.getCheckpointSnapshot() !== null,
        canUseSoloTraumaRevive,
      },
      dt
    );

    if (this.timer <= 0) {
      this.deps.hudPublisher.publishDownedState(null, 0, true);
      if (!this.defeatDispatched) {
        this.defeatDispatched = true;
        this.deps.onDefeated();
      }
      return 'defeated';
    }
    return 'downed';
  }

  reset(): void {
    this.active = false;
    this.timer = 0;
    this.defeatDispatched = false;
  }

  forceState(active: boolean, timerSec = 0): void {
    this.active = active;
    this.timer = timerSec;
    if (!active || timerSec > 0) {
      this.defeatDispatched = false;
    }
  }
}
