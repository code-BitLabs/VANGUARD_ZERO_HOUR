import * as THREE from 'three';
import { AudioManager } from '@/src/audio/AudioManager';
import { isDeveloperModeActiveForSetting, isEnvDevModeAllowed } from '@/src/data/devMode';
import { AssetManager } from '@/src/core/AssetManager';
import { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import { getMissionById } from '@/src/data/missions';
import { WEAPON_BY_ID } from '@/src/data/weapons';
import { VFXPool } from '@/src/effects/VFXPool';
import { BallisticSolver } from '@/src/gameplay/combat/BallisticSolver';
import { CargoLiftManager } from '@/src/gameplay/interactables/CargoLiftManager';
import { CombatDamageResolver } from '@/src/gameplay/combat/CombatDamageResolver';
import type { MotionScaleSettings } from '@/src/gameplay/combat/CombatFeedbackDirector';
import type { GameplayPreferences } from '@/src/gameplay/contracts/GameplayPorts';
import { DEFAULT_GAMEPLAY_PREFERENCES } from '@/src/gameplay/contracts/GameplayPorts';
import { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import { DiagnosticRulesEngine } from '@/src/gameplay/diagnostics/DiagnosticRulesEngine';
import {
  PlaytestExperienceTracker,
} from '@/src/gameplay/diagnostics/PlaytestTelemetrySummary';
import { EncounterDirector } from '@/src/gameplay/missions/EncounterDirector';
import { SoloEncounterDirector } from '@/src/gameplay/missions/SoloEncounterDirector';
import { EnemyManager } from '@/src/gameplay/ai/EnemyManager';
import { ExplosiveManager } from '@/src/gameplay/combat/ExplosiveManager';
import {
  MissionAttemptContext,
  MissionCheckpointSnapshot,
} from '@/src/gameplay/missions/MissionCheckpoint';
import { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { SustainmentEconomyManager } from '@/src/gameplay/interactables/SustainmentEconomyManager';
import type { SustainmentContext } from '@/src/gameplay/interactables/SustainmentTypes';
import { VehicleManager } from '@/src/gameplay/vehicles/VehicleManager';
import { GameEngineSustainmentService } from '@/src/engine/sustainment/GameEngineSustainmentService';
import { GameContextualInteractionService } from '@/src/engine/interaction/GameContextualInteractionService';
import { GameEngineDebriefCoordinator } from '@/src/engine/adapters/GameEngineDebriefCoordinator';
import { GameEngineSettingsCoordinator } from '@/src/engine/adapters/GameEngineSettingsCoordinator';
import { DeploymentMode } from '@/src/schemas/campaign.schema';
import {
  SquadHudSummary,
} from '@/src/gameplay/squad/FriendlySquadManager';
import {
  SquadCommandSource,
  SquadOrderType,
} from '@/src/gameplay/squad/SquadIntentRouter';
import {
  DialogueTriggerInput,
  SquadDialogueDirector,
} from '@/src/gameplay/squad/SquadDialogueDirector';
import { WeaponSystem } from '@/src/gameplay/weapons/WeaponSystem';
import { CollisionWorld, RayHit } from '@/src/physics/CollisionWorld';
import { Difficulty } from '@/src/schemas/common.schema';
import type { AudioSettings } from '@/src/schemas/settings.schema';
import { MissionConfig } from '@/src/schemas/mission.schema';
import { WeaponId } from '@/src/schemas/weapon.schema';
import type { MissionResultPayload } from '@/src/schemas/campaign.schema';
import { EngineStoreBridge } from '@/src/engine/adapters/EngineStoreBridge';
import type { SceneLights } from '@/src/world/LightingRig';
import type { BuiltWorldData, MapPopulator } from '@/src/world/MapBuilderAsync';
import { WorldChunkManager } from '@/src/world/WorldChunkManager';
import { SimulationClock } from '@/src/gameplay/simulation/SimulationClock';
import { SimulationRng } from '@/src/gameplay/simulation/SimulationRng';
import { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import { MissionSession } from '@/src/engine/lifecycle/MissionSession';
import { CombatDebugRenderer } from '@/src/engine/telemetry/CombatDebugRenderer';
import { DebugTelemetryPublisher } from '@/src/engine/adapters/DebugTelemetryPublisher';
import { createLifecycleActor, engineLifecycleMachine } from '@/src/engine/lifecycle/EngineLifecycle';
import { GameLoop } from './GameLoop';
import type { GpuCapabilityReport } from '@/src/rendering/GpuCapabilityDetector';
import { GraphicsAdaptiveCoordinator } from '@/src/engine/adapters/GraphicsAdaptiveCoordinator';
import { WorldScenePresenter } from '@/src/rendering/WorldScenePresenter';
import { PerceptionLaserPresenter } from '@/src/rendering/PerceptionLaserPresenter';
import { HealthPickupPresenter } from '@/src/rendering/HealthPickupPresenter';
import { ProjectileVisualPresenter } from '@/src/rendering/ProjectileVisualPresenter';
import { ExplosiveVisualPresenter } from '@/src/rendering/ExplosiveVisualPresenter';
import { MaterialPrewarmProbe } from '@/src/rendering/MaterialPrewarmProbe';
import { FriendlySquadVisualPalette } from '@/src/rendering/FriendlyOperatorRigBuilder';
import { HudSnapshotPublisher } from '@/src/engine/adapters/HudSnapshotPublisher';
import { InputManager } from '@/src/engine/input/InputManager';
import { MissionLifecycleLoader } from '@/src/engine/lifecycle/MissionLifecycleLoader';
import { MissionLoadCoordinator } from '@/src/engine/lifecycle/MissionLoadCoordinator';
import { PerformanceGovernor } from '@/src/engine/telemetry/PerformanceGovernor';
import { EnginePerfProbe } from '@/src/engine/telemetry/EnginePerfProbe';
import {
  createEngineTestBridge,
  registerEngineTestBridge,
  shouldExposeEngineTestBridge,
  unregisterEngineTestBridge,
} from '@/src/engine/diagnostics/EngineTestBridge';
import { computeTouchAimFrictionScale } from '@/src/engine/input/touchAimFriction';
import { ImpactPresentationService } from '@/src/engine/composition/ImpactPresentationService';
import { MissionOptionalObjectiveReporter } from '@/src/engine/missions/MissionOptionalObjectiveReporter';
import { MissionRuntimeState } from '@/src/engine/missions/MissionRuntimeState';
import { MissionDeploymentBuilder } from '@/src/engine/missions/MissionDeploymentBuilder';
import { CheckpointRestorer } from '@/src/engine/missions/CheckpointRestorer';
import { createRenderingStack } from '@/src/engine/composition/createRenderingStack';
import { createInputAudioStack } from '@/src/engine/composition/createInputAudioStack';
import { createSimulationStack } from '@/src/engine/composition/createSimulationStack';
import { createMissionRuntimeStack } from '@/src/engine/composition/createMissionRuntimeStack';
import { createCombatWiringStack } from '@/src/engine/composition/createCombatWiringStack';
import { createInputRoutingStack } from '@/src/engine/composition/createInputRoutingStack';
import { createFrameStack } from '@/src/engine/composition/createFrameStack';
import { EngineFrameOrchestrator } from '@/src/engine/frame/EngineFrameOrchestrator';
import type { PointerLockPausePolicy } from '@/src/engine/input/PointerLockPausePolicy';
import { ContextLossCoordinator } from '@/src/engine/composition/ContextLossCoordinator';
import { PlayerDownedCoordinator } from '@/src/engine/lifecycle/PlayerDownedCoordinator';
import { dispatchMissionDefeat } from '@/src/engine/lifecycle/missionOutcomeWiring';
import { GameEngineActionRouter } from '@/src/engine/input/GameEngineActionRouter';
import { PerformanceMonitor } from '@/src/engine/telemetry/PerformanceMonitor';
import { PbrMaterialLibrary } from '@/src/core/resources/PbrMaterialLibrary';
import { SpatialAcousticEngine } from '@/src/audio/SpatialAcousticEngine';
import { BattlefieldVfxSystem } from '@/src/effects/BattlefieldVfxSystem';
import { SurfaceDecalManager } from '@/src/effects/SurfaceDecalManager';
import type { MissionEnhancementHandle } from '@/src/world/MissionEnvironmentEnhancer';
import type { DirectorTelemetrySnapshot } from '@/src/rendering/RenderingQualityDirector';
import { EngineRenderer } from '@/src/rendering/Renderer';
import type { GameCommandPort, MusicCommandPort } from './contracts/GameCommandPort';
import { AudioPresentationAdapter } from './adapters/AudioPresentationAdapter';

export class GameEngine implements GameCommandPort {
  private readonly resourceManager = new ResourceManager();
  private readonly stores = new EngineStoreBridge();
  private readonly assetManager: AssetManager;
  private readonly renderer: EngineRenderer;
  private readonly governor: PerformanceGovernor;
  private readonly monitor = new PerformanceMonitor((diagnostics) =>
    this.stores.session.updateDiagnostics(diagnostics)
  );
  private readonly audio: AudioManager;
  private readonly input: InputManager;
  private readonly loop: GameLoop;
  private readonly lifecycle = createLifecycleActor(engineLifecycleMachine);

  private readonly chunkManager = new WorldChunkManager();
  private readonly rulesEngine = new DiagnosticRulesEngine();
  private readonly debugRenderer: CombatDebugRenderer;
  private readonly vfx: VFXPool;
  private get encounterDirector(): EncounterDirector { return this.world.encounterDirector; }
  private get soloDirector(): SoloEncounterDirector { return this.world.soloDirector; }
  private readonly squadDialogue = new SquadDialogueDirector();
  private activeDeploymentMode: DeploymentMode = 'fireteam';
  private activeOperationRunId = '';
  private operationRunCounter = 0;
  private _musicPort?: MusicCommandPort;

  get latestSquadHudSummary(): SquadHudSummary | undefined {
    return this.world.latestSquadHudSummary;
  }
  set latestSquadHudSummary(v: SquadHudSummary | undefined) {
    this.world.latestSquadHudSummary = v;
  }
  get friendlySuppressorActiveThisTick(): boolean {
    return this.world.friendlySuppressorActiveThisTick;
  }
  set friendlySuppressorActiveThisTick(v: boolean) {
    this.world.friendlySuppressorActiveThisTick = v;
  }
  public readonly sustainmentService: GameEngineSustainmentService;
  public readonly interactionService: GameContextualInteractionService;
  public readonly debriefCoordinator: GameEngineDebriefCoordinator;
  public readonly settingsCoordinator: GameEngineSettingsCoordinator;
  public readonly audioAdapter: AudioPresentationAdapter;
  private readonly playtestTracker = new PlaytestExperienceTracker();
  private readonly hudPublisher = new HudSnapshotPublisher();
  private readonly loadCoordinator = new MissionLoadCoordinator(this.resourceManager);
  private readonly _audioOcclusionRayHit: RayHit = {
    hit: false,
    distance: 0,
    pointX: 0,
    pointY: 0,
    pointZ: 0,
    normalX: 0,
    normalY: 1,
    normalZ: 0,
    collider: null,
  };
  private readonly perfProbe = new EnginePerfProbe();
  private readonly contextLoss = new ContextLossCoordinator();
  private readonly _motionScaleScratch = {
    cameraShakeIntensity: 1,
    reducedMotion: false,
    screenShakeReduction: false,
  };
  private readonly _gameplayPreferencesScratch = {
    holdToAds: true,
    holdToSprint: false,
    holdToCrouch: false,
    autoReloadOnEmpty: true,
    autoSwitchOnEmpty: false,
    showDamageNumbers: false,
  };
  private readonly missionState = new MissionRuntimeState();

  private readonly pbrLibrary: PbrMaterialLibrary;
  private readonly spatialAcoustics: SpatialAcousticEngine;
  private readonly battlefieldVfx: BattlefieldVfxSystem;
  private readonly surfaceDecals: SurfaceDecalManager;
  private readonly impactPresentation: ImpactPresentationService;
  private readonly optionalObjectives: MissionOptionalObjectiveReporter;
  private missionEnhancement: MissionEnhancementHandle | null = null;

  private readonly graphicsCoordinator: GraphicsAdaptiveCoordinator;
  private readonly telemetryPublisher: DebugTelemetryPublisher;
  private readonly worldScenePresenter: WorldScenePresenter;
  private readonly projectilePresenter: ProjectileVisualPresenter;
  private readonly missionLoader: MissionLifecycleLoader;
  private readonly session = new MissionSession();
  private get collisionWorld(): CollisionWorld { return this.world.collisionWorld; }
  private get telemetry(): CombatTelemetryRecorder { return this.world.telemetry; }
  private get ballistics(): BallisticSolver { return this.world.ballistics; }
  private get explosives(): ExplosiveManager { return this.world.explosives; }
  private get player(): PlayerController { return this.world.player; }
  private get weapons(): WeaponSystem { return this.world.weapons; }
  private get enemies(): EnemyManager { return this.world.enemies; }
  private get vehicles(): VehicleManager { return this.world.vehicles; }
  private get sustainment(): SustainmentEconomyManager { return this.world.sustainment; }
  private get combatDamage(): CombatDamageResolver { return this.world.combatDamage; }
  private get cargoLiftManager(): CargoLiftManager { return this.world.cargoLifts; }
  public get simClock(): SimulationClock {
    return this.world.clock;
  }
  public get rng(): SimulationRng {
    return this.world.rng;
  }

  private readonly world: SimulationWorld;

  private lights: SceneLights | null = null;
  private worldData: BuiltWorldData | null = null;
  private missionDirector: MissionDirector | null = null;
  private activeMission: MissionConfig | null = null;
  private activeScope: ResourceScope | null = null;
  private activeEntityScope: ResourceScope | null = null;
  private attemptContext: MissionAttemptContext | null = null;
  private activeCheckpointSnapshot: MissionCheckpointSnapshot | null = null;
  private pendingDefeatPayload: MissionResultPayload | null = null;
  private readonly pointerLockPolicy: PointerLockPausePolicy;
  private readonly downedCoordinator: PlayerDownedCoordinator;
  private readonly actionRouter: GameEngineActionRouter;
  private readonly frameOrchestrator: EngineFrameOrchestrator;
  private readonly deployment: MissionDeploymentBuilder;
  private readonly checkpointRestorer: CheckpointRestorer;
  private readonly _aimAssistForward = new THREE.Vector3();



  /**
   * Composition-root entry point. Construction of every subsystem lives in
   * `src/engine/composition/*`; the facade only holds the assembled result.
   */
  static create(container: HTMLElement): GameEngine {
    return new GameEngine(container);
  }

  /**
   * Wiring order is load-bearing. Field initialisers have already run, and each step reads only the
   * fields assigned above it, so the order of these calls stays identical to the flat body this was
   * split from: resource registration order and listener registration points are observable at
   * runtime even when they are invisible to tests.
   */
  private constructor(container: HTMLElement) {
    const audioSettings = this.stores.audioSettings;

    const rendering = this.buildRenderingStack(container, audioSettings);
    this.assetManager = rendering.assetManager;
    this.renderer = rendering.renderer;
    this.pbrLibrary = rendering.pbrLibrary;
    this.battlefieldVfx = rendering.battlefieldVfx;
    this.surfaceDecals = rendering.surfaceDecals;
    this.spatialAcoustics = rendering.spatialAcoustics;
    this.governor = rendering.governor;
    this.debugRenderer = rendering.debugRenderer;
    this.vfx = rendering.vfx;

    const inputAudio = this.buildInputAudioStack(audioSettings);
    this.audio = inputAudio.audio;
    this.input = inputAudio.input;
    this.pointerLockPolicy = inputAudio.pointerLockPolicy;
    this.attachSpatialAcoustics();

    this.world = this.buildSimulationStack();
    this.worldScenePresenter = this.buildWorldScenePresenter();
    this.projectilePresenter = this.attachPresenters();

    this.wireCombatPorts();
    const presentation = this.buildPresentationServices();
    this.impactPresentation = presentation.impactPresentation;
    this.optionalObjectives = presentation.optionalObjectives;

    this.audioAdapter = this.buildAudioAdapter();
    this.installPerfProbe();
    this.installPortalStateBridge();

    const inputRouting = this.buildInputRoutingStack();
    this.actionRouter = inputRouting.actionRouter;
    this.downedCoordinator = inputRouting.downedCoordinator;

    const frameRuntime = this.createFrameRuntime();
    this.frameOrchestrator = frameRuntime.orchestrator;
    this.loop = frameRuntime.loop;
    this.graphicsCoordinator = frameRuntime.graphicsCoordinator;
    this.telemetryPublisher = frameRuntime.telemetryPublisher;
    this.missionLoader = frameRuntime.missionLoader;
    const application = this.createMissionApplicationServices();
    this.sustainmentService = application.sustainmentService;
    this.interactionService = application.interactionService;
    this.debriefCoordinator = application.debriefCoordinator;
    this.settingsCoordinator = application.settingsCoordinator;
    const recovery = this.createDeploymentServices();
    this.deployment = recovery.deployment;
    this.checkpointRestorer = recovery.checkpointRestorer;
    this.lifecycle.start();
    this.lifecycle.send({ type: 'READY' });

    // Keep the 3D scene cleared and GameLoop idle on opaque menu screens (started when deploying into a mission)
    this.clearWorldState();
    this.resourceManager.recordBaseline();
    this.loop.stop();
    this.registerE2eBridgeIfAllowed();
  }

  private buildRenderingStack(container: HTMLElement, audioSettings: AudioSettings) {
    return createRenderingStack({
      container,
      resources: this.resourceManager,
      graphics: this.stores.settings.graphics,
      audio: audioSettings,
      onContextLost: () => this.contextLoss.handleLost(),
      onContextRestored: () => this.contextLoss.handleRestored(),
    });
  }

  private buildInputAudioStack(audioSettings: AudioSettings) {
    return createInputAudioStack({
      resources: this.resourceManager,
      canvas: this.renderer.renderer.domElement,
      audio: audioSettings,
      inputSettings: this.stores.settings.input,
      ui: this.stores.ui,
      getAudioSettings: () => this.stores.audioSettings,
      updateAudioSettings: (patch) => this.stores.audioSettings.updateAudio(patch),
      pause: () => this.pauseMission(),
      resume: () => this.resumeMission(),
      now: () => performance.now(),
    });
  }

  /**
   * The two stacks are built independently, so the composition root is the only place that owns
   * both instances: attaching here gives the radio-ducking setting its single production owner.
   */
  private attachSpatialAcoustics(): void {
    this.audio.attachSpatialAcoustics(this.spatialAcoustics);
  }

  private buildSimulationStack() {
    return createSimulationStack({
      resources: this.resourceManager,
      scene: this.renderer.scene,
      viewModelScene: this.renderer.viewModelScene,
      audio: this.audio,
      vfx: this.vfx,
    });
  }

  private buildWorldScenePresenter(): WorldScenePresenter {
    return new WorldScenePresenter(this.renderer.viewModelScene);
  }

  /**
   * Hands every simulation manager the render-side presenter it pushes state into. Each presenter is
   * still constructed at the point its manager needs it, because `ResourceManager` records
   * registrations in creation order. Returns the projectile presenter, which the facade owns.
   */
  private attachPresenters(): ProjectileVisualPresenter {
    this.world.weapons.setViewPresenter(this.worldScenePresenter.weaponPresenter);
    // The sniper perception laser is a render object, so the composition root hands the enemy
    // manager a presenter; the manager keeps only the visibility and endpoint decision.
    this.world.enemies.setPerceptionLaserPresenter(
      new PerceptionLaserPresenter(this.renderer.scene, this.resourceManager)
    );
    // Pickup meshes, geometries and materials are render objects: the manager keeps spawn/collect
    // rules and pushes render state here, and this presenter owns the resource registrations.
    this.world.healthPickups.setPresenter(
      new HealthPickupPresenter(this.renderer.scene, this.resourceManager)
    );
    // Projectile meshes, bodies and skins are render objects: the manager keeps flight, homing,
    // collision and detonation, and pushes pose/kind here. Engine-owned, like the pickup presenter.
    const projectilePresenter = new ProjectileVisualPresenter(
      this.renderer.scene,
      this.resourceManager
    );
    this.world.projectiles.setPresenter(projectilePresenter);
    // Same rule for ordnance presentation: the explosive manager keeps placement/fuse/detonation
    // logic and this presenter owns the C4 wireframe, charge meshes, airstrike rings and the
    // strategic-nuke detonation effect (visual + cue).
    this.world.explosives.setVisualPresenter(
      new ExplosiveVisualPresenter(this.renderer.scene, this.resourceManager, this.vfx, this.audio)
    );
    // The charred-wreck material is only drawn once a vehicle dies; this probe compiles its shader
    // program at mission load instead of during combat.
    this.world.vehicles.setPrewarmProbe(new MaterialPrewarmProbe(this.renderer.scene));
    // Operator rigs, the squad root and command beacons are render objects: the squad manager keeps
    // deployment, orders and animation, and builds its visuals through this mission-scoped factory.
    this.world.friendlySquad.setVisualFactoryProvider(
      (resourceManager, scope) => new FriendlySquadVisualPalette(resourceManager, scope)
    );
    return projectilePresenter;
  }

  private wireCombatPorts(): void {
    this.ballistics.perfTimer = () => performance.now();
    this.weapons.setProgressionPort({
      getSaveSnapshot: () => ({
        weaponUpgrades: this.stores.progression.save.weaponUpgrades,
        weaponAttachments: this.stores.progression.save.weaponAttachments,
      }),
      spendRequisition: (cost) => this.stores.progression.spendRequisition(cost),
      getUpgradeLevel: (wId, stat) => this.stores.progression.getUpgradeLevel(wId, stat),
    });
  }

  private buildPresentationServices() {
    const impactPresentation = new ImpactPresentationService({
      collisionWorld: this.collisionWorld,
      chunkManager: this.chunkManager,
      battlefieldVfx: this.battlefieldVfx,
      surfaceDecals: this.surfaceDecals,
      vfx: this.vfx,
      enemies: this.enemies,
      getWorldData: () => this.worldData,
    });
    const optionalObjectives = new MissionOptionalObjectiveReporter({
      getActiveMissionId: () => this.activeMission?.id ?? null,
      encounter: this.encounterDirector,
      addScore: (points) => {
        if (this.missionDirector) this.missionDirector.score += points;
      },
      showAlert: (message, durationSec) => this.missionDirector?.showAlert(message, durationSec),
      showSubtitle: (message, durationSec) =>
        this.missionDirector?.showSubtitle(message, durationSec),
    });
    return { impactPresentation, optionalObjectives };
  }

  private buildAudioAdapter(): AudioPresentationAdapter {
    const combatWiring = createCombatWiringStack({
      systems: this.world,
      audio: this.audio,
      renderer: this.renderer,
      vfx: this.vfx,
      battlefieldVfx: this.battlefieldVfx,
      surfaceDecals: this.surfaceDecals,
      monitor: this.monitor,
      impactPresentation: this.impactPresentation,
      optionalObjectives: this.optionalObjectives,
      occlusionHit: this._audioOcclusionRayHit,
      scheduleCollisionRegionUpdate: (box) => this.missionState.workerBridge?.scheduleCollisionRegionUpdate(
        box.minX,
        box.minZ,
        box.maxX,
        box.maxZ
      ),
      getMissionDirector: () => this.missionDirector,
      getActiveScope: () => this.activeEntityScope ?? this.activeScope,
      getDifficulty: () => this.stores.mission.difficulty,
      getMotionScaleSettings: () => this.getMotionScaleSettings(),
      onHitFeedback: (isHead, killed, dmg, hitKind) => {
        this.stores.session.triggerHit(isHead, killed, dmg, hitKind);
      },
      onKillFeed: (entry) => {
        this.stores.session.pushKillFeed(entry);
      },
      onWeaponKill: (weaponId) => {
        this.missionState.recordWeaponKill(weaponId);
      },
    });
    return combatWiring.audioAdapter;
  }

  private installPerfProbe(): void {
    this.perfProbe.registerWindowApi(
      () => ({
        screen: this.stores.ui.screen,
        missionId: this.activeMission?.id ?? null,
        gpuFrameMs: this.renderer.getGpuFrameMs() ?? 0,
        drawInfo: this.renderer.getDrawInfo(),
        postProcess: this.renderer.getPostProcessState(),
        occludedSpatialAudioCount: this.audio.getOccludedSpatialCount(),
        resourceCounts: (() => {
          const snap = this.resourceManager.getSnapshot();
          return {
            shared: snap.sharedCount,
            mission: snap.missionCount,
            pooled: snap.pooledCount,
            total: snap.sharedCount + snap.missionCount + snap.pooledCount,
          };
        })(),
      }),
      () => {
        if (typeof window === 'undefined') return false;
        const searchParams = new URLSearchParams(window.location?.search ?? '');
        return isEnvDevModeAllowed() && searchParams.get('perfProbe') === '1';
      },
      () => ({
        restartCheckpoint: () => this.restartCheckpoint(),
        startMission: (missionId: number, difficulty: Difficulty = 'normal') =>
          this.startMission(missionId, difficulty),
      })
    );
  }

  private installPortalStateBridge(): void {
    this.cargoLiftManager.onPortalStateChange((u) => {
      this.missionState.workerBridge?.updatePortalState(
        u.portalId,
        u.enabled,
        u.dynamicWaitCostSec,
        u.activeOccupants
      );
    });
  }

  private buildInputRoutingStack() {
    return createInputRoutingStack({
      systems: this.world,
      input: this.input,
      audio: this.audio,
      camera: this.renderer.camera,
      playtestTracker: this.playtestTracker,
      squadDialogue: this.squadDialogue,
      soloDirector: this.soloDirector,
      hudPublisher: this.hudPublisher,
      isScreenPlaying: () => this.stores.ui.screen === 'playing',
      getMissionDirector: () => this.missionDirector,
      getActiveMission: () => this.activeMission,
      getDeploymentMode: () => this.activeDeploymentMode,
      getEntityScope: () => this.activeEntityScope ?? this.activeScope,
      isDeveloperMode: () =>
        isDeveloperModeActiveForSetting(this.stores.settings.developer.devModeEnabled),
      isSandboxAuthorized: () =>
        isDeveloperModeActiveForSetting(this.stores.settings.developer.devModeEnabled) &&
        this.stores.settings.developer.sandboxOrdnanceAuthorized,
      getRequisitionPoints: () => this.stores.progression.save.requisitionPoints,
      spendRequisition: (cost) => this.stores.progression.spendRequisition(cost),
      triggerSoloRecovery: () => this.triggerSoloSelfRecovery(),
      tryContextualInteract: () => this.tryContextualInteract(),
      showAlert: (message, durationSec) => this.missionDirector?.showAlert(message, durationSec),
      issueSquadCommand: (order, source) => {
        this.issueSquadCommand(order, source);
      },
      getHitscanTargets: () => this.combatDamage.collectFrameTargets().hitscanTargets,
      onWeaponDestructibleHit: this.combatDamage.onWeaponApplyDestructionDamage,
      releasePointerLock: () => this.releasePointerLockForDebug(),
      getModifierEffects: () => this.missionState.modifierEffects,
      getCheckpointSnapshot: () => this.activeCheckpointSnapshot,
      onDefeated: () =>
        dispatchMissionDefeat(this.missionDirector, (victory) => this.completeMission(victory)),
    });
  }

  /**
   * Registers the gated browser E2E bridge (`window.__VANGUARD_E2E__`).
   *
   * The gate is `?e2e=1` plus a developer build or a loopback origin; see
   * `shouldExposeEngineTestBridge` for why dev-mode alone cannot reach the preview build Playwright
   * serves. Nothing is added to the engine's public surface: the bridge reads state and calls the
   * existing fixed-step entry point, which keeps its own screen/mission guards.
   */
  private registerE2eBridgeIfAllowed(): void {
    if (typeof window === 'undefined') return;
    const allowed = shouldExposeEngineTestBridge({
      search: window.location?.search,
      hostname: window.location?.hostname,
      devModeAllowed: isEnvDevModeAllowed(),
    });
    if (!allowed) return;
    registerEngineTestBridge(
      createEngineTestBridge({
        world: this.world,
        renderCameraPosition: this.renderer.camera.position,
        fixedDt: this.world.clock.fixedDt,
        stepFixedTick: this.frameOrchestrator.fixedStep,
        getScreen: () => this.stores.ui.screen,
        startMission: (missionId, difficulty, mode) =>
          this.startMission(missionId, difficulty, undefined, mode),
      })
    );
  }

  getInputManager(): InputManager {
    return this.input;
  }

  getGpuCapabilityReport(): GpuCapabilityReport | null {
    return this.graphicsCoordinator.getGpuCapabilityReport();
  }

  reapplyAutoGraphics(): GpuCapabilityReport {
    return this.graphicsCoordinator.reapplyAutoGraphics();
  }

  getQualityTelemetry(): DirectorTelemetrySnapshot {
    return this.graphicsCoordinator.getQualityTelemetry();
  }

  isPointerLockBlocked(): boolean {
    return this.input.isPointerLockBlocked();
  }

  clearAllInputs(): void {
    this.input.clearAllInputs();
  }



  async startMission(
    missionId: number,
    difficulty: Difficulty,
    preferredWeapon?: WeaponId,
    deploymentMode?: DeploymentMode
  ): Promise<void> {
    const mission = getMissionById(missionId);
    const scope: ResourceScope = `mission:${mission.id}`;
    const entityScope: ResourceScope = `mission:${mission.id}:entities`;
    // Abort any prior in-flight load and advance generation before touching world state
    const loadToken = this.loadCoordinator.beginLoad(scope);
    this.audio.unlock();
    this.input.clearAllInputs();
    this.flushPendingDefeatProgression();
    const resolvedMode: DeploymentMode =
      deploymentMode ?? this.stores.mission.getDeploymentModeForMission(mission.id);
    this.activeDeploymentMode = resolvedMode;
    this.simClock.reset(0);
    this.rng.setSeed(1337 + mission.id);
    this.activeOperationRunId = `op_${mission.id}_${++this.operationRunCounter}_${this.rng.nextInt(1, 100000)}`;
    this.stores.mission.setSelectedMission(mission.id);
    this.stores.mission.setDifficulty(difficulty);
    this.stores.mission.setDeploymentMode(resolvedMode, mission.id);

    // Cleanly unload prior diorama or mission before starting next one
    this.unloadCurrentWorld();

    this.activeCheckpointSnapshot = null;
    this.player.resetAcousticState();
    this.attemptContext = {
      missionId: mission.id,
      difficulty,
      cumulativeElapsedSec: 0,
      checkpointDeathsCount: 0,
    };

    const priorScreen = this.stores.ui.screen;
    this.lifecycle.send({ type: 'SELECT_MISSION', missionId: mission.id });
    this.stores.ui.setScreen('loading');
    this.stores.session.resetSession();

    this.activeScope = scope;
    this.activeEntityScope = entityScope;
    this.activeMission = mission;
    const { signal, isStale, generation: myGen } = loadToken;

    try {
      const totalStages = 4;
      this.missionLoader.reportLoadStage(1, totalStages, 'Streaming Terrain & Architecture');
      const [populator] = await Promise.all([
        this.missionLoader.resolvePopulator(mission.mapId, signal),
        this.assetManager.prewarmPatternsOffThread(undefined, signal),
      ]);
      if (isStale()) throw new DOMException('Load cancelled', 'AbortError');
      await this.missionLoader.yieldToFrame();
      if (isStale()) throw new DOMException('Load cancelled', 'AbortError');

      this.missionLoader.reportLoadStage(2, totalStages, 'Building Vertical Structures & Collision BVH');
      await this.populateWorldArchitectureStepAsync(mission, difficulty, scope, populator, signal);
      if (isStale()) throw new DOMException('Load cancelled', 'AbortError');
      await this.missionLoader.yieldToFrame();
      if (isStale()) throw new DOMException('Load cancelled', 'AbortError');

      this.missionLoader.reportLoadStage(3, totalStages, 'Deploying Squad, Vehicles & Navigation Grid');
      this.populateEntitiesAndPlayerStep(mission, difficulty, entityScope, preferredWeapon);
      if (isStale()) throw new DOMException('Load cancelled', 'AbortError');
      await this.missionLoader.yieldToFrame();
      if (isStale()) throw new DOMException('Load cancelled', 'AbortError');

      this.missionLoader.reportLoadStage(4, totalStages, 'Compiling Shaders & Spatial Acoustics');
      this.lifecycle.send({ type: 'ASSETS_LOADED' });
      await this.missionLoader.prewarmCombatShadersAsync(signal);
      if (isStale()) throw new DOMException('Load cancelled', 'AbortError');
      this.finalizeMissionLoadStep(mission, difficulty, undefined, true);

      this.lifecycle.send({ type: 'WORLD_READY' });
      this.audio.startMissionAmbienceAndMusic();
      this.pointerLockPolicy.setSuppressNextAutoPause(false);
      this.stores.ui.setDebugSimPaused(false);
      this.loop.setPaused(false);
      this.loop.start();
      this.stores.ui.setScreen('playing');
      if (!(this.stores.ui.combatDebugOpen && !this.stores.ui.combatDebugCollapsed)) {
        this.requestPointerLock();
      }
      this.publishHudSnapshot();
    } catch (err) {
      // Never clobber a newer startMission() call if this load was superseded by a newer generation!
      if (!this.loadCoordinator.isCurrentGeneration(myGen)) {
        return;
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        const cancelScreen =
          priorScreen === 'campaign' || priorScreen === 'title' ? priorScreen : 'campaign';
        this.unloadToMenu(cancelScreen);
        return;
      }
      this.lifecycle.send({
        type: 'LOAD_FAILED',
        message: err instanceof Error ? err.message : 'Mission initialization failed',
      });
      this.unloadToMenu();
      this.stores.ui.showToast('Deployment Failed', 'Returned safely to tactical HQ.', 'error');
    }
  }

  private flushPendingDefeatProgression(): void {
    if (!this.pendingDefeatPayload) return;
    this.stores.progression.recordMissionResult(this.pendingDefeatPayload);
    this.pendingDefeatPayload = null;
  }

  private captureCheckpointSnapshot(): MissionCheckpointSnapshot | null {
    if (!this.activeMission || !this.missionDirector) return null;
    const snapshot = this.session.captureSnapshot({
      mission: this.activeMission,
      difficulty: this.stores.mission.difficulty,
      missionDirector: this.missionDirector,
      player: this.player,
      weapons: this.weapons,
      enemies: this.enemies,
      airCombat: this.world.airCombat,
      ballistics: this.ballistics,
      explosives: this.explosives,
      sustainment: this.sustainment,
      friendlySquad: this.world.friendlySquad,
      disableCheckpoints: this.missionState.modifierEffects.disableCheckpoints,
      simClock: this.simClock,
      rng: this.rng,
    });
    if (snapshot) {
      snapshot.weaponKillsAtCheckpoint = { ...this.missionState.weaponKills };
    }
    this.activeCheckpointSnapshot = snapshot;
    return snapshot;
  }

  private populateMissionWorld(
    mission: MissionConfig,
    difficulty: Difficulty,
    scope: ResourceScope,
    preferredWeapon?: WeaponId,
    restoredCheckpoint?: MissionCheckpointSnapshot
  ): void {
    const entityScope: ResourceScope = `mission:${mission.id}:entities`;
    this.activeEntityScope = entityScope;
    const populator = this.missionLoader.getCachedPopulator(mission.mapId);
    this.populateWorldArchitectureStep(mission, difficulty, scope, populator);
    this.populateEntitiesAndPlayerStep(
      mission,
      difficulty,
      entityScope,
      preferredWeapon,
      restoredCheckpoint
    );
    this.finalizeMissionLoadStep(mission, difficulty, restoredCheckpoint);
  }

  private populateWorldArchitectureStep(
    mission: MissionConfig,
    difficulty: Difficulty,
    scope: ResourceScope,
    populator: MapPopulator
  ): void {
    if (!this.attemptContext || this.attemptContext.missionId !== mission.id) {
      this.attemptContext = {
        missionId: mission.id,
        difficulty,
        cumulativeElapsedSec: 0,
        checkpointDeathsCount: 0,
      };
    }

    this.missionEnhancement?.dispose();
    const res = this.missionLoader.populateWorldArchitecture(mission, difficulty, scope, populator);
    this.lights = res.lights;
    this.worldData = res.worldData;
    this.missionEnhancement = res.missionEnhancement;
  }

  private async populateWorldArchitectureStepAsync(
    mission: MissionConfig,
    difficulty: Difficulty,
    scope: ResourceScope,
    populator: MapPopulator,
    signal?: AbortSignal
  ): Promise<void> {
    if (!this.attemptContext || this.attemptContext.missionId !== mission.id) {
      this.attemptContext = {
        missionId: mission.id,
        difficulty,
        cumulativeElapsedSec: 0,
        checkpointDeathsCount: 0,
      };
    }

    this.missionEnhancement?.dispose();
    const res = await this.missionLoader.populateWorldArchitectureAsync(
      mission,
      difficulty,
      scope,
      populator,
      signal
    );
    this.lights = res.lights;
    this.worldData = res.worldData;
    this.missionEnhancement = res.missionEnhancement;
  }

  private populateEntitiesAndPlayerStep(
    mission: MissionConfig,
    difficulty: Difficulty,
    scope: ResourceScope,
    preferredWeapon?: WeaponId,
    restoredCheckpoint?: MissionCheckpointSnapshot
  ): void {
    this.deployment.deployEntitiesAndPlayer(
      mission,
      difficulty,
      scope,
      preferredWeapon,
      restoredCheckpoint
    );
  }

  private finalizeMissionLoadStep(
    mission: MissionConfig,
    difficulty: Difficulty,
    restoredCheckpoint?: MissionCheckpointSnapshot,
    skipShaderPrewarm = false
  ): void {
    this.player.snapInterpolation();
    // Align the camera with the spawned player before Frame 0. dt = 0 so no rig state decays here.
    // Without this the first render draws `prevCameraPose`, which is the origin on a fresh mission
    // and the previous mission's final pose after a restart.
    const weaponCfg = this.weapons.getActiveState().config;
    this.player.syncCamera(
      this.world.camera,
      this.world.baseFov,
      weaponCfg.adsFov,
      this.weapons.isAds,
      0
    );
    this.world.seedCameraPose();

    this.missionDirector = new MissionDirector(
      mission,
      difficulty,
      this.attemptContext!,
      restoredCheckpoint,
      () => {
        if (!this.missionState.modifierEffects.disableCheckpoints) {
          this.captureCheckpointSnapshot();
          this.missionDirector?.showAlert('CHECKPOINT SAVED', 2.4);
        }
      }
    );
    if (!restoredCheckpoint && !this.missionState.modifierEffects.disableCheckpoints) {
      this.captureCheckpointSnapshot();
    }

    // A new mission starts with no dispatched completion, whatever the previous one ended in.
    this.frameOrchestrator.reset();
    this.debriefCoordinator.resetCompletionState();

    // PERF-01 & AUD-02: Prewarm decal/destruction/vehicle/projectile shaders and register CSM during load
    if (!skipShaderPrewarm) {
      this.missionLoader.prewarmCombatShaders();
    }
  }

  getLifecycleState(): string {
    return String(this.lifecycle.getSnapshot().value);
  }

  cancelLoad(): void {
    this.loadCoordinator.invalidateActiveLoad();
    this.lifecycle.send({ type: 'CANCEL_LOAD' });
    this.unloadToMenu();
  }

  public get music(): MusicCommandPort {
    if (!this._musicPort) {
      this._musicPort = this.audioAdapter.createMusicCommandPort();
    }
    return this._musicPort;
  }

  public pause(): void {
    this.pauseMission();
  }

  public resume(): void {
    this.resumeMission();
  }

  public requestReload(): void {
    this.actionRouter.requestReload();
  }

  public setAds(active: boolean): void {
    this.actionRouter.setAds(active);
  }

  public fireOnce(): void {
    this.actionRouter.fireOnce();
  }

  pauseMission(): void {
    if (this.stores.ui.screen !== 'playing') return;
    this.pointerLockPolicy.setSuppressNextAutoPause(false);
    this.stores.ui.setDebugSimPaused(false);
    this.input.exitPointerLock();
    this.input.clearAllInputs();
    this.loop.setPaused(true);
    this.loop.stop();
    this.lifecycle.send({ type: 'PAUSE' });
    this.stores.ui.setScreen('paused');
  }

  resumeMission(): void {
    if (this.stores.ui.screen !== 'paused') return;
    this.audio.resume();
    this.audio.unlock();
    this.pointerLockPolicy.setSuppressNextAutoPause(false);
    this.stores.ui.setDebugSimPaused(false);
    this.loop.setPaused(false);
    this.loop.start();
    this.lifecycle.send({ type: 'RESUME' });
    this.stores.ui.setScreen('playing');
    if (!(this.stores.ui.combatDebugOpen && !this.stores.ui.combatDebugCollapsed)) {
      this.requestPointerLock();
    }
  }

  restartCheckpoint(): void {
    this.checkpointRestorer.restart();
  }

  abortToMenu(targetScreen: 'title' | 'campaign' = 'campaign'): void {
    this.flushPendingDefeatProgression();
    this.attemptContext = null;
    this.activeCheckpointSnapshot = null;
    this.pointerLockPolicy.setSuppressNextAutoPause(false);
    this.stores.ui.setDebugSimPaused(false);
    this.input.exitPointerLock();
    this.unloadToMenu(targetScreen);
  }

  requestPointerLock(): void {
    const touchOverride = this.stores.ui.touchHudOverride;
    const touchMode = this.stores.settings.input.touchMode;
    const isCoarse =
      typeof window !== 'undefined' &&
      Boolean(
        window.matchMedia?.('(pointer: coarse)')?.matches ||
          (typeof navigator !== 'undefined' &&
            navigator.maxTouchPoints > 0 &&
            Math.max(window.innerWidth, window.innerHeight) <= 1366)
      );
    const touchActive =
      touchOverride !== null ? touchOverride : touchMode === 'always_on' ? true : touchMode === 'always_off' ? false : isCoarse;
    if (touchActive) return;

    this.pointerLockPolicy.setSuppressNextAutoPause(false);
    this.input.requestPointerLock(this.renderer.renderer.domElement);
  }

  releasePointerLockForDebug(): void {
    if (this.input.isPointerLocked() || Boolean(document.pointerLockElement)) {
      this.pointerLockPolicy.setSuppressNextAutoPause(true);
      this.input.exitPointerLock();
    }
  }

  resize(): void {
    this.renderer.resize();
  }

  playUiSound(): void {
    this.audio.unlock();
    this.audio.play2D('ui_click', 3, 0.35);
  }

  private unloadToMenu(targetScreen: 'title' | 'campaign' = 'title'): void {
    this.loadCoordinator.invalidateActiveLoad();
    this.input.clearAllInputs();
    this.unloadCurrentWorld();
    const curState = this.lifecycle.getSnapshot().value;
    if (curState === 'error') {
      this.lifecycle.send({ type: 'RECOVER' });
    } else if (curState !== 'menu') {
      this.lifecycle.send({ type: 'UNLOAD' });
    }
    this.lifecycle.send({ type: 'UNLOADED' });
    this.loop.setPaused(true);
    this.loop.stop();
    this.stores.ui.setScreen(targetScreen);
  }

  private unloadCurrentWorld(): void {
    this.audio.stopMissionLoops();
    this.missionState.workerBridge?.dispose();
    this.missionState.workerBridge = null;
    this.clearWorldState();
    this.resourceManager.recordPostUnloadAudit();
  }

  private clearWorldState(): void {
    this.session.clearSession(this.world, () => {
      this.vfx.resetAll();
      this.battlefieldVfx.clearAll();
      this.battlefieldVfx.clearIndoorShelters();
      this.surfaceDecals.clearMissionDecals();
      this.missionEnhancement?.dispose();
      this.missionEnhancement = null;
      this.pbrLibrary.clearMissionMaterials();
      this.enemies.setCargoLiftManager(null);
      this.enemies.setWorkerBridge(null);
      this.vehicles.forceExitIfOccupied(this.player, this.collisionWorld);
      // The squad is world-owned, so mission unload must not dispose it: `world.reset()` (inside
      // `session.clearSession`) already removed its runtime and visual group. Disposing it here
      // disposed an application-lifetime manager that the next deploy reuses.
      this.latestSquadHudSummary = undefined;
      this.chunkManager.clear(this.renderer.scene);
      this.renderer.setSuppressionVignette(0);
      this.rulesEngine.reset();
      this.hudPublisher.reset();
      this.telemetryPublisher.reset();

      this.resourceManager.unloadScope('mission:lights');
      this.resourceManager.unloadScope('mission:audio');
      this.resourceManager.unloadScope('mission:0');
      this.resourceManager.unloadScope('mission:diorama');
      this.resourceManager.unloadScope('mission:world');
      if (this.activeEntityScope) {
        this.resourceManager.unloadScope(this.activeEntityScope);
        this.activeEntityScope = null;
      }
      if (this.activeScope) {
        this.resourceManager.unloadScope(this.activeScope);
        this.activeScope = null;
      }
      this.lights = null;
      this.worldData = null;
      this.missionDirector = null;
      this.activeMission = null;
      this.downedCoordinator.reset();
      this.hudPublisher.publishDownedState(null, 0, true);
    });
  }

  private onSampleInput = (): void => {
    this.frameOrchestrator.sampleInput();
  };

  /**
   * Triggers the limited 1-charge Solo Operator emergency trauma self-recovery while downed.
   */
  public triggerSoloSelfRecovery(): boolean {
    return this.sustainmentService.triggerSoloSelfRecovery();
  }

  /**
   * TRN-37 Public Squad Command Entry Point (used by Desktop Hold-Q Radial, F1-F4 Quick Keys,
   * Tactical Map Pings, and Mobile Thumb-Safe Command Strip).
   */
  public issueSquadCommand(
    order: SquadOrderType,
    source: SquadCommandSource,
    operatorId?: string | null,
    explicitWorldPos?: { x: number; y: number; z: number } | null
  ): boolean {
    return this.actionRouter.issueSquadCommand(order, source, operatorId, explicitWorldPos);
  }

  private emitSquadDialogue(input: DialogueTriggerInput): void {
    this.actionRouter.emitSquadDialogue(input);
  }

  /**
   * TRN-38 Field Armory Weapon Swap at designated Sustainment Stations.
   */
  public swapFieldWeapon(replaceSlotIndex: number, nextWeaponId: WeaponId): { ok: boolean; message: string } {
    return this.interactionService.swapFieldWeapon(replaceSlotIndex, nextWeaponId);
  }

  private isPlayerNearSupplySwapStation(): boolean {
    return this.interactionService.isPlayerNearSupplySwapStation();
  }

  private buildSustainmentContext(): SustainmentContext {
    return this.sustainmentService.buildSustainmentContext();
  }

  private tryContextualInteract(): boolean {
    return this.interactionService.tryContextualInteract();
  }

  private getMotionScaleSettings(): MotionScaleSettings {
    const s = this.stores.settings;
    const scratch = this._motionScaleScratch;
    scratch.cameraShakeIntensity = s.gameplay?.cameraShakeIntensity ?? 1.0;
    scratch.reducedMotion = Boolean(s.accessibility?.reducedMotion);
    scratch.screenShakeReduction = Boolean(s.accessibility?.screenShakeReduction);
    return scratch;
  }

  /**
   * Allocation-free read of the gameplay control preferences, same shape as getMotionScaleSettings.
   * The scratch object is reused every fixed step; gameplay never sees settingsStore.
   */
  private getGameplayPreferences(): GameplayPreferences {
    const gameplay = this.stores.settings.gameplay;
    const scratch = this._gameplayPreferencesScratch;
    scratch.holdToAds = gameplay?.holdToAds ?? DEFAULT_GAMEPLAY_PREFERENCES.holdToAds;
    scratch.holdToSprint = gameplay?.holdToSprint ?? DEFAULT_GAMEPLAY_PREFERENCES.holdToSprint;
    scratch.holdToCrouch = gameplay?.holdToCrouch ?? DEFAULT_GAMEPLAY_PREFERENCES.holdToCrouch;
    scratch.autoReloadOnEmpty =
      gameplay?.autoReloadOnEmpty ?? DEFAULT_GAMEPLAY_PREFERENCES.autoReloadOnEmpty;
    scratch.autoSwitchOnEmpty =
      gameplay?.autoSwitchOnEmpty ?? DEFAULT_GAMEPLAY_PREFERENCES.autoSwitchOnEmpty;
    scratch.showDamageNumbers =
      gameplay?.showDamageNumbers ?? DEFAULT_GAMEPLAY_PREFERENCES.showDamageNumbers;
    return scratch;
  }

  private onFixedStep = (dt: number): void => {
    this.frameOrchestrator.fixedStep(dt);
  };

  private onEndSubstep = (): void => {
    this.frameOrchestrator.endSubstep();
  };

  private onEndSubsteps = (): void => {
    this.frameOrchestrator.endSubsteps();
  };

  private onScheduleAI = (dt: number): void => {
    this.frameOrchestrator.scheduleAI(dt);
  };

  private onUpdateVfx = (dt: number): void => {
    this.frameOrchestrator.updateAnimationAndVfx(dt);
  };

  private onUpdateAudio = (): void => {
    this.frameOrchestrator.updateAudio();
  };

  private onRender = (dt = 1 / 60, alpha = 1): void => {
    this.frameOrchestrator.render(dt, alpha);
  };

  private onFrameMeasured = (frameMs: number, rawDt = 1 / 60): void => {
    this.frameOrchestrator.onFrameMeasured(frameMs, rawDt);
  };

  /**
   * Frame-error sink owned by the composition root, so the loop needs no global hook. The loop keeps
   * running; this only makes the fault visible instead of letting it escape requestAnimationFrame
   * uncaught and vanish. Reporting is already rate-limited by the loop.
   */
  private onFrameError = (error: unknown): void => {
    if (typeof console !== 'undefined' && typeof console.error === 'function') {
      console.error('[GameLoop] frame error', error);
    }
  };

  private computeTouchAimFrictionScale(): number {
    const inputSettings = this.stores.settings.input;
    if (!inputSettings.mobileAimAssist) return 1.0;
    if (this.hudPublisher.resolveEffectiveDevice(this.input) !== 'touch') return 1.0;
    this.renderer.camera.getWorldDirection(this._aimAssistForward);
    return computeTouchAimFrictionScale({
      aimAssistEnabled: true,
      aimAssistStrength: inputSettings.mobileAimAssistStrength ?? 0.35,
      isTouchDevice: true,
      cameraPos: this.renderer.camera.position,
      cameraForward: this._aimAssistForward,
      units: this.enemies.getUnits(),
    });
  }

  private publishHudSnapshot = (): void => {
    this.frameOrchestrator.publishHudSnapshot();
  };

  private completeMission(victory: boolean): void {
    this.debriefCoordinator.completeMission(victory);
  }

  getWeaponCatalogItem(id: WeaponId) {
    return WEAPON_BY_ID[id];
  }

  dispose(): void {
    unregisterEngineTestBridge();
    this.loop.stop();
    this.lifecycle.stop();
    this.unloadCurrentWorld();
    this.battlefieldVfx.dispose();
    this.surfaceDecals.dispose();
    this.pbrLibrary.dispose();
    this.spatialAcoustics.dispose();
    this.debugRenderer.setVisible(false);
    // The world owns every simulation system it constructed (squad, weapons, explosives, vehicles,
    // cargo lifts, destruction) and disposes only those. The scene, resource manager, audio and VFX
    // it received stay engine-owned and are disposed below, in parent-after-child order.
    this.world.dispose();
    // Engine-owned presentation of the world's projectiles: dropped before the renderer and the
    // resource manager tear down the scene and the shared GPU resources.
    this.projectilePresenter.dispose();
    this.settingsCoordinator.dispose();
    this.audio.dispose();
    this.assetManager.dispose();
    this.renderer.dispose();
    this.resourceManager.disposeAll();
    this.stores.dispose();
  }

  private createFrameRuntime() {
    const orchestrator = new EngineFrameOrchestrator({
      systems: this.world,
      world: this.world,
      renderer: this.renderer,
      resources: this.resourceManager,
      audio: this.audio,
      input: this.input,
      vfx: this.vfx,
      battlefieldVfx: this.battlefieldVfx,
      surfaceDecals: this.surfaceDecals,
      chunkManager: this.chunkManager,
      governor: this.governor,
      monitor: this.monitor,
      hudPublisher: this.hudPublisher,
      getTelemetryPublisher: () => this.telemetryPublisher,
      perfProbe: this.perfProbe,
      downedCoordinator: this.downedCoordinator,
      playtestTracker: this.playtestTracker,
      squadDialogue: this.squadDialogue,
      encounterDirector: this.encounterDirector,
      soloDirector: this.soloDirector,
      debugRenderer: this.debugRenderer,
      getGraphicsCoordinator: () => this.graphicsCoordinator,
      getScreen: () => this.stores.ui.screen,
      getSettings: () => this.stores.settings,
      getMissionDirector: () => this.missionDirector,
      getActiveMission: () => this.activeMission,
      getActiveModifiers: () => this.missionState.modifiers,
      getDeploymentMode: () => this.activeDeploymentMode,
      getLights: () => this.lights,
      getWorldData: () => this.worldData,
      getMissionEnhancement: () => this.missionEnhancement,
      sampleInput: () => this.actionRouter.routeSampleInput(),
      getActiveScope: () => this.activeEntityScope ?? this.activeScope,
      getWorkerBridge: () => this.missionState.workerBridge,
      pushKillFeed: (entry) => this.stores.session.pushKillFeed(entry),
      buildSustainmentContext: () => this.buildSustainmentContext(),
      isPlayerNearSupplySwapStation: () => this.isPlayerNearSupplySwapStation(),
      getMotionScaleSettings: () => this.getMotionScaleSettings(),
      getGameplayPreferences: () => this.getGameplayPreferences(),
      getLatestSquadHudSummary: () => this.latestSquadHudSummary,
      getTouchAimFrictionScale: () => this.computeTouchAimFrictionScale(),
      completeMission: (victory) => this.completeMission(victory),
    });

    const frame = createFrameStack({
      callbacks: {
        sampleInput: this.onSampleInput,
        fixedStep: this.onFixedStep,
        endSubstep: this.onEndSubstep,
        scheduleAI: this.onScheduleAI,
        endSubsteps: this.onEndSubsteps,
        updateAnimationAndVfx: this.onUpdateVfx,
        updateAudio: this.onUpdateAudio,
        render: this.onRender,
        publishUiSnapshot: this.publishHudSnapshot,
        onFrameMeasured: this.onFrameMeasured,
        onFrameError: this.onFrameError,
      },
      systems: this.world,
      renderer: this.renderer,
      resources: this.resourceManager,
      assetManager: this.assetManager,
      governor: this.governor,
      pbrLibrary: this.pbrLibrary,
      spatialAcoustics: this.spatialAcoustics,
      battlefieldVfx: this.battlefieldVfx,
      surfaceDecals: this.surfaceDecals,
      vfx: this.vfx,
      debugRenderer: this.debugRenderer,
      monitor: this.monitor,
      rulesEngine: this.rulesEngine,
      chunkManager: this.chunkManager,
      input: this.input,
      audio: this.audio,
      contextLoss: this.contextLoss,
      getGraphics: () => this.stores.settings.graphics,
      ui: this.stores.ui,
      markTexturesNeedUpdate: () => {
        this.assetManager.markTexturesNeedUpdate();
        this.pbrLibrary.markTexturesNeedUpdate();
        this.surfaceDecals.markTexturesNeedUpdate();
        this.battlefieldVfx.markTexturesNeedUpdate();
        this.vfx.markTexturesNeedUpdate();
      },
      getLights: () => this.lights,
      setLoadProgress: (progress) => this.stores.session.setLoadProgress(progress),
    });
    const loop = frame.loop;
    const graphicsCoordinator = frame.graphicsCoordinator;
    const telemetryPublisher = frame.telemetryPublisher;
    const missionLoader = frame.missionLoader;

    return { orchestrator, loop, graphicsCoordinator, telemetryPublisher, missionLoader };
  }

  private createMissionApplicationServices() {
    const missionRuntime = createMissionRuntimeStack({
      systems: this.world,
      encounterDirector: this.encounterDirector,
      audio: this.audio,
      renderer: this.renderer,
      hudPublisher: this.hudPublisher,
      soloDirector: this.soloDirector,
      playtestTracker: this.playtestTracker,
      vfx: this.vfx,
      loop: this.loop,
      input: this.input,
      graphicsCoordinator: this.graphicsCoordinator,
      spatialAcoustics: this.spatialAcoustics,
      resources: this.resourceManager,
      getActiveMission: () => this.activeMission,
      getMissionDirector: () => this.missionDirector,
      getWorldData: () => this.worldData,
      getDeploymentMode: () => this.activeDeploymentMode,
      getDifficulty: () => this.stores.mission.difficulty,
      getActiveModifierEffects: () => this.missionState.modifierEffects,
      getActiveModifiers: () => this.missionState.modifiers,
      getActiveOperationRunId: () => this.activeOperationRunId,
      getWeaponKillsMap: () => this.missionState.weaponKills,
      getAttemptContext: () => this.attemptContext,
      getActiveCheckpointSnapshot: () => this.activeCheckpointSnapshot,
      isDownedActive: () => this.downedCoordinator.isDowned,
      setDownedActive: (d) => {
        this.downedCoordinator.forceState(d, this.downedCoordinator.timerSec);
      },
      setDownedTimerSec: (t) => {
        this.downedCoordinator.forceState(this.downedCoordinator.isDowned, t);
      },
      setPendingDefeatPayload: (p) => {
        this.pendingDefeatPayload = p;
      },
      publishHudSnapshot: () => this.publishHudSnapshot(),
      sendMissionEndedLifecycle: () => {
        this.lifecycle.send({ type: 'MISSION_ENDED' });
      },
      releasePointerLock: () => {
        this.releasePointerLockForDebug();
      },
      requestPointerLock: () => {
        this.requestPointerLock();
      },
      pauseMission: () => {
        this.pauseMission();
      },
      setBaseFov: (fov) => {
        this.world.setBaseFov(fov);
      },
    });
    const sustainmentService = missionRuntime.sustainmentService;
    const interactionService = missionRuntime.interactionService;
    const debriefCoordinator = missionRuntime.debriefCoordinator;
    const settingsCoordinator = missionRuntime.settingsCoordinator;
    return { sustainmentService, interactionService, debriefCoordinator, settingsCoordinator };
  }

  private createDeploymentServices() {
    const deployment = new MissionDeploymentBuilder({
      systems: this.world,
      state: this.missionState,
      rng: this.rng,
      renderer: this.renderer,
      resources: this.resourceManager,
      missionLoader: this.missionLoader,
      monitor: this.monitor,
      rulesEngine: this.rulesEngine,
      downedCoordinator: this.downedCoordinator,
      hudPublisher: this.hudPublisher,
      playtestTracker: this.playtestTracker,
      squadDialogue: this.squadDialogue,
      soloDirector: this.soloDirector,
      encounterDirector: this.encounterDirector,
      resetActionRouter: () => this.actionRouter.reset(),
      resetFrameState: () => this.frameOrchestrator.reset(),
      emitSquadDialogue: (input) => this.emitSquadDialogue(input),
      clearSquadHudSummary: () => {
        this.latestSquadHudSummary = undefined;
      },
      clearSuppressorFlag: () => {
        this.friendlySuppressorActiveThisTick = false;
      },
      getWorldData: () => this.worldData,
      getActiveScope: () => this.activeScope,
      getDeploymentMode: () => this.activeDeploymentMode,
      world: this.world,
      getBaseFov: () => this.stores.settings.graphics.fov,
      getSustainmentContext: () => this.sustainmentService.buildSustainmentContext(),
      getProgressionSave: () => this.stores.progression.save,
      getReplayMode: () => this.stores.mission.replayMode,
    });

    const checkpointRestorer = new CheckpointRestorer({
      systems: this.world,
      state: this.missionState,
      mission: {
        getActiveMission: () => this.activeMission,
        getAttemptContext: () => this.attemptContext,
        getCheckpointSnapshot: () => this.activeCheckpointSnapshot,
        getActiveScope: () => this.activeScope,
        getActiveEntityScope: () => this.activeEntityScope,
        restoreMissionState: (input) => {
          this.activeMission = input.mission;
          this.attemptContext = input.attemptContext;
          this.activeCheckpointSnapshot = input.checkpointSnapshot;
          this.activeScope = input.scope;
          this.activeEntityScope = input.entityScope;
        },
        clearPendingDefeatPayload: () => {
          this.pendingDefeatPayload = null;
        },
        clearSquadHudSummary: () => {
          this.latestSquadHudSummary = undefined;
        },
      },
      session: this.session,
      loadCoordinator: this.loadCoordinator,
      audio: this.audio,
      input: this.input,
      loop: this.loop,
      pointerLockPolicy: this.pointerLockPolicy,
      renderer: this.renderer,
      resources: this.resourceManager,
      vfx: this.vfx,
      battlefieldVfx: this.battlefieldVfx,
      surfaceDecals: this.surfaceDecals,
      rulesEngine: this.rulesEngine,
      simClock: this.simClock,
      rng: this.rng,
      telemetry: this.telemetry,
      telemetryPublisher: this.telemetryPublisher,
      hudPublisher: this.hudPublisher,
      downedCoordinator: this.downedCoordinator,
      playtestTracker: this.playtestTracker,
      getDifficulty: () => this.stores.mission.difficulty,
      getWorldData: () => this.worldData,
      resetSessionStore: () => this.stores.session.resetSession(),
      sendRestartLifecycle: () => {
        this.lifecycle.send({ type: 'RESTART_MISSION' });
      },
      setDebugSimPaused: (paused) => this.stores.ui.setDebugSimPaused(paused),
      setScreen: (screen) => this.stores.ui.setScreen(screen),
      isCombatDebugExpanded: () =>
        this.stores.ui.combatDebugOpen && !this.stores.ui.combatDebugCollapsed,
      requestPointerLock: () => this.requestPointerLock(),
      publishHudSnapshot: () => this.publishHudSnapshot(),
      repopulateEntitiesAndPlayer: (mission, difficulty, entityScope, preferredWeapon, snapshot) =>
        this.populateEntitiesAndPlayerStep(
          mission,
          difficulty,
          entityScope,
          preferredWeapon,
          snapshot
        ),
      finalizeMissionLoad: (mission, difficulty, snapshot) =>
        this.finalizeMissionLoadStep(mission, difficulty, snapshot, true),
      rebuildMissionWorld: (mission, difficulty, scope, preferredWeapon, snapshot) =>
        this.populateMissionWorld(mission, difficulty, scope, preferredWeapon, snapshot),
      clearWorldState: () => this.clearWorldState(),
    });

    return { deployment, checkpointRestorer };
  }
}
