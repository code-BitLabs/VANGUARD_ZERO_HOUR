import * as THREE from 'three';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import type { IResettable } from '@/src/core/contracts/IResettable';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { DestructionSystem } from '@/src/world/DestructionSystem';
import { AirCombatManager } from '@/src/gameplay/vehicles/AirCombatManager';
import { BallisticSolver } from '@/src/gameplay/combat/BallisticSolver';
import { CombatDamageResolver } from '@/src/gameplay/combat/CombatDamageResolver';
import { CombatEngagementCoordinator } from '@/src/gameplay/combat/CombatEngagementCoordinator';
import { CombatFeedbackDirector } from '@/src/gameplay/combat/CombatFeedbackDirector';
import { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import { EnemyManager } from '@/src/gameplay/ai/EnemyManager';
import { ExplosiveManager } from '@/src/gameplay/combat/ExplosiveManager';
import { FriendlySquadManager, SquadEnemyReadView, SquadHudSummary } from '@/src/gameplay/squad/FriendlySquadManager';
import type { SquadVehicleSeatView } from '@/src/gameplay/squad/SquadTypes';
import type { SquadIntentValidationContext } from '@/src/gameplay/squad/SquadIntentRouter';
import { SOLID_OBSTRUCTION_MASK } from '@/src/gameplay/combat/BallisticSolver';
import type { RayHit } from '@/src/physics/CollisionWorld';
import { CargoLiftManager, type CargoLiftOccupantProxy } from '@/src/gameplay/interactables/CargoLiftManager';
import { HealthPickupManager } from '@/src/gameplay/interactables/HealthPickupManager';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { ProjectileManager } from '@/src/gameplay/combat/ProjectileManager';
import { SustainmentEconomyManager } from '@/src/gameplay/interactables/SustainmentEconomyManager';
import { TacticalGuidanceSystem } from '@/src/gameplay/interactables/TacticalGuidanceSystem';
import { VehicleManager } from '@/src/gameplay/vehicles/VehicleManager';
import { WeaponSystem } from '@/src/gameplay/weapons/WeaponSystem';
import { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import {
  EncounterDirector,
  type ReinforcementWaveSpec,
} from '@/src/gameplay/missions/EncounterDirector';
import { SoloEncounterDirector } from '@/src/gameplay/missions/SoloEncounterDirector';
import type { AirUnitType, MissionConfig } from '@/src/schemas/mission.schema';
import { VFXPool } from '@/src/effects/VFXPool';
import { PresentationCueBuffer } from './PresentationCueBuffer';
import { SimulationClock } from './SimulationClock';
import { SimulationProbeCounters } from './SimulationProbeCounters';
import { SimulationRng } from './SimulationRng';
import { InputActionRouter, InputFrameQueryAdapter } from './InputActionRouter';
import type { InputQueryPort } from '../contracts/GameplayPorts';
import type {
  PlayerInputFrame,
  SimulationWorldConfig,
} from '../contracts/SimulationContracts';
import type { WorkerBridge } from '@/src/workers/WorkerBridge';
import type { FriendlyFireRequest } from '@/src/gameplay/squad/SquadTypes';
import type { DeploymentMode } from '@/src/schemas/campaign.schema';
import type { Difficulty } from '@/src/schemas/common.schema';
import type { SustainmentContext, SustainmentVehicleTarget } from '../interactables/SustainmentTypes';
import type { VehicleEntity } from '../vehicles/VehicleManager';

/**
 * Pose of the authoritative camera after a fixed tick.
 *
 * Structurally identical to `CameraPoseSnapshot` in `src/engine/frame/applyCameraPose`, declared here
 * because gameplay must not import the engine layer; the renderer consumes this read-only.
 */
export interface SimulationCameraPose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  fov: number;
}

export interface SimulationWorldDeps {
  /**
   * Presentation deps are required. The composition root (`createSimulationStack`) builds the
   * simulation camera and supplies the render scenes, so a caller can never silently create a
   * parallel stack of its own. `camera` is the simulation's own camera — never `renderer.camera`.
   */
  readonly scene: THREE.Scene;
  readonly viewModelScene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly resourceManager?: ResourceManager;
  readonly audio?: AudioManager;
  readonly vfx?: VFXPool;
  readonly cueBuffer?: PresentationCueBuffer;
  readonly rng?: SimulationRng;
  readonly clock?: SimulationClock;
  readonly collisionWorld?: CollisionWorld;
  readonly workerBridge?: WorkerBridge;
  readonly destruction?: DestructionSystem;
  readonly coverNodes?: THREE.Vector3[];
  readonly roadWaypoints?: THREE.Vector3[];
}

/** Everything a mission deployment must supply exactly once. */
export interface MissionDeploymentConfig {
  readonly deploymentMode: DeploymentMode;
  readonly difficulty: Difficulty;
  /** Base vertical FOV from settings; the simulation owns the authoritative camera pose. */
  readonly baseFov: number;
  readonly coverNodes: THREE.Vector3[];
  readonly roadWaypoints: THREE.Vector3[];
  /** Null keeps whatever bridge a previous deployment installed. */
  readonly workerBridge: WorkerBridge | null;
  readonly onSpawnDrone: ((x: number, y: number, z: number) => void) | null;
  /**
   * Mission-scoped spawner for scripted set-piece reinforcements. The world has no `ResourceScope`,
   * so the deployment owns the enemy spawn and the world only decides *when*.
   */
  readonly reinforcementSpawner: ((spec: ReinforcementWaveSpec) => void) | null;
  /** Authoritative sustainment context builder; null falls back to a world-local builder. */
  readonly sustainmentContext: (() => SustainmentContext) | null;
}

/** Read-only view of the deployment wiring, used by the composition tests. */
export interface MissionWiringSnapshot {
  readonly deploymentMode: DeploymentMode | undefined;
  readonly difficulty: Difficulty | undefined;
  readonly baseFov: number;
  readonly coverNodes: readonly THREE.Vector3[];
  readonly roadWaypoints: readonly THREE.Vector3[];
  readonly workerBridge: WorkerBridge | null;
  readonly onSpawnDrone: ((x: number, y: number, z: number) => void) | null;
  readonly reinforcementSpawner: ((spec: ReinforcementWaveSpec) => void) | null;
  readonly hasSustainmentContext: boolean;
}

/**
 * Authoritative deterministic simulation container.
 * Drives fixed 60Hz ticks across both live browser play (GameEngine) and headless Node replay (ReplayRunner).
 * Enforces a strict 10-stage execution pipeline with zero GC hot-path allocations.
 */
export class SimulationWorld implements IResettable {
  public readonly clock: SimulationClock;
  public readonly rng: SimulationRng;
  /** Integer call-site counters read by the gated browser E2E probe. Never branched on in gameplay. */
  public readonly probeCounters = new SimulationProbeCounters();
  public readonly cueBuffer: PresentationCueBuffer;
  public readonly collisionWorld: CollisionWorld;
  public readonly scene: THREE.Scene;
  public readonly viewModelScene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly resourceManager: ResourceManager;

  public readonly telemetry: CombatTelemetryRecorder;
  public readonly audio: AudioManager;
  public readonly vfx: VFXPool;
  public readonly destruction: DestructionSystem;
  public readonly coordinator: CombatEngagementCoordinator;
  public readonly ballistics: BallisticSolver;
  public readonly projectiles: ProjectileManager;
  public readonly explosives: ExplosiveManager;
  public readonly player: PlayerController;
  public readonly weapons: WeaponSystem;
  public readonly enemies: EnemyManager;
  public readonly vehicles: VehicleManager;
  public readonly airCombat: AirCombatManager;
  public readonly healthPickups: HealthPickupManager;
  public readonly sustainment: SustainmentEconomyManager;
  public readonly friendlySquad: FriendlySquadManager;
  public readonly cargoLifts: CargoLiftManager;
  public readonly combatFeedback: CombatFeedbackDirector;
  public readonly combatDamage: CombatDamageResolver;
  public readonly guidance: TacticalGuidanceSystem;
  public readonly encounterDirector = new EncounterDirector();
  public readonly soloDirector = new SoloEncounterDirector();
  public missionDirector: MissionDirector | null = null;
  public activeMissionConfig: MissionConfig | null = null;
  public latestSquadHudSummary?: SquadHudSummary;
  public friendlySuppressorActiveThisTick = false;

  public readonly inputRouter = new InputActionRouter();
  public readonly inputAdapter = new InputFrameQueryAdapter();
  public baseFov = 75;

  /** Authoritative pose produced by the fixed tick. The renderer consumes it read-only. */
  public readonly cameraPose: SimulationCameraPose = {
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    fov: 75,
  };
  public readonly prevCameraPose: SimulationCameraPose = {
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    fov: 75,
  };
  /**
   * Ownership of the injected vs constructed dependencies. A dep supplied through
   * `SimulationWorldDeps` is borrowed: the caller keeps responsibility for disposing it. Only the
   * systems this world constructed may be torn down by `dispose()`.
   */
  private readonly ownsResourceManager: boolean;
  private readonly ownsDestruction: boolean;
  private readonly ownsCollisionWorld: boolean;
  private disposeCompleted = false;
  private workerBridge: WorkerBridge | null = null;
  private damageNumbersEnabled = false;
  private coverNodes: THREE.Vector3[] = [];
  private roadWaypoints: THREE.Vector3[] = [];
  private onSpawnDroneCallback: ((x: number, y: number, z: number) => void) | null = null;
  private reinforcementSpawner: ((spec: ReinforcementWaveSpec) => void) | null = null;
  private sustainmentContextProvider: (() => SustainmentContext) | null = null;

  private readonly resettables: IResettable[] = [];
  private readonly _liftOccupantsScratch: CargoLiftOccupantProxy[] = [];
  private readonly _squadForwardScratch = new THREE.Vector3();
  private readonly _squadEnemyViewsScratch: SquadEnemyReadView[] = [];
  private readonly _seenGunshotSquadsScratch = new Set<string>();
  private readonly _gunshotCentroidsScratch: Array<{
    squadId: string;
    spotterUnitId: string;
    x: number;
    y: number;
    z: number;
  }> = [];
  private readonly _squadSeatViewsScratch: SquadVehicleSeatView[] = [];
  private readonly _squadLosHit: RayHit = {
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
  private readonly _squadValidationPlayerPos = { x: 0, y: 0, z: 0 };
  private readonly _squadValidationCtx: SquadIntentValidationContext = {
    playerPos: this._squadValidationPlayerPos,
    isEnemyAlive: (id) => {
      const u = this.enemies.getUnitById(id);
      return Boolean(u && u.alive);
    },
    getEnemyPos: (id) => {
      const u = this.enemies.getUnitById(id);
      return u && u.alive ? { x: u.position.x, y: u.position.y, z: u.position.z } : null;
    },
    isVehicleBoardable: (id) => {
      const v = this.vehicles.getVehicleById(id);
      return Boolean(
        v && v.alive && !v.hostile && v.passengerOccupantIds.length < v.maxPassengerSeats
      );
    },
    isVehicleBoardingTargetValid: (id) => {
      const v = this.vehicles.getVehicleById(id);
      return Boolean(v && v.alive && !v.hostile);
    },
    getVehiclePos: (id) => {
      const v = this.vehicles.getVehicleById(id);
      return v && v.alive ? { x: v.position.x, y: v.position.y, z: v.position.z } : null;
    },
  };

  /**
   * Re-anchors one objective's marker to its live air target. Static mission data is correct for
   * fixed objectives; air targets move, so the marker would otherwise point at the spawn position.
   * Stored as a field so the fixed tick allocates nothing per tick.
   */
  private readonly trackAirObjectiveMarker = (
    objectiveId: string,
    targetAirUnitTypes: readonly AirUnitType[]
  ): void => {
    const unit = this.airCombat.findLiveUnitByType(targetAirUnitTypes);
    if (!unit) return;
    this.missionDirector?.updateObjectiveMarkerPositionById(
      objectiveId,
      unit.position.x,
      unit.position.y,
      unit.position.z
    );
  };

  constructor(
    public config: SimulationWorldConfig,
    deps: SimulationWorldDeps
  ) {
    this.clock = deps.clock ?? new SimulationClock(config.fixedDt ?? 1 / 60, 0);
    this.rng = deps.rng ?? new SimulationRng(config.seed ?? 1337);
    this.cueBuffer = deps.cueBuffer ?? new PresentationCueBuffer();
    this.ownsCollisionWorld = deps.collisionWorld === undefined;
    this.ownsResourceManager = deps.resourceManager === undefined;
    this.ownsDestruction = deps.destruction === undefined;
    this.collisionWorld = deps.collisionWorld ?? new CollisionWorld();
    this.resourceManager = deps.resourceManager ?? new ResourceManager();
    this.scene = deps.scene;
    this.viewModelScene = deps.viewModelScene;
    this.camera = deps.camera;
    this.audio = deps.audio ?? new AudioManager(this.resourceManager, {});
    this.vfx = deps.vfx ?? new VFXPool(this.scene, this.resourceManager);
    this.workerBridge = deps.workerBridge ?? null;
    this.coverNodes = deps.coverNodes ?? [];
    this.roadWaypoints = deps.roadWaypoints ?? [];

    this.telemetry = new CombatTelemetryRecorder();
    this.destruction =
      deps.destruction ?? new DestructionSystem(this.collisionWorld, this.vfx, this.audio);
    this.coordinator = new CombatEngagementCoordinator(this.telemetry);
    this.ballistics = new BallisticSolver(this.vfx, this.telemetry);
    this.projectiles = new ProjectileManager(
      this.vfx,
      this.audio,
      this.telemetry
    );
    this.player = new PlayerController(this.audio);
    // Directional damage feedback: the player knows the relative angle, and the cue buffer is the
    // sanctioned way to reach presentation without gameplay importing the UI store.
    this.player.onDamageArc = (angleRad, intensity) => {
      this.cueBuffer.pushUiDamageArc(angleRad, intensity);
    };
    this.weapons = new WeaponSystem(
      this.viewModelScene,
      this.audio,
      this.vfx,
      this.projectiles
    );
    this.weapons.rng = this.rng.createChildStream('weapons');

    this.enemies = new EnemyManager(
      this.scene,
      this.resourceManager,
      this.vfx,
      this.audio,
      this.projectiles,
      this.coordinator,
      this.ballistics,
      this.telemetry
    );
    this.enemies.rng = this.rng.createChildStream('enemies');

    this.vehicles = new VehicleManager(
      this.scene,
      this.resourceManager,
      this.vfx,
      this.audio,
      this.coordinator,
      this.ballistics,
      this.telemetry
    );

    this.airCombat = new AirCombatManager(
      this.scene,
      this.resourceManager,
      this.vfx,
      this.audio,
      this.coordinator,
      this.ballistics,
      this.telemetry,
      this.probeCounters
    );
    this.airCombat.rng = this.rng.createChildStream('air');

    this.healthPickups = new HealthPickupManager(this.vfx, this.audio, this.rng);
    this.sustainment = new SustainmentEconomyManager();
    this.friendlySquad = new FriendlySquadManager();
    this.cargoLifts = new CargoLiftManager(this.collisionWorld);

    this.combatFeedback = new CombatFeedbackDirector(this.audio);
    this.guidance = new TacticalGuidanceSystem();

    this.explosives = new ExplosiveManager(this.audio, this.projectiles, this.telemetry);

    this.combatDamage = new CombatDamageResolver({
      audio: this.audio,
      vfx: this.vfx,
      collisionWorld: this.collisionWorld,
      player: this.player,
      weapons: this.weapons,
      enemies: this.enemies,
      vehicles: this.vehicles,
      airCombat: this.airCombat,
      explosives: this.explosives,
      destruction: this.destruction,
      healthPickups: this.healthPickups,
      sustainment: this.sustainment,
      feedbackDirector: this.combatFeedback,
      simClock: this.clock,
      telemetry: this.telemetry,
      getMissionDirector: () => this.missionDirector,
      getActiveScope: () => null,
      getDifficulty: () => this.config.difficulty ?? 'normal',
      onHitFeedback: (isHead, killed, dmg, hitKind) => {
        this.cueBuffer.pushUiHit(isHead, killed, dmg, hitKind);
      },
      onKillFeed: (entry) => {
        this.cueBuffer.pushUiKillFeed(entry);
      },
      // Gated at the emitter: the shared 32-slot UI ring also carries kill-feed and alert cues, so
      // an always-on damage-number producer would starve them.
      onDamageNumber: (x, y, z, damage, isHeadshot) => {
        if (!this.damageNumbersEnabled) return;
        this.cueBuffer.pushUiDamageNumber(x, y, z, damage, isHeadshot);
      },
      // Radial blast damage to the fireteam. The combat layer must not import the squad, so both
      // the effect and the operator source are injected here, where both domains are owned.
      onFriendlyOperatorDamaged: (operatorId, damage, isExplosive) => {
        this.friendlySquad.applyDamageToOperator(
          operatorId,
          damage,
          0,
          isExplosive,
          this.vehicles.getFriendlySeatViews(),
          this.collisionWorld
        );
      },
      getFriendlyOperators: () => this.friendlySquad.getOperators(),
    });

    this.resettables.push(
      this.clock,
      this.player,
      this.weapons,
      this.enemies,
      this.vehicles,
      this.airCombat,
      this.projectiles,
      this.explosives,
      this.healthPickups,
      this.sustainment,
      this.friendlySquad,
      this.cargoLifts,
      this.combatFeedback,
      this.combatDamage,
      this.guidance,
      this.coordinator
    );
  }

  public setWorkerBridge(bridge: WorkerBridge | null): void {
    this.workerBridge = bridge;
    this.enemies.setWorkerBridge(bridge);
  }

  /**
   * Preference gate for the optional floating damage readout. Set once per fixed step from the
   * frame orchestrator's allocation-free preference scratch; a plain boolean write, no allocation.
   */
  public setDamageNumbersEnabled(enabled: boolean): void {
    this.damageNumbersEnabled = enabled;
  }

  /**
   * The single deployment seam. `applyMissionDeployment` is the only caller; an architecture test
   * enforces that. Everything a mission needs to become live is set here, once.
   */
  public configureMission(config: MissionDeploymentConfig): void {
    this.config = {
      ...this.config,
      deploymentMode: config.deploymentMode,
      difficulty: config.difficulty,
    };
    this.baseFov = config.baseFov;
    // Adopt the deployment FOV immediately: the rig would otherwise ease from the previous mission's
    // field of view over several hundred ms, which reads as a zoom sweep on every mission load.
    this.camera.fov = config.baseFov;
    this.camera.updateProjectionMatrix();
    this.coverNodes = config.coverNodes;
    this.roadWaypoints = config.roadWaypoints;
    if (config.workerBridge) this.setWorkerBridge(config.workerBridge);
    this.onSpawnDroneCallback = config.onSpawnDrone;
    this.reinforcementSpawner = config.reinforcementSpawner;
    this.sustainmentContextProvider = config.sustainmentContext;
  }

  /**
   * Settings-driven base FOV. The next fixed tick recaptures the pose with the new value, so moving
   * the slider mid-mission applies immediately instead of waiting for the next deployment.
   */
  public setBaseFov(fov: number): void {
    if (!Number.isFinite(fov) || fov <= 0) return;
    this.baseFov = fov;
  }

  public getMissionWiringSnapshot(): MissionWiringSnapshot {
    return {
      deploymentMode: this.config.deploymentMode,
      difficulty: this.config.difficulty,
      baseFov: this.baseFov,
      coverNodes: this.coverNodes,
      roadWaypoints: this.roadWaypoints,
      workerBridge: this.workerBridge,
      onSpawnDrone: this.onSpawnDroneCallback,
      reinforcementSpawner: this.reinforcementSpawner,
      hasSustainmentContext: this.sustainmentContextProvider !== null,
    };
  }

  /**
   * Aligns the render pose with the current simulation camera before the first frame. Without this the
   * first rendered frame uses `prevCameraPose`, which is zero on a fresh mission and the previous
   * mission's final pose after a restart.
   */
  public seedCameraPose(): void {
    this.cameraPose.position.copy(this.camera.position);
    this.cameraPose.quaternion.copy(this.camera.quaternion);
    this.cameraPose.fov = this.camera.fov;
    this.prevCameraPose.position.copy(this.camera.position);
    this.prevCameraPose.quaternion.copy(this.camera.quaternion);
    this.prevCameraPose.fov = this.camera.fov;
  }

  /**
   * Executes one authoritative fixed simulation tick (1/60s).
   * Follows the 10-stage execution pipeline with zero runtime object churn.
   */
  public stepFixedTick(
    dt: number = this.clock.fixedDt,
    input?: PlayerInputFrame | InputQueryPort
  ): PlayerInputFrame {
    // Single dt contract at the simulation boundary. Subsystems clamp again as defence in depth,
    // but they disagreed (0.1 / 0.05 / 1e-4), and a NaN delta would poison every system before the
    // first clamp. Rejecting it here keeps one authoritative rule.
    const safeDt = Number.isFinite(dt) ? Math.max(1e-4, Math.min(0.05, dt)) : this.clock.fixedDt;

    // 1. Advance Clock & Tick State
    this.clock.advanceTick();
    const tick = this.clock.tickIndex;

    // 2. Input Frame Normalization & Adaptation
    const frame = this.normalizeInputFrame(input, tick, safeDt);

    const inVehicle = this.vehicles.getPlayerVehicle() !== null;
    const weaponCfg = this.weapons.getActiveState().config;

    // 3. Pre-Step Buffers & Worker Inboxes
    this.collisionWorld.beginFrame(safeDt);

    // 4. Environmental Dynamics & Platforms
    this.updateEnvironment(safeDt);

    // 5. Player Kinematics, Stance & Vitals
    this.prevCameraPose.position.copy(this.cameraPose.position);
    this.prevCameraPose.quaternion.copy(this.cameraPose.quaternion);
    this.prevCameraPose.fov = this.cameraPose.fov;

    const hadManualLookInput = this.updatePlayerAndCamera(safeDt, inVehicle, weaponCfg);

    // 6. Vehicles & Roof Turrets
    this.vehicles.update(
      safeDt,
      this.inputAdapter,
      this.player,
      this.camera,
      this.collisionWorld,
      this.roadWaypoints,
      this.combatDamage.onTurretShotCheck,
      this.combatDamage.onVehicleConvoyDestroyed,
      this.baseFov,
      hadManualLookInput
    );

    // The pose is authoritative only after BOTH camera writers have run: player rig when on foot,
    // vehicle rig when mounted. Capturing earlier is what left the vehicle view frozen.
    this.cameraPose.position.copy(this.camera.position);
    this.cameraPose.quaternion.copy(this.camera.quaternion);
    this.cameraPose.fov = this.camera.fov;

    // 7. Weapons, Projectiles & Ballistics
    this.updateWeaponsAndProjectiles(safeDt, inVehicle);

    // 8. AI & Air Combat Deterministic Strides
    this.updateAiAndSquad(safeDt);

    // 9. Explosives & Damage Resolution
    this.updateExplosivesAndPickups(safeDt, inVehicle);

    // Dynamic mission & encounter progression
    this.advanceMissionAndEncounter(safeDt, inVehicle);

    // 10. Post-Step Integrity & Cue Drainage
    this.combatFeedback.flushFrameFeedback((headshot, kill, dmg, kind) => {
      this.cueBuffer.pushUiHit(headshot, kill, dmg, kind);
    });

    return frame;
  }

  /** Stage 2: turn either a raw input frame or an input query port into the tick frame. */
  private normalizeInputFrame(
    input: PlayerInputFrame | InputQueryPort | undefined,
    tick: number,
    safeDt: number
  ): PlayerInputFrame {
    if (input && 'actionsHeldMask' in input && typeof input.actionsHeldMask === 'number') {
      this.inputAdapter.setFrame(input);
      return input;
    }
    if (input && 'isActionHeld' in input) {
      const sampled = this.inputRouter.sampleInputFrame(
        tick,
        input,
        this.player.touchAimFrictionScale,
        safeDt
      );
      this.inputAdapter.setFrame(sampled);
      return sampled;
    }
    const idle: PlayerInputFrame = {
      tick,
      forward: 0,
      right: 0,
      lookYawDelta: 0,
      lookPitchDelta: 0,
      actionsHeldMask: 0,
      actionsPressedMask: 0,
    };
    this.inputAdapter.setFrame(idle);
    return idle;
  }

  /** Stage 4: moving platforms and lift occupants. */
  private updateEnvironment(safeDt: number): void {
    // 4. Environmental Dynamics & Platforms
    if (this.cargoLifts.getLiftCount() > 0) {
      this._liftOccupantsScratch.length = 0;
      this.enemies.fillLiftOccupantProxies(this.player, this._liftOccupantsScratch);
      this.cargoLifts.updateFixed(safeDt, this._liftOccupantsScratch);
    }
  }

  /** Stage 5: player kinematics, stance, vitals and camera. Returns whether look was manual. */
  private updatePlayerAndCamera(
    safeDt: number,
    inVehicle: boolean,
    weaponCfg: { mobilityFactor: number; adsFov: number }
  ): boolean {
    // 5. Player Kinematics, Stance & Vitals
    const hadManualLookInput = this.inputAdapter.hasPendingLookDelta();
    this.player.update(
      safeDt,
      this.inputAdapter,
      this.collisionWorld,
      this.weapons.isAds,
      weaponCfg.mobilityFactor,
      1.0,
      inVehicle
    );
    if (!inVehicle) {
      this.player.syncCamera(
        this.camera,
        this.baseFov,
        weaponCfg.adsFov,
        this.weapons.isAds,
        safeDt
      );
    }

    return hadManualLookInput;
  }

  /** Stage 7: weapon firing, hitscan/lock targets, gunshot intel and projectiles. */
  private updateWeaponsAndProjectiles(safeDt: number, inVehicle: boolean): void {
    // 7. Weapons, Projectiles & Ballistics
    const { hitscanTargets, lockCandidates } = this.combatDamage.collectFrameTargets();
    // The resolver owns and fills this array. Clearing our own copy and passing it is what silently
    // disabled every proximity fuse: rockets and guided missiles saw zero candidate entities.
    const proximityEntities = this.combatDamage.collectProximityPositions();

    const shotsBefore = this.weapons.shotsFired;
    this.weapons.update(
      safeDt,
      this.inputAdapter,
      this.player,
      this.camera,
      this.collisionWorld,
      hitscanTargets,
      lockCandidates,
      this.combatDamage.onWeaponApplyDestructionDamage,
      inVehicle,
      this.clock.elapsedSec,
      this.rng
    );

    if (this.weapons.shotsFired > shotsBefore) {
      this._seenGunshotSquadsScratch.clear();
      this._gunshotCentroidsScratch.length = 0;
      const units = this.enemies.getUnits();
      for (let i = 0; i < units.length; i++) {
        const u = units[i];
        if (!u.alive) continue;
        const sqId = u.squadId || 'default';
        if (this._seenGunshotSquadsScratch.has(sqId)) continue;
        this._seenGunshotSquadsScratch.add(sqId);
        this._gunshotCentroidsScratch.push({
          squadId: sqId,
          spotterUnitId: u.id,
          x: u.position.x,
          y: u.position.y,
          z: u.position.z,
        });
      }
      this.encounterDirector.intelBoard.emitAcousticEvent({
        source: 'gunshot',
        x: this.player.position.x,
        y: this.player.position.y,
        z: this.player.position.z,
        soundRadiusMeters: this.weapons.getActiveWeaponSoundRadiusMeters(),
        squadCentroids: this._gunshotCentroidsScratch,
        observedPlayerInVehicle: inVehicle,
        observedFriendlySuppressor: this.friendlySuppressorActiveThisTick,
      });
    }

    this.projectiles.update(
      safeDt,
      this.collisionWorld,
      this.combatDamage.handleExplosionEvent,
      proximityEntities
    );
  }

  /** Stage 8: enemy AI stride, air combat, and the friendly squad tick. */
  private updateAiAndSquad(safeDt: number): void {
    // 8. AI & Air Combat Deterministic Strides
    this.enemies.update(
      safeDt,
      this.player,
      this.collisionWorld,
      this.coverNodes,
      this.workerBridge,
      0.05,
      this.onSpawnDroneCallback ?? undefined
    );

    this.airCombat.update(safeDt, this.player, this.collisionWorld);

    if (this.friendlySquad.getOperators().length > 0) {
      this._squadForwardScratch.set(-Math.sin(this.player.yaw), 0, -Math.cos(this.player.yaw));
      const enemyUnits = this.enemies.getUnits();
      this._squadEnemyViewsScratch.length = enemyUnits.length;
      const playerY = this.player.position.y;
      for (let i = 0; i < enemyUnits.length; i++) {
        const eu = enemyUnits[i];
        const isArmored = eu.archetype === 'heavy_armor' || eu.archetype === 'rocket_trooper';
        const isElev = eu.position.y - playerY > 2.2;
        let slot = this._squadEnemyViewsScratch[i];
        if (!slot) {
          slot = {
            id: eu.id,
            alive: eu.alive,
            position: eu.position,
            isArmoredOrVehicle: isArmored,
            isElevated: isElev,
          };
          this._squadEnemyViewsScratch[i] = slot;
        } else {
          slot.id = eu.id;
          slot.alive = eu.alive;
          slot.position = eu.position;
          slot.isArmoredOrVehicle = isArmored;
          slot.isElevated = isElev;
        }
      }
      this._squadValidationPlayerPos.x = this.player.position.x;
      this._squadValidationPlayerPos.y = this.player.position.y;
      this._squadValidationPlayerPos.z = this.player.position.z;
      const seatViews = this.vehicles.getFriendlySeatViews();
      this._squadSeatViewsScratch.length = seatViews.length;
      for (let i = 0; i < seatViews.length; i++) {
        this._squadSeatViewsScratch[i] = seatViews[i];
      }
      const squadOut = this.friendlySquad.update({
        dt: safeDt,
        playerPos: this.player.position,
        playerForward: this._squadForwardScratch,
        playerAlive: this.player.alive,
        collision: this.collisionWorld,
        enemies: this._squadEnemyViewsScratch,
        vehicles: this._squadSeatViewsScratch,
        intentValidationCtx: this._squadValidationCtx,
      });
      this.dispatchSquadFireRequests(squadOut.fireRequests);
      this.latestSquadHudSummary = squadOut.hudSummary;
      this.friendlySuppressorActiveThisTick = squadOut.friendlySuppressorActive;
    }
  }

  /** Stage 9: explosives, health pickups and sustainment. */
  private updateExplosivesAndPickups(safeDt: number, inVehicle: boolean): void {
    // 9. Explosives & Damage Resolution
    this.explosives.update(
      safeDt,
      this.player,
      this.camera,
      this.collisionWorld,
      this.enemies,
      this.vehicles,
      this.airCombat,
      this.destruction,
      inVehicle,
      false,
      this.combatDamage.getExplosiveCallbacks()
    );

    this.healthPickups.update(
      safeDt,
      this.player,
      inVehicle,
      (msg) => this.cueBuffer.pushUiAlert(msg),
      (msg) => this.cueBuffer.pushUiSubtitle(msg)
    );

    // A partial context used to crash on channel completion (ctx.explosives) and silently forced every
    // difficulty to 'normal'. Both failures are now impossible: either the provider builds it or this
    // local builder produces every required field.
    const sustainmentCtx = this.sustainmentContextProvider
      ? this.sustainmentContextProvider()
      : this.buildLocalSustainmentContext();
    this.sustainment.update(safeDt, sustainmentCtx);
  }

  /**
   * Complete, valid context for headless tests and any path that has not configured a provider.
   * Production supplies `GameEngineSustainmentService.buildSustainmentContext` through
   * `configureMission`, so this fallback never runs in the game.
   */
  private buildLocalSustainmentContext(): SustainmentContext {
    const toTarget = (v: VehicleEntity | null): SustainmentVehicleTarget | null => {
      if (!v) return null;
      return {
        id: v.id,
        alive: v.alive,
        hostile: v.hostile,
        displayName: v.displayName,
        health: v.health,
        maxHealth: v.maxHealth,
        speed: v.speed,
        position: v.position,
        turretAmmo: v.turretAmmo,
        maxTurretAmmo: v.maxTurretAmmo,
        lastDamagedAtSec: v.lastDamagedAtSec,
        repairAndRearm: (hullFraction, turretAmmoFraction) =>
          this.vehicles.repairAndRearmVehicle(v, hullFraction, turretAmmoFraction),
      };
    };

    const playerVehicle = this.vehicles.getPlayerVehicle();
    return {
      player: this.player,
      weapons: this.weapons,
      explosives: this.explosives,
      playerVehicle: toTarget(playerVehicle),
      nearbyFriendlyVehicle: playerVehicle
        ? null
        : toTarget(this.vehicles.getNearestFriendlyVehicle(this.player.position, 7.5)),
      difficulty: this.config.difficulty ?? 'normal',
      nowSec: this.clock.elapsedSec,
    };
  }

  /** Mission and encounter progression, solo director, coordination and exposure telemetry. */
  private advanceMissionAndEncounter(safeDt: number, inVehicle: boolean): void {
    // Dynamic mission & encounter progression
    if (this.missionDirector && this.activeMissionConfig) {
      const anyEnemyHasLos =
        this.enemies.hasAnyEnemyWithLos() ||
        this.airCombat.hasAnyUnitWithLos() ||
        this.vehicles.hasAnyHostileWithLos();
      const isFinalObjective =
        this.missionDirector.getActiveObjectiveIndex() >=
        Math.max(1, this.activeMissionConfig.objectives.length - 1);
      const hasBossActive =
        this.airCombat.getActiveBossInfo({
          playerPosition: this.player.position,
          isPrimaryObjective: isFinalObjective,
          lockStatus: this.weapons.getLockOnState().status,
        }) !== null;

      const encounterOut = this.encounterDirector.update({
        dt: safeDt,
        elapsedSec: this.missionDirector.elapsedSec,
        missionId: this.activeMissionConfig.id,
        activeStageIndex: this.missionDirector.getActiveStageIndex(),
        totalStages: this.missionDirector.getTotalStages(),
        extractionAvailable: this.missionDirector.getExtractionStatus() === 'available',
        aliveEnemies: this.enemies.getActiveCount(),
        anyEnemyHasLos,
        hasActiveBoss: hasBossActive,
        playerPos: this.player.position,
        playerAlive: this.player.alive,
        playerInVehicle: inVehicle,
        friendlySuppressorActive: this.friendlySuppressorActiveThisTick,
      });

      if (encounterOut.alertText) {
        this.cueBuffer.pushUiAlert(encounterOut.alertText, 3.0);
      }
      if (encounterOut.subtitleText) {
        this.cueBuffer.pushUiSubtitle(encounterOut.subtitleText, 3.8);
      }
      if (encounterOut.searchlightDetectedPlayer) {
        this.enemies.alertSquadsNearPosition(
          this.player.position,
          42,
          this.telemetry.getElapsedSec()
        );
      }
      if (encounterOut.environmentalHazardDamage > 0 && this.player.alive) {
        this.player.applyDamage(
          encounterOut.environmentalHazardDamage,
          this.player.position.x,
          this.player.position.z
        );
        if (encounterOut.environmentalHazardLabel) {
          this.cueBuffer.pushUiAlert(encounterOut.environmentalHazardLabel, 1.8);
        }
      }
      if (encounterOut.reinforcementSpec) {
        // The world owns *when* a scripted wave arrives; the deployment seam owns *how* it spawns,
        // because only the deployment holds the mission `ResourceScope`.
        this.reinforcementSpawner?.(encounterOut.reinforcementSpec);
        if (encounterOut.reinforcementSpec.radioCallout) {
          this.cueBuffer.pushUiAlert(encounterOut.reinforcementSpec.radioCallout, 3.0);
        }
      }

      if (this.config.deploymentMode === 'solo') {
        const activeWepSolo = this.weapons.getActiveState();
        const maxReserveRef = Math.max(1, activeWepSolo.magSize * 4);
        const soloTick = this.soloDirector.update({
          dt: safeDt,
          elapsedSec: this.missionDirector.elapsedSec,
          playerHealthRatio: this.player.health / Math.max(1, this.player.maxHealth),
          playerArmorRatio: this.player.armor / Math.max(1, this.player.maxArmor),
          reserveAmmoRatio: Math.min(1, activeWepSolo.reserveAmmo / maxReserveRef),
          rolling2sDamage: this.telemetry.getRollingDamage(2.0),
          aliveEnemies: this.enemies.getActiveCount(),
          activeAttackers: this.coordinator.getActiveDirectCount(),
        });
        // Call-site counter for the gated E2E probe: proves the solo director is actually ticking
        // in the assembled game, which no isolated unit test can observe.
        this.probeCounters.soloDirectorTicks++;
        this.coordinator.setSoloConstraints(soloTick.constraints);
        if (soloTick.calloutText) {
          this.cueBuffer.pushUiSubtitle(soloTick.calloutText, 3.6);
        }
      }

      this.coordinator.setEncounterClimaxActive(isFinalObjective || hasBossActive);
      this.coordinator.tick(this.telemetry.getElapsedSec());
      this.telemetry.tickExposure(safeDt, anyEnemyHasLos);

      // MISS-01a: keep evaluating the director while the player is downed. The bleed-out window
      // owns death, so an objective completed on the tick that downed the player must still count
      // toward victory after a trauma revive. Cues stay gated on `alive` so downed ticks do not
      // keep re-arming an alert that the director is trying to expire.
      this.missionDirector.update(safeDt, this.player.health, this.player.armor);
      // A marker must follow its target. Static mission data is correct for fixed objectives; air
      // targets move, and the type-keyed setter would drag same-type siblings onto one point.
      this.missionDirector.forEachAirTrackedObjective(this.trackAirObjectiveMarker);
      if (this.player.alive) {
        if (this.missionDirector.subtitleText) {
          this.cueBuffer.pushUiSubtitle(this.missionDirector.subtitleText, 3.0);
        }
        if (this.missionDirector.alertText) {
          this.cueBuffer.pushUiAlert(this.missionDirector.alertText, 2.0);
        }
      }
    }
  }

  /**
   * Deterministic 32-bit FNV-1a checksum over core authoritative simulation state.
   * Compares execution parity across framerates (30 vs 60 vs 120 FPS) and platforms.
   */
  /**
   * Routes friendly-squad fire requests through the shared obstruction mask so
   * operators cannot damage hostiles through walls. Damage goes through the
   * enemy registry's single damage resolver, preserving death/telemetry flow.
   */
  private dispatchSquadFireRequests(requests: readonly FriendlyFireRequest[]): void {
    for (let i = 0; i < requests.length; i++) {
      const req = requests[i];
      const enemy = this.enemies.getUnitById(req.enemyId);
      if (!enemy || !enemy.alive) continue;
      const dx = enemy.position.x - req.originX;
      const dy = enemy.position.y + 1.2 - req.originY;
      const dz = enemy.position.z - req.originZ;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 1e-4) continue;
      const inv = 1 / dist;
      if (
        this.collisionWorld.sweptSegmentTest(
          req.originX,
          req.originY,
          req.originZ,
          dx * inv,
          dy * inv,
          dz * inv,
          dist - 0.4,
          SOLID_OBSTRUCTION_MASK,
          this._squadLosHit
        ) &&
        this._squadLosHit.hit &&
        this._squadLosHit.distance < dist - 0.4
      ) {
        continue;
      }
      const killed = this.enemies.damageUnit(
        enemy,
        req.damage,
        false,
        undefined,
        req.isAntiArmor ? 0.75 : 0.35,
        0.8
      );
      // Credit the operator who fired. Without this the debrief reports 0 kills for every operator even
      // though their fire is what killed the enemy, and the vehicle-disable tally never moves.
      if (killed) {
        const armoredOrVehicle =
          enemy.archetype === 'heavy_armor' || enemy.archetype === 'rocket_trooper';
        this.friendlySquad.recordOperatorKill(req.operatorId, armoredOrVehicle);
      }
    }
  }

  public computeStateHash(): number {
    let hash = 0x811c9dc5;

    const hashInt = (v: number) => {
      const q = v | 0;
      hash ^= q & 0xff;
      hash = Math.imul(hash, 0x01000193) >>> 0;
      hash ^= (q >> 8) & 0xff;
      hash = Math.imul(hash, 0x01000193) >>> 0;
      hash ^= (q >> 16) & 0xff;
      hash = Math.imul(hash, 0x01000193) >>> 0;
      hash ^= (q >> 24) & 0xff;
      hash = Math.imul(hash, 0x01000193) >>> 0;
    };

    const hashFloat = (v: number) => {
      // Quantize to 1/1000 to prevent micro-divergence in IEEE 754 representations
      const q = Number.isFinite(v) ? Math.round(v * 1000) | 0 : 0;
      hashInt(q);
    };

    hashInt(this.clock.tickIndex);
    hashInt(this.rng.getState());

    // Separate generator streams do not advance the world RNG, so hashing it alone leaves AI and
    // weapon randomness unprotected: a reordered or added draw there changes combat outcomes without
    // touching any field below. The AI/sensory/ballistic draws live on `ballistics.rng`; weapons,
    // enemies and air combat each own a child stream derived from this world RNG via
    // `createChildStream` (see the constructor). Those children do not advance this state, so hashing
    // the parent alone would miss them.
    hashInt(this.ballistics.rng.getState());
    hashInt(this.weapons.rng.getState());
    hashInt(this.enemies.rng.getState());
    hashInt(this.airCombat.rng.getState());

    // Player state
    hashFloat(this.player.position.x);
    hashFloat(this.player.position.y);
    hashFloat(this.player.position.z);
    hashFloat(this.player.yaw);
    hashFloat(this.player.pitch);
    hashFloat(this.player.health);
    hashFloat(this.player.armor);

    // Active weapon state
    const wState = this.weapons.getActiveState();
    hashInt(wState.ammoInMag);
    hashInt(wState.reserveAmmo);

    // Enemy units
    const units = this.enemies.getUnits();
    let aliveCount = 0;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.alive) {
        aliveCount++;
        hashFloat(u.position.x);
        hashFloat(u.position.z);
        hashFloat(u.health);
      }
    }
    hashInt(aliveCount);

    // Vehicle units
    const vehs = this.vehicles.getVehicles();
    let aliveVehs = 0;
    for (let i = 0; i < vehs.length; i++) {
      const v = vehs[i];
      if (v.alive) {
        aliveVehs++;
        hashFloat(v.position.x);
        hashFloat(v.position.z);
        hashFloat(v.health);
      }
    }
    hashInt(aliveVehs);

    // Projectile count
    hashInt(this.projectiles.getActiveCount());

    return hash >>> 0;
  }

  /**
   * Returns every independent simulation stream to the seed it was constructed with.
   *
   * The managers that own these streams are application-lifetime: they survive a mission unload,
   * so without this the next mission inherits the previous mission's draw position and its recoil,
   * AI decisions and air jitter depend on how long the previous mission ran. Called from `reset()`,
   * the one teardown path every mission transition funnels through.
   *
   * The world stream (`this.rng`) is deliberately excluded: its seed is mission-dependent
   * (`1337 + mission.id`) and the deployment reseeds it before `reset()` runs. Resetting it here
   * would overwrite the seed for the mission that is about to load.
   *
   * `weapons.rng` has to be checked rather than assumed: `WeaponSystem.update` adopts the rng the
   * world injects, and the world injects `this.rng`, so from the first tick on the two are the same
   * object. Rewinding it then rewound the world stream itself and discarded the seed the deployment
   * had just written — every mission after the first silently started at the construction seed.
   */
  public resetRandomStreams(): void {
    this.ballistics.rng.resetToInitialSeed();
    if (this.weapons.rng !== this.rng) this.weapons.rng.resetToInitialSeed();
    this.enemies.rng.resetToInitialSeed();
    this.airCombat.rng.resetToInitialSeed();
  }

  public reset(): void {
    // Mission teardown must keep the *live* deployment context: an in-place reset that hard-coded
    // the solo director off silently disabled solo adaptation and restored mission 1 / 'normal'
    // for a world still deployed to another mission at another difficulty. Reset derives the
    // context from configuration and only falls back to the historical defaults when no mission is
    // configured (the unloaded world case).
    const configuredMission = this.activeMissionConfig;
    const soloActive = configuredMission !== null && this.config.deploymentMode === 'solo';
    const missionId = configuredMission?.id ?? 1;
    const difficulty = this.config.difficulty ?? 'normal';

    for (let i = 0; i < this.resettables.length; i++) {
      this.resettables[i].reset();
    }
    // The managers above reset their gameplay state but not their random streams: those are
    // application-lifetime, so a mission transition must rewind them explicitly or mission 2 starts
    // mid-history.
    this.resetRandomStreams();
    // Per-mission identity counters (the enemy spawn sequence and the vehicle/aircraft sequences) are
    // reset by each manager's `reset()` in the loop above rather than here: they belong to the
    // entities that teardown just unloaded, and the in-place checkpoint restart clears the same
    // managers without going through this method.
    this.encounterDirector.reset(1);
    this.soloDirector.reset(soloActive, missionId, difficulty);
    this.probeCounters.reset();
    this.missionDirector = null;
    this.activeMissionConfig = null;
    this.latestSquadHudSummary = undefined;
    this.friendlySuppressorActiveThisTick = false;
    this.inputRouter.reset();
    // Mission-scoped camera state must not survive teardown: a restart renders Frame 0 from
    // `prevCameraPose`, so a stale pose here would flash the previous mission's final view.
    this.cameraPose.position.set(0, 0, 0);
    this.cameraPose.quaternion.identity();
    this.cameraPose.fov = this.baseFov;
    this.prevCameraPose.position.set(0, 0, 0);
    this.prevCameraPose.quaternion.identity();
    this.prevCameraPose.fov = this.baseFov;
    // The bridge is mission-scoped and must not survive teardown. Clearing it here covers every
    // teardown route (unload, dispose, in-place restart) because they all funnel through reset().
    this.workerBridge = null;
    this.enemies.setWorkerBridge(null);
    // Deployment callbacks are mission-scoped too: they close over the world and the previous
    // mission's ResourceScope. A tick landing in the unload->redeploy window must not fire them.
    this.onSpawnDroneCallback = null;
    this.reinforcementSpawner = null;
    this.cueBuffer.clear();
  }

  /**
   * Terminal teardown of an application-lifetime world. Mission-scoped teardown is `reset()`.
   *
   * Only systems this world constructed are destroyed here. Dependencies supplied through
   * `SimulationWorldDeps` (the engine's scene, `ResourceManager`, audio and VFX) are borrowed: their
   * owner disposes them, so a world receiving them must not destroy them. Idempotent — a second call
   * is a no-op, which keeps `dispose` safe on a teardown path that can run twice.
   */
  public dispose(): void {
    if (this.disposeCompleted) return;
    this.disposeCompleted = true;
    this.reset();
    this.friendlySquad.dispose(this.scene);
    this.weapons.dispose();
    this.explosives.dispose();
    this.vehicles.dispose();
    this.cargoLifts.dispose();
    if (this.ownsDestruction) {
      this.destruction.dispose();
    }
    if (this.ownsCollisionWorld) {
      this.collisionWorld.clear();
    }
    if (this.ownsResourceManager) {
      this.resourceManager.disposeAll();
    }
  }
}
