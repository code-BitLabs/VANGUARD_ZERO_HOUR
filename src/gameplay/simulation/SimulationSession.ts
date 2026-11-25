import * as THREE from 'three';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import type { IResettable } from '@/src/core/contracts/IResettable';
import { getMissionById } from '@/src/data/missions';
import { VFXPool } from '@/src/effects/VFXPool';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { DestructionSystem } from '@/src/world/DestructionSystem';
import { Difficulty } from '@/src/schemas/common.schema';
import { DeploymentMode } from '@/src/schemas/campaign.schema';
import { WeaponId } from '@/src/schemas/weapon.schema';
import { AirCombatManager } from '@/src/gameplay/vehicles/AirCombatManager';
import { BallisticSolver } from '@/src/gameplay/combat/BallisticSolver';
import { CombatDamageResolver } from '@/src/gameplay/combat/CombatDamageResolver';
import { CombatEngagementCoordinator } from '@/src/gameplay/combat/CombatEngagementCoordinator';
import { CombatFeedbackDirector } from '@/src/gameplay/combat/CombatFeedbackDirector';
import { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import { EnemyManager } from '@/src/gameplay/ai/EnemyManager';
import { ExplosiveManager } from '@/src/gameplay/combat/ExplosiveManager';
import { HealthPickupManager } from '@/src/gameplay/interactables/HealthPickupManager';
import { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { ProjectileManager } from '@/src/gameplay/combat/ProjectileManager';
import { SustainmentEconomyManager } from '@/src/gameplay/interactables/SustainmentEconomyManager';
import { TacticalGuidanceSystem } from '@/src/gameplay/interactables/TacticalGuidanceSystem';
import { VehicleManager } from '@/src/gameplay/vehicles/VehicleManager';
import { WeaponSystem } from '@/src/gameplay/weapons/WeaponSystem';
import { EncounterCoordinator } from '../missions/EncounterCoordinator';
import { PresentationCueBuffer } from './PresentationCueBuffer';
import { SimulationClock } from './SimulationClock';
import { SimulationRng } from './SimulationRng';
import type { InputQueryPort } from '../contracts/GameplayPorts';

export interface SimulationSessionConfig {
  readonly missionId: number;
  readonly difficulty: Difficulty;
  readonly deploymentMode: DeploymentMode;
  readonly carriedSlots?: readonly WeaponId[];
  readonly seed?: number;
}

export interface SimulationSessionDeps {
  readonly scene?: THREE.Scene;
  readonly viewModelScene?: THREE.Scene;
  readonly resourceManager?: ResourceManager;
  readonly audio?: AudioManager;
  readonly vfx?: VFXPool;
  readonly cueBuffer?: PresentationCueBuffer;
  readonly rng?: SimulationRng;
  readonly clock?: SimulationClock;
  readonly collisionWorld?: CollisionWorld;
}

/**
 * Headless deterministic simulation container.
 * Executes exact fixed 1/60s ticks and handles AI perception / strategy striding.
 * Emits audio, visual, and UI notifications through PresentationCueBuffer.
 */
export class SimulationSession implements IResettable {
  public readonly clock: SimulationClock;
  public readonly rng: SimulationRng;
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
  public readonly combatFeedback: CombatFeedbackDirector;
  public readonly combatDamage: CombatDamageResolver;
  public readonly missionDirector: MissionDirector;
  public readonly encounterCoordinator: EncounterCoordinator;
  public readonly guidance: TacticalGuidanceSystem;

  private currentTick = 0;
  private readonly resettables: IResettable[] = [];

  constructor(
    public readonly config: SimulationSessionConfig,
    deps: SimulationSessionDeps = {}
  ) {
    this.clock = deps.clock ?? new SimulationClock(0, 1 / 60);
    this.rng = deps.rng ?? new SimulationRng(config.seed ?? 1337);
    this.cueBuffer = deps.cueBuffer ?? new PresentationCueBuffer();
    this.collisionWorld = deps.collisionWorld ?? new CollisionWorld();
    this.scene = deps.scene ?? new THREE.Scene();
    this.viewModelScene = deps.viewModelScene ?? new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 1000);
    this.resourceManager = deps.resourceManager ?? new ResourceManager();

    this.audio = deps.audio ?? new AudioManager(this.resourceManager, {});
    this.vfx = deps.vfx ?? new VFXPool(this.scene, this.resourceManager);
    this.telemetry = new CombatTelemetryRecorder();
    this.destruction = new DestructionSystem(this.collisionWorld, this.vfx, this.audio);
    this.coordinator = new CombatEngagementCoordinator(this.telemetry);

    this.ballistics = new BallisticSolver(this.vfx, this.telemetry);
    this.projectiles = new ProjectileManager(
      this.scene,
      this.resourceManager,
      this.vfx,
      this.audio,
      this.telemetry
    );
    this.explosives = new ExplosiveManager(
      this.scene,
      this.resourceManager,
      this.vfx,
      this.audio,
      this.projectiles,
      this.telemetry
    );

    this.player = new PlayerController(this.audio);
    this.weapons = new WeaponSystem(
      this.viewModelScene,
      this.audio,
      this.vfx,
      this.projectiles
    );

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
      this.telemetry
    );
    this.healthPickups = new HealthPickupManager(
      this.scene,
      this.resourceManager,
      this.vfx,
      this.audio,
      this.rng
    );
    this.sustainment = new SustainmentEconomyManager();

    this.combatFeedback = new CombatFeedbackDirector(this.audio);
    this.guidance = new TacticalGuidanceSystem();

    const missionCfg = getMissionById(config.missionId);
    this.missionDirector = new MissionDirector(missionCfg, config.difficulty);
    this.encounterCoordinator = new EncounterCoordinator();
    this.encounterCoordinator.resetMode(
      config.missionId,
      config.difficulty,
      config.deploymentMode
    );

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
      getMissionDirector: () => this.missionDirector,
      getActiveScope: () => null,
      getDifficulty: () => this.config.difficulty,
      onHitFeedback: (isHead, killed, dmg, hitKind) => {
        this.cueBuffer.pushUiHit(isHead, killed, dmg, hitKind);
      },
      onKillFeed: (entry) => {
        this.cueBuffer.pushUiKillFeed(entry);
      },
    });

    // Register all resettables
    this.resettables.push(
      this.clock,
      this.player,
      this.weapons,
      this.vehicles,
      this.healthPickups,
      this.combatFeedback,
      this.guidance,
      this.encounterCoordinator
    );

    // Initial loadout reset
    this.weapons.resetLoadout(
      config.carriedSlots?.[0] ?? 'assault_rifle',
      config.carriedSlots
    );
  }

  /**
   * Executes a single fixed simulation tick (1/60s).
   * Coordinates physics, entity movement, projectile flight, and AI striding.
   */
  public stepFixedTick(dt: number = 1 / 60, input: InputQueryPort): void {
    this.currentTick++;
    this.clock.advanceTick();

    const inVehicle = false;
    const weaponCfg = this.weapons.getActiveState().config;

    // 1. Vehicle update
    const hadLook = input.hasPendingLookDelta();
    this.vehicles.update(
      dt,
      input,
      this.player,
      this.camera,
      this.collisionWorld,
      [],
      this.combatDamage.onTurretShotCheck,
      this.combatDamage.onVehicleConvoyDestroyed,
      75,
      hadLook
    );

    // 2. Player movement & physics
    if (!inVehicle) {
      this.player.update(
        dt,
        input,
        this.collisionWorld,
        this.weapons.isAds,
        weaponCfg.mobilityFactor,
        1.0,
        inVehicle
      );
    }

    // 3. Weapons & projectile update
    const { hitscanTargets, lockCandidates } = this.combatDamage.collectFrameTargets();
    const proximityEntities = this.combatDamage.collectProximityPositions();

    this.weapons.update(
      dt,
      input,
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

    this.projectiles.update(
      dt,
      this.collisionWorld,
      (ev) => {
        this.combatDamage.handleExplosionEvent(ev);
      },
      proximityEntities
    );

    // 4. Enemy AI Update
    this.enemies.update(
      dt,
      this.player,
      this.collisionWorld,
      [],
      undefined as any,
      0.05
    );

    // 5. Air combat update
    this.airCombat.update(dt, this.player, this.collisionWorld);

    // 6. Health & sustainment pickups
    this.healthPickups.update(
      dt,
      this.player,
      inVehicle,
      (msg: string) => this.cueBuffer.pushUiAlert(msg),
      (msg: string) => this.cueBuffer.pushUiSubtitle(msg)
    );

    // 7. Flush combat audio & feedback to presentation cue buffer
    this.combatFeedback.flushFrameFeedback((headshot, kill, dmg, kind) => {
      this.cueBuffer.pushUiHit(headshot, kill, dmg, kind);
    });
  }

  public reset(): void {
    this.currentTick = 0;
    this.cueBuffer.clear();
    for (let i = 0; i < this.resettables.length; i++) {
      this.resettables[i].reset();
    }
  }

  public dispose(): void {
    this.audio.dispose();
    this.collisionWorld.clear();
    this.resourceManager.disposeAll();
  }

  public get tickCount(): number {
    return this.currentTick;
  }
}
