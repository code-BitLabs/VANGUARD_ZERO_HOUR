import * as THREE from 'three';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import { ENEMY_BY_ARCHETYPE } from '@/src/data/enemies';
import { VFXPool } from '@/src/effects/VFXPool';
import type { CharacterMoveResult, PhysicsBodyInspectorRow } from '@/src/physics/contracts/PhysicsTypes';
import { CollisionWorld, RayHit } from '@/src/physics/CollisionWorld';
import {
  DIFFICULTY_COMBAT_PROFILES,
  DifficultyCombatProfile,
  ENEMY_WEAPON_PROFILES,
} from '@/src/schemas/combat.schema';
import { Difficulty } from '@/src/schemas/common.schema';
import { EnemyArchetype } from '@/src/schemas/enemy.schema';
import { IncomingThreatWarning, MiniMapBlip } from '@/src/schemas/events.schema';
import { getAgentTraversalProfile } from '@/src/navigation/AgentTraversalProfile';
import { WorkerBridge } from '@/src/workers/WorkerBridge';
import { EnemyRigPool } from '@/src/world/rigs/EnemyRigPool';
import { SimulationRng } from '@/src/gameplay/simulation/SimulationRng';
import {
  computeSniperLaserSight,
  stepEnemyDeathAnimation,
  stepEnemyLocomotionAnimation,
} from './EnemyAnimationSync';
import type {
  IPerceptionLaserPresenter,
  MutablePerceptionLaserSight,
} from '@/src/gameplay/contracts/PerceptionLaserContracts';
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
import type { EnemyFsmStepParams } from './EnemyAiFsm';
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
import type { EnemySensoryOutput } from './systems/EnemySensoryEvaluator';
import { EnemySensoryEvaluator } from './systems/EnemySensoryEvaluator';
import { EnemySquadTacticsSync } from './systems/EnemySquadTacticsSync';
import { EnemyLocomotionController } from './systems/EnemyLocomotionController';
import { EnemyCombatRangedCycle } from './systems/EnemyCombatRangedCycle';
import { NavPathInbox, type NavPathInboxItem } from './systems/NavPathInbox';
import { EnemyUnitSpawner } from './systems/EnemyUnitSpawner';
import { EnemyAlertingService } from './systems/EnemyAlertingService';
import { EnemyTargetPresenter } from './systems/EnemyTargetPresenter';
import { EnemyDamageResolver } from './systems/EnemyDamageResolver';

export type { EnemyUnit } from './EnemyTypes';

export class EnemyManager implements IResettable {
  public readonly sensoryEvaluator = new EnemySensoryEvaluator();
  public readonly squadSync: EnemySquadTacticsSync;
  public readonly locomotionController = new EnemyLocomotionController();
  public readonly combatRangedCycle: EnemyCombatRangedCycle;
  public readonly alerting: EnemyAlertingService;
  public readonly targetPresenter: EnemyTargetPresenter;
  public readonly damageResolver: EnemyDamageResolver;
  private readonly navPaths = new NavPathInbox();
  private readonly spawner: EnemyUnitSpawner;
  private enemies: EnemyUnit[] = [];
  private readonly squadTactics = new SquadTacticsCoordinator();
  private difficulty: Difficulty = 'normal';
  private difficultyMult = 1.0;
  private readonly rigPool = new EnemyRigPool();
  private readonly activeCorpseQueue: EnemyUnit[] = [];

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
  private readonly _proxPool: Array<{ position: THREE.Vector3; radius: number }> = [];
  private readonly _blipPool: MiniMapBlip[] = [];
  private readonly _liftProxyPool: CargoLiftOccupantProxy[] = [];
  /**
   * Single reusable parameter buffer for `stepEnemyAwarenessFsm`, which is called once per hostile per
   * AI step. The callee is synchronous and retains neither the object nor any of its fields, so one
   * buffer is safe; every field is rewritten before each call so values cannot cross hostiles.
   * Null until the first AI step, because `unit` requires a real hostile.
   */
  private _fsmParams: EnemyFsmStepParams | null = null;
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
  /**
   * Rendering boundary for the sniper telegraph laser. Injected by the composition root, because
   * the geometry, material and line belong to the rendering layer. Absent in simulation-only
   * stacks, where the laser is simply not drawn.
   */
  private perceptionLaser: IPerceptionLaserPresenter | null = null;
  /** Reusable laser endpoint buffer; rewritten in full on every AI step. */
  private readonly _sniperLaserSight: MutablePerceptionLaserSight = {
    startX: 0,
    startY: 0,
    startZ: 0,
    endX: 0,
    endY: 0,
    endZ: 0,
  };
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
    this.squadSync = new EnemySquadTacticsSync(this.squadTactics, this.navPaths);
    this.alerting = new EnemyAlertingService({
      projectiles: this.projectiles,
      audio: this.audio,
      telemetry: this.telemetry ?? null,
    });
    this.targetPresenter = new EnemyTargetPresenter({
      hitboxScale: () => DIFFICULTY_COMBAT_PROFILES[this.difficulty].enemyHitboxScale,
      damageUnit: (unit, damage, isHeadshot, stimulusOrigin, armorPenetration, impulseWeight) =>
        this.damageUnit(unit, damage, isHeadshot, stimulusOrigin, armorPenetration, impulseWeight),
    });
    this.damageResolver = new EnemyDamageResolver({
      coordinator: this.coordinator,
      telemetry: this.telemetry ?? null,
      onUnitDeath: (unit) => this.enqueueCorpseForRingBuffer(unit),
      cancelLiftRequests: (unitId) => this.cargoLiftManager?.cancelRequestsForEntity(unitId),
    });
    this.spawner = new EnemyUnitSpawner({
      scene: this.scene,
      resourceManager: this.resourceManager,
      rigPool: this.rigPool,
      coordinator: this.coordinator,
      activeRng: () => this.ballistics?.rng ?? this.rng,
      difficultyProfile: () => DIFFICULTY_COMBAT_PROFILES[this.difficulty],
      damageMultiplier: () => this.difficultyMult,
      syncHitboxes: (unit) => this.targetPresenter.syncUnitHitboxes(unit),
      notifyObjectAdded: (obj) => this.onObjectAddedToScene?.(obj),
    });
    this.combatRangedCycle = new EnemyCombatRangedCycle({
      ballistics: this.ballistics ?? null,
      projectiles: this.projectiles,
      vfx: this.vfx,
      audio: this.audio,
      telemetry: this.telemetry ?? null,
      coordinator: this.coordinator,
      rng: this.rng,
      tryPlayTacticalBark: (barkId, pos) => this.alerting.tryPlayTacticalBark(barkId, pos),
    });
  }

  setDifficulty(difficulty: Difficulty): void {
    this.difficulty = difficulty;
    const prof = DIFFICULTY_COMBAT_PROFILES[difficulty];
    this.difficultyMult = prof.damageMultiplier;
    this.coordinator?.setDifficulty(difficulty);
    for (let i = 0; i < this.enemies.length; i++) {
      this.targetPresenter.syncUnitHitboxes(this.enemies[i]);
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
    return this.alerting.alertSquadsNearPosition(this.enemies, pos, radius, nowSec);
  }

  /**
   * Alerts nearby unaware/suspicious enemies to investigate a distinct bullet-impact surface sound
   * without leaking the player's position (keeps gunshot, mechanical, and impact acoustics separate).
   */
  notifyBulletImpactSound(impactPoint: THREE.Vector3, radiusMeters: number): number {
    return this.alerting.notifyBulletImpactSound(this.enemies, impactPoint, radiusMeters);
  }

  getActiveThreatWarning(player: PlayerController): IncomingThreatWarning | null {
    return this.alerting.getActiveThreatWarning(this.enemies, player);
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
    const created = this.spawner.spawnWave(
      archetype,
      count,
      center,
      radius,
      collision,
      scope,
      customSquadId
    );
    for (let i = 0; i < created.length; i++) {
      const unit = created[i];
      this.enemies.push(unit);
      this.enemyById.set(unit.id, unit);
    }
    if (created.length > 0) this.squadmatesCacheDirty = true;
  }

  getUnitById(id: string): EnemyUnit | undefined {
    return this.enemyById.get(id);
  }

  /** Spawn counter a checkpoint snapshots. */
  getSpawnSequence(): number {
    return this.spawner.getSequence();
  }

  /**
   * Rewinds the spawn counter to the checkpointed value. Structural match for the checkpoint's
   * `SpawnSequenceSink`, so the restore helper can be handed the manager itself.
   */
  restoreSpawnSequence(sequence: number): void {
    this.spawner.restoreSequence(sequence);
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
    this.targetPresenter.fillHitscanTargets(this.enemies, out, onEnemyHit);
  }

  damageUnit(
    unit: EnemyUnit,
    damage: number,
    isHeadshot: boolean,
    stimulusOrigin?: THREE.Vector3,
    armorPenetration = 0.45,
    impulseWeight = 1.0
  ): boolean {
    return this.damageResolver.damageUnit(
      unit,
      damage,
      isHeadshot,
      stimulusOrigin,
      armorPenetration,
      impulseWeight
    );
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
    this.damageResolver.applyRadialExplosion(
      this.enemies,
      x,
      y,
      z,
      radius,
      damage,
      onEnemyKilled
    );
  }

  update(
    dt: number,
    player: PlayerController,
    collision: CollisionWorld,
    coverNodes: THREE.Vector3[],
    workerBridge: WorkerBridge | null,
    aiMidIntervalSec: number,
    onSpawnDrone?: (x: number, y: number, z: number) => void
  ): void {
    this.navPaths.flush(this.enemyById);
    // A null bridge means "leave whatever deployment installed". Overwriting unconditionally is what
    // silently disabled 3D pathfinding: the fixed tick always won over the deployment-time setter.
    if (workerBridge) this.activeWorkerBridge = workerBridge;
    const px = player.position.x;
    const py = player.position.y;
    const pz = player.position.z;
    // The tick's separation snapshot: built from pre-tick positions so every unit in this tick sees
    // one consistent world. The grid only self-rebuilds when the array *changes* (identity/length), so
    // a new tick with the same array must be announced here or the grid would keep last tick's cells.
    this.separationGrid.rebuild(this.enemies);
    this.rebuildLivingSquadmatesCache();

    this.squadSync.updateSquadTactics(dt, this.enemies, player);
    // Path requests must use the effective bridge, not the tick's argument: a deployment-installed
    // bridge survives a null tick, and skipping the call here is the honest absence of a bridge.
    if (this.activeWorkerBridge) {
      this.squadSync.updateOffThreadPaths(dt, this.enemies, this.activeWorkerBridge, py);
    }

    for (let i = 0; i < this.enemies.length; i++) {
      const u = this.enemies[i];
      if (!u.alive) {
        // Ring-buffer recycling only releases the rig and hides the corpse. The registry entry must
        // still age out on the normal timer, otherwise it leaks into every later tick forever.
        u.deathTimer += dt;
        // Death does not ride a lift: a stale flag would cancel gravity for the corpse.
        u.isRidingLift = false;
        if (!u.rigRecycled) {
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
        }
        if (u.deathTimer > 6) {
          const rigAlreadyReleased = u.rigRecycled === true;
          u.rigRecycled = true;
          const idx = this.activeCorpseQueue.indexOf(u);
          if (idx !== -1) this.activeCorpseQueue.splice(idx, 1);
          // The ring buffer already returned this rig to the pool; releasing again would hand the
          // same rig to two units.
          if (!rigAlreadyReleased) {
            if (u.rigRef) {
              this.rigPool.release(u.archetype, u.rigAccentHex ?? '', u.rigRef);
            } else {
              u.meshRoot.visible = false;
            }
          }
          this.enemyById.delete(u.id);
          this.enemies[i] = this.enemies[this.enemies.length - 1];
          this.enemies.pop();
          // No grid rebuild here: the swap-pop shortens `this.enemies`, and `EnemySeparationGrid`
          // detects that from the array it recorded at build time and rebuilds itself before its next
          // neighbour lookup. One owner for the invariant, so a future mutation of this array cannot
          // silently reintroduce R40's stale-index crash.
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
      this.targetPresenter.syncUnitHitboxes(u);
    }

    // Update 3D sniper laser sight line with authoritative solid-geometry occlusion
    this.syncPerceptionLaser(collision, player);
  }

  /**
   * Injects the rendering-side laser presenter. Single wiring path: the composition root owns the
   * presenter's lifetime, this manager only drives it.
   */
  public setPerceptionLaserPresenter(presenter: IPerceptionLaserPresenter): void {
    this.perceptionLaser = presenter;
  }

  /**
   * Drives the telegraph laser from authoritative perception state. Skipped entirely when no
   * presenter is wired, so simulation-only stacks pay no raycast cost for an invisible beam.
   */
  private syncPerceptionLaser(collision: CollisionWorld, player: PlayerController): void {
    const presenter = this.perceptionLaser;
    if (!presenter) return;
    const visible = computeSniperLaserSight(
      this._sniperLaserSight,
      this.enemies,
      player.alive,
      player.position,
      player.isCrouching,
      collision,
      this._coverRayHit
    );
    presenter.update(visible ? this._sniperLaserSight : null);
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

    if (this.stepReloadAndGrace(u, dt, dist, collision, player, nowSec)) return;
    const sensory = this.evaluateSensory(u, cfg, dt, dist, collision, player, nowSec);
    this.stepFsmTransitions(u, cfg, dt, dist, coverNodes, collision, player, sensory, diffProfile);
    this.dispatchBehaviour(u, cfg, dt, dist, collision, player, sensory, diffProfile, onSpawnDrone);
  }

  /**
   * Phase 1: reload countdown plus the initial grace / acoustic grace window.
   * Returns true when the grace window parks an unaware hostile, which means the rest of the AI step
   * must be skipped — the early return this phase used to perform inline.
   */
  private stepReloadAndGrace(
    u: EnemyUnit,
    dt: number,
    dist: number,
    collision: CollisionWorld,
    player: PlayerController,
    nowSec: number
  ): boolean {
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
          return true;
        }
      }
    }
    return false;
  }

  /** Phase 2: vision cone, 5-point LOS, acoustic sense, squad radio sighting. */
  private evaluateSensory(
    u: EnemyUnit,
    cfg: (typeof ENEMY_BY_ARCHETYPE)[EnemyArchetype],
    dt: number,
    dist: number,
    collision: CollisionWorld,
    player: PlayerController,
    nowSec: number
  ): EnemySensoryOutput {
    return this.sensoryEvaluator.evaluateSensory(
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
  }

  /**
   * Phase 3: refill the shared FSM parameter buffer in place, run the awareness transition, then
   * report the change.
   *
   * The buffer is refilled rather than rebuilt because an 18-field object plus two closures per
   * hostile per step was measurable garbage. Every value field is reassigned below on every call, so
   * reuse cannot leak one hostile's sensory state into the next; the assignment order is part of that
   * contract and must not be rearranged. Only `findCover` and `computeReactionDelay` are written once,
   * when the buffer is first created.
   */
  private stepFsmTransitions(
    u: EnemyUnit,
    cfg: (typeof ENEMY_BY_ARCHETYPE)[EnemyArchetype],
    dt: number,
    dist: number,
    coverNodes: THREE.Vector3[],
    collision: CollisionWorld,
    player: PlayerController,
    sensory: EnemySensoryOutput,
    diffProfile: DifficultyCombatProfile
  ): void {
    const prevState = u.state;
    let fsmParams = this._fsmParams;
    if (fsmParams === null) {
      fsmParams = {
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
      };
      this._fsmParams = fsmParams;
    }
    fsmParams.unit = u;
    fsmParams.dt = dt;
    fsmParams.dist = dist;
    fsmParams.rawLos = sensory.rawLos;
    fsmParams.heardPlayer = sensory.heardPlayer;
    fsmParams.closeProximitySense = sensory.closeProximitySense;
    fsmParams.sharedSighting = sensory.sharedSighting;
    fsmParams.lkpAgeSec = sensory.lkpAgeSec;
    fsmParams.diffProfile = diffProfile;
    fsmParams.attackRange = cfg.attackRange;
    fsmParams.canUseRockets = cfg.canUseRockets ?? false;
    fsmParams.coverNodes = coverNodes;
    fsmParams.collision = collision;
    fsmParams.playerPosition = player.position;
    fsmParams.coordinator = this.coordinator;
    fsmParams.audio = this.audio;
    stepEnemyAwarenessFsm(fsmParams);

    if (u.state !== prevState) {
      this.reportFsmStateChange(u, prevState);
    }
  }

  /** Telemetry and barks emitted when the awareness FSM lands on a new state. */
  private reportFsmStateChange(u: EnemyUnit, prevState: EnemyUnit['state']): void {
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
      this.alerting.tryPlayTacticalBark('enemy_bark_flank', u.position);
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

  /**
   * Phase 4: execute the behaviour the FSM just selected — drone deployment, locomotion/orientation,
   * then ranged combat. The single RNG draw below sits between the FSM and locomotion on purpose: the
   * FSM's reaction jitter must be drawn first, and moving that draw changes AI behaviour silently.
   */
  private dispatchBehaviour(
    u: EnemyUnit,
    cfg: (typeof ENEMY_BY_ARCHETYPE)[EnemyArchetype],
    dt: number,
    dist: number,
    collision: CollisionWorld,
    player: PlayerController,
    sensory: EnemySensoryOutput,
    diffProfile: DifficultyCombatProfile,
    onSpawnDrone?: (x: number, y: number, z: number) => void
  ): void {
    if (
      cfg.canSpawnDrones &&
      !u.hasSpawnedDrone &&
      (u.state === 'ENGAGING' || u.state === 'ALERTED') &&
      dist < 68
    ) {
      u.hasSpawnedDrone = true;
      onSpawnDrone?.(u.position.x, u.position.y + 8, u.position.z);
    }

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

  /** Live off-thread waypoint buffer; exposed for diagnostics and regression assertions. */
  public get navPathInbox(): NavPathInboxItem[] {
    return this.navPaths.items;
  }

  /** Registry epoch of the path inbox; increments on every clear/restart. */
  public get navEpoch(): number {
    return this.navPaths.epoch;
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
    this.navPaths.reset();
    this.squadSync.reset();
    this.alerting.reset();
    for (let i = 0; i < this.enemies.length; i++) {
      this.cargoLiftManager?.cancelRequestsForEntity(this.enemies[i].id);
    }
    this.activeCorpseQueue.length = 0;
    this.rigPool.clear(this.scene);
    this.enemies = [];
    this.enemyById.clear();
    this.livingSquadmatesBySquad.clear();
    this.squadmatesCacheDirty = true;
    this.spawner.resetMissionCounters();
    this.squadTactics.reset();
    this.targetPresenter.reset();
    this._proxPool.length = 0;
    this._blipPool.length = 0;
    this._liftProxyPool.length = 0;
    // Drop the last unit the buffer pointed at; a cleared manager must not keep a dead mission's
    // hostile, cover set, or collision world alive until the next AI step happens to overwrite them.
    this._fsmParams = null;
    this.perceptionLaser?.update(null);
  }

  public reset(): void {
    this.clear();
  }

  getPhysicsInspectorRows(): PhysicsBodyInspectorRow[] {
    return buildEnemyPhysicsInspectorRows(this.enemies);
  }
}
