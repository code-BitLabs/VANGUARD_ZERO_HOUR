import type {
  CombatDomain,
  EnemyAwarenessState,
  EnemyWeaponClass,
  PlayerHitZone,
} from '@/src/schemas/combat.schema';
// The diagnostics snapshot is a read-only report produced by the physics layer.
// Type-only so no runtime coupling is introduced from core back into physics.
import type { PhysicsWorldDiagnosticsSnapshot } from '@/src/physics/contracts/PhysicsTypes';

export type CombatEventKind =
  | 'DETECTED'
  | 'LOST_LOS'
  | 'ALERT_STATE'
  | 'AIM_START'
  | 'TOKEN_ACQUIRED'
  | 'TOKEN_RELEASED'
  | 'SHOT_FIRED'
  | 'SHOT_HIT'
  | 'SHOT_MISSED'
  | 'SHOT_BLOCKED_COVER'
  | 'PLAYER_DAMAGED'
  | 'TARGET_SWITCHED'
  | 'SUPPRESSION_START'
  | 'FLANK_START'
  | 'PRESSURE_THROTTLE'
  | 'PROJECTILE_SPAWN'
  | 'PROJECTILE_DETONATE'
  | 'AIRCRAFT_STATE'
  | 'EXPLOSION'
  | 'C4_EVENT'
  | 'STRIKE_CALLED'
  | 'NUKE_EVENT'
  | 'DESTRUCTION'
  | 'PERF_SPIKE'
  | 'RULE_WARNING';

export interface CombatEventRecord {
  id: number;
  timestampSec: number;
  kind: CombatEventKind;
  unitId: string;
  squadId: string;
  domain: CombatDomain;
  summary: string;
}

export type BlockerCategory = 'WORLD' | 'COVER' | 'VEHICLE' | 'DESTRUCTIBLE';

export interface ShotTelemetryRecord {
  shotId: number;
  timestampSec: number;
  unitId: string;
  squadId: string;
  domain: CombatDomain;
  weaponClass: EnemyWeaponClass;
  isSuppression: boolean;
  originX: number;
  originY: number;
  originZ: number;
  endX: number;
  endY: number;
  endZ: number;
  spreadRad: number;
  outcome: 'hit_player' | 'blocked_cover' | 'missed';
  blockerColliderId: string | null;
  blockerCategory?: BlockerCategory | null;
  hitZone: PlayerHitZone | null;
  damageDealt: number;
  raycastMs?: number;
}

export interface DamageTelemetryRecord {
  shotId: number;
  timestampSec: number;
  unitId: string;
  squadId: string;
  domain: CombatDomain;
  weaponClass: EnemyWeaponClass;
  hitZone: PlayerHitZone;
  damage: number;
  rawDamage?: number;
  armorAbsorbed: number;
  healthLost: number;
  attackerArchetype?: string;
  attackerName?: string;
  weaponLabel?: string;
  distanceMeters?: number;
  inVehicle?: boolean;
  incomingAngleRad?: number;
}

export type SurvivalBucket = '0-15s' | '15-30s' | '30-60s' | '>60s';

export interface FatalDamageAttribution {
  unitId: string;
  squadId: string;
  domain: CombatDomain;
  weaponClass: EnemyWeaponClass;
  hitZone: PlayerHitZone;
  timestampSec: number;
  attackerArchetype: string;
  attackerName: string;
  weaponLabel: string;
  distanceMeters: number;
  rawDamage: number;
  healthLost: number;
  armorAbsorbed: number;
  inVehicle: boolean;
  incomingAngleRad: number;
}

export interface EnemyDebugInspectorRow {
  id: string;
  displayName: string;
  squadId: string;
  domain: CombatDomain;
  role: string;
  state: EnemyAwarenessState;
  detectedPlayer: boolean;
  hasLos: boolean;
  losBlockerId: string | null;
  distanceMeters: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  fovDeg: number;
  detectionRange: number;
  hearingRange: number;
  lkpX: number | null;
  lkpY: number | null;
  lkpZ: number | null;
  lkpAgeSec: number;
  reactionTimerSec: number;
  fireCooldownSec: number;
  ammoInMag: number;
  magSize: number;
  isReloading: boolean;
  currentSpreadDeg: number;
  accuracyPct: number;
  tokenStatus: 'DIRECT' | 'HEAVY' | 'SUPPRESS' | 'WAITING' | 'NONE';
  allowedToFire: boolean;
  blockedByCover: boolean;
  shotsFired: number;
  shotsHit: number;
  totalDamageDealt: number;
  lastDamageAmount: number;
  lastDamageTimeSec: number | null;
  stateTransitionCount?: number;
  invalidTransitionCount?: number;
  obstructionDurationSec?: number;
  blockedShotAttempts?: number;
  lastLosRecoverySec?: number | null;
  lastTransition?: string | null;
}

export interface SquadStatusSnapshot {
  squadId: string;
  memberCount: number;
  aliveCount: number;
  activeShooters: number;
  maxSquadAttackers: number;
  activeSuppressors: number;
  maxSquadSuppressors: number;
  waitingCount: number;
}

export interface CoordinatorTelemetrySnapshot {
  difficulty: string;
  maxGlobalAttackers: number;
  currentGlobalAttackers: number;
  availableGlobalTokens: number;
  maxGlobalHeavyAttackers: number;
  currentGlobalHeavyAttackers: number;
  maxGlobalSuppressors: number;
  currentGlobalSuppressors: number;
  waitingAttackersCount: number;
  pressureThrottled: boolean;
  rolling2sDamage: number;
  damageBurstThreshold2s: number;
  squads: SquadStatusSnapshot[];
}

export interface FlightTelemetrySample {
  id: string;
  domain: 'projectile' | 'aircraft';
  category: string;
  x: number;
  y: number;
  z: number;
  speed: number;
  acceleration: number;
  maxSpeed: number;
  dirX: number;
  dirY: number;
  dirZ: number;
  turnRateDegPerSec: number;
  maxTurnRateDegPerSec: number;
  flightTimeSec: number;
  remainingLifeSec: number | null;
  trackingState: string;
  timeToImpactSec: number | null;
  stateLabel: string;
  speedOutlier: boolean;
}

export interface ExplosionTelemetryRecord {
  explosionId: number;
  timestampSec: number;
  explosiveId: string;
  category: string;
  x: number;
  y: number;
  z: number;
  innerRadius: number;
  outerRadius: number;
  maxDamage: number;
  entitiesHit: number;
  occludedCount: number;
  totalDamageDealt: number;
  isStrategic: boolean;
}

export interface DestructionTelemetryRecord {
  id: string;
  timestampSec: number;
  kind: string;
  previousState: string;
  newState: string;
  isObjective: boolean;
}

export interface PlayerMovementTelemetry {
  speed: number;
  horizontalSpeed: number;
  velX: number;
  velY: number;
  velZ: number;
  stance: 'standing' | 'crouching' | 'sliding' | 'vaulting';
  grounded: boolean;
  airTimeSec: number;
  lastJumpImpulse: number;
  lastLandImpulse: number;
  accelState: 'IDLE' | 'ACCELERATING' | 'CRUISE' | 'DECELERATING' | 'AIRBORNE' | 'SLIDING' | 'VAULTING';
  recoilPitchDeg: number;
  recoilYawDeg: number;
  suppressionLevel: number;
  trauma: number;
  weaponName: string;
  equipTimerSec: number;
  reloadStage: 'READY' | 'MAG_OUT' | 'MAG_IN' | 'CHAMBER';
  reloadProgress: number;
}

export interface PerformanceTelemetrySnapshot {
  fps: number;
  avgFps: number;
  minFps: number;
  maxFps: number;
  frameMs: number;
  avgFrameMs: number;
  p50FrameMs?: number;
  p95FrameMs: number;
  p99FrameMs: number;
  cpuTimeMs: number;
  phases: {
    ai: number;
    ballistics: number;
    physics: number;
    projectilesFlight: number;
    explosions: number;
    render: number;
    audio: number;
    ui: number;
  };
  drawCalls: number;
  triangles: number;
  spikeCount: number;
  lastSpikeMs: number;
  lastSpikeAgeSec?: number;
  lastSpikeSubsystem: string;
  governorTier: string;
  renderScale: number;
  fps1PercentLow?: number;
  renderWidth?: number;
  renderHeight?: number;
  pixelRatio?: number;
  aaMode?: string;
  gpuFrameMs?: number | null;
  memoryUsedMb?: number | null;
  gpuTimerNote: string;
}

/**
 * Neutral default snapshot for a session that has not measured a frame yet.
 *
 * Owned next to the type so both producers (PerformanceMonitor and CombatTelemetryRecorder) start
 * from the same values. Two hand-maintained copies had already drifted in optionality.
 */
export function createDefaultPerformanceTelemetrySnapshot(): PerformanceTelemetrySnapshot {
  return {
    fps: 60,
    avgFps: 60,
    minFps: 60,
    maxFps: 60,
    frameMs: 16.6,
    avgFrameMs: 16.6,
    p50FrameMs: 16.6,
    p95FrameMs: 16.6,
    p99FrameMs: 16.6,
    cpuTimeMs: 0,
    phases: {
      ai: 0,
      ballistics: 0,
      physics: 0,
      projectilesFlight: 0,
      explosions: 0,
      render: 0,
      audio: 0,
      ui: 0,
    },
    drawCalls: 0,
    triangles: 0,
    spikeCount: 0,
    lastSpikeMs: 0,
    lastSpikeAgeSec: 999,
    lastSpikeSubsystem: 'none',
    governorTier: 'high',
    renderScale: 1,
    fps1PercentLow: 60,
    renderWidth: 1280,
    renderHeight: 720,
    pixelRatio: 1,
    aaMode: 'auto',
    gpuFrameMs: null,
    memoryUsedMb: null,
    gpuTimerNote: 'idle',
  };
}

export interface ResourceTelemetrySnapshot {
  geometries: number;
  materials: number;
  textures: number;
  renderTargets: number;
  listeners: number;
  timers: number;
  audioVoices: number;
  activePooledVfx: number;
  poolCapacityVfx: number;
  activePooledProjectiles: number;
  poolCapacityProjectiles: number;
  activeC4Count: number;
  totalCreated: number;
  totalDisposed: number;
  sharedCount: number;
  missionCount: number;
  hasMissionLeak: boolean;
  missionRemaining: number;
  sharedDelta: number;
}

export interface OrdnanceTelemetrySummary {
  c4Inventory: number;
  c4Deployed: number;
  c4MaxDeployed: number;
  c4Detonations: number;
  bombStrikesCalled: number;
  selectedBombId: string;
  bombCooldownSec: number;
  nukeUsed: boolean;
  nukeCountdownSec: number;
  falloutActive: boolean;
  falloutRemainingSec: number;
}

export interface DiagnosticWarning {
  id: string;
  ruleId: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  timestampSec: number;
  subsystem: string;
  entityId: string;
  measuredEvidence: string;
  expectedBehavior: string;
  actualBehavior: string;
  suggestedInvestigation: string;
  eventIds: number[];
}

export interface BallisticsTelemetryStats {
  raycastsExecuted: number;
  raycastAvgMs: number;
  raycastMaxMs: number;
  blockedByCategory: Record<BlockerCategory, number>;
}

export interface CombatAggregateMetrics {
  elapsedSec: number;
  enemiesAwareCount: number;
  enemiesAimingCount: number;
  enemiesFiringCount: number;
  incomingProjectilesCount: number;
  damageLast2s?: number;
  damageLast5s: number;
  damageLast10s: number;
  damageLast30s: number;
  totalDamageReceived: number;
  totalArmorAbsorbed: number;
  totalHealthLost: number;
  duplicateDamageBlockedCount: number;
  hitZoneCounts: Record<PlayerHitZone, number>;
  totalShotsFired: number;
  totalShotsHit: number;
  totalShotsMissed: number;
  totalShotsBlockedByCover: number;
  enemyHitPercentage: number;
  coverBlockedPercentage: number;
  uniqueEnemiesDetectedPlayer: number;
  uniqueEnemiesGrantedToken: number;
  uniqueEnemiesFired: number;
  timeFirstDetectionSec: number | null;
  timeFirstDamageSec: number | null;
  firstDetectToFirstDamageSec: number | null;
  timeSpentExposedSec: number;
  timeSpentInCoverSec: number;
  timeBelowCriticalHpSec?: number;
  survivalBucket?: SurvivalBucket;
  playerDeathCount?: number;
  lastLeftCoverTimeSec: number | null;
  leaveCoverToFirstHitSec: number | null;
  damageByDomain: Record<CombatDomain, number>;
  damageByWeapon: Record<string, number>;
  damageByEnemy: Array<{ unitId: string; damage: number; hits: number; shots: number }>;
  tokenAcquisitionAvgMs: number;
  tokenStarvationCount: number;
  invalidAttackAttempts: number;
  tunnelingBlockedCount: number;
  speedOutliersCount: number;
  timePlayerDeathSec?: number | null;
  fatalDamageSource?: FatalDamageAttribution | null;
  lastFiveDamageEvents?: DamageTelemetryRecord[];
  timeFirstKillSec?: number | null;
  killsByWeapon?: Record<string, number>;
  playerShotsFired?: number;
  playerShotsHit?: number;
  playerAccuracyPct?: number;
  playerEnemyZoneHits?: { head: number; upper_torso: number; lower_body: number };
  playerEnemyZoneRatios?: { head: number; upper_torso: number; lower_body: number };
  totalHealthRegenerated?: number;
  totalArmorRestored?: number;
  healthPickupsCollected?: number;
  supplyCratesUsed?: number;
  objectiveCompletedAtSec?: Record<string, number | null>;
  missionRestartCount?: number;
}

export interface CombatDebugSnapshot {
  missionId: number;
  coordinator: CoordinatorTelemetrySnapshot;
  metrics: CombatAggregateMetrics;
  ballisticsStats: BallisticsTelemetryStats;
  enemies: EnemyDebugInspectorRow[];
  recentEvents: CombatEventRecord[];
  recentShots: ShotTelemetryRecord[];
  recentDamages: DamageTelemetryRecord[];
  playerMovement: PlayerMovementTelemetry;
  flightSamples: FlightTelemetrySample[];
  recentExplosions: ExplosionTelemetryRecord[];
  recentDestructions: DestructionTelemetryRecord[];
  ordnanceSummary: OrdnanceTelemetrySummary;
  performance: PerformanceTelemetrySnapshot;
  resources: ResourceTelemetrySnapshot;
  warnings: DiagnosticWarning[];
  physics: PhysicsWorldDiagnosticsSnapshot;
}
