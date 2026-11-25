import * as THREE from 'three';
import type { EnemyAwarenessState } from '@/src/schemas/combat.schema';
import type { AirFlightProfile } from '@/src/schemas/explosive.schema';
import type { AirUnitType } from '@/src/schemas/mission.schema';

export type AirFlightPhase =
  | 'CRUISE'
  | 'DECELERATE'
  | 'HOVER_LOITER'
  | 'REPOSITION'
  | 'APPROACH'
  | 'STRAFE_PASS'
  | 'STANDOFF_HOVER'
  | 'INBOUND_APPROACH'
  | 'ATTACK_PASS'
  | 'CLIMB_EGRESS'
  | 'WIDE_TURN';

export type BossAttackPhase =
  | 'PATROL'
  | 'SALVO_TELEGRAPH'
  | 'ROCKET_SALVO'
  | 'COOLING_VULNERABLE';

export interface AirUnit {
  id: string;
  squadId: string;
  type: AirUnitType;
  displayName: string;
  profile: AirFlightProfile;
  alive: boolean;
  crashing: boolean;
  health: number;
  maxHealth: number;
  altitude: number;
  orbitRadius: number;
  orbitAngle: number;
  flightPhase: AirFlightPhase;
  phaseTimerSec: number;
  flightTimeSec: number;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  waypoint: THREE.Vector3;
  headingYaw: number;
  rollBankRad: number;
  pitchRad: number;
  lastTurnRateDegPerSec: number;
  lastAccelMag: number;
  state: EnemyAwarenessState;
  hasLos: boolean;
  losBlockerId: string | null;
  losLostDurationSec: number;
  obstructionStartSec: number | null;
  blockedShotAttempts: number;
  lastLosRecoverySec: number | null;
  detectedPlayer: boolean;
  lastKnownPosition: THREE.Vector3 | null;
  lkpTimestampSec: number;
  initialGraceTimerSec: number;
  reactionTimerSec: number;
  fireTimer: number;
  burstShotsRemaining: number;
  burstShotIndex: number;
  ammoInMag: number;
  magSize: number;
  isReloading: boolean;
  reloadTimerSec: number;
  lastSpreadRad: number;
  lastDamageDealt: number;
  lastDamageTimeSec: number | null;
  crashTimer: number;
  bossAttackPhase: BossAttackPhase;
  bossPhaseTimerSec: number;
  bossSalvoShotsRemaining: number;
  isVulnerable: boolean;
  meshRoot: THREE.Group;
  rotor: THREE.Object3D | null;
}
