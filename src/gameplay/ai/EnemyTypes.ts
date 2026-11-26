import type * as THREE from 'three';
import type { AgentProfileId, PortalKind } from '@/src/navigation/AgentTraversalProfile';
import type { EnemyAwarenessState, EnemyWeaponClass } from '@/src/schemas/combat.schema';
import type { EnemyArchetype, SquadRole } from '@/src/schemas/enemy.schema';
import type { HitKind } from '@/src/schemas/events.schema';
import type { SoldierRigBuild } from '@/src/world/rigs/RigTypes';
import type { SquadTacticalOrder } from './SquadTacticsCoordinator';

/**
 * Runtime combat, AI perception, navigation, and articulated rig state for a hostile unit.
 * Extracted into a leaf type module to prevent circular imports between EnemyManager and AI solvers.
 */
/**
 * Fields the animation/rig synchroniser reads and writes. Hoisted out of EnemyUnit so the
 * animation module can depend on the narrow view instead of duplicating 40+ declarations.
 */
export interface EnemyAnimationView {
  id: string;
  alive: boolean;
  state: EnemyAwarenessState;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  yaw: number;
  hasLos: boolean;
  lastKnownPosition: THREE.Vector3 | null;
  coverTarget: THREE.Vector3 | null;
  isMoving: boolean;
  isReloading: boolean;
  hitReactTimer: number;
  deathTimer: number;
  deathFallSign?: 1 | -1;
  deathImpulseStrength?: number;
  walkPhase: number;
  actualHorizSpeed?: number;
  actualVertSpeed?: number;
  meshRoot: THREE.Group;
  pelvisGroup: THREE.Group;
  torsoGroup: THREE.Group;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  leftKnee: THREE.Group;
  rightKnee: THREE.Group;
  weaponArm: THREE.Object3D;
  rightForearm: THREE.Group;
  leftArm: THREE.Group;
  leftForearm: THREE.Group;
  headMesh: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
  hipRestY: number;
  animCrouchBlend: number;
  animAimBlend: number;
  animFireRecoilTimer: number;
  animMuzzleFlashTimer: number;
  animHitDirYaw: number;
  animHitHeadshot: boolean;
  animPrevYaw: number;
  animTurnLean: number;
  animTime: number;
  telegraphKind: 'sniper' | 'rocket' | null;
  telegraphTimerSec: number;
}

export interface EnemyUnit extends EnemyAnimationView {
  squadId: string;
  archetype: EnemyArchetype;
  displayName: string;
  role: SquadRole;
  weaponClass: EnemyWeaponClass;
  health: number;
  maxHealth: number;
  armor: number;
  bodyCenter: THREE.Vector3;
  headPosition: THREE.Vector3;
  lowerBodyCenter: THREE.Vector3;
  torsoBoxMin: THREE.Vector3;
  torsoBoxMax: THREE.Vector3;
  lowerBodyBoxMin: THREE.Vector3;
  lowerBodyBoxMax: THREE.Vector3;
  patrolOrigin: THREE.Vector3;
  patrolYaw: number;
  patrolTimer: number;
  waypoint: THREE.Vector3;
  hasValidWaypoint: boolean;
  losBlockerId: string | null;
  losLostDurationSec: number;
  obstructionStartSec: number | null;
  blockedShotAttempts: number;
  lastLosRecoverySec: number | null;
  detectedPlayer: boolean;
  lkpTimestampSec: number;
  initialGraceTimerSec: number;
  stateTimerSec: number;
  reactionTimerSec: number;
  aimDurationSec: number;
  fireTimer: number;
  burstShotsRemaining: number;
  burstShotIndex: number;
  ammoInMag: number;
  magSize: number;
  reloadTimerSec: number;
  grenadeCooldown: number;
  deathFallSign: 1 | -1;
  readonly flankParity: 1 | -1;
  lastHitKind?: HitKind;
  lastArmorBroken?: boolean;
  rigRef?: SoldierRigBuild;
  rigAccentHex?: string;
  rigRecycled?: boolean;
  aiAccum: number;
  lastSpreadRad: number;
  lastDamageDealt: number;
  lastDamageTimeSec: number | null;
  lastColliderHit: string | null;
  activeContacts: number;
  maxPenetrationDepth: number;
  avoidanceDirX: number;
  avoidanceDirZ: number;
  avoidanceLatchTimerSec: number;
  hasSpawnedDrone: boolean;
  healthDropEvaluated: boolean;
  telegraphDurationSec: number;
  agentProfile: AgentProfileId;
  activePortalId: number;
  activePortalKind: PortalKind | null;
  targetLiftId: string | null;
  targetFloorIndex: number;
  portalWaitTimerSec: number;
  isRidingLift: boolean;
  grounded: boolean;
  actualHorizSpeed: number;
  actualVertSpeed: number;
  stuckTimerSec: number;
  lastProgressX: number;
  lastProgressZ: number;
  shotsFiredSinceRelocate: number;
  squadOrder: SquadTacticalOrder | null;
  losProbeCooldownSec?: number;
  outOfFovProbeCooldownSec?: number;
  lastExposedPoint?: THREE.Vector3;
}
