import * as THREE from 'three';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import { ENEMY_BY_ARCHETYPE } from '@/src/data/enemies';
import { VFXPool } from '@/src/effects/VFXPool';
import type { CharacterMoveResult, PhysicsBodyInspectorRow } from '@/src/physics/contracts/PhysicsTypes';
import { CollisionWorld, RayHit } from '@/src/physics/CollisionWorld';
import {
  AUTHORITATIVE_COMBAT_CONFIG,
  DIFFICULTY_COMBAT_PROFILES,
  DifficultyCombatProfile,
  ENEMY_WEAPON_PROFILES,
  EnemyWeaponClass,
} from '@/src/schemas/combat.schema';
import { Difficulty } from '@/src/schemas/common.schema';
import { EnemyArchetype } from '@/src/schemas/enemy.schema';
import { IncomingThreatWarning, MiniMapBlip } from '@/src/schemas/events.schema';
import {
  AgentProfileId,
  getAgentTraversalProfile,
} from '@/src/navigation/AgentTraversalProfile';
import { WorkerBridge } from '@/src/workers/WorkerBridge';
import { buildSoldierRig } from '@/src/world/rigs/EnemyRigBuilder';
import { EnemyRigPool } from '@/src/world/rigs/EnemyRigPool';
import { SimulationRng } from '@/src/gameplay/simulation/SimulationRng';
import {
  stepEnemyDeathAnimation,
  stepEnemyLocomotionAnimation,
  updateOccludedSniperLaser,
} from './EnemyAnimationSync';
import { EnemySeparationGrid, stepEnemyLocomotion } from './EnemyLocomotionSolver';
import {
  buildEnemyDebugInspectorRows,
  buildEnemyPhysicsInspectorRows,
  fillEnemyMiniMapBlips,
} from './EnemyTelemetryMapper';
import {
  computeEnemyReactionDelay,
  CoverCandidateSlot,
  evaluateTacticalCover,
} from './EnemyTacticalPerceptionSolver';
import { SquadTacticsCoordinator } from './SquadTacticsCoordinator';
import { stepEnemyAwarenessFsm } from './EnemyAiFsm';
import { BallisticSolver } from '@/src/gameplay/combat/BallisticSolver';
import { CargoLiftManager, CargoLiftOccupantProxy } from '@/src/gameplay/interactables/CargoLiftManager';
import { CombatEngagementCoordinator } from '@/src/gameplay/combat/CombatEngagementCoordinator';
import { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import type { EnemyDebugInspectorRow } from '@/src/core/contracts/telemetry';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { ProjectileManager } from '@/src/gameplay/combat/ProjectileManager';
import { HitscanTarget } from '@/src/gameplay/weapons/WeaponSystem';
import type { IResettable } from '@/src/core/contracts/IResettable';
import type { EnemyUnit } from './EnemyTypes';
import { EnemySensoryEvaluator } from './systems/EnemySensoryEvaluator';
import { EnemySquadTacticsSync } from './systems/EnemySquadTacticsSync';
import { EnemyLocomotionController } from './systems/EnemyLocomotionController';
import { EnemyCombatRangedCycle } from './systems/EnemyCombatRangedCycle';

export type { EnemyUnit } from './EnemyTypes';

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

export class EnemyManager implements IResettable {
  public readonly sensoryEvaluator = new EnemySensoryEvaluator();
  public readonly squadSync: EnemySquadTacticsSync;
  public readonly locomotionController = new EnemyLocomotionController();
  public readonly combatRangedCycle: EnemyCombatRangedCycle;
  private enemies: EnemyUnit[] = [];
  private navEpoch = 0;
  private seq = 0;
  private waveSeq = 0;
  private readonly squadTactics = new SquadTacticsCoordinator();
  private difficulty: Difficulty = 'normal';
  private difficultyMult = 1.0;
  private readonly rigPool = new EnemyRigPool();
  private readonly activeCorpseQueue: EnemyUnit[] = [];

  private readonly _muzzlePos = new THREE.Vector3();
  private readonly _coverCandScratch = new THREE.Vector3();
  private readonly _coverRayHit: RayHit = {
    hit: false,
    distance: 0,
    pointX: 0,
    pointY: 0,
    pointZ: 0,
    normalX: 0,
    normalY: 0,
    normalZ: 0,
    collider: null,
  };
  private readonly _whiskerRayHit: RayHit = {
    hit: false,
    distance: 0,
    pointX: 0,
    pointY: 0,
    pointZ: 0,
    normalX: 0,
    normalY: 0,
    normalZ: 0,
    collider: null,
  };
  private readonly _moveResultScratch: CharacterMoveResult = {
    grounded: false,
    hitCeiling: false,
    hitWall: false,
    hitHorizontal: false,
    steppedUp: false,
    clampedWorldBounds: false,
    lastBlockerId: null,
    wallNormalX: 0,
    wallNormalY: 0,
    wallNormalZ: 0,
    penetrationCorrected: 0,
    activeContacts: 0,
    maxPenetrationDepth: 0,
  };
  private readonly _hitscanPool: Array<{
    target: HitscanTarget;
    unit: EnemyUnit | null;
    cb: ((unit: EnemyUnit, damage: number, isHeadshot: boolean, killed: boolean) => void) | null;
  }> = [];
  private readonly _proxPool: Array<{ position: THREE.Vector3; radius: number }> = [];
  private readonly _blipPool: MiniMapBlip[] = [];
  private readonly _liftProxyPool: CargoLiftOccupantProxy[] = [];
  private readonly enemyById = new Map<string, EnemyUnit>();
  private readonly separationGrid = new EnemySeparationGrid();
  private readonly livingSquadmatesBySquad = new Map<string, EnemyUnit[]>();
  private readonly _coverCandPool: Array<{
    node: THREE.Vector3;
    candX: number;
    candZ: number;
    maxScore: number;
  }> = [];
  private squadmatesCacheDirty = true;
  private cargoLiftManager: CargoLiftManager | null = null;
  private activeWorkerBridge: WorkerBridge | null = null;
  private detailedTelemetryActive = false;
  private onObjectAddedToScene?: (obj: THREE.Object3D) => void;
  private sniperLaserLine: THREE.Line | null = null;
  private sniperLaserPositions: Float32Array | null = null;
  public rng: SimulationRng = new SimulationRng(777);

  constructor(
    private readonly scene: THREE.Scene,
    private readonly resourceManager: ResourceManager,
    private readonly vfx: VFXPool,
    private readonly audio: AudioManager,
    private readonly projectiles: ProjectileManager,
    private readonly coordinator?: CombatEngagementCoordinator,
    private readonly ballistics?: BallisticSolver,
    private readonly telemetry?: CombatTelemetryRecorder
  ) {
    const laserPositions = new Float32Array(6);
    const laserGeo = new THREE.BufferGeometry();
    laserGeo.setAttribute('position', new THREE.BufferAttribute(laserPositions, 3));
    const laserMat = new THREE.LineBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.82,
    });
    this.resourceManager.registerGeometry(laserGeo, 'shared', 'sniper_laser_geo');
    this.resourceManager.registerMaterial(laserMat, 'shared', 'sniper_laser_mat');
    const laserLine = new THREE.Line(laserGeo, laserMat);
    laserLine.frustumCulled = false;
    laserLine.visible = false;
    this.scene.add(laserLine);
    this.resourceManager.register('object3d', 'shared', () => this.scene.remove(laserLine));
    this.sniperLaserLine = laserLine;
    this.sniperLaserPositions = laserPositions;
    this.squadSync = new EnemySquadTacticsSync(this.squadTactics);
    this.combatRangedCycle = new EnemyCombatRangedCycle({
      ballistics: this.ballistics ?? null,
      projectiles: this.projectiles,
      vfx: this.vfx,
      audio: this.audio,
      telemetry: this.telemetry ?? null,
      coordinator: this.coordinator,
      rng: this.rng,
      tryPlayTacticalBark: (barkId, pos) => this.tryPlayTacticalBark(barkId, pos),
    });
  }

  setDifficulty(difficulty: Difficulty): void {
    this.difficulty = difficulty;
    const prof = DIFFICULTY_COMBAT_PROFILES[difficulty];
    this.difficultyMult = prof.damageMultiplier;
    this.coordinator?.setDifficulty(difficulty);
    for (let i = 0; i < this.enemies.length; i++) {
      this.syncUnitHitboxes(this.enemies[i]);
    }
  }

  setCargoLiftManager(mgr: CargoLiftManager | null): void {
    this.cargoLiftManager = mgr;
  }

  setWorkerBridge(bridge: WorkerBridge | null): void {
    this.activeWorkerBridge = bridge;
  }

  setDetailedTelemetryActive(active: boolean): void {
    this.detailedTelemetryActive = active;
  }

  setOnObjectAddedToScene(cb?: (obj: THREE.Object3D) => void): void {
    this.onObjectAddedToScene = cb;
  }

  fillLiftOccupantProxies(player: PlayerController, out: CargoLiftOccupantProxy[]): void {
    out.length = 0;
    let slotIdx = 0;
    const ensureProxy = (
      id: string,
      isPlayer: boolean,
      pos: THREE.Vector3,
      vel: THREE.Vector3,
      height: number
    ) => {
      let proxy = this._liftProxyPool[slotIdx];
      if (!proxy) {
        proxy = { id, isPlayer, pos, vel, height };
        this._liftProxyPool.push(proxy);
      } else {
        proxy.id = id;
        proxy.isPlayer = isPlayer;
        proxy.pos = pos;
        proxy.vel = vel;
        proxy.height = height;
      }
      out.push(proxy);
      slotIdx++;
    };

    if (player.alive) {
      ensureProxy('player', true, player.position, player.velocity, player.isCrouching ? 1.15 : 1.8);
    }
    for (let i = 0; i < this.enemies.length; i++) {
      const u = this.enemies[i];
      if (!u.alive) continue;
      const prof = getAgentTraversalProfile(u.agentProfile);
      ensureProxy(u.id, false, u.position, u.velocity, prof.standingHeight);
    }
  }

  getUnits(): readonly EnemyUnit[] {
    return this.enemies;
  }

  getSquadTacticsCoordinator(): SquadTacticsCoordinator {
    return this.squadTactics;
  }

  /**
   * Alerts unaware/suspicious enemies near a world event (e.g. sweeping searchlight spotting the player).
   */
  alertSquadsNearPosition(pos: THREE.Vector3, radius: number, nowSec: number): number {
    let alerted = 0;
    const rSq = radius * radius;
    for (let i = 0; i < this.enemies.length; i++) {
      const u = this.enemies[i];
      if (!u.alive) continue;
      const dx = u.position.x - pos.x;
      const dz = u.position.z - pos.z;
      if (dx * dx + dz * dz > rSq) continue;
      u.initialGraceTimerSec = 0;
      if (!u.lastKnownPosition) u.lastKnownPosition = new THREE.Vector3();
      u.lastKnownPosition.copy(pos);
      u.lkpTimestampSec = nowSec;
      if (u.state === 'UNAWARE' || u.state === 'SUSPICIOUS') {
        u.state = 'INVESTIGATING';
        u.stateTimerSec = AUTHORITATIVE_COMBAT_CONFIG.investigateDurationSec;
        alerted++;
      }
    }
    return alerted;
  }

  private lastTacticalBarkMs = -4000;

  /**
   * Alerts nearby unaware/suspicious enemies to investigate a distinct bullet-impact surface sound
   * without leaking the player's position (keeps gunshot, mechanical, and impact acoustics separate).
   */
  notifyBulletImpactSound(impactPoint: THREE.Vector3, radiusMeters: number): number {
    if (radiusMeters <= 0) return 0;
    const nowSec = this.telemetry?.getElapsedSec() ?? 0;
    let alerted = 0;
    const rSq = radiusMeters * radiusMeters;
    for (let i = 0; i < this.enemies.length; i++) {
      const u = this.enemies[i];
      if (!u.alive) continue;
      if (u.state !== 'UNAWARE' && u.state !== 'SUSPICIOUS') continue;
      const dx = u.position.x - impactPoint.x;
      const dy = u.position.y - impactPoint.y;
      const dz = u.position.z - impactPoint.z;
      if (dx * dx + dy * dy + dz * dz > rSq) continue;
      const prev = u.state;
      u.state = 'INVESTIGATING';
      u.stateTimerSec = AUTHORITATIVE_COMBAT_CONFIG.investigateDurationSec;
      if (!u.lastKnownPosition) u.lastKnownPosition = new THREE.Vector3();
      u.lastKnownPosition.copy(impactPoint);
      u.lkpTimestampSec = nowSec;
      this.telemetry?.recordStateTransition(u.id, u.squadId, 'ground', prev, 'INVESTIGATING');
      alerted++;
    }
    return alerted;
  }

  private tryPlayTacticalBark(
    kind: 'enemy_bark_flank' | 'enemy_bark_frag',
    pos: THREE.Vector3
  ): void {
    const nowMs = (this.telemetry?.getElapsedSec() ?? 0) * 1000;
    if (nowMs - this.lastTacticalBarkMs < 2400) return;
    this.lastTacticalBarkMs = nowMs;
    this.audio.playSpatial(kind, pos.x, pos.y + 1.55, pos.z, 6, 0.62);
  }

  getActiveThreatWarning(player: PlayerController): IncomingThreatWarning | null {
    // Hostile live grenade near the player takes top urgency so the player can displace from cover
    const liveGrenade = this.projectiles.getNearestHostileGrenade(player.position, 11.5);
    if (liveGrenade) {
      return {
        kind: 'grenade',
        label: `INCOMING FRAG GRENADE (${Math.max(1, Math.round(liveGrenade.distanceM))}m) — MOVE`,
        progress: Number(liveGrenade.progress.toFixed(2)),
        angleRad: player.computeRelativeThreatAngle(liveGrenade.x, liveGrenade.z),
      };
    }

    let bestUnit: EnemyUnit | null = null;
    let bestProgress = -1;

    for (let i = 0; i < this.enemies.length; i++) {
      const u = this.enemies[i];
      if (!u.alive || !u.telegraphKind || u.telegraphDurationSec <= 0 || u.telegraphTimerSec <= 0) {
        continue;
      }
      const progress = Math.min(
        1,
        Math.max(0, 1 - u.telegraphTimerSec / Math.max(0.05, u.telegraphDurationSec))
      );
      if (progress > bestProgress) {
        bestProgress = progress;
        bestUnit = u;
      }
    }

    if (!bestUnit || !bestUnit.telegraphKind) return null;

    return {
      kind: bestUnit.telegraphKind,
      label:
        bestUnit.telegraphKind === 'sniper'
          ? 'SNIPER LASER LOCK — TAKE COVER'
          : 'INCOMING RPG LOCK — EVADE',
      progress: Number(bestProgress.toFixed(2)),
      angleRad: player.computeRelativeThreatAngle(bestUnit.position.x, bestUnit.position.z),
    };
  }

  private syncUnitHitboxes(u: EnemyUnit): void {
    const baseScale = u.archetype === 'heavy_armor' ? 1.22 : 1.1;
    const hitboxScale = DIFFICULTY_COMBAT_PROFILES[this.difficulty].enemyHitboxScale;
    const widthScale = baseScale * hitboxScale;
    const stanceScale = 1 - 0.22 * u.animCrouchBlend;
    const px = u.position.x;
    const py = u.position.y;
    const pz = u.position.z;

    // Contiguous 3-zone vertical hit volumes with zero gaps:
    // Lower body (legs): 0.00 -> 0.75 * baseScale * stanceScale
    // Upper torso: 0.75 -> 1.45 * baseScale * stanceScale
    // Head sphere: centered at 1.65 * baseScale * stanceScale (radius 0.32 * widthScale spans 1.33..1.97)
    const legTopY = py + 0.75 * baseScale * stanceScale;
    const torsoTopY = py + 1.45 * baseScale * stanceScale;

    u.headPosition.set(px, py + 1.65 * baseScale * stanceScale, pz);
    u.bodyCenter.set(px, (legTopY + torsoTopY) * 0.5, pz);
    u.lowerBodyCenter.set(px, (py + legTopY) * 0.5, pz);

    const torsoHalfW = 0.39 * widthScale;
    u.torsoBoxMin.set(px - torsoHalfW, legTopY, pz - torsoHalfW);
    u.torsoBoxMax.set(px + torsoHalfW, torsoTopY, pz + torsoHalfW);

    const lowerHalfW = 0.35 * widthScale;
    u.lowerBodyBoxMin.set(px - lowerHalfW, py, pz - lowerHalfW);
    u.lowerBodyBoxMax.set(px + lowerHalfW, legTopY, pz + lowerHalfW);
  }

  spawnWave(
    archetype: EnemyArchetype,
    count: number,
    center: { x: number; y: number; z: number },
    radius: number,
    collision: CollisionWorld,
    scope: ResourceScope,
    customSquadId?: string
  ): void {
    const cfg = ENEMY_BY_ARCHETYPE[archetype];
    const agentProfile: AgentProfileId =
      archetype === 'heavy_armor' ? 'heavy_infantry' : 'standard_infantry';
    const traversalProfile = getAgentTraversalProfile(agentProfile);
    const squadId = customSquadId ?? `squad_${++this.waveSeq}_${archetype}`;
    const activeRng = this.ballistics?.rng ?? this.rng;
    const diffProf = DIFFICULTY_COMBAT_PROFILES[this.difficulty];
    const elevatedSpawn = center.y > 0.4;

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

      const pooled = this.rigPool.acquire(archetype, cfg.accentColor, scope, () =>
        buildSoldierRig(cfg.accentColor, archetype, scope, this.resourceManager)
      );
      const rig = pooled.rig;
      rig.root.position.copy(spawnPos);
      if (!pooled.isRecycled) {
        this.scene.add(rig.root);
        this.onObjectAddedToScene?.(rig.root);
        this.resourceManager.register('object3d', scope, () => this.scene.remove(rig.root));
      }

      const hp = Math.round(cfg.maxHealth * (0.85 + 0.15 * this.difficultyMult));
      const armor = Math.round(cfg.maxArmor * this.difficultyMult);
      const weaponClass = mapArchetypeToWeapon(archetype, i);
      const weaponProf = ENEMY_WEAPON_PROFILES[weaponClass];

      // Stagger initial patrol facing angles so not every unit stares straight down the spawn road
      const patrolYaw = ((i * 1.618 + this.seq * 0.7) % 1) * Math.PI * 2 - Math.PI;
      rig.root.rotation.y = patrolYaw;

      this.coordinator?.registerUnit(unitId, squadId);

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
      this.syncUnitHitboxes(unit);
      this.enemies.push(unit);
      this.enemyById.set(unit.id, unit);
      this.squadmatesCacheDirty = true;
    }
  }

  getUnitById(id: string): EnemyUnit | undefined {
    return this.enemyById.get(id);
  }

  private rebuildLivingSquadmatesCache(): void {
    for (const list of this.livingSquadmatesBySquad.values()) {
      list.length = 0;
    }
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.alive) continue;
      let list = this.livingSquadmatesBySquad.get(e.squadId);
      if (!list) {
        list = [];
        this.livingSquadmatesBySquad.set(e.squadId, list);
      }
      list.push(e);
    }
    this.squadmatesCacheDirty = false;
  }

  fillHitscanTargets(
    out: HitscanTarget[],
    onEnemyHit: (unit: EnemyUnit, damage: number, isHeadshot: boolean, killed: boolean) => void
  ): void {
    let slotIdx = 0;
    const hitboxScale = DIFFICULTY_COMBAT_PROFILES[this.difficulty].enemyHitboxScale;
    for (let i = 0; i < this.enemies.length; i++) {
      const u = this.enemies[i];
      if (!u.alive) continue;
      const scale = (u.archetype === 'heavy_armor' ? 1.22 : 1.1) * hitboxScale;
      let slot = this._hitscanPool[slotIdx];
      if (!slot) {
        const newSlot: {
          target: HitscanTarget;
          unit: EnemyUnit | null;
          cb: ((unit: EnemyUnit, damage: number, isHeadshot: boolean, killed: boolean) => void) | null;
        } = {
          unit: null,
          cb: null,
          target: {
            id: u.id,
            kind: 'enemy',
            name: u.displayName,
            alive: true,
            position: u.bodyCenter,
            hitRadius: 0.56 * scale,
            headPosition: u.headPosition,
            headRadius: 0.32 * scale,
            lowerBodyPosition: u.lowerBodyCenter,
            lowerBodyRadius: 0.42 * scale,
            torsoBoxMin: u.torsoBoxMin,
            torsoBoxMax: u.torsoBoxMax,
            lowerBodyBoxMin: u.lowerBodyBoxMin,
            lowerBodyBoxMax: u.lowerBodyBoxMax,
            onHit: (damage, isHeadshot, hitPoint, _hitZone, armorPenetration, _hitDir, impulseWeight) => {
              const cur = newSlot.unit;
              if (!cur) return;
              const killed = this.damageUnit(
                cur,
                damage,
                isHeadshot,
                hitPoint,
                armorPenetration,
                impulseWeight
              );
              newSlot.cb?.(cur, damage, isHeadshot, killed);
            },
          },
        };
        this._hitscanPool.push(newSlot);
        slot = newSlot;
      }
      slot.unit = u;
      slot.cb = onEnemyHit;
      const t = slot.target;
      t.id = u.id;
      t.name = u.displayName;
      t.alive = u.alive;
      t.position = u.bodyCenter;
      t.hitRadius = 0.56 * scale;
      t.headPosition = u.headPosition;
      t.headRadius = 0.32 * scale;
      t.lowerBodyPosition = u.lowerBodyCenter;
      t.lowerBodyRadius = 0.42 * scale;
      t.torsoBoxMin = u.torsoBoxMin;
      t.torsoBoxMax = u.torsoBoxMax;
      t.lowerBodyBoxMin = u.lowerBodyBoxMin;
      t.lowerBodyBoxMax = u.lowerBodyBoxMax;
      out.push(t);
      slotIdx++;
    }
    return;
  }

  damageUnit(
    unit: EnemyUnit,
    damage: number,
    isHeadshot: boolean,
    stimulusOrigin?: THREE.Vector3,
    armorPenetration = 0.45,
    impulseWeight = 1.0
  ): boolean {
    if (!unit.alive) return false;
    unit.initialGraceTimerSec = 0;
    const hadArmor = unit.armor > 0;
    let remaining = damage;
    let armorAbsorbed = 0;
    if (hadArmor && !isHeadshot) {
      // Weapon armor penetration controls real plate mitigation:
      // Low-AP weapons (Shotgun 0.22, SMG 0.25) lose ~55% to heavy plates; High-AP (Sniper 0.92, LMG 0.65) punch through.
      const clampedAp = Math.max(0.05, Math.min(1.0, armorPenetration));
      const plateMitigation = Math.max(0.06, 0.74 * (1 - clampedAp));
      armorAbsorbed = Math.min(unit.armor, damage * plateMitigation);
      unit.armor = Math.max(0, unit.armor - armorAbsorbed);
      remaining = Math.max(1, damage - armorAbsorbed);
    }
    const armorBroken = hadArmor && unit.armor <= 0 && !isHeadshot;
    unit.lastArmorBroken = armorBroken;
    unit.health -= remaining;

    unit.hitReactTimer = 0.22;
    unit.animHitHeadshot = isHeadshot;
    unit.deathImpulseStrength = Math.max(0.7, Math.min(2.4, impulseWeight));
    if (stimulusOrigin) {
      const hitWorldYaw = Math.atan2(stimulusOrigin.x - unit.position.x, stimulusOrigin.z - unit.position.z);
      unit.animHitDirYaw = this.normalizeAngle(hitWorldYaw - unit.yaw);
      // Knock backward on frontal hits (cos >= 0), pitch forward on rear hits (cos < 0)
      unit.deathFallSign = Math.cos(unit.animHitDirYaw) >= 0 ? -1 : 1;
    } else {
      unit.animHitDirYaw = 0;
    }

    if (unit.health <= 0) {
      unit.lastHitKind = isHeadshot ? 'headshot' : armorBroken ? 'armor_break' : 'kill';
    } else if (isHeadshot) {
      unit.lastHitKind = 'headshot';
    } else if (armorBroken) {
      unit.lastHitKind = 'armor_break';
    } else if (hadArmor && armorAbsorbed > 0) {
      unit.lastHitKind = 'armor_deflect';
    } else {
      unit.lastHitKind = 'flesh';
    }

    // Release active shooting token while staggered by incoming hit
    this.coordinator?.releaseLease(unit.id, 'staggered_by_hit');

    const nowSec = this.telemetry?.getElapsedSec() ?? 0;
    if (unit.state === 'UNAWARE' || unit.state === 'SUSPICIOUS') {
      const prev = unit.state;
      unit.state = 'INVESTIGATING';
      unit.stateTimerSec = AUTHORITATIVE_COMBAT_CONFIG.investigateDurationSec;
      this.telemetry?.recordStateTransition(unit.id, unit.squadId, 'ground', prev, 'INVESTIGATING');
      if (stimulusOrigin) {
        if (!unit.lastKnownPosition) unit.lastKnownPosition = new THREE.Vector3();
        unit.lastKnownPosition.copy(stimulusOrigin);
        unit.lkpTimestampSec = nowSec;
      }
      this.telemetry?.recordEvent(
        'ALERT_STATE',
        unit.id,
        unit.squadId,
        'ground',
        `${unit.id} took fire -> INVESTIGATING`
      );
    }

    if (unit.health <= 0) {
      const prevBeforeDeath = unit.state;
      unit.health = 0;
      unit.alive = false;
      unit.state = 'DEAD';
      unit.deathTimer = 0;
      this.enqueueCorpseForRingBuffer(unit);
      this.cargoLiftManager?.cancelRequestsForEntity(unit.id);
      this.telemetry?.recordStateTransition(unit.id, unit.squadId, 'ground', prevBeforeDeath, 'DEAD');
      this.coordinator?.notifyUnitDisabled(unit.id, unit.squadId, 'ground', 'death');
      return true;
    }
    return false;
  }

  private enqueueCorpseForRingBuffer(unit: EnemyUnit): void {
    this.activeCorpseQueue.push(unit);
    while (this.activeCorpseQueue.length > EnemyRigPool.MAX_ACTIVE_CORPSES) {
      const oldest = this.activeCorpseQueue.shift();
      if (oldest && !oldest.rigRecycled && oldest.rigRef) {
        oldest.rigRecycled = true;
        this.rigPool.release(oldest.archetype, oldest.rigAccentHex ?? '', oldest.rigRef);
      }
    }
  }

  applyRadialExplosion(
    x: number,
    y: number,
    z: number,
    radius: number,
    damage: number,
    onEnemyKilled: (u: EnemyUnit) => void
  ): void {
    for (let i = 0; i < this.enemies.length; i++) {
      const u = this.enemies[i];
      if (!u.alive) continue;
      const dist = Math.hypot(u.position.x - x, u.position.y + 1 - y, u.position.z - z);
      if (dist <= radius) {
        const falloff = 1 - (dist / radius) * 0.72;
        const killed = this.damageUnit(u, damage * falloff, false);
        if (killed) onEnemyKilled(u);
      }
    }
  }

  update(
    dt: number,
    player: PlayerController,
    collision: CollisionWorld,
    coverNodes: THREE.Vector3[],
    workerBridge: WorkerBridge,
    aiMidIntervalSec: number,
    onSpawnDrone?: (x: number, y: number, z: number) => void
  ): void {
    this.squadSync.flushNavPathInbox(this.enemyById);
    this.activeWorkerBridge = workerBridge;
    const px = player.position.x;
    const py = player.position.y;
    const pz = player.position.z;
    this.separationGrid.rebuild(this.enemies);
    this.rebuildLivingSquadmatesCache();

    this.squadSync.updateSquadTactics(dt, this.enemies, player);
    this.squadSync.updateOffThreadPaths(dt, this.enemies, workerBridge, py, this.navEpoch);

    for (let i = 0; i < this.enemies.length; i++) {
      const u = this.enemies[i];
      if (!u.alive) {
        if (u.rigRecycled) continue;
        u.deathTimer += dt;
        // Let airborne dying units finish settling cleanly onto ground/stairs instead of freezing mid-air
        if (!u.grounded && u.deathTimer < 1.2) {
          stepEnemyLocomotion(
            u,
            0,
            0,
            0,
            false,
            dt,
            collision,
            this.enemies,
            this._whiskerRayHit,
            this._moveResultScratch,
            this.separationGrid
          );
        }
        // Skip per-frame bone writes once corpse collapse has settled on the ground
        if (u.deathTimer <= 0.65 || !u.grounded) {
          stepEnemyDeathAnimation(u);
        }
        if (u.deathTimer > 6) {
          u.rigRecycled = true;
          const idx = this.activeCorpseQueue.indexOf(u);
          if (idx !== -1) this.activeCorpseQueue.splice(idx, 1);
          if (u.rigRef) {
            this.rigPool.release(u.archetype, u.rigAccentHex ?? '', u.rigRef);
          } else {
            u.meshRoot.visible = false;
          }
          this.enemyById.delete(u.id);
          this.enemies[i] = this.enemies[this.enemies.length - 1];
          this.enemies.pop();
          i--;
          continue;
        }
        continue;
      }

      const cfg = ENEMY_BY_ARCHETYPE[u.archetype];
      const distSq =
        (u.position.x - px) * (u.position.x - px) + (u.position.z - pz) * (u.position.z - pz);
      const dist = Math.sqrt(distSq);

      const isCloseOrCombat =
        !u.grounded ||
        dist < 55 ||
        u.state === 'ENGAGING' ||
        u.state === 'SUPPRESSING' ||
        u.state === 'ALERTED' ||
        u.state === 'REPOSITIONING' ||
        u.state === 'SEARCHING';
      const stepInterval = isCloseOrCombat ? 0.016 : dist < 95 ? aiMidIntervalSec : 0.35;

      u.aiAccum += dt;
      if (u.aiAccum >= stepInterval) {
        const aiDt = u.aiAccum;
        u.aiAccum = 0;
        this.stepEnemyAI(u, cfg, aiDt, dist, collision, coverNodes, player, onSpawnDrone);
      }

      stepEnemyLocomotionAnimation(u, dt, player.position, player.isCrouching, dist);
      this.syncUnitHitboxes(u);
    }

    // Update 3D sniper laser sight line with authoritative solid-geometry occlusion
    updateOccludedSniperLaser(
      this.sniperLaserLine,
      this.sniperLaserPositions,
      this.enemies,
      player.alive,
      player.position,
      player.isCrouching,
      collision,
      this._coverRayHit
    );
  }

  private stepEnemyAI(
    u: EnemyUnit,
    cfg: (typeof ENEMY_BY_ARCHETYPE)[EnemyArchetype],
    dt: number,
    dist: number,
    collision: CollisionWorld,
    coverNodes: THREE.Vector3[],
    player: PlayerController,
    onSpawnDrone?: (x: number, y: number, z: number) => void
  ): void {
    const nowSec = this.telemetry?.getElapsedSec() ?? 0;
    const diffProfile = DIFFICULTY_COMBAT_PROFILES[this.difficulty];

    // 1. Reload timer management
    if (u.isReloading) {
      u.reloadTimerSec -= dt;
      if (u.reloadTimerSec <= 0) {
        u.isReloading = false;
        u.ammoInMag = u.magSize;
      }
    }

    if (u.initialGraceTimerSec > 0) {
      const acousticRadius = player.getActiveAcousticRadius(nowSec);
      if (player.alive && acousticRadius > 0 && dist <= acousticRadius) {
        u.initialGraceTimerSec = 0;
      } else {
        u.initialGraceTimerSec = Math.max(0, u.initialGraceTimerSec - dt);
        if (u.initialGraceTimerSec > 0 && u.state === 'UNAWARE') {
          stepEnemyLocomotion(
            u,
            0,
            0,
            0,
            false,
            dt,
            collision,
            this.enemies,
            this._whiskerRayHit,
            this._moveResultScratch,
            this.separationGrid
          );
          return;
        }
      }
    }

    // 2. Sensory Evaluation (Vision Cone, 5-point LOS, Acoustic sense, Squad radio)
    const sensory = this.sensoryEvaluator.evaluateSensory(
      u,
      cfg,
      dt,
      dist,
      collision,
      player,
      this.ballistics ?? null,
      nowSec,
      this.detailedTelemetryActive,
      this.coordinator,
      this.telemetry ?? null
    );

    // 3. FSM State Transitions
    const prevState = u.state;
    stepEnemyAwarenessFsm({
      unit: u,
      dt,
      dist,
      rawLos: sensory.rawLos,
      heardPlayer: sensory.heardPlayer,
      closeProximitySense: sensory.closeProximitySense,
      sharedSighting: sensory.sharedSighting,
      lkpAgeSec: sensory.lkpAgeSec,
      diffProfile,
      attackRange: cfg.attackRange,
      canUseRockets: cfg.canUseRockets ?? false,
      coverNodes,
      collision,
      playerPosition: player.position,
      coordinator: this.coordinator,
      audio: this.audio,
      findCover: (unit, nodes, targetPos, isRetreat, col) =>
        this.findTacticalCover(unit, nodes, targetPos, isRetreat, col),
      computeReactionDelay: (unit, d, profile, isAlerted) =>
        this.computeReactionDelay(unit, d, profile, isAlerted),
    });

    if (u.state !== prevState) {
      this.telemetry?.recordStateTransition(u.id, u.squadId, 'ground', prevState, u.state);
      if (u.state === 'SUPPRESSING') {
        this.telemetry?.recordEvent(
          'SUPPRESSION_START',
          u.id,
          u.squadId,
          'ground',
          `${u.id} suppressing LKP`
        );
      } else if (
        u.state === 'REPOSITIONING' &&
        (u.role === 'flanker' ||
          u.squadOrder?.order === 'FLANK_LEFT' ||
          u.squadOrder?.order === 'FLANK_RIGHT')
      ) {
        this.tryPlayTacticalBark('enemy_bark_flank', u.position);
        this.telemetry?.recordEvent(
          'FLANK_START',
          u.id,
          u.squadId,
          'ground',
          `${u.id} flanking around cover`
        );
      } else if (u.state === 'ALERTED') {
        this.telemetry?.recordEvent(
          'AIM_START',
          u.id,
          u.squadId,
          'ground',
          `${u.id} aiming (reaction ${u.reactionTimerSec.toFixed(2)}s)`
        );
      }
    }

    // 4. Drone Deployment Special Ability
    if (
      cfg.canSpawnDrones &&
      !u.hasSpawnedDrone &&
      (u.state === 'ENGAGING' || u.state === 'ALERTED') &&
      dist < 68
    ) {
      u.hasSpawnedDrone = true;
      onSpawnDrone?.(u.position.x, u.position.y + 8, u.position.z);
    }

    // 5. Locomotion & Orientation Stepping
    const rngVal = (this.ballistics?.rng ?? this.rng).next();
    const toPlayerX = player.position.x - u.position.x;
    const toPlayerZ = player.position.z - u.position.z;
    this.locomotionController.stepUnitLocomotion(
      u,
      cfg,
      dt,
      dist,
      sensory.rawLos,
      sensory.exposedTargetPoint,
      collision,
      this.enemies,
      this.separationGrid,
      this.cargoLiftManager,
      this.activeWorkerBridge,
      toPlayerX,
      toPlayerZ,
      rngVal
    );

    // 6. Ranged Combat & Burst Execution
    this.combatRangedCycle.stepRangedCycle(
      u,
      cfg,
      dt,
      dist,
      sensory.rawLos,
      sensory.blockerId,
      sensory.exposedTargetPoint,
      sensory.lkpAgeSec,
      diffProfile,
      player,
      collision
    );
  }

  private computeReactionDelay(
    u: EnemyUnit,
    dist: number,
    diffProfile: (typeof DIFFICULTY_COMBAT_PROFILES)[Difficulty],
    alreadySuspicious: boolean
  ): number {
    const rng = this.ballistics?.rng;
    return computeEnemyReactionDelay(
      u.archetype,
      dist,
      diffProfile,
      alreadySuspicious,
      rng ? () => rng.next() : undefined
    );
  }

  /**
   * TRN-01D & TRN-17: Geometry-driven 3D anatomical multi-point cover evaluation.
   */
  findTacticalCover(
    unit: EnemyUnit,
    nodes: THREE.Vector3[],
    threatPos: THREE.Vector3,
    preferAway: boolean,
    collision: CollisionWorld
  ): THREE.Vector3 | null {
    if (this.squadmatesCacheDirty) {
      this.rebuildLivingSquadmatesCache();
    }
    return evaluateTacticalCover({
      unit,
      nodes,
      threatPos,
      preferAway,
      collision,
      squadmates: this.livingSquadmatesBySquad.get(unit.squadId),
      candPool: this._coverCandPool as CoverCandidateSlot[],
      candScratch: this._coverCandScratch,
      rayHitScratch: this._coverRayHit,
    });
  }

  private normalizeAngle(a: number): number {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  /** Direct animation-step facade delegating to EnemyAnimationSync (used by deterministic animation tests). */
  stepUnitAnimation(u: EnemyUnit, dt: number, player: PlayerController, distToPlayer: number): void {
    const velSpeed = Math.hypot(u.velocity.x, u.velocity.z);
    if (u.isMoving && u.actualHorizSpeed === 0 && velSpeed > 0.05) {
      u.actualHorizSpeed = velSpeed;
    } else if (!u.isMoving && velSpeed < 0.05) {
      u.actualHorizSpeed = 0;
    }
    stepEnemyLocomotionAnimation(u, dt, player.position, player.isCrouching, distToPlayer);
  }

  getDebugInspectorRows(player: PlayerController): EnemyDebugInspectorRow[] {
    return buildEnemyDebugInspectorRows(
      this.enemies,
      player.position,
      this.telemetry ?? null,
      this.coordinator ?? null
    );
  }

  hasAnyEnemyWithLos(): boolean {
    for (let i = 0; i < this.enemies.length; i++) {
      if (this.enemies[i].alive && this.enemies[i].hasLos) return true;
    }
    return false;
  }

  getActiveCount(): number {
    let c = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      if (this.enemies[i].alive) c++;
    }
    return c;
  }

  fillPositionsForProximity(out: Array<{ position: THREE.Vector3; radius: number }>): void {
    let slotIdx = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      const u = this.enemies[i];
      if (!u.alive) continue;
      let slot = this._proxPool[slotIdx];
      if (!slot) {
        slot = { position: u.bodyCenter, radius: 0.95 };
        this._proxPool.push(slot);
      } else {
        slot.position = u.bodyCenter;
        slot.radius = 0.95;
      }
      out.push(slot);
      slotIdx++;
    }
  }

  public get navPathInbox() {
    return this.squadSync.navPathInbox;
  }

  public executeEnemyWeaponShot(
    u: EnemyUnit,
    cfg: (typeof ENEMY_BY_ARCHETYPE)[EnemyUnit['archetype']],
    weaponProf: (typeof ENEMY_WEAPON_PROFILES)[EnemyUnit['weaponClass']],
    diffProfile: DifficultyCombatProfile,
    dist: number,
    isSuppression: boolean,
    exposedTargetPoint: THREE.Vector3,
    player: PlayerController,
    collision: CollisionWorld
  ): void {
    this.combatRangedCycle.executeEnemyWeaponShot(
      u,
      cfg,
      weaponProf,
      diffProfile,
      dist,
      isSuppression,
      exposedTargetPoint,
      player,
      collision
    );
  }

  fillMiniMapBlips(out: MiniMapBlip[], playerPos?: THREE.Vector3): void {
    fillEnemyMiniMapBlips(this.enemies, this._blipPool, out, playerPos);
  }

  clear(): void {
    this.navEpoch++;
    this.squadSync.reset();
    for (let i = 0; i < this.enemies.length; i++) {
      this.cargoLiftManager?.cancelRequestsForEntity(this.enemies[i].id);
    }
    this.activeCorpseQueue.length = 0;
    this.rigPool.clear(this.scene);
    this.enemies = [];
    this.enemyById.clear();
    this.livingSquadmatesBySquad.clear();
    this.squadmatesCacheDirty = true;
    this.waveSeq = 0;
    this.squadTactics.reset();
    for (let i = 0; i < this._hitscanPool.length; i++) {
      this._hitscanPool[i].unit = null;
      this._hitscanPool[i].cb = null;
      this._hitscanPool[i].target.alive = false;
      this._hitscanPool[i].target.position = this._muzzlePos;
      this._hitscanPool[i].target.headPosition = this._muzzlePos;
      this._hitscanPool[i].target.lowerBodyPosition = this._muzzlePos;
      this._hitscanPool[i].target.torsoBoxMin = undefined;
      this._hitscanPool[i].target.torsoBoxMax = undefined;
      this._hitscanPool[i].target.lowerBodyBoxMin = undefined;
      this._hitscanPool[i].target.lowerBodyBoxMax = undefined;
    }
    this._proxPool.length = 0;
    this._blipPool.length = 0;
    this._liftProxyPool.length = 0;
    if (this.sniperLaserLine) {
      this.sniperLaserLine.visible = false;
    }
  }

  public reset(): void {
    this.clear();
  }

  getPhysicsInspectorRows(): PhysicsBodyInspectorRow[] {
    return buildEnemyPhysicsInspectorRows(this.enemies);
  }
}
