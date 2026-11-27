import * as THREE from 'three';
import {
  SquadOperatorRecord,
  SquadRoleId,
} from '@/src/schemas/campaign.schema';
import { Difficulty } from '@/src/schemas/common.schema';
import type { CollisionWorld } from '@/src/physics/CollisionWorld';
import {
  BipedLocomotionUnit,
} from '@/src/gameplay/ai/EnemyLocomotionSolver';
import type { FriendlyOperatorRig } from '@/src/gameplay/contracts/SquadVisualContracts';
import {
  SquadFormationType,
} from './SquadFormationSolver';
import {
  OperatorMicroState,
  OperatorMoraleState,
  OperatorTacticalDirective,
} from './SquadTacticalPlanner';

export interface SquadEnemyReadView {
  id: string;
  alive: boolean;
  position: THREE.Vector3;
  isArmoredOrVehicle: boolean;
  isElevated: boolean;
}

export interface SquadVehicleSeatView {
  id: string;
  alive: boolean;
  hostile: boolean;
  position: THREE.Vector3;
  yaw: number;
  healthRatio: number;
  maxPassengerSeats: number;
  occupantIds: string[];
  tryBoardSeat: (operatorId: string) => boolean;
  releaseSeat: (
    operatorId: string,
    collision?: CollisionWorld
  ) => { x: number; y: number; z: number } | null;
}

export interface FriendlyOperatorHudState {
  id: string;
  callsign: string;
  role: SquadRoleId;
  roleBadge: string;
  health: number;
  maxHealth: number;
  armor: number;
  maxArmor: number;
  state: OperatorMicroState;
  morale: OperatorMoraleState;
  suppressionLevel: number;
  reasonTag: string;
  bleedoutRemainingSec: number;
  reviveProgress: number;
  reviveChargesRemaining: number;
  inVehicleId: string | null;
  isReserve: boolean;
  distanceToPlayerM: number;
}

/**
 * Serialisable per-operator state carried by a mission checkpoint.
 *
 * Only state the fireteam cannot re-derive after a redeploy belongs here: vitals, life state and
 * the per-operator counters the mission report uses. Position, directives, nav state and vehicle
 * seats are rebuilt from the fresh deployment and must not round-trip.
 */
export interface SquadOperatorCheckpoint {
  id: string;
  health: number;
  armor: number;
  state: OperatorMicroState;
  bleedoutRemainingSec: number;
  reviveChargesRemaining: number;
  killsThisOp: number;
  revivesThisOp: number;
}

export interface SquadHudSummary {
  activeOrderLabel: string;
  activeFormation: SquadFormationType;
  squadMedCharges: number;
  operators: FriendlyOperatorHudState[];
  downedCount: number;
  nearestDownedOperatorId: string | null;
  nearestDownedDistanceM: number;
  playerRevivingOperatorId: string | null;
  playerReviveProgress: number;
}

export interface FriendlyFireRequest {
  operatorId: string;
  role: SquadRoleId;
  enemyId: string;
  originX: number;
  originY: number;
  originZ: number;
  damage: number;
  isAntiArmor: boolean;
  suppressionPower: number;
}

export interface SquadTelemetryEventBatch {
  commandLatencySamplesMs: number[];
  medicRevivesThisTick: number;
  playerRevivesThisTick: number;
  downedEventsThisTick: Array<{ operatorId: string; callsign: string; role: SquadRoleId }>;
  miaEventsThisTick: Array<{ operatorId: string; callsign: string; role: SquadRoleId }>;
  revivedEventsThisTick: Array<{
    operatorId: string;
    callsign: string;
    role: SquadRoleId;
    byMedic: boolean;
    rescuerCallsign: string;
  }>;
}

export interface SquadFrameOutput {
  fireRequests: FriendlyFireRequest[];
  radioCallout: string | null;
  friendlySuppressorActive: boolean;
  navSolvesThisTick: number;
  maxDisplacementThisTick: number;
  hudSummary: SquadHudSummary;
  telemetryEvents: SquadTelemetryEventBatch;
}

export interface FriendlyOperatorRuntime extends BipedLocomotionUnit {
  record: SquadOperatorRecord;
  isReserve: boolean;
  role: SquadRoleId;
  roleSlotIndex: number;
  health: number;
  maxHealth: number;
  armor: number;
  maxArmor: number;
  suppressionLevel: number;
  morale: OperatorMoraleState;
  state: OperatorMicroState;
  bleedoutRemainingSec: number;
  stabilizedTimerSec: number;
  timesDownedThisOp: number;
  severeInjury: boolean;
  reviveChargesRemaining: number;
  reviveChannelSec: number;
  revivingTargetId: string | null;
  /** Casualty currently held in one continuous emergency-stabilization channel, if any. */
  stabilizingTargetId: string | null;
  inVehicleId: string | null;
  fireCooldownSec: number;
  muzzleFlashTimerSec: number;
  ackPulseTimerSec: number;
  commandIssuedAtSec: number | null;
  pendingImmediateCommandAck: boolean;
  stanceOffsetY: number;
  recoilOffsetZ: number;
  killsThisOp: number;
  revivesThisOp: number;
  vehiclesDisabledThisOp: number;
  spotsMarkedThisOp: number;
  suppressionAssistsThisOp: number;
  unreachableFallbackCount: number;
  recoveryAnchorX: number;
  recoveryAnchorY: number;
  recoveryAnchorZ: number;
  recoveryHoldSec: number;
  lastDirective: OperatorTacticalDirective | null;
  rig: FriendlyOperatorRig | null;
}

export const DOWNED_WINDOW_BY_DIFFICULTY: Readonly<Record<Difficulty, number>> = Object.freeze({
  easy: 22,
  normal: 18,
  hard: 14,
  extreme: 12,
});

export const UNREACHABLE_STUCK_THRESHOLD_SEC = 2.5;
export const MEDIC_REVIVE_CHANNEL_SEC = 3.2;
export const PLAYER_REVIVE_CHANNEL_SEC = 2.6;
export const STABILIZE_DURATION_SEC = 10.0;
