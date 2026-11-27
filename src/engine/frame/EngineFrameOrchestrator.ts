import * as THREE from 'three';
import type { AudioManager } from '@/src/audio/AudioManager';
import type { ResourceManager } from '@/src/core/ResourceManager';
import type { WorldChunkManager } from '@/src/world/WorldChunkManager';
import type { BuiltWorldData } from '@/src/world/MapBuilderAsync';
import type { SceneLights } from '@/src/world/LightingRig';
import type { MissionEnhancementHandle } from '@/src/world/MissionEnvironmentEnhancer';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import type { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import type { EncounterDirector } from '@/src/gameplay/missions/EncounterDirector';
import type { SoloEncounterDirector } from '@/src/gameplay/missions/SoloEncounterDirector';
import type { SquadDialogueDirector } from '@/src/gameplay/squad/SquadDialogueDirector';
import type { SustainmentContext } from '@/src/gameplay/interactables/SustainmentTypes';
import type { CombatDebugRenderer } from '@/src/engine/telemetry/CombatDebugRenderer';
import type { EngineRenderer } from '@/src/rendering/Renderer';
import type { PerformanceGovernor } from '@/src/engine/telemetry/PerformanceGovernor';
import type { PerformanceMonitor } from '@/src/engine/telemetry/PerformanceMonitor';
import type { GraphicsAdaptiveCoordinator } from '@/src/engine/adapters/GraphicsAdaptiveCoordinator';
import type { DebugTelemetryPublisher } from '@/src/engine/adapters/DebugTelemetryPublisher';
import type { HudSnapshotPublisher } from '@/src/engine/adapters/HudSnapshotPublisher';
import type { InputManager } from '@/src/engine/input/InputManager';
import type { PlayerDownedCoordinator } from '@/src/engine/lifecycle/PlayerDownedCoordinator';
import type { EnginePerfProbe } from '@/src/engine/telemetry/EnginePerfProbe';
import type { PlaytestExperienceTracker } from '@/src/gameplay/diagnostics/PlaytestTelemetrySummary';
import type { ReplayModifierId } from '@/src/data/challenges';
import type { DeploymentMode } from '@/src/schemas/campaign.schema';
import type { MissionConfig } from '@/src/schemas/mission.schema';
import type { MotionScaleSettings } from '@/src/gameplay/combat/CombatFeedbackDirector';
import type { GameplayPreferences } from '@/src/gameplay/contracts/GameplayPorts';
import type { SquadHudSummary } from '@/src/gameplay/squad/FriendlySquadManager';
import type { SettingsBundle } from '@/src/schemas/settings.schema';
import type { KillFeedItem } from '@/src/schemas/events.schema';
import { hardwareReadinessHarness } from '@/src/gameplay/diagnostics/HardwareReadinessHarness';
import { SQUAD_ARCHETYPE_FLYWEIGHTS } from '@/src/data/squadRoster';
import type { SimulationSystems } from '@/src/engine/composition/SimulationSystems';
import type { PresentationResources } from '@/src/engine/contracts/PresentationResources';
import { applyCameraPose } from './applyCameraPose';

export interface FrameOrchestratorDeps extends PresentationResources {
  systems: SimulationSystems;
  world: SimulationWorld;
  renderer: EngineRenderer;
  resources: ResourceManager;
  audio: AudioManager;
  input: InputManager;
  chunkManager: WorldChunkManager;
  governor: PerformanceGovernor;
  monitor: PerformanceMonitor;
  hudPublisher: HudSnapshotPublisher;
  getTelemetryPublisher(): DebugTelemetryPublisher;
  perfProbe: EnginePerfProbe;
  downedCoordinator: PlayerDownedCoordinator;
  playtestTracker: PlaytestExperienceTracker;
  squadDialogue: SquadDialogueDirector;
  encounterDirector: EncounterDirector;
  soloDirector: SoloEncounterDirector;
  debugRenderer: CombatDebugRenderer;

  getGraphicsCoordinator(): GraphicsAdaptiveCoordinator;
  getScreen(): string;
  getSettings(): FrameSettings;
  getMissionDirector(): MissionDirector | null;
  getActiveMission(): MissionConfig | null;
  getActiveModifiers(): ReplayModifierId[];
  getDeploymentMode(): DeploymentMode;
  getLights(): SceneLights | null;
  getWorldData(): BuiltWorldData | null;
  getMissionEnhancement(): MissionEnhancementHandle | null;

  sampleInput(): void;
  getActiveScope(): unknown;
  getWorkerBridge(): WorkerBridgePort | null;
  pushKillFeed(entry: KillFeedItem): void;

  buildSustainmentContext(): SustainmentContext;
  isPlayerNearSupplySwapStation(): boolean;
  getMotionScaleSettings(): MotionScaleSettings;
  getGameplayPreferences(): GameplayPreferences;
  getLatestSquadHudSummary(): SquadHudSummary | undefined;
  getTouchAimFrictionScale(): number;
  completeMission(victory: boolean): void;
}

export interface WorkerBridgePort {
  flushCollisionRegionUpdates(broadphase: unknown): void;
}

export interface FrameSettings {
  readonly graphics: { readonly fov: number };
  readonly gameplay: { readonly cameraShakeIntensity: number };
  readonly accessibility: {
    readonly reducedMotion: boolean;
    readonly screenShakeReduction: boolean;
  };
  readonly input: {
    readonly mobileAimAssist: boolean;
    readonly mobileAimAssistStrength?: number;
  };
  readonly developer: SettingsBundle['developer'];
}

const MAX_FRAME_DT = 0.05;
const MIN_FRAME_DT = 0.001;

/**
 * Owns the frame-phase policy: what happens on input sampling, each fixed step, VFX/audio update,
 * render, and frame measurement.
 *
 * This is a Mediator. The engine facade used to hold these methods directly, which meant the public
 * API surface and the per-frame orchestration shared a class and a lifetime. Splitting them keeps
 * the facade about commands and lifecycle, and puts scheduling policy where it can be read in one
 * place.
 *
 * Hot-path rule: no allocation per tick. All scratch state is held as fields; per-frame values are
 * read through deps getters rather than copied.
 */
export class EngineFrameOrchestrator {
  private lastExtractionAttemptLogged = false;
  private lastDuckedSubtitle: string | null = null;
  private lastDuckedAlert: string | null = null;
  /** One completion per mission; cleared when a new mission is deployed. */
  private missionCompletionDispatched = false;
  private readonly audioDir = new THREE.Vector3();

  constructor(private readonly deps: FrameOrchestratorDeps) {}

  /** Clears per-mission frame state. Called when a mission is deployed or restarted. */
  reset(): void {
    this.lastExtractionAttemptLogged = false;
    this.lastDuckedSubtitle = null;
    this.lastDuckedAlert = null;
    this.missionCompletionDispatched = false;
  }

  sampleInput = (): void => {
    this.deps.sampleInput();
  };

  endSubstep = (): void => {
    this.deps.input.endSubstep();
  };

  endSubsteps = (): void => {
    this.deps.input.endFrame();
  };

  scheduleAI = (dt: number): void => {
    const { deps } = this;
    if (deps.getScreen() !== 'playing' || !deps.getActiveScope()) return;
    const workerBridge = deps.getWorkerBridge();
    if (!workerBridge) return;
    workerBridge.flushCollisionRegionUpdates(deps.systems.collisionWorld.broadphase);
    hardwareReadinessHarness.recordFrameTimeMs(dt * 1000);
  };

  fixedStep = (dt: number): void => {
    const { deps } = this;
    const { systems } = deps;
    deps.audio.tick(dt);
    if (deps.getScreen() !== 'playing') return;

    const missionDirector = deps.getMissionDirector();
    const activeMission = deps.getActiveMission();
    if (!missionDirector || !activeMission) return;

    const inVehicle = systems.vehicles.getPlayerVehicle() !== null;
    const weaponCfg = systems.weapons.getActiveState().config;
    const settings = deps.getSettings();

    systems.player.touchAimFrictionScale = inVehicle ? 1.0 : deps.getTouchAimFrictionScale();
    systems.player.setMotionSettings(
      settings.accessibility.screenShakeReduction
        ? Math.min(0.4, settings.gameplay.cameraShakeIntensity)
        : settings.gameplay.cameraShakeIntensity,
      settings.accessibility.reducedMotion
    );
    systems.weapons.setMotionSettings(deps.getMotionScaleSettings());
    // Hold/toggle and empty-magazine policy, applied per fixed step like the motion settings.
    const preferences = deps.getGameplayPreferences();
    systems.weapons.setPreferences(preferences);
    systems.player.setPreferences(preferences);
    deps.world.setDamageNumbersEnabled(preferences.showDamageNumbers);

    deps.world.activeMissionConfig = activeMission;
    deps.world.missionDirector = missionDirector;
    deps.world.stepFixedTick(dt, deps.input);

    deps.world.cueBuffer.drainUi((cue) => {
      if (cue.kind === 'hit_feedback') {
        deps.hudPublisher.queueHitFeedback(
          cue.isHeadshot ?? false,
          cue.isKill ?? false,
          cue.damage ?? 0,
          cue.hitKind ?? 'flesh'
        );
      } else if (cue.kind === 'kill_feed' && cue.killFeedItem) {
        deps.pushKillFeed(cue.killFeedItem);
      } else if (
        cue.kind === 'damage_arc' &&
        cue.angleRad !== undefined &&
        cue.intensity !== undefined
      ) {
        deps.hudPublisher.queueDamageArc(cue.angleRad, cue.intensity);
      } else if (
        cue.kind === 'damage_number' &&
        cue.wx !== undefined &&
        cue.wy !== undefined &&
        cue.wz !== undefined
      ) {
        deps.hudPublisher.queueDamageNumber(
          cue.wx,
          cue.wy,
          cue.wz,
          cue.damage ?? 0,
          cue.isHeadshot ?? false,
          deps.renderer.camera
        );
      } else if (cue.kind === 'alert' && cue.text) {
        missionDirector.showAlert(cue.text, cue.durationSec ?? 3.0);
      } else if (cue.kind === 'subtitle' && cue.text) {
        missionDirector.showSubtitle(cue.text, cue.durationSec ?? 3.5);
      }
    });
    deps.hudPublisher.flushHitFeedback();

    if (activeMission.extractionPoint && systems.player.alive) {
      const ep = activeMission.extractionPoint;
      const distance = Math.hypot(systems.player.position.x - ep.x, systems.player.position.z - ep.z);
      if (distance < 8.5) {
        if (!this.lastExtractionAttemptLogged) {
          deps.playtestTracker.recordExtractionAttempt();
          this.lastExtractionAttemptLogged = true;
        }
        missionDirector.onExtractionReached();
      } else {
        this.lastExtractionAttemptLogged = false;
      }
    }

    const downed = deps.downedCoordinator.step(dt);
    if (downed === 'defeated') return;
    if (downed === 'alive') {
      this.duckDialogueAudio(missionDirector);
      // The director owns the verdict: `isMissionEnded` is the terminal gate, `getOutcome` the result.
      if (missionDirector.isMissionEnded() && !this.missionCompletionDispatched) {
        const outcome = missionDirector.getOutcome();
        if (outcome) {
          this.missionCompletionDispatched = true;
          deps.completeMission(outcome.victory);
          return;
        }
      }
    }

    deps.hudPublisher.tickDamageArcDecay(dt);
    deps.getTelemetryPublisher().stepAndPublish(dt, settings, weaponCfg.shortName);
  };

  updateAnimationAndVfx = (dt: number): void => {
    const { deps } = this;
    const { systems } = deps;
    if (deps.getScreen() !== 'playing') return;
    deps.vfx.update(dt, deps.renderer.camera.position);
    deps.battlefieldVfx.update(dt, deps.renderer.camera.position);
    deps.surfaceDecals.update(dt, deps.renderer.camera.position);
    deps.getMissionEnhancement()?.update(dt);
    const worldData = deps.getWorldData();
    if (worldData) {
      const elapsed = systems.clock.elapsedSec;
      for (const prop of worldData.animatedProps) {
        prop.update(elapsed);
      }
    }
  };

  updateAudio = (): void => {
    const { deps } = this;
    if (deps.getScreen() !== 'playing') return;
    deps.renderer.camera.getWorldDirection(this.audioDir);
    deps.audio.updateListener(
      deps.renderer.camera.position.x,
      deps.renderer.camera.position.y,
      deps.renderer.camera.position.z,
      this.audioDir.x,
      this.audioDir.y,
      this.audioDir.z
    );
  };

  render = (dt = 1 / 60, alpha = 1): void => {
    const { deps } = this;
    const { systems } = deps;
    if (deps.renderer.isContextLost()) return;
    if (deps.getScreen() !== 'playing') return;

    const startedAt = performance.now();
    const inVehicle = systems.vehicles.getPlayerVehicle() !== null;
    const activeMission = deps.getActiveMission();
    if (activeMission && systems.player.alive) {
      // One authority: the fixed tick produced this pose, including when mounted. Rendering only
      // smooths between the last two ticks. Calling player.syncCamera here was wrong twice over:
      // it decayed eyeStepOffset a second time per frame, and it did not run at all in a vehicle,
      // which froze the rendered view while driving.
      //
      // The pose is skipped while the player is not alive: `PlayerDownedCoordinator.step` writes the
      // sink and death roll onto this same camera from `fixedStep`, and the simulation pose has no
      // downed offset, so applying it here erased the effect before it could be seen.
      applyCameraPose(deps.renderer.camera, systems.prevCameraPose, systems.cameraPose, alpha);
    }
    const lights = deps.getLights();
    if (activeMission && lights) {
      lights.updateShadowFocus(
        systems.player.position.x,
        systems.player.position.y,
        systems.player.position.z,
        deps.governor.getProfile().shadowDistance
      );
    }
    deps.chunkManager.updateVisibility(
      deps.renderer.camera,
      deps.governor.getProfile().drawDistance
    );
    deps.renderer.setSuppressionVignette(systems.player.suppressionLevel);
    deps.renderer.renderFrame(!inVehicle);
    deps.monitor.recordPhase('render', performance.now() - startedAt);
  };

  onFrameMeasured = (frameMs: number, rawDt = 1 / 60): void => {
    const { deps } = this;
    const { systems } = deps;
    if (deps.getScreen() !== 'playing') return;
    deps.perfProbe.record(frameMs);
    const dt = Number.isFinite(rawDt) ? clamp(rawDt, MIN_FRAME_DT, MAX_FRAME_DT) : 1 / 60;
    deps.getGraphicsCoordinator().recordFrameAndAdapt(frameMs, deps.monitor, dt);

    deps.monitor.tick(
      dt,
      frameMs,
      deps.renderer,
      deps.resources,
      deps.governor,
      deps.vfx.getActiveCount() + systems.projectiles.getActiveCount(),
      deps.audio.getActiveVoiceCount(),
      systems.enemies.getActiveCount()
    );
  };

  publishHudSnapshot = (): void => {
    const { deps } = this;
    const { systems } = deps;
    const activeMission = deps.getActiveMission();
    const missionDirector = deps.getMissionDirector();
    const sustainmentPrompt = activeMission
      ? systems.sustainment.getPromptForContext(deps.buildSustainmentContext())
      : null;
    const activeRadio = deps.squadDialogue.getActiveTransmission(systems.telemetry.getElapsedSec());
    const deploymentMode = deps.getDeploymentMode();

    deps.hudPublisher.publish({
      player: systems.player,
      weapons: systems.weapons,
      enemies: systems.enemies,
      vehicles: systems.vehicles,
      airCombat: systems.airCombat,
      explosives: systems.explosives,
      destruction: systems.destruction,
      input: deps.input,
      missionDirector,
      activeMission,
      worldData: deps.getWorldData(),
      cargoLiftManager: systems.cargoLifts,
      sustainmentPrompt,
      encounterPhase: deps.encounterDirector.getPhase(),
      optionalObjectivesCompleted: deps.encounterDirector.getOptionalObjectivesCompletedCount(),
      activeModifiers: deps.getActiveModifiers(),
      camera: deps.renderer.camera,
      squadSummary: deploymentMode === 'solo' ? undefined : deps.getLatestSquadHudSummary(),
      carriedWeaponIds: systems.weapons.getCarriedMissionSlots(),
      nearSupplySwapStation: deps.isPlayerNearSupplySwapStation(),
      deploymentMode,
      soloTraumaKit:
        deploymentMode === 'solo' ? deps.soloDirector.getTraumaKitStatus() : undefined,
      activeRadioSubtitle: activeRadio
        ? {
            id: activeRadio.id,
            callsign: activeRadio.callsign,
            roleBadge: SQUAD_ARCHETYPE_FLYWEIGHTS[activeRadio.role]?.shortBadge ?? 'CMD',
            text: activeRadio.text,
            priority: activeRadio.priority,
          }
        : null,
      squadOrderTarget:
        deploymentMode === 'solo' ? null : systems.friendlySquad.getActiveOrderPingTarget(),
    });
  };

  private duckDialogueAudio(missionDirector: MissionDirector): void {
    if (
      missionDirector.subtitleText &&
      missionDirector.subtitleText !== this.lastDuckedSubtitle
    ) {
      this.lastDuckedSubtitle = missionDirector.subtitleText;
      this.deps.audio.duckMusicForDialogue(3.0, 0.34);
    } else if (!missionDirector.subtitleText) {
      this.lastDuckedSubtitle = null;
    }
    if (missionDirector.alertText && missionDirector.alertText !== this.lastDuckedAlert) {
      this.lastDuckedAlert = missionDirector.alertText;
      this.deps.audio.duckMusicForDialogue(2.0, 0.42);
    } else if (!missionDirector.alertText) {
      this.lastDuckedAlert = null;
    }
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
