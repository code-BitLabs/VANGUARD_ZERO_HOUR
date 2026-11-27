import * as THREE from 'three';
import type { IResettable } from '@/src/core/contracts/IResettable';
import { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import {
  resolveDeployableFireteam,
  SQUAD_ARCHETYPE_FLYWEIGHTS,
} from '@/src/data/squadRoster';
import type { CharacterMoveResult } from '@/src/physics/contracts/PhysicsTypes';
import {
  stepEnemyLocomotion,
} from '@/src/gameplay/ai/EnemyLocomotionSolver';
import { CollisionWorld, RayHit } from '@/src/physics/CollisionWorld';
import { SOLID_OBSTRUCTION_MASK } from '@/src/gameplay/combat/BallisticSolver';
import {
  SquadOperatorMissionReport,
  SquadOperatorRecord,
} from '@/src/schemas/campaign.schema';
import { Difficulty } from '@/src/schemas/common.schema';
import type {
  ISquadVisualFactory,
  SquadCommandBeacon,
  SquadVisualFactoryProvider,
} from '@/src/gameplay/contracts/SquadVisualContracts';
import {
  assignFormationSlotIndicesByRole,
  computeCrossfireClearanceOffset,
  FormationWorldSlot,
  SquadFormationType,
} from './SquadFormationSolver';
import {
  SquadFormationEngine,
  SquadFormationInput,
} from './SquadFormationEngine';
import {
  SquadCommandPayload,
  SquadIntentRouter,
  SquadIntentValidationContext,
  ValidatedSquadIntent,
} from './SquadIntentRouter';
import {
  BoundedNavRequestScheduler,
  evaluateOperatorDirective,
  OperatorTacticalDirective,
  PlannerOperatorSnapshot,
  SharedFriendlyThreatBoard,
} from './SquadTacticalPlanner';
import type { OperatorMicroState } from './SquadTacticalPlanner';

import { SquadVisualRigSync } from './SquadVisualRigSync';
import { SquadCombatCoordinator } from './SquadCombatCoordinator';
import { SquadReviveDirector } from './SquadReviveDirector';

export type {
  SquadEnemyReadView,
  SquadVehicleSeatView,
  FriendlyOperatorHudState,
  SquadHudSummary,
  FriendlyFireRequest,
  SquadTelemetryEventBatch,
  SquadFrameOutput,
  FriendlyOperatorRuntime,
} from './SquadTypes';
export {
  DOWNED_WINDOW_BY_DIFFICULTY,
  UNREACHABLE_STUCK_THRESHOLD_SEC,
  MEDIC_REVIVE_CHANNEL_SEC,
  PLAYER_REVIVE_CHANNEL_SEC,
  STABILIZE_DURATION_SEC,
} from './SquadTypes';
import type {
  SquadEnemyReadView,
  SquadVehicleSeatView,
  FriendlyOperatorHudState,
  SquadHudSummary,
  FriendlyFireRequest,
  SquadTelemetryEventBatch,
  SquadFrameOutput,
  FriendlyOperatorRuntime,
  SquadOperatorCheckpoint,
} from './SquadTypes';
import {
  DOWNED_WINDOW_BY_DIFFICULTY,
  UNREACHABLE_STUCK_THRESHOLD_SEC,
  MEDIC_REVIVE_CHANNEL_SEC,
  PLAYER_REVIVE_CHANNEL_SEC,
  STABILIZE_DURATION_SEC,
} from './SquadTypes';

/**
 * TRN-37 Authoritative Player-Controlled Tactical Fireteam Manager.
 * - Coordinates 3 (configurable) friendly operators with dynamic formations, shared awareness,
 *   role utility, Stage 5A vertical/collision locomotion, vehicle seat management,
 *   and finite downed/rescue/MIA rules without arbitrary teleportation.
 */
/** Parameters for one authoritative squad tick. */
interface SquadUpdateParams {
  dt: number;
  playerPos: THREE.Vector3;
  playerForward: THREE.Vector3;
  playerAlive: boolean;
  collision: CollisionWorld;
  enemies: readonly SquadEnemyReadView[];
  vehicles: readonly SquadVehicleSeatView[];
  intentValidationCtx: SquadIntentValidationContext;
}

/** Per-tick squad outputs gathered by the micro-state phase. Reused; never allocated per tick. */
interface SquadTickScratch {
  maxDisplacementThisTick: number;
  friendlySuppressorActive: boolean;
}

/**
 * Micro-states that point at something the fresh deployment has not rebuilt (a vehicle seat or a
 * rescue channel). Restoring one across a checkpoint restart would leave the operator frozen on a
 * target that no longer exists, so they are rebuilt by the planner instead.
 */
const REDEPLOY_TRANSIENT_MICRO_STATES: ReadonlySet<OperatorMicroState> = new Set([
  'IN_VEHICLE',
  'BOARD_VEHICLE',
  'RESCUE_ALLY',
  'STABILIZE_ALLY',
]);

/** Restored snapshot value clamped into [min, max]; non-finite input keeps the deployed value. */
function clampRestoredValue(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export class FriendlySquadManager implements IResettable {
  public reset(): void {
    this.dispose(null);
  }
  readonly intentRouter = new SquadIntentRouter();
  readonly threatBoard = new SharedFriendlyThreatBoard();
  readonly navScheduler = new BoundedNavRequestScheduler();

  private operators: FriendlyOperatorRuntime[] = [];
  private beacons: SquadCommandBeacon[] = [];
  private squadVisuals: ISquadVisualFactory | null = null;
  private visualFactoryProvider: SquadVisualFactoryProvider | null = null;
  private difficulty: Difficulty = 'normal';
  private squadMedCharges = 2;
  private plannerAccumSec = 0;
  private plannerRoundRobin = 0;
  private nowSec = 0;
  private lastCalloutSec = -10;
  private pendingCallout: string | null = null;
  private readonly reviveDirector = new SquadReviveDirector();
  private readonly combatCoordinator = new SquadCombatCoordinator();
  private readonly visualSync = new SquadVisualRigSync();
  private readonly formationEngine = new SquadFormationEngine();

  get playerRevivingOperatorId(): string | null {
    return this.reviveDirector.playerRevivingOperatorId;
  }
  set playerRevivingOperatorId(val: string | null) {
    this.reviveDirector.playerRevivingOperatorId = val;
  }
  get playerReviveProgressSec(): number {
    return this.reviveDirector.playerReviveProgressSec;
  }
  set playerReviveProgressSec(val: number) {
    this.reviveDirector.playerReviveProgressSec = val;
  }
  private squadGroup: THREE.Group | null = null;
  private boundScene: THREE.Scene | null = null;

  // Pre-allocated hot-path scratch objects (zero-allocation frame loop)
  private readonly formationInput: SquadFormationInput = {
    playerX: 0,
    playerY: 0,
    playerZ: 0,
    playerForwardX: 0,
    playerForwardZ: 0,
    firingLineIntent: false,
    operators: [],
    threats: [],
  };
  private readonly formationFallbackSlot: FormationWorldSlot = {
    x: 0,
    y: 0,
    z: 0,
    slotIndex: 0,
    formation: 'WEDGE',
  };
  private readonly whiskerRayHitScratch: RayHit = {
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
  private readonly moveResultScratch: CharacterMoveResult = {
    grounded: true,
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
  private readonly fireRequestsScratch: FriendlyFireRequest[] = [];
  private readonly aliveEnemyIdSet = new Set<string>();
  private readonly enemyByIdScratch = new Map<string, SquadEnemyReadView>();
  private readonly spotLosHit: RayHit = {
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
  private readonly plannerSnapshotsScratch: PlannerOperatorSnapshot[] = [];
  private readonly crossfireOffsetScratch = { x: 0, z: 0 };
  private readonly goalScratch = { x: 0, z: 0 };
  private readonly tickScratch: SquadTickScratch = {
    maxDisplacementThisTick: 0,
    friendlySuppressorActive: false,
  };
  private readonly pendingTelemetry: SquadTelemetryEventBatch = {
    commandLatencySamplesMs: [],
    medicRevivesThisTick: 0,
    playerRevivesThisTick: 0,
    downedEventsThisTick: [],
    miaEventsThisTick: [],
    revivedEventsThisTick: [],
  };

  /**
   * Injects the mission-scoped squad visual factory.
   *
   * Meshes, geometries and materials are render objects, so the manager builds none of them: the
   * composition root supplies the rendering implementation while the manager keeps deployment,
   * orders, vitals and per-tick animation. With no provider (headless simulation, squad-rule tests)
   * no rig or beacon is built and gameplay state advances exactly as it does with no scene.
   */
  setVisualFactoryProvider(provider: SquadVisualFactoryProvider): void {
    this.visualFactoryProvider = provider;
  }

  initializeForMission(params: {
    scene: THREE.Scene | null;
    resourceManager: ResourceManager | null;
    scope: ResourceScope | null;
    roster: readonly SquadOperatorRecord[];
    preferredSquadIds: readonly string[];
    spawnOrigin: { x: number; y: number; z: number };
    difficulty: Difficulty;
    bonusMedCharges?: number;
    squadSize?: number;
    initialFormation?: SquadFormationType;
  }): { reserveCount: number; substitutedNames: string[] } {
    this.dispose(params.scene);

    this.difficulty = params.difficulty;
    this.squadMedCharges = Math.max(1, 2 + (params.bonusMedCharges ?? 0));
    this.formationEngine.reset(params.initialFormation ?? 'WEDGE');
    this.plannerAccumSec = 0;
    this.plannerRoundRobin = 0;
    this.nowSec = 0;
    this.lastCalloutSec = -10;
    this.pendingCallout = null;
    this.playerRevivingOperatorId = null;
    this.playerReviveProgressSec = 0;

    const resolved = resolveDeployableFireteam(
      params.roster,
      params.preferredSquadIds,
      params.squadSize ?? 3
    );

    if (params.scene && params.resourceManager && params.scope && this.visualFactoryProvider) {
      this.boundScene = params.scene;
      const squadVisuals = this.visualFactoryProvider(params.resourceManager, params.scope);
      this.squadVisuals = squadVisuals;
      this.squadGroup = squadVisuals.buildSquadRoot();
      params.scene.add(this.squadGroup);

      // Small pool of 3 reusable command beacons
      for (let i = 0; i < 3; i++) {
        const beacon = squadVisuals.buildCommandBeacon();
        this.squadGroup.add(beacon.root);
        this.beacons.push(beacon);
      }
    }

    const spawnSlots = this.formationEngine.projectSlots(
      params.spawnOrigin.x,
      params.spawnOrigin.y,
      params.spawnOrigin.z,
      0,
      -1,
      resolved.operators.length
    );

    const roleSlots = assignFormationSlotIndicesByRole(resolved.operators.map((r) => r.role));

    this.operators = resolved.operators.map((rec, idx) => {
      const archetype = SQUAD_ARCHETYPE_FLYWEIGHTS[rec.role];
      const slotIdx = roleSlots[idx] ?? idx;
      const slot = spawnSlots[slotIdx] ?? spawnSlots[idx] ?? {
        x: params.spawnOrigin.x + (idx - 1) * 2.2,
        y: params.spawnOrigin.y,
        z: params.spawnOrigin.z + 2.5,
      };
      const rig = this.squadVisuals
        ? this.squadVisuals.buildOperatorRig(rec.role, rec.customization)
        : null;
      if (rig && this.squadGroup) {
        rig.root.position.set(slot.x, slot.y, slot.z);
        this.squadGroup.add(rig.root);
      }

      const op: FriendlyOperatorRuntime = {
        id: rec.id,
        alive: true,
        agentProfile: 'standard_infantry',
        position: new THREE.Vector3(slot.x, slot.y, slot.z),
        velocity: new THREE.Vector3(),
        isMoving: false,
        isRidingLift: false,
        grounded: true,
        actualHorizSpeed: 0,
        actualVertSpeed: 0,
        stuckTimerSec: 0,
        lastProgressX: slot.x,
        lastProgressZ: slot.z,
        avoidanceDirX: 0,
        avoidanceDirZ: 0,
        avoidanceLatchTimerSec: 0,
        lastColliderHit: null,
        activeContacts: 0,
        maxPenetrationDepth: 0,
        record: rec,
        isReserve: rec.id.startsWith('reserve_'),
        role: rec.role,
        roleSlotIndex: slotIdx,
        health: archetype.maxHealth,
        maxHealth: archetype.maxHealth,
        armor: archetype.maxArmor,
        maxArmor: archetype.maxArmor,
        suppressionLevel: 0,
        morale: 'STEADY',
        state: 'EXECUTE_FORMATION',
        bleedoutRemainingSec: 0,
        stabilizedTimerSec: 0,
        timesDownedThisOp: 0,
        severeInjury: false,
        reviveChargesRemaining: archetype.autonomousReviveCharges,
        reviveChannelSec: 0,
        revivingTargetId: null,
        stabilizingTargetId: null,
        inVehicleId: null,
        fireCooldownSec: 0.4 + idx * 0.15,
        muzzleFlashTimerSec: 0,
        ackPulseTimerSec: 0,
        commandIssuedAtSec: null,
        pendingImmediateCommandAck: false,
        stanceOffsetY: 0,
        recoilOffsetZ: 0,
        killsThisOp: 0,
        revivesThisOp: 0,
        vehiclesDisabledThisOp: 0,
        spotsMarkedThisOp: 0,
        suppressionAssistsThisOp: 0,
        unreachableFallbackCount: 0,
        recoveryAnchorX: slot.x,
        recoveryAnchorY: slot.y,
        recoveryAnchorZ: slot.z,
        recoveryHoldSec: 0,
        lastDirective: null,
        rig,
      };
      return op;
    });

    this.resetPendingTelemetry();

    return {
      reserveCount: resolved.reserveCount,
      substitutedNames: resolved.substitutedNames,
    };
  }

  private resetPendingTelemetry(): void {
    this.pendingTelemetry.commandLatencySamplesMs.length = 0;
    this.pendingTelemetry.medicRevivesThisTick = 0;
    this.pendingTelemetry.playerRevivesThisTick = 0;
    this.pendingTelemetry.downedEventsThisTick.length = 0;
    this.pendingTelemetry.miaEventsThisTick.length = 0;
    this.pendingTelemetry.revivedEventsThisTick.length = 0;
  }

  dispose(scene: THREE.Scene | null): void {
    const targetScene = scene ?? this.boundScene;
    if (this.squadGroup && targetScene) {
      targetScene.remove(this.squadGroup);
    }
    this.squadGroup = null;
    this.boundScene = null;
    this.squadVisuals = null;
    this.operators = [];
    this.beacons = [];
    this.intentRouter.reset();
    this.threatBoard.reset();
    this.navScheduler.reset();
    this.playerRevivingOperatorId = null;
    this.playerReviveProgressSec = 0;
  }

  issueCommand(
    cmd: SquadCommandPayload,
    ctx: SquadIntentValidationContext
  ): { accepted: boolean; intent: ValidatedSquadIntent | null; reason?: string } {
    const res = this.intentRouter.issueCommand(cmd, ctx);
    if (res.accepted && res.intent) {
      if (res.intent.hasWorldAnchor) {
        this.spawnCommandBeacon(res.intent.anchorX, res.intent.anchorY, res.intent.anchorZ, res.intent.order);
      }
      this.emitCallout(`Fireteam: ${res.intent.label}.`, true);
      // TRN-43: Immediately preempt stale recoveryHoldSec and flag affected operators for
      // immediate next-tick directive adoption (near-zero latency) while navScheduler stays bounded.
      for (const op of this.operators) {
        if (!op.alive || op.state === 'DOWNED' || op.state === 'MIA') continue;
        if (!res.intent.operatorId || res.intent.operatorId === op.id) {
          op.recoveryHoldSec = 0;
          op.stuckTimerSec = 0;
          op.ackPulseTimerSec = 1.15;
          op.commandIssuedAtSec = this.nowSec;
          op.pendingImmediateCommandAck = true;
          this.navScheduler.enqueue(op.id);
        }
      }
    }
    return res;
  }

  private spawnCommandBeacon(x: number, y: number, z: number, order: string): void {
    if (this.beacons.length === 0) return;
    const beacon = this.beacons.find((b) => !b.active) ?? this.beacons[0];
    beacon.active = true;
    beacon.ttlSec = 4.2;
    beacon.root.position.set(x, y, z);
    beacon.root.visible = true;
    const color =
      order === 'ATTACK_TARGET' || order === 'SUPPRESS'
        ? 0xef4444
        : order === 'FLANK'
          ? 0xf59e0b
          : order === 'BOARD_VEHICLE'
            ? 0x34d399
            : 0x38bdf8;
    beacon.material.color.setHex(color);
    beacon.material.opacity = 0.78;
  }

  private emitCallout(text: string, urgent = false): void {
    if (!urgent && this.nowSec - this.lastCalloutSec < 2.2) return;
    this.pendingCallout = text;
    this.lastCalloutSec = this.nowSec;
  }

  /**
   * Authoritative damage & suppression handler for a friendly operator.
   * Transitions ACTIVE -> SUPPRESSED -> DOWNED cleanly, cancels active rescue channels,
   * and releases vehicle seat reservations atomically if downed mid-transition.
   */
  applyDamageToOperator(
    operatorId: string,
    damage: number,
    suppressionAdded: number,
    isExplosive: boolean,
    vehicles: readonly SquadVehicleSeatView[],
    collision?: CollisionWorld
  ): { downed: boolean; becameMia: boolean } {
    const op = this.operators.find((o) => o.id === operatorId);
    if (!op || op.state === 'MIA') return { downed: false, becameMia: false };

    // Splash damage while downed accelerates bleedout safely (capped so instant skip never happens)
    if (op.state === 'DOWNED') {
      const bleedPenalty = Math.min(3.5, Math.max(0.5, damage * 0.08));
      op.bleedoutRemainingSec = Math.max(1.5, op.bleedoutRemainingSec - bleedPenalty);
      if (isExplosive) op.severeInjury = true;
      return { downed: true, becameMia: false };
    }

    op.suppressionLevel = Math.min(1, op.suppressionLevel + suppressionAdded);
    this.updateMorale(op);

    let remaining = Math.max(0, damage);
    if (op.armor > 0) {
      const absorbed = Math.min(op.armor, remaining * 0.65);
      op.armor -= absorbed;
      remaining -= absorbed;
    }
    op.health = Math.max(0, op.health - remaining);

    if (op.health <= 0) {
      op.health = 0;
      op.state = 'DOWNED';
      op.alive = false;
      op.timesDownedThisOp += 1;
      if (isExplosive || op.timesDownedThisOp >= 2) {
        op.severeInjury = true;
      }
      // Cancel any active rescue channel cleanly if the rescuer (e.g., Medic) gets downed
      op.revivingTargetId = null;
      op.reviveChannelSec = 0;
      op.stabilizingTargetId = null;

      // Atomically release vehicle seat reservation if downed while mounted/boarding
      if (op.inVehicleId) {
        const veh = vehicles.find((v) => v.id === op.inVehicleId);
        const exitPos = veh?.releaseSeat(op.id, collision);
        if (exitPos) {
          op.position.set(exitPos.x, exitPos.y, exitPos.z);
        }
        op.inVehicleId = null;
      }

      op.bleedoutRemainingSec = DOWNED_WINDOW_BY_DIFFICULTY[this.difficulty];
      op.stabilizedTimerSec = 0;
      this.pendingTelemetry.downedEventsThisTick.push({
        operatorId: op.id,
        callsign: op.record.callsign,
        role: op.role,
      });
      this.emitCallout(`${op.record.callsign} is DOWN! Triage needed (${Math.ceil(op.bleedoutRemainingSec)}s)!`, true);
      return { downed: true, becameMia: false };
    }

    return { downed: false, becameMia: false };
  }

  /**
   * Player manual rescue / revive interaction (works even if Field Medic is downed/MIA!).
   */
  stepPlayerRescue(
    dt: number,
    playerPos: THREE.Vector3,
    interactHeld: boolean
  ): { rescuedOperatorId: string | null; activeTargetId: string | null; progress: number } {
    const res = this.reviveDirector.stepPlayerRescue(
      dt,
      playerPos,
      interactHeld,
      this.operators,
      this.squadMedCharges,
      this.navScheduler,
      this.pendingTelemetry,
      (text, urgent) => this.emitCallout(text, urgent)
    );
    this.squadMedCharges = res.nextMedCharges;
    return {
      rescuedOperatorId: res.rescuedOperatorId,
      activeTargetId: res.activeTargetId,
      progress: res.progress,
    };
  }

  private completeOperatorRevive(target: FriendlyOperatorRuntime, healthFraction: number): void {
    this.reviveDirector.completeOperatorRevive(target, healthFraction, this.operators, this.navScheduler);
  }

  private updateMorale(op: FriendlyOperatorRuntime): void {
    this.reviveDirector.updateMorale(op);
  }

  /**
   * Main simulation step. Enforces:
   * - Staggered 5 Hz tactical planner + bounded nav scheduler (<= 2 solves/tick)
   * - 60 Hz continuous collision/gravity/3D-separation locomotion (zero teleportation!)
   * - Corridor width probing for automatic narrow-door/stair COLUMN collapse
   * - Explicit Unreachable-Anchor Fallback Policy
   */
  update(params: SquadUpdateParams): SquadFrameOutput {
    // Same boundary contract as SimulationWorld: a non-finite delta must not poison nowSec or any
    // timer. Math.min(NaN, x) is NaN, so the clamp alone cannot catch it.
    const safeDt = Number.isFinite(params.dt)
      ? Math.max(1e-4, Math.min(params.dt, 0.05))
      : 1 / 60;
    this.nowSec += safeDt;
    this.fireRequestsScratch.length = 0;
    this.pendingCallout = null;

    // 1. Prune stale targets within 1 tick
    this.intentRouter.pruneStaleTargets(params.intentValidationCtx, this.nowSec);

    // 2. Refresh shared friendly threat awareness board + O(1) enemy lookup cache
    this.refreshThreatBoard(params.enemies, params.collision, safeDt);

    // 3. Adaptive formation selection + world-space slot projection
    this.selectFormation(params);

    // 4. Advance downed bleedout timers & emergency vehicle dismount checks
    this.advanceOperatorStatus(safeDt, params);

    // 5. Staggered 5 Hz tactical planner + bounded nav request drain
    const navSolvesThisTick = this.runTacticalPlanner(safeDt, params);

    // 6. Execute micro-states, authoritative locomotion, triage, vehicle boarding & fire
    const tick = this.tickScratch;
    tick.maxDisplacementThisTick = 0;
    tick.friendlySuppressorActive = false;
    for (let i = 0; i < this.operators.length; i++) {
      this.executeOperatorMicroState(this.operators[i], safeDt, params, tick);
    }

    // 7. Update command beacons
    this.visualSync.updateBeacons(this.beacons, safeDt);

    const telemetrySnapshot: SquadTelemetryEventBatch = {
      commandLatencySamplesMs: [...this.pendingTelemetry.commandLatencySamplesMs],
      medicRevivesThisTick: this.pendingTelemetry.medicRevivesThisTick,
      playerRevivesThisTick: this.pendingTelemetry.playerRevivesThisTick,
      downedEventsThisTick: [...this.pendingTelemetry.downedEventsThisTick],
      miaEventsThisTick: [...this.pendingTelemetry.miaEventsThisTick],
      revivedEventsThisTick: [...this.pendingTelemetry.revivedEventsThisTick],
    };
    this.resetPendingTelemetry();

    return {
      fireRequests: this.fireRequestsScratch,
      radioCallout: this.pendingCallout,
      friendlySuppressorActive: tick.friendlySuppressorActive,
      navSolvesThisTick,
      maxDisplacementThisTick: tick.maxDisplacementThisTick,
      hudSummary: this.buildHudSummary(params.playerPos),
      telemetryEvents: telemetrySnapshot,
    };
  }

  /** Phase 3: formation selection + world-space slot projection. */
  private selectFormation(params: SquadUpdateParams): void {
    const squadIntent = this.intentRouter.getSquadWideIntent();
    this.formationInput.playerX = params.playerPos.x;
    this.formationInput.playerY = params.playerPos.y;
    this.formationInput.playerZ = params.playerPos.z;
    this.formationInput.playerForwardX = params.playerForward.x;
    this.formationInput.playerForwardZ = params.playerForward.z;
    this.formationInput.firingLineIntent =
      squadIntent?.order === 'HOLD' ||
      squadIntent?.order === 'DEFEND' ||
      squadIntent?.order === 'SUPPRESS';
    this.formationInput.operators = this.operators;
    this.formationInput.threats = this.threatBoard.getAllThreats();
    this.formationEngine.update(this.formationInput, params.collision);
  }

  /** Phase 4: vehicle egress, downed bleedout, and passive timer decay. */
  private advanceOperatorStatus(safeDt: number, params: SquadUpdateParams): void {
    // 4. Advance downed bleedout timers & emergency vehicle dismount checks
    for (let i = 0; i < this.operators.length; i++) {
      const op = this.operators[i];

      // Emergency vehicle egress if vehicle is destroyed or critically damaged
      if (op.inVehicleId) {
        const veh = params.vehicles.find((v) => v.id === op.inVehicleId);
        if (!veh || !veh.alive || veh.healthRatio <= 0.15) {
          const exitPos = veh?.releaseSeat(op.id, params.collision);
          if (exitPos) {
            op.position.set(exitPos.x, exitPos.y, exitPos.z);
          }
          op.inVehicleId = null;
          op.state = 'EXECUTE_FORMATION';
          op.lastDirective = null;
          op.squadStuckAccumSec = 0;
          this.navScheduler.enqueue(op.id);
          this.emitCallout(`${op.record.callsign}: Vehicle critical — dismounting!`, true);
        }
      }

      if (op.state === 'DOWNED') {
        if (op.stabilizedTimerSec > 0) {
          op.stabilizedTimerSec = Math.max(0, op.stabilizedTimerSec - safeDt);
        } else {
          op.bleedoutRemainingSec = Math.max(0, op.bleedoutRemainingSec - safeDt);
          if (op.bleedoutRemainingSec <= 0) {
            op.state = 'MIA';
            op.alive = false;
            this.pendingTelemetry.miaEventsThisTick.push({
              operatorId: op.id,
              callsign: op.record.callsign,
              role: op.role,
            });
            this.emitCallout(`${op.record.callsign} is MIA — Medevac beacon activated.`, true);
          }
        }
        continue;
      }

      if (op.state === 'MIA') continue;

      // Natural suppression decay & slow out-of-combat armor/morale recovery
      op.suppressionLevel = Math.max(0, op.suppressionLevel - 0.16 * safeDt);
      this.updateMorale(op);
      if (op.recoveryHoldSec > 0) {
        op.recoveryHoldSec = Math.max(0, op.recoveryHoldSec - safeDt);
      }
      if (op.muzzleFlashTimerSec > 0) {
        op.muzzleFlashTimerSec = Math.max(0, op.muzzleFlashTimerSec - safeDt);
      }
      if (op.fireCooldownSec > 0) {
        op.fireCooldownSec = Math.max(0, op.fireCooldownSec - safeDt);
      }
      if (op.ackPulseTimerSec > 0) {
        op.ackPulseTimerSec = Math.max(0, op.ackPulseTimerSec - safeDt);
      }
    }

  }

  /**
   * Free passenger seats on the vehicle the squad is currently ordered to board.
   * `undefined` when the active intent is not a board order so the planner keeps its default.
   */
  private freeSeatsOnBoardTarget(
    intent: ValidatedSquadIntent | null,
    vehicles: readonly SquadVehicleSeatView[]
  ): number | undefined {
    if (!intent || intent.order !== 'BOARD_VEHICLE' || !intent.targetVehicleId) return undefined;
    const vehicle = vehicles.find((candidate) => candidate.id === intent.targetVehicleId);
    if (!vehicle) return undefined;
    return Math.max(0, vehicle.maxPassengerSeats - vehicle.occupantIds.length);
  }

  /** Phase 5: bounded nav drain + staggered planner. Returns nav solves for this tick. */
  private runTacticalPlanner(safeDt: number, params: SquadUpdateParams): number {
    // 5. Staggered 5 Hz Tactical Planner + Bounded Nav Request Drain (max 2 solves/tick)
    // Plus immediate directive adoption for newly commanded operators (TRN-43 near-zero latency)
    this.plannerAccumSec += safeDt;
    const navBatch = this.navScheduler.drainBatch(2);
    const navSolvesThisTick = navBatch.length;
    const forcePlanSet = new Set(navBatch);

    for (let i = 0; i < this.operators.length; i++) {
      if (this.operators[i].pendingImmediateCommandAck) {
        forcePlanSet.add(this.operators[i].id);
      }
    }

    if (this.plannerAccumSec >= 0.066 || forcePlanSet.size > 0) {
      if (this.plannerAccumSec >= 0.066) {
        this.plannerAccumSec = 0;
        if (this.operators.length > 0) {
          const rrOp = this.operators[this.plannerRoundRobin % this.operators.length];
          forcePlanSet.add(rrOp.id);
          this.plannerRoundRobin++;
        }
      }

      this.buildPlannerSnapshots();
      for (let i = 0; i < this.operators.length; i++) {
        const op = this.operators[i];
        if (!forcePlanSet.has(op.id) && op.lastDirective) continue;
        const intent = this.intentRouter.getActiveIntentForOperator(op.id);
        const worldSlots = this.formationEngine.getWorldSlots();
        let slot = worldSlots[op.roleSlotIndex] ?? worldSlots[i];
        if (!slot) {
          this.formationFallbackSlot.x = params.playerPos.x;
          this.formationFallbackSlot.y = params.playerPos.y;
          this.formationFallbackSlot.z = params.playerPos.z;
          this.formationFallbackSlot.formation = this.formationEngine.getActiveFormation();
          slot = this.formationFallbackSlot;
        }
        op.lastDirective = evaluateOperatorDirective({
          operator: this.plannerSnapshotsScratch[i],
          allOperators: this.plannerSnapshotsScratch,
          intent,
          formationSlot: slot,
          playerPos: params.playerPos,
          threatBoard: this.threatBoard,
          slotIndex: op.roleSlotIndex,
          playerRevivingOperatorId: this.playerRevivingOperatorId,
          boardTargetFreeSeats: this.freeSeatsOnBoardTarget(intent, params.vehicles),
        });

        if (op.pendingImmediateCommandAck) {
          const latencyMs =
            op.commandIssuedAtSec !== null
              ? Math.max(0.5, (this.nowSec - op.commandIssuedAtSec) * 1000)
              : safeDt * 1000;
          this.pendingTelemetry.commandLatencySamplesMs.push(Number(latencyMs.toFixed(1)));
          op.pendingImmediateCommandAck = false;
          op.commandIssuedAtSec = null;
        }
      }
    }

    return navSolvesThisTick;
  }

  /**
   * Phase 6 for a single operator. Helpers return true when they fully consumed the
   * operator this tick, which mirrors the original early `continue`s exactly.
   */
  private executeOperatorMicroState(
    op: FriendlyOperatorRuntime,
    safeDt: number,
    params: SquadUpdateParams,
    tick: SquadTickScratch
  ): void {
    if (op.state === 'DOWNED' || op.state === 'MIA') {
      this.syncOperatorRig(op, safeDt);
      return;
    }

    const directive = op.lastDirective;
    if (!directive) return;

    const arch = SQUAD_ARCHETYPE_FLYWEIGHTS[op.role];
    const prevX = op.position.x;
    const prevY = op.position.y;
    const prevZ = op.position.z;

    if (this.syncMountedOperator(op, directive, params, safeDt)) return;
    this.handleVehicleDismount(op, params);
    this.computeOperatorGoal(op, directive, params);

    const dx = this.goalScratch.x - op.position.x;
    const dz = this.goalScratch.z - op.position.z;
    const horizDist = Math.hypot(dx, dz);

    if (this.tryTriageAction(op, directive, params, safeDt)) return;
    if (this.tryVehicleBoarding(op, directive, params, safeDt)) return;

    const stopRadius = directive.microState === 'HOLD_COVER' ? 1.0 : 1.35;
    const shouldMove = horizDist > stopRadius;
    const moveSpeed =
      directive.microState === 'RESCUE_ALLY' ? arch.moveSpeedMps * 1.12 : arch.moveSpeedMps;

    this.stepOperatorLocomotion(
      op,
      directive,
      safeDt,
      params,
      prevX,
      prevY,
      prevZ,
      dx,
      dz,
      horizDist,
      moveSpeed,
      shouldMove,
      tick
    );
  }

  /** Ride-along sync. Returns true when the operator stays mounted this tick. */
  private syncMountedOperator(
    op: FriendlyOperatorRuntime,
    directive: OperatorTacticalDirective,
    params: SquadUpdateParams,
    safeDt: number
  ): boolean {
    if (directive.microState !== 'IN_VEHICLE' || !op.inVehicleId) return false;

    // Vehicle mounted sync
    if (directive.microState === 'IN_VEHICLE' && op.inVehicleId) {
      const veh = params.vehicles.find((v) => v.id === op.inVehicleId);
      if (veh && veh.alive) {
        op.state = 'IN_VEHICLE';
        op.position.set(veh.position.x, veh.position.y + 1.1, veh.position.z);
        this.tryOperatorFire(op, directive, params.enemies);
        this.syncOperatorRig(op, safeDt);
        return true;
      }
      op.inVehicleId = null;
      op.lastDirective = null;
      op.state = 'EXECUTE_FORMATION';
      op.squadStuckAccumSec = 0;
      this.navScheduler.enqueue(op.id);
      this.syncOperatorRig(op, safeDt);
      return true;
    }

    return true;
  }

  /** Movement/combat orders dismount through the seat-release path; only a live board order keeps a crew seated. */
  private handleVehicleDismount(
    op: FriendlyOperatorRuntime,
    params: SquadUpdateParams
  ): void {
    if (!op.inVehicleId) return;

    // SQD-01d: every order except boarding the seat this operator already occupies dismounts.
    // Previously only EXIT_VEHICLE did, so FOLLOW/ATTACK/REGROUP left the squad mounted forever.
    const opIntent = this.intentRouter.getActiveIntentForOperator(op.id);
    const staysSeatedForBoarding =
      opIntent?.order === 'BOARD_VEHICLE' &&
      (opIntent.targetVehicleId === null || opIntent.targetVehicleId === op.inVehicleId);
    if (staysSeatedForBoarding) return;

    const veh = params.vehicles.find((v) => v.id === op.inVehicleId);
    const exitPos = veh?.releaseSeat(op.id, params.collision);
    if (exitPos) {
      op.position.set(exitPos.x, exitPos.y, exitPos.z);
    }
    op.inVehicleId = null;
    op.state = 'EXECUTE_FORMATION';
    op.squadStuckAccumSec = 0;
    this.navScheduler.enqueue(op.id);
  }

  /** Goal point before avoidance. Writes into goalScratch so this stays allocation-free. */
  private computeOperatorGoal(
    op: FriendlyOperatorRuntime,
    directive: OperatorTacticalDirective,
    params: SquadUpdateParams
  ): void {
    // Compute movement target (respecting active unreachable-anchor recovery hold)
    let goalX = directive.targetPosX;
    let goalZ = directive.targetPosZ;
    if (op.recoveryHoldSec > 0) {
      goalX = op.recoveryAnchorX;
      goalZ = op.recoveryAnchorZ;
    }

    // Keep clear of player corridor & forward muzzle cone so companions never block shots or doors (TRN-43)
    const distToPlayer = Math.hypot(
      op.position.x - params.playerPos.x,
      op.position.z - params.playerPos.z
    );
    if (distToPlayer < 1.25 && Math.abs(op.position.y - params.playerPos.y) < 1.5) {
      const pushX = op.position.x - params.playerPos.x || 0.5;
      const pushZ = op.position.z - params.playerPos.z || 0.5;
      const pushLen = Math.max(0.01, Math.hypot(pushX, pushZ));
      goalX = op.position.x + (pushX / pushLen) * 1.8;
      goalZ = op.position.z + (pushZ / pushLen) * 1.8;
    } else if (
      directive.microState !== 'RESCUE_ALLY' &&
      directive.microState !== 'STABILIZE_ALLY' &&
      Math.abs(op.position.y - params.playerPos.y) < 1.8
    ) {
      const inMuzzleLane = computeCrossfireClearanceOffset({
        playerX: params.playerPos.x,
        playerZ: params.playerPos.z,
        playerForwardX: params.playerForward.x,
        playerForwardZ: params.playerForward.z,
        operatorX: op.position.x,
        operatorZ: op.position.z,
        outOffset: this.crossfireOffsetScratch,
      });
      if (inMuzzleLane) {
        goalX += this.crossfireOffsetScratch.x;
        goalZ += this.crossfireOffsetScratch.z;
      }
    }

    this.goalScratch.x = goalX;
    this.goalScratch.z = goalZ;
  }

  /** Returns true when a rescue/stabilize channel consumed the tick. */
  private tryTriageAction(
    op: FriendlyOperatorRuntime,
    directive: OperatorTacticalDirective,
    params: SquadUpdateParams,
    safeDt: number
  ): boolean {
    // Handle Medic Rescue or Non-Medic Stabilization when within triage range
    const isTriageDirective =
      (directive.microState === 'RESCUE_ALLY' || directive.microState === 'STABILIZE_ALLY') &&
      directive.rescueAllyId !== null;
    const ally = isTriageDirective
      ? this.operators.find((a) => a.id === directive.rescueAllyId) ?? null
      : null;

    if (!ally || ally.state !== 'DOWNED' || op.position.distanceTo(ally.position) > 2.6) {
      // Channel broken (order changed, casualty recovered, or stepped out of range): a later
      // attempt starts a fresh stabilization instead of inheriting a stale one.
      op.stabilizingTargetId = null;
      return false;
    }

    op.state = directive.microState;

    if (directive.microState === 'RESCUE_ALLY') {
      // A live medic channel keeps pausing bleed-out for as long as it runs.
      ally.stabilizedTimerSec = Math.max(ally.stabilizedTimerSec, 0.5);
      op.stabilizingTargetId = null;

      const triageBonus = op.record.unlockedSpecializations.includes('combat_triage') ? 0.88 : 1.0;
      const requiredSec = MEDIC_REVIVE_CHANNEL_SEC * triageBonus;
      op.revivingTargetId = ally.id;
      op.reviveChannelSec += safeDt;
      if (op.reviveChannelSec >= requiredSec && op.reviveChargesRemaining > 0) {
        op.reviveChargesRemaining--;
        op.revivesThisOp++;
        const hpFrac = op.record.unlockedSpecializations.includes('combat_triage') ? 0.65 : 0.55;
        this.completeOperatorRevive(ally, hpFrac);
        op.revivingTargetId = null;
        op.reviveChannelSec = 0;
        this.pendingTelemetry.medicRevivesThisTick += 1;
        this.pendingTelemetry.revivedEventsThisTick.push({
          operatorId: ally.id,
          callsign: ally.record.callsign,
          role: ally.role,
          byMedic: true,
          rescuerCallsign: op.record.callsign,
        });
        this.emitCallout(
          `${op.record.callsign} revived ${ally.record.callsign}! (${op.reviveChargesRemaining} med charges left)`,
          true
        );
      }
    } else {
      // SQD-01c: emergency stabilization pauses bleed-out for one 10 s window per continuous
      // channel. Re-arming it every tick let a non-medic beside a casualty hold bleed-out open
      // forever, so the window is applied only when this operator starts stabilizing this ally.
      if (op.stabilizingTargetId !== ally.id) {
        op.stabilizingTargetId = ally.id;
        ally.stabilizedTimerSec = Math.max(ally.stabilizedTimerSec, STABILIZE_DURATION_SEC);
        this.emitCallout(
          `${op.record.callsign} stabilized ${ally.record.callsign} — commander triage needed!`
        );
      }
      this.tryOperatorFire(op, directive, params.enemies);
    }

    this.syncOperatorRig(op, safeDt, params.enemies);
    return true;
  }

  /** Returns true when the operator boarded or transferred vehicles this tick. */
  private tryVehicleBoarding(
    op: FriendlyOperatorRuntime,
    directive: OperatorTacticalDirective,
    params: SquadUpdateParams,
    safeDt: number
  ): boolean {
    // Handle Vehicle Boarding when close enough
    if (directive.microState === 'BOARD_VEHICLE' && directive.boardVehicleId) {
      const veh = params.vehicles.find((v) => v.id === directive.boardVehicleId);
      if (veh && veh.alive && !veh.hostile && op.position.distanceTo(veh.position) <= 4.2) {
        if (op.inVehicleId && op.inVehicleId !== veh.id) {
          params.vehicles.find((v) => v.id === op.inVehicleId)?.releaseSeat(op.id, params.collision);
          op.inVehicleId = null;
        }
        if (veh.tryBoardSeat(op.id)) {
          op.inVehicleId = veh.id;
          op.state = 'IN_VEHICLE';
          op.position.set(veh.position.x, veh.position.y + 1.1, veh.position.z);
          this.emitCallout(`${op.record.callsign} mounted vehicle.`);
          this.syncOperatorRig(op, safeDt);
          return true;
        }
      }
    }

    return false;
  }

  /** Locomotion, stuck/recovery policy, threat engagement, and rig sync. */
  private stepOperatorLocomotion(
    op: FriendlyOperatorRuntime,
    directive: OperatorTacticalDirective,
    safeDt: number,
    params: SquadUpdateParams,
    prevX: number,
    prevY: number,
    prevZ: number,
    dx: number,
    dz: number,
    horizDist: number,
    moveSpeed: number,
    shouldMove: boolean,
    tick: SquadTickScratch
  ): void {
    // Authoritative Stage 5A physics-compliant locomotion (continuous gravity, 3-ray whiskers, 3D separation)
    const stepRes = stepEnemyLocomotion(
      op,
      dx,
      dz,
      moveSpeed,
      shouldMove,
      safeDt,
      params.collision,
      this.operators,
      this.whiskerRayHitScratch,
      this.moveResultScratch
    );

    if (directive.microState !== 'DOWNED' && directive.microState !== 'MIA') {
      op.state = op.recoveryHoldSec > 0 ? 'RECOVER_UNREACHABLE' : directive.microState;
    }

    const tickDisp = Math.hypot(
      op.position.x - prevX,
      op.position.y - prevY,
      op.position.z - prevZ
    );
    if (shouldMove && tickDisp < 0.12) {
      op.squadStuckAccumSec = (op.squadStuckAccumSec ?? 0) + safeDt;
    } else {
      op.squadStuckAccumSec = 0;
    }

    // Explicit Unreachable-Anchor Fallback Policy (NEVER arbitrary teleport!)
    if (shouldMove && (op.squadStuckAccumSec ?? 0) >= UNREACHABLE_STUCK_THRESHOLD_SEC) {
      op.squadStuckAccumSec = 0;
      op.stuckTimerSec = 0;
      op.unreachableFallbackCount++;
      // Choose deterministic lateral tangent + backoff recovery anchor so corners,
      // stair rails, and rooftop edges clear cleanly without ever teleporting.
      const invDist = 1 / Math.max(0.5, horizDist);
      const fwdX = dx * invDist;
      const fwdZ = dz * invDist;
      const sideSign = op.unreachableFallbackCount % 2 === 0 ? 1 : -1;
      const tangentX = -fwdZ * sideSign;
      const tangentZ = fwdX * sideSign;
      const backScale = stepRes.hitWall ? 1.8 : 0.7;
      const sideScale = stepRes.hitWall ? 1.35 : 2.0;
      op.recoveryAnchorX = op.position.x - fwdX * backScale + tangentX * sideScale;
      op.recoveryAnchorY = op.position.y;
      op.recoveryAnchorZ = op.position.z - fwdZ * backScale + tangentZ * sideScale;
      op.recoveryHoldSec = 2.4;
      op.state = 'RECOVER_UNREACHABLE';
      this.emitCallout(
        `${op.record.callsign}: Route blocked — holding nearest overwatch cover.`
      );
    }

    if (tickDisp > tick.maxDisplacementThisTick) {
      tick.maxDisplacementThisTick = tickDisp;
    }

    // Engage threats according to role utility & suppression discipline
    const fired = this.tryOperatorFire(op, directive, params.enemies);
    if (fired && (op.role === 'support' || directive.suppressFire)) {
      tick.friendlySuppressorActive = true;
    }

    this.syncOperatorRig(op, safeDt, params.enemies);
  }

  private tryOperatorFire(
    op: FriendlyOperatorRuntime,
    directive: OperatorTacticalDirective,
    enemies: readonly SquadEnemyReadView[]
  ): boolean {
    return this.combatCoordinator.tryOperatorFire(
      op,
      directive,
      enemies,
      this.enemyByIdScratch,
      this.fireRequestsScratch
    );
  }

  recordOperatorKill(operatorId: string, wasArmoredOrVehicle = false): void {
    const op = this.operators.find((o) => o.id === operatorId);
    if (!op) return;
    op.killsThisOp++;
    if (wasArmoredOrVehicle) {
      op.vehiclesDisabledThisOp++;
    }
  }

  private buildPlannerSnapshots(): void {
    this.plannerSnapshotsScratch.length = this.operators.length;
    for (let i = 0; i < this.operators.length; i++) {
      const op = this.operators[i];
      const healthRatio = op.maxHealth > 0 ? op.health / op.maxHealth : 0;
      const isDowned = op.state === 'DOWNED';
      const isMia = op.state === 'MIA';
      let snap = this.plannerSnapshotsScratch[i];
      if (!snap) {
        snap = {
          id: op.id,
          role: op.role,
          x: op.position.x,
          y: op.position.y,
          z: op.position.z,
          healthRatio,
          suppressionLevel: op.suppressionLevel,
          morale: op.morale,
          state: op.state,
          reviveChargesRemaining: op.reviveChargesRemaining,
          inVehicleId: op.inVehicleId,
          stuckTimerSec: op.stuckTimerSec ?? 0,
          isDowned,
          isMia,
          bleedoutRemainingSec: op.bleedoutRemainingSec,
        };
        this.plannerSnapshotsScratch[i] = snap;
      } else {
        snap.id = op.id;
        snap.role = op.role;
        snap.x = op.position.x;
        snap.y = op.position.y;
        snap.z = op.position.z;
        snap.healthRatio = healthRatio;
        snap.suppressionLevel = op.suppressionLevel;
        snap.morale = op.morale;
        snap.state = op.state;
        snap.reviveChargesRemaining = op.reviveChargesRemaining;
        snap.inVehicleId = op.inVehicleId;
        snap.stuckTimerSec = op.stuckTimerSec ?? 0;
        snap.isDowned = isDowned;
        snap.isMia = isMia;
        snap.bleedoutRemainingSec = op.bleedoutRemainingSec;
      }
    }
  }

  private hasSpotLineOfSight(
    collision: CollisionWorld,
    op: FriendlyOperatorRuntime,
    enemy: SquadEnemyReadView,
    dist: number
  ): boolean {
    if (dist < 0.5) return true;
    const dx = enemy.position.x - op.position.x;
    const dy = enemy.position.y + 1.2 - (op.position.y + 1.5);
    const dz = enemy.position.z - op.position.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.5) return true;
    const inv = 1 / len;
    collision.sweptSegmentTest(
      op.position.x,
      op.position.y + 1.5,
      op.position.z,
      dx * inv,
      dy * inv,
      dz * inv,
      len - 0.6,
      SOLID_OBSTRUCTION_MASK,
      this.spotLosHit
    );
    return !this.spotLosHit.hit;
  }

  private syncOperatorRig(
    op: FriendlyOperatorRuntime,
    dt: number,
    enemies?: readonly SquadEnemyReadView[]
  ): void {
    this.visualSync.syncOperatorRig(op, dt, this.nowSec, enemies, this.enemyByIdScratch);
  }

  private buildHudSummary(playerPos: THREE.Vector3): SquadHudSummary {
    const intent = this.intentRouter.getSquadWideIntent();
    let downedCount = 0;
    let nearestDownedId: string | null = null;
    let nearestDownedDist = Infinity;

    const ops: FriendlyOperatorHudState[] = this.operators.map((op) => {
      const arch = SQUAD_ARCHETYPE_FLYWEIGHTS[op.role];
      const dist = op.position.distanceTo(playerPos);
      if (op.state === 'DOWNED') {
        downedCount++;
        if (dist < nearestDownedDist) {
          nearestDownedDist = dist;
          nearestDownedId = op.id;
        }
      }
      return {
        id: op.id,
        callsign: op.record.callsign,
        role: op.role,
        roleBadge: arch.shortBadge,
        health: Math.ceil(op.health),
        maxHealth: op.maxHealth,
        armor: Math.ceil(op.armor),
        maxArmor: op.maxArmor,
        state: op.state,
        morale: op.morale,
        suppressionLevel: Number(op.suppressionLevel.toFixed(2)),
        reasonTag: op.lastDirective?.reasonTag ?? `Formation: ${this.formationEngine.getActiveFormation()}`,
        bleedoutRemainingSec: Number(op.bleedoutRemainingSec.toFixed(1)),
        reviveProgress:
          this.playerRevivingOperatorId === op.id
            ? Math.min(1, this.playerReviveProgressSec / PLAYER_REVIVE_CHANNEL_SEC)
            : 0,
        reviveChargesRemaining: op.reviveChargesRemaining,
        inVehicleId: op.inVehicleId,
        isReserve: op.isReserve,
        distanceToPlayerM: Math.round(dist),
      };
    });

    return {
      activeOrderLabel: intent?.label ?? `Formation: ${this.formationEngine.getActiveFormation()}`,
      activeFormation: this.formationEngine.getActiveFormation(),
      squadMedCharges: this.squadMedCharges,
      operators: ops,
      downedCount,
      nearestDownedOperatorId: nearestDownedId,
      nearestDownedDistanceM: Number.isFinite(nearestDownedDist) ? Number(nearestDownedDist.toFixed(1)) : 999,
      playerRevivingOperatorId: this.playerRevivingOperatorId,
      playerReviveProgress:
        this.playerRevivingOperatorId !== null
          ? Math.min(1, this.playerReviveProgressSec / PLAYER_REVIVE_CHANNEL_SEC)
          : 0,
    };
  }

  getOperators(): readonly FriendlyOperatorRuntime[] {
    return this.operators;
  }

  /**
   * Serialisable fireteam state for a mission checkpoint (companion of `restoreCheckpointState`).
   * Life state is the only micro-state a redeploy cannot re-derive, so DOWNED/MIA must round-trip
   * exactly; every other state is re-planned from the fresh deployment.
   */
  captureCheckpointState(): SquadOperatorCheckpoint[] {
    return this.operators.map((op) => ({
      id: op.id,
      health: op.health,
      armor: op.armor,
      state: op.state,
      bleedoutRemainingSec: op.bleedoutRemainingSec,
      reviveChargesRemaining: op.reviveChargesRemaining,
      killsThisOp: op.killsThisOp,
      revivesThisOp: op.revivesThisOp,
    }));
  }

  /**
   * Applies a checkpoint's fireteam state to the squad the checkpoint restart just deployed.
   * Records match by operator id: an operator the snapshot does not mention keeps its deployed
   * state, and an unknown id is ignored — a snapshot never spawns an operator.
   */
  restoreCheckpointState(records: readonly SquadOperatorCheckpoint[]): void {
    if (records.length === 0) return;

    const recordsById = new Map<string, SquadOperatorCheckpoint>();
    for (let i = 0; i < records.length; i++) {
      recordsById.set(records[i].id, records[i]);
    }

    for (let i = 0; i < this.operators.length; i++) {
      const op = this.operators[i];
      const record = recordsById.get(op.id);
      if (!record) continue;

      const maxReviveCharges = SQUAD_ARCHETYPE_FLYWEIGHTS[op.role].autonomousReviveCharges;
      op.health = clampRestoredValue(record.health, 0, op.maxHealth, op.health);
      op.armor = clampRestoredValue(record.armor, 0, op.maxArmor, op.armor);
      op.reviveChargesRemaining = Math.round(
        clampRestoredValue(
          record.reviveChargesRemaining,
          0,
          maxReviveCharges,
          op.reviveChargesRemaining
        )
      );
      op.killsThisOp = Math.round(
        clampRestoredValue(record.killsThisOp, 0, Number.MAX_SAFE_INTEGER, op.killsThisOp)
      );
      op.revivesThisOp = Math.round(
        clampRestoredValue(record.revivesThisOp, 0, Number.MAX_SAFE_INTEGER, op.revivesThisOp)
      );

      const restoredState = REDEPLOY_TRANSIENT_MICRO_STATES.has(record.state)
        ? 'EXECUTE_FORMATION'
        : record.state;
      op.state = restoredState;
      op.alive = restoredState !== 'DOWNED' && restoredState !== 'MIA';
      op.bleedoutRemainingSec =
        restoredState === 'DOWNED'
          ? clampRestoredValue(
              record.bleedoutRemainingSec,
              0,
              DOWNED_WINDOW_BY_DIFFICULTY[this.difficulty],
              DOWNED_WINDOW_BY_DIFFICULTY[this.difficulty]
            )
          : 0;
      op.stabilizedTimerSec = 0;
    }
  }

  getActiveFormation(): SquadFormationType {
    return this.formationEngine.getActiveFormation();
  }

  getActiveOrderPingTarget(): { x: number; y: number; z: number; label: string } | null {
    const intent = this.intentRouter.getSquadWideIntent();
    if (!intent || !intent.hasWorldAnchor) return null;
    if (intent.order === 'FOLLOW' || intent.order === 'REGROUP' || intent.order === 'EXIT_VEHICLE') {
      return null;
    }
    return {
      x: intent.anchorX,
      y: intent.anchorY,
      z: intent.anchorZ,
      label: intent.label,
    };
  }

  buildMissionReports(): SquadOperatorMissionReport[] {
    return this.operators.map((op) => ({
      operatorId: op.id,
      callsign: op.record.callsign,
      role: op.role,
      deployed: true,
      survived: op.state !== 'MIA',
      becameMia: op.state === 'MIA',
      timesDowned: op.timesDownedThisOp,
      severeInjury: op.severeInjury,
      kills: op.killsThisOp,
      revivesPerformed: op.revivesThisOp,
      vehiclesDisabled: op.vehiclesDisabledThisOp,
      spotsMarked: op.spotsMarkedThisOp,
      suppressionAssists: op.suppressionAssistsThisOp,
    }));
  }

  private refreshThreatBoard(
    enemies: readonly SquadEnemyReadView[],
    collision: CollisionWorld,
    dt: number
  ): void {
    this.aliveEnemyIdSet.clear();
    this.enemyByIdScratch.clear();
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      this.enemyByIdScratch.set(e.id, e);
      if (e.alive) this.aliveEnemyIdSet.add(e.id);
    }
    this.threatBoard.update(dt, this.aliveEnemyIdSet);

    for (let i = 0; i < this.operators.length; i++) {
      const op = this.operators[i];
      if (!op.alive || op.state === 'DOWNED' || op.state === 'MIA') continue;
      const arch = SQUAD_ARCHETYPE_FLYWEIGHTS[op.role];
      const spotRangeBonus = op.record.unlockedSpecializations.includes('armor_spotter') ? 1.1 : 1.0;
      const spotRange = arch.spotRangeMeters * spotRangeBonus;

      for (let eIdx = 0; eIdx < enemies.length; eIdx++) {
        const enemy = enemies[eIdx];
        if (!enemy.alive) continue;
        const dist = op.position.distanceTo(enemy.position);
        if (dist > spotRange) continue;
        if (!this.hasSpotLineOfSight(collision, op, enemy, dist)) continue;
        const hadPrior = this.threatBoard.hasThreat(enemy.id);
        this.threatBoard.reportThreat({
          enemyId: enemy.id,
          x: enemy.position.x,
          y: enemy.position.y,
          z: enemy.position.z,
          isArmoredOrVehicle: enemy.isArmoredOrVehicle,
          isElevated: enemy.isElevated,
          spottedByOperatorId: op.id,
        });
        if (!hadPrior) {
          op.spotsMarkedThisOp++;
          if (op.role === 'recon' && (enemy.isArmoredOrVehicle || enemy.isElevated)) {
            this.emitCallout(
              `${op.record.callsign}: Marked ${enemy.isArmoredOrVehicle ? 'armored threat' : 'elevated hostile'} for fireteam.`
            );
          }
        }
      }
    }

  }
}
