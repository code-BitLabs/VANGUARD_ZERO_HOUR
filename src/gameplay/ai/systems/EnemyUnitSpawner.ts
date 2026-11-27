import * as THREE from 'three';
import { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import { ENEMY_BY_ARCHETYPE } from '@/src/data/enemies';
import {
  DifficultyCombatProfile,
  ENEMY_WEAPON_PROFILES,
  EnemyWeaponClass,
} from '@/src/schemas/combat.schema';
import { EnemyArchetype } from '@/src/schemas/enemy.schema';
import { AgentProfileId, getAgentTraversalProfile } from '@/src/navigation/AgentTraversalProfile';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { buildSoldierRig } from '@/src/world/rigs/EnemyRigBuilder';
import { EnemyRigPool } from '@/src/world/rigs/EnemyRigPool';
import type { SimulationRng } from '@/src/gameplay/simulation/SimulationRng';
import type { CombatEngagementCoordinator } from '@/src/gameplay/combat/CombatEngagementCoordinator';
import type { EnemyUnit } from '../EnemyTypes';

/** Host world services a wave spawn needs; supplied once by the EnemyManager orchestrator. */
export interface EnemySpawnContext {
  readonly scene: THREE.Scene;
  readonly resourceManager: ResourceManager;
  readonly rigPool: EnemyRigPool;
  readonly coordinator?: CombatEngagementCoordinator;
  activeRng(): SimulationRng;
  difficultyProfile(): DifficultyCombatProfile;
  damageMultiplier(): number;
  syncHitboxes(unit: EnemyUnit): void;
  notifyObjectAdded(obj: THREE.Object3D): void;
}

function mapArchetypeToWeapon(archetype: EnemyArchetype, index: number): EnemyWeaponClass {
  switch (archetype) {
    case 'sniper':
      return 'enemy_sniper';
    case 'heavy_armor':
    case 'vehicle_crew':
      return 'enemy_lmg';
    case 'rocket_trooper':
      return 'enemy_rocket';
    case 'drone_operator':
      return 'enemy_smg';
    case 'elite_assault':
      return index % 3 === 2 ? 'enemy_shotgun' : 'enemy_assault_rifle';
    case 'infantry':
    default:
      return index % 4 === 3 ? 'enemy_smg' : 'enemy_assault_rifle';
  }
}

/**
 * Builds fully-formed hostile units (placement, rig acquisition, loadout, per-unit state) and
 * returns them for the manager to register. Unit identity counters live here; registration stays
 * with the registry.
 *
 * Both counters are **mission-scoped, not application-scoped**. `seq` is simulation-visible beyond
 * the id: the patrol yaw, `deathFallSign` and `flankParity` of every unit are derived from it, so a
 * counter that carried across missions (or across a checkpoint restart) spawned the second run's
 * units with the first run's facing and behaviour. It is therefore reset on mission teardown
 * (`resetMissionCounters`) and rewound with the checkpoint (`restoreSequence`).
 */
export class EnemyUnitSpawner {
  private seq = 0;
  private waveSeq = 0;

  constructor(private readonly ctx: EnemySpawnContext) {}

  spawnWave(
    archetype: EnemyArchetype,
    count: number,
    center: { x: number; y: number; z: number },
    radius: number,
    collision: CollisionWorld,
    scope: ResourceScope,
    customSquadId?: string
  ): EnemyUnit[] {
    const cfg = ENEMY_BY_ARCHETYPE[archetype];
    const agentProfile: AgentProfileId =
      archetype === 'heavy_armor' ? 'heavy_infantry' : 'standard_infantry';
    const traversalProfile = getAgentTraversalProfile(agentProfile);
    const squadId = customSquadId ?? `squad_${++this.waveSeq}_${archetype}`;
    const activeRng = this.ctx.activeRng();
    const damageMult = this.ctx.damageMultiplier();
    const diffProf = this.ctx.difficultyProfile();
    const elevatedSpawn = center.y > 0.4;
    const spawned: EnemyUnit[] = [];

    for (let i = 0; i < count; i++) {
      const randA = activeRng.next();
      const randR = activeRng.next();
      const a = (i / Math.max(1, count)) * Math.PI * 2 + randA * 0.45;
      const r =
        count <= 1
          ? 0
          : elevatedSpawn || radius < 2.5
            ? Math.min(radius, 0.75 + randR * Math.max(0.25, radius - 0.75))
            : 2 + randR * Math.max(0.5, radius - 2);
      const x = Math.max(-105, Math.min(105, center.x + Math.cos(a) * r));
      const z = Math.max(-105, Math.min(105, center.z + Math.sin(a) * r));
      const y = elevatedSpawn
        ? collision.getSupportHeightAt(
            x,
            center.y + 0.8,
            z,
            traversalProfile.standingHeight,
            traversalProfile.maxStepHeight,
            traversalProfile.maxSlopeDeg
          )
        : collision.getGroundHeightAt(x, z);
      const spawnPos = new THREE.Vector3(x, y, z);
      const spawnVel = new THREE.Vector3(0, 0, 0);
      const unitId = `enemy_${++this.seq}`;
      // Push spawn position out of any solid walls or barriers immediately
      collision.resolvePlayerCapsule(
        spawnPos,
        spawnVel,
        traversalProfile.capsuleRadius,
        traversalProfile.standingHeight,
        traversalProfile.maxStepHeight,
        0.016,
        unitId,
        undefined,
        undefined,
        traversalProfile.maxSlopeDeg
      );

      const pooled = this.ctx.rigPool.acquire(archetype, cfg.accentColor, scope, () =>
        buildSoldierRig(cfg.accentColor, archetype, scope, this.ctx.resourceManager)
      );
      const rig = pooled.rig;
      rig.root.position.copy(spawnPos);
      if (!pooled.isRecycled) {
        this.ctx.scene.add(rig.root);
        this.ctx.notifyObjectAdded(rig.root);
        this.ctx.resourceManager.register('object3d', scope, () =>
          this.ctx.scene.remove(rig.root)
        );
      }

      const hp = Math.round(cfg.maxHealth * (0.85 + 0.15 * damageMult));
      const armor = Math.round(cfg.maxArmor * damageMult);
      const weaponClass = mapArchetypeToWeapon(archetype, i);
      const weaponProf = ENEMY_WEAPON_PROFILES[weaponClass];

      // Stagger initial patrol facing angles so not every unit stares straight down the spawn road
      const patrolYaw = ((i * 1.618 + this.seq * 0.7) % 1) * Math.PI * 2 - Math.PI;
      rig.root.rotation.y = patrolYaw;

      this.ctx.coordinator?.registerUnit(unitId, squadId);

      const unit: EnemyUnit = {
        id: unitId,
        squadId,
        archetype,
        displayName: cfg.displayName,
        role: cfg.role,
        weaponClass,
        alive: true,
        health: hp,
        maxHealth: hp,
        armor,
        state: 'UNAWARE',
        position: spawnPos,
        velocity: spawnVel,
        bodyCenter: new THREE.Vector3(),
        headPosition: new THREE.Vector3(),
        lowerBodyCenter: new THREE.Vector3(),
        torsoBoxMin: new THREE.Vector3(),
        torsoBoxMax: new THREE.Vector3(),
        lowerBodyBoxMin: new THREE.Vector3(),
        lowerBodyBoxMax: new THREE.Vector3(),
        yaw: patrolYaw,
        patrolOrigin: spawnPos.clone(),
        patrolYaw,
        patrolTimer: 1.5 + (i % 4) * 0.9,
        waypoint: spawnPos.clone(),
        hasValidWaypoint: false,
        coverTarget: null,
        hasLos: false,
        losBlockerId: null,
        losLostDurationSec: 99,
        obstructionStartSec: null,
        blockedShotAttempts: 0,
        lastLosRecoverySec: null,
        detectedPlayer: false,
        lastKnownPosition: null,
        lkpTimestampSec: -999,
        initialGraceTimerSec: diffProf.groundInitialGraceSec + (i % 3) * 0.25,
        stateTimerSec: 0,
        reactionTimerSec: 0,
        aimDurationSec: 0,
        fireTimer: 0.4 + (i % 5) * 0.18,
        burstShotsRemaining: 0,
        burstShotIndex: 0,
        ammoInMag: weaponProf.magazineSize,
        magSize: weaponProf.magazineSize,
        isReloading: false,
        reloadTimerSec: 0,
        grenadeCooldown: 7 + (i % 4) * 2.5,
        hitReactTimer: 0,
        deathTimer: 0,
        deathFallSign: this.seq % 2 === 0 ? 1 : -1,
        flankParity: this.seq % 2 === 0 ? 1 : -1,
        rigRef: rig,
        rigAccentHex: cfg.accentColor,
        rigRecycled: false,
        walkPhase: (i * 0.8) % (Math.PI * 2),
        aiAccum: (i % 6) * 0.02,
        isMoving: false,
        lastSpreadRad: weaponProf.baseSpreadRad,
        lastDamageDealt: 0,
        lastDamageTimeSec: null,
        lastColliderHit: null,
        activeContacts: 0,
        maxPenetrationDepth: 0,
        avoidanceDirX: 0,
        avoidanceDirZ: 0,
        avoidanceLatchTimerSec: 0,
        meshRoot: rig.root,
        pelvisGroup: rig.pelvisGroup,
        torsoGroup: rig.torsoGroup,
        leftLeg: rig.leftLeg,
        rightLeg: rig.rightLeg,
        leftKnee: rig.leftKnee,
        rightKnee: rig.rightKnee,
        weaponArm: rig.weaponArm,
        rightForearm: rig.rightForearm,
        leftArm: rig.leftArm,
        leftForearm: rig.leftForearm,
        headMesh: rig.headMesh,
        muzzleFlash: rig.muzzleFlash,
        hipRestY: rig.hipRestY,
        animCrouchBlend: 0,
        animAimBlend: 0,
        animFireRecoilTimer: 0,
        animMuzzleFlashTimer: 0,
        animHitDirYaw: 0,
        animHitHeadshot: false,
        animPrevYaw: patrolYaw,
        animTurnLean: 0,
        animTime: (i * 0.43) % 6.28,
        hasSpawnedDrone: false,
        healthDropEvaluated: false,
        telegraphTimerSec: 0,
        telegraphDurationSec: 0,
        telegraphKind: null,
        agentProfile,
        activePortalId: -1,
        activePortalKind: null,
        targetLiftId: null,
        targetFloorIndex: -1,
        portalWaitTimerSec: 0,
        isRidingLift: false,
        grounded: true,
        actualHorizSpeed: 0,
        actualVertSpeed: 0,
        stuckTimerSec: 0,
        lastProgressX: spawnPos.x,
        lastProgressZ: spawnPos.z,
        shotsFiredSinceRelocate: 0,
        squadOrder: null,
      };
      this.ctx.syncHitboxes(unit);
      spawned.push(unit);
    }

    return spawned;
  }

  /**
   * Resets both per-mission identity counters.
   *
   * Called from `EnemyManager.clear()`, the teardown every mission transition funnels through, so a
   * reused application-lifetime spawner numbers a mission's units exactly as a freshly constructed
   * one would. Safe because `clear()` has already emptied the registry and every id the counter
   * could collide with is gone.
   */
  resetMissionCounters(): void {
    this.seq = 0;
    this.waveSeq = 0;
  }

  /** Sequence the next unit id will use; also the source of its spawn facing and behaviour parity. */
  getSequence(): number {
    return this.seq;
  }

  /**
   * Rewinds the sequence to a checkpoint's value.
   *
   * Monotonic in one direction only: it never moves the counter *below* a value this deployment has
   * already emitted. Both restart paths redeploy the attempt before the restore runs, so the clamp is
   * what guarantees the next spawn cannot reuse a live `enemy_N` id. In practice the checkpoint was
   * captured in an attempt that had spawned every wave the redeploy spawns, so the restored value is
   * the higher one and the restore is exact.
   */
  restoreSequence(sequence: number): void {
    if (!Number.isFinite(sequence)) return;
    this.seq = Math.max(this.seq, Math.trunc(sequence));
  }
}
