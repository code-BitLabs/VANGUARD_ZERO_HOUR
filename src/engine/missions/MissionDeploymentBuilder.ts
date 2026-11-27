import * as THREE from 'three';
import { resolveMissionConsequences } from '@/src/campaign/CampaignEventLedger';
import { TACTICAL_EQUIPMENT_CATALOG } from '@/src/data/attachments';
import { planMissionDeployment } from '@/src/engine/lifecycle/MissionDeploymentPlanner';
import { WorkerBridge } from '@/src/workers/WorkerBridge';
import { DIFFICULTY_COMBAT_PROFILES } from '@/src/schemas/combat.schema';
import type { Difficulty } from '@/src/schemas/common.schema';
import type { MissionConfig } from '@/src/schemas/mission.schema';
import type { WeaponId } from '@/src/schemas/weapon.schema';
import type { ResourceScope } from '@/src/core/ResourceManager';
import type { ResourceManager } from '@/src/core/ResourceManager';
import type { MissionCheckpointSnapshot } from '@/src/gameplay/missions/MissionCheckpoint';
import {
  clampCheckpointVitals,
  validateSafeCheckpointSpawn,
  type CheckpointHazardPoint,
} from '@/src/gameplay/missions/MissionCheckpoint';
import type { MissionLifecycleLoader } from '@/src/engine/lifecycle/MissionLifecycleLoader';
import type { PerformanceMonitor } from '@/src/engine/telemetry/PerformanceMonitor';
import type { DiagnosticRulesEngine } from '@/src/gameplay/diagnostics/DiagnosticRulesEngine';
import type { PlayerDownedCoordinator } from '@/src/engine/lifecycle/PlayerDownedCoordinator';
import type { HudSnapshotPublisher } from '@/src/engine/adapters/HudSnapshotPublisher';
import type { PlaytestExperienceTracker } from '@/src/gameplay/diagnostics/PlaytestTelemetrySummary';
import type { SquadDialogueDirector, DialogueTriggerInput } from '@/src/gameplay/squad/SquadDialogueDirector';
import type { SoloEncounterDirector } from '@/src/gameplay/missions/SoloEncounterDirector';
import type { EncounterDirector } from '@/src/gameplay/missions/EncounterDirector';
import type { SimulationRng } from '@/src/gameplay/simulation/SimulationRng';
import type { EngineRenderer } from '@/src/rendering/Renderer';
import type { DeploymentMode, ReplayMode } from '@/src/schemas/campaign.schema';
import type { ReplayModifierId } from '@/src/data/challenges';
import type { SquadOperatorRecord } from '@/src/schemas/campaign.schema';
import type { SquadFormationType } from '@/src/gameplay/squad/SquadFormationSolver';
import type { BuiltWorldData } from '@/src/world/MapBuilderAsync';
import type { SimulationSystems } from '@/src/engine/composition/SimulationSystems';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import type { SustainmentContext } from '@/src/gameplay/interactables/SustainmentTypes';
import { applyMissionDeployment } from '@/src/engine/composition/applyMissionDeployment';
import type { MissionRuntimeState } from './MissionRuntimeState';

export interface MissionDeploymentDeps {
  systems: SimulationSystems;
  state: MissionRuntimeState;
  rng: SimulationRng;
  renderer: EngineRenderer;
  resources: ResourceManager;
  missionLoader: MissionLifecycleLoader;
  monitor: PerformanceMonitor;
  rulesEngine: DiagnosticRulesEngine;
  downedCoordinator: PlayerDownedCoordinator;
  hudPublisher: HudSnapshotPublisher;
  playtestTracker: PlaytestExperienceTracker;
  squadDialogue: SquadDialogueDirector;
  soloDirector: SoloEncounterDirector;
  encounterDirector: EncounterDirector;
  resetActionRouter(): void;
  resetFrameState(): void;
  emitSquadDialogue(input: DialogueTriggerInput): void;
  clearSquadHudSummary(): void;
  clearSuppressorFlag(): void;

  getWorldData(): BuiltWorldData | null;
  getActiveScope(): ResourceScope | null;
  getDeploymentMode(): DeploymentMode;
  readonly world: SimulationWorld;
  getBaseFov(): number;
  getSustainmentContext: () => SustainmentContext;
  getProgressionSave(): MissionDeploymentSave;
  getReplayMode(): ReplayMode;
}

export interface MissionDeploymentSave {
  readonly activeModifiers?: ReplayModifierId[];
  readonly campaignLedger: Parameters<typeof resolveMissionConsequences>[1];
  readonly activeMissionLoadout: {
    readonly tacticalEquipment: keyof typeof TACTICAL_EQUIPMENT_CATALOG;
    readonly primaryWeapon: WeaponId;
    readonly secondaryWeapon: WeaponId;
    readonly heavyWeapon: WeaponId;
    readonly squadIds?: readonly string[];
    readonly initialFormation?: SquadFormationType;
  };
  readonly squadRoster: readonly SquadOperatorRecord[];
}

/**
 * Deploys mission actors, player and squad after the static world exists.
 *
 * This is a Builder: the stages below are ordered and each depends on the previous one having
 * happened (destructibles before nav upload, nav worker before enemy AI wiring, spawns before the
 * player spawn-hazard check, squad after the player position exists). Keeping them in one module
 * means the order is stated once, and the engine facade just calls it.
 *
 * All buffers are engine-lifetime: nothing here allocates per frame.
 */
export class MissionDeploymentBuilder {
  constructor(private readonly deps: MissionDeploymentDeps) {}

  deployEntitiesAndPlayer(
    mission: MissionConfig,
    difficulty: Difficulty,
    scope: ResourceScope,
    preferredWeapon?: WeaponId,
    restoredCheckpoint?: MissionCheckpointSnapshot
  ): void {
    const worldData = this.deps.getWorldData();
    if (!worldData) return;
    const { systems } = this.deps;

    // Stage 1: restore destructible states implied by completed objectives.
    const completedSet = new Set([
      ...(restoredCheckpoint?.completedObjectiveIds ?? []),
      ...(restoredCheckpoint?.bypassedObjectiveIds ?? []),
    ]);
    const destroyedTargetSet = new Set(restoredCheckpoint?.destroyedTargetIds ?? []);
    if (restoredCheckpoint && (completedSet.size > 0 || destroyedTargetSet.size > 0)) {
      this.deps.missionLoader.reconstructCompletedDestructibles(
        mission,
        completedSet,
        destroyedTargetSet
      );
    }

    // Stage 2: cargo lifts.
    systems.cargoLifts.clear();
    for (const liftDef of worldData.cargoLifts) {
      systems.cargoLifts.registerLift(liftDef);
    }

    // Stage 3: navigation worker (reuse when healthy, otherwise rebuild and upload surfaces).
    const worldScope = this.deps.getActiveScope() ?? scope;
    const bridge = this.deps.state.workerBridge;
    if (!bridge || !bridge.isHealthy()) {
      bridge?.dispose();
      const next = new WorkerBridge(this.deps.resources, worldScope);
      next.uploadNavigationSurfaces(
        systems.collisionWorld.broadphase,
        worldData.elevatedSurfaces,
        worldData.navPortals,
        systems.collisionWorld.getGroundHeightAt
      );
      this.deps.state.workerBridge = next;
    } else {
      bridge.flushCollisionRegionUpdates(systems.collisionWorld.broadphase);
    }
    if (restoredCheckpoint) {
      systems.cargoLifts.normalizeForCheckpoint();
    }
    systems.enemies.setCargoLiftManager(systems.cargoLifts);
    applyMissionDeployment({
      world: this.deps.world,
      deploymentMode: this.deps.getDeploymentMode(),
      difficulty,
      baseFov: this.deps.getBaseFov(),
      coverNodes: worldData.coverNodes,
      roadWaypoints: worldData.roadWaypoints,
      workerBridge: this.deps.state.workerBridge,
      scope,
      onSpawnDrone: null,
      reinforcementSpawner: null,
      sustainmentContext: this.deps.getSustainmentContext,
    });

    // Stage 4: campaign consequences, supply stations, run-state reset.
    const save = this.deps.getProgressionSave();
    this.deps.state.campaignConsequences = resolveMissionConsequences(
      mission.id,
      save.campaignLedger,
      this.deps.getReplayMode()
    );
    const bonusSupplyCharges = this.deps.state.campaignConsequences.bonusSupplyCharges;

    const isSoloMode = this.deps.getDeploymentMode() === 'solo';
    this.deps.soloDirector.reset(isSoloMode, mission.id, difficulty);

    systems.sustainment.clear();
    for (const sc of worldData.supplyCrates) {
      systems.sustainment.registerStation({
        id: sc.id,
        kind: sc.kind ?? 'ammo_crate',
        position: sc.position,
        maxCharges: (sc.maxCharges ?? 2) + bonusSupplyCharges,
        mesh: sc.mesh,
        statusLightMesh: sc.statusLightMesh ?? null,
      });
    }
    if (isSoloMode) {
      for (const soloStation of this.deps.soloDirector.getSoloBonusSupplyStations(mission.id)) {
        const groundY = systems.collisionWorld.getGroundHeightAt(
          soloStation.position.x,
          soloStation.position.z
        );
        systems.sustainment.registerStation({
          id: soloStation.id,
          kind: soloStation.kind,
          position: new THREE.Vector3(
            soloStation.position.x,
            Number.isFinite(groundY) ? groundY : soloStation.position.y,
            soloStation.position.z
          ),
          maxCharges: soloStation.maxCharges,
          label: soloStation.label,
        });
      }
    }
    if (restoredCheckpoint?.sustainmentSnapshot) {
      systems.sustainment.restoreSnapshot(restoredCheckpoint.sustainmentSnapshot);
    }

    systems.telemetry.reset();
    systems.telemetry.setMissionId(mission.id);
    this.deps.encounterDirector.reset(
      mission.id,
      this.deps.state.campaignConsequences,
      this.deps.getDeploymentMode()
    );
    if (restoredCheckpoint) {
      this.deps.state.weaponKills = { ...(restoredCheckpoint.weaponKillsAtCheckpoint ?? {}) };
    } else {
      this.deps.playtestTracker.reset();
      this.deps.state.weaponKills = {};
    }
    this.deps.resetFrameState();
    this.deps.state.setModifiers([...(save.activeModifiers ?? [])]);

    this.deps.monitor.reset();
    this.deps.rulesEngine.reset();
    systems.explosives.reset();
    this.deps.resetActionRouter();
    systems.coordinator.reset();
    systems.coordinator.setDifficulty(difficulty);
    systems.coordinator.setSoloConstraints(this.deps.soloDirector.getEngagementConstraints());
    systems.enemies.setDifficulty(difficulty);
    systems.vehicles.setDifficulty(difficulty);
    systems.vehicles.setMapId(mission.mapId);
    systems.airCombat.setDifficulty(difficulty);
    systems.player.setDifficultyProfile(DIFFICULTY_COMBAT_PROFILES[difficulty]);
    systems.player.setIncomingDamageScale(this.deps.state.modifierEffects.enemyDamageMultiplier);
    systems.weapons.setDamageModifiers(
      this.deps.state.modifierEffects.headshotDamageMultiplier,
      1.0
    );
    this.deps.downedCoordinator.reset();
    this.deps.hudPublisher.publishDownedState(null, 0, true);

    // Stage 5: deployment plan → actors.
    const incompleteObjectives = mission.objectives.filter((o) => !completedSet.has(o.id));
    const deploymentPlan = planMissionDeployment({
      mission,
      completedObjectiveIds: completedSet,
      rollAirJitter: () => this.deps.rng.next(),
    });

    for (const wave of deploymentPlan.groundWaves) {
      systems.enemies.spawnWave(
        wave.archetype,
        wave.count,
        wave.spawnArea,
        wave.radius,
        systems.collisionWorld,
        scope
      );
    }
    for (const vehicle of deploymentPlan.vehicles) {
      systems.vehicles.spawnVehicle(
        vehicle.type,
        vehicle.position,
        vehicle.yaw,
        vehicle.hostile,
        vehicle.isConvoyTarget,
        systems.collisionWorld,
        scope
      );
    }
    for (const airUnit of deploymentPlan.airUnits) {
      systems.airCombat.spawnUnit(
        airUnit.type,
        airUnit.altitude,
        airUnit.orbitRadius,
        airUnit.angle,
        scope
      );
    }
    systems.healthPickups.spawnMapMedStations(
      mission.mapId,
      systems.collisionWorld,
      scope,
      difficulty
    );

    // Stage 6: player spawn and loadout.
    const activeLoadout = save.activeMissionLoadout;
    const equipSpec = TACTICAL_EQUIPMENT_CATALOG[activeLoadout.tacticalEquipment];
    const carriedSlots: WeaponId[] = [
      activeLoadout.primaryWeapon,
      activeLoadout.secondaryWeapon,
      activeLoadout.heavyWeapon,
    ];
    const startWeapon = preferredWeapon ?? activeLoadout.primaryWeapon;

    if (restoredCheckpoint) {
      this.spawnFromCheckpoint(
        mission,
        restoredCheckpoint,
        startWeapon,
        carriedSlots,
        incompleteObjectives
      );
    } else {
      systems.player.spawn(
        mission.playerSpawn.x,
        mission.playerSpawn.y,
        mission.playerSpawn.z,
        mission.playerYaw,
        systems.collisionWorld
      );
      systems.weapons.resetLoadout(startWeapon, carriedSlots);
      if (equipSpec.bonusGrenades > 0) {
        systems.player.resupplyGrenades(equipSpec.bonusGrenades, 6);
      }
      const extraC4 =
        equipSpec.bonusC4 + (this.deps.state.campaignConsequences?.bonusStartingC4 ?? 0);
      if (extraC4 > 0) {
        systems.explosives.resupplyC4(extraC4, 5);
      }
    }

    // Stage 7: squad deployment and deployment dialogue.
    this.deps.clearSquadHudSummary();
    this.deps.clearSuppressorFlag();
    this.deps.squadDialogue.reset();

    if (isSoloMode) {
      systems.friendlySquad.dispose(this.deps.renderer.scene);
      return;
    }

    systems.friendlySquad.initializeForMission({
      scene: this.deps.renderer.scene,
      resourceManager: this.deps.resources,
      scope,
      roster: save.squadRoster,
      preferredSquadIds: activeLoadout.squadIds ?? [],
      spawnOrigin: {
        x: systems.player.position.x,
        y: systems.player.position.y,
        z: systems.player.position.z,
      },
      difficulty,
      bonusMedCharges: equipSpec.bonusSquadMedCharges,
      initialFormation: activeLoadout.initialFormation ?? 'WEDGE',
    });

    // Restore fireteam vitals/life state before anything reads the squad: the first frame after a
    // checkpoint restart must show the checkpoint's fireteam, not a full-health one.
    const squadCheckpoint = restoredCheckpoint?.squadOperators;
    if (squadCheckpoint && squadCheckpoint.length > 0) {
      systems.friendlySquad.restoreCheckpointState(squadCheckpoint);
    }

    const deployedOps = systems.friendlySquad.getOperators();
    const leadOp = deployedOps[0];
    if (leadOp) {
      this.deps.emitSquadDialogue({
        event: 'mission_deploy',
        nowSec: 0,
        operatorId: leadOp.id,
        callsign: leadOp.record.callsign,
        role: leadOp.role,
        missionId: mission.id,
      });
    }
    const firstConsequence = this.deps.state.campaignConsequences?.activeSummaries[0];
    if (firstConsequence && deployedOps[1]) {
      this.deps.emitSquadDialogue({
        event: 'campaign_consequence_ack',
        nowSec: 4.5,
        operatorId: deployedOps[1].id,
        callsign: deployedOps[1].record.callsign,
        role: deployedOps[1].role,
        missionId: mission.id,
        consequenceEventId: firstConsequence.eventId,
      });
    }
  }

  private spawnFromCheckpoint(
    mission: MissionConfig,
    restoredCheckpoint: MissionCheckpointSnapshot,
    startWeapon: WeaponId,
    carriedSlots: WeaponId[],
    incompleteObjectives: MissionConfig['objectives']
  ): void {
    const { systems } = this.deps;
    const hazards: CheckpointHazardPoint[] = [];
    for (const u of systems.enemies.getUnits()) {
      if (u.alive) hazards.push({ x: u.position.x, z: u.position.z });
    }
    for (const veh of systems.vehicles.getVehicles()) {
      if (veh.alive && veh.hostile) hazards.push({ x: veh.position.x, z: veh.position.z });
    }
    for (const ent of systems.destruction.getAll()) {
      if (ent.state !== 'DESTROYED' && ent.blastRadius > 0) {
        hazards.push({ x: ent.position.x, z: ent.position.z });
      }
    }

    const safeSpawn = validateSafeCheckpointSpawn(
      restoredCheckpoint.playerSpawn,
      { ...mission.playerSpawn, yaw: mission.playerYaw },
      systems.collisionWorld,
      hazards
    );
    systems.player.spawn(
      safeSpawn.x,
      safeSpawn.y,
      safeSpawn.z,
      safeSpawn.yaw,
      systems.collisionWorld
    );
    const vitals = clampCheckpointVitals(
      restoredCheckpoint.healthAtCheckpoint,
      restoredCheckpoint.armorAtCheckpoint,
      systems.player.maxHealth,
      systems.player.maxArmor
    );
    systems.player.applyCheckpointVitals(vitals.health, vitals.armor);
    if (typeof restoredCheckpoint.grenadesAtCheckpoint === 'number') {
      systems.player.grenades = Math.max(1, Math.min(4, restoredCheckpoint.grenadesAtCheckpoint));
    }
    if (typeof restoredCheckpoint.c4AtCheckpoint === 'number') {
      systems.explosives.setC4Inventory(restoredCheckpoint.c4AtCheckpoint);
    }

    systems.weapons.resetLoadout(startWeapon, carriedSlots);
    systems.weapons.restoreCheckpointLoadout(
      restoredCheckpoint,
      mission,
      incompleteObjectives.map((o) => ({ type: o.type, actionMeta: o.actionMeta }))
    );
  }
}
