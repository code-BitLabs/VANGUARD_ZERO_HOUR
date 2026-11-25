import {
  CombatDomain,
  EnemyAwarenessState,
  EnemyWeaponClass,
  PlayerHitZone,
} from '@/src/schemas/combat.schema';
import type { PhysicsWorldDiagnosticsSnapshot } from '@/src/physics/contracts/PhysicsTypes';
import type {
  BlockerCategory,
  CombatDebugSnapshot,
  CombatEventKind,
  CoordinatorTelemetrySnapshot,
  DamageTelemetryRecord,
  DestructionTelemetryRecord,
  DiagnosticWarning,
  EnemyDebugInspectorRow,
  ExplosionTelemetryRecord,
  FatalDamageAttribution,
  FlightTelemetrySample,
  OrdnanceTelemetrySummary,
  PerformanceTelemetrySnapshot,
  PlayerMovementTelemetry,
  ResourceTelemetrySnapshot,
  ShotTelemetryRecord,
  SurvivalBucket,
} from '@/src/core/contracts/telemetry';
import { CombatEventRingBuffer } from './telemetry/CombatEventRingBuffer';
import { CombatMetricsAggregator } from './telemetry/CombatMetricsAggregator';

const VALID_STATE_TRANSITIONS = new Set<string>([
  'UNAWARE->SUSPICIOUS',
  'UNAWARE->ALERTED',
  'UNAWARE->INVESTIGATING',
  'UNAWARE->RETREATING',
  'UNAWARE->DEAD',
  'SUSPICIOUS->INVESTIGATING',
  'SUSPICIOUS->ALERTED',
  'SUSPICIOUS->UNAWARE',
  'SUSPICIOUS->RETREATING',
  'SUSPICIOUS->DEAD',
  'INVESTIGATING->ALERTED',
  'INVESTIGATING->SEARCHING',
  'INVESTIGATING->UNAWARE',
  'INVESTIGATING->RETREATING',
  'INVESTIGATING->DEAD',
  'ALERTED->ENGAGING',
  'ALERTED->SUPPRESSING',
  'ALERTED->SEARCHING',
  'ALERTED->REPOSITIONING',
  'ALERTED->RETREATING',
  'ALERTED->UNAWARE',
  'ALERTED->DEAD',
  'ENGAGING->ALERTED',
  'ENGAGING->SUPPRESSING',
  'ENGAGING->SEARCHING',
  'ENGAGING->REPOSITIONING',
  'ENGAGING->RETREATING',
  'ENGAGING->DEAD',
  'SUPPRESSING->ENGAGING',
  'SUPPRESSING->ALERTED',
  'SUPPRESSING->SEARCHING',
  'SUPPRESSING->REPOSITIONING',
  'SUPPRESSING->RETREATING',
  'SUPPRESSING->DEAD',
  'SEARCHING->ALERTED',
  'SEARCHING->ENGAGING',
  'SEARCHING->INVESTIGATING',
  'SEARCHING->REPOSITIONING',
  'SEARCHING->RETREATING',
  'SEARCHING->UNAWARE',
  'SEARCHING->DEAD',
  'REPOSITIONING->ALERTED',
  'REPOSITIONING->ENGAGING',
  'REPOSITIONING->SUPPRESSING',
  'REPOSITIONING->SEARCHING',
  'REPOSITIONING->RETREATING',
  'REPOSITIONING->DEAD',
  'RETREATING->ALERTED',
  'RETREATING->REPOSITIONING',
  'RETREATING->SEARCHING',
  'RETREATING->DEAD',
]);

/**
 * Combat telemetry facade.
 *
 * Orchestrates three owners:
 * - `CombatEventRingBuffer`: bounded record storage + sequence ids
 * - `CombatMetricsAggregator`: counters, timing, attribution
 * - this class: mission identity, FSM transition integrity, presentation feeds
 *   (movement/flight/ordnance/performance/resources/physics) and snapshot assembly.
 */
export class CombatTelemetryRecorder {
  public static readonly MAX_EVENTS = CombatEventRingBuffer.MAX_EVENTS;
  public static readonly MAX_SHOTS = CombatEventRingBuffer.MAX_SHOTS;
  public static readonly MAX_DAMAGE_RECORDS = CombatEventRingBuffer.MAX_DAMAGE_RECORDS;
  public static readonly MAX_EXPLOSIONS = CombatEventRingBuffer.MAX_EXPLOSIONS;
  public static readonly MAX_DESTRUCTIONS = CombatEventRingBuffer.MAX_DESTRUCTIONS;

  private missionId = 1;
  private readonly buffer = new CombatEventRingBuffer();
  private readonly metrics = new CombatMetricsAggregator();

  private lastEnemyStates = new Map<string, EnemyAwarenessState>();
  private enemyTransitionCounts = new Map<
    string,
    { transitions: number; invalid: number; lastTransition: string | null }
  >();
  private enemyTransitionDirectTracked = new Set<string>();

  private latestPlayerMovement: PlayerMovementTelemetry = {
    speed: 0,
    horizontalSpeed: 0,
    velX: 0,
    velY: 0,
    velZ: 0,
    stance: 'standing',
    grounded: true,
    airTimeSec: 0,
    lastJumpImpulse: 0,
    lastLandImpulse: 0,
    accelState: 'IDLE',
    recoilPitchDeg: 0,
    recoilYawDeg: 0,
    suppressionLevel: 0,
    trauma: 0,
    weaponName: 'M416-V',
    equipTimerSec: 0,
    reloadStage: 'READY',
    reloadProgress: 0,
  };

  private latestFlightSamples: FlightTelemetrySample[] = [];
  private latestOrdnance: OrdnanceTelemetrySummary = {
    c4Inventory: 3,
    c4Deployed: 0,
    c4MaxDeployed: 4,
    c4Detonations: 0,
    bombStrikesCalled: 0,
    selectedBombId: 'standard_aerial_bomb',
    bombCooldownSec: 0,
    nukeUsed: false,
    nukeCountdownSec: 0,
    falloutActive: false,
    falloutRemainingSec: 0,
  };

  private latestPerformance: PerformanceTelemetrySnapshot = {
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
    gpuTimerNote: 'WebGL2 CPU draw/triangle counters (hardware GPU timer query unavailable in browser)',
  };

  private latestResources: ResourceTelemetrySnapshot = {
    geometries: 0,
    materials: 0,
    textures: 0,
    renderTargets: 0,
    listeners: 0,
    timers: 0,
    audioVoices: 0,
    activePooledVfx: 0,
    poolCapacityVfx: 208,
    activePooledProjectiles: 0,
    poolCapacityProjectiles: 64,
    activeC4Count: 0,
    totalCreated: 0,
    totalDisposed: 0,
    sharedCount: 0,
    missionCount: 0,
    hasMissionLeak: false,
    missionRemaining: 0,
    sharedDelta: 0,
  };

  private latestPhysics: PhysicsWorldDiagnosticsSnapshot = {
    solverBackend: 'Custom FPS Controller + SpatialHash/BVH',
    fixedTimestepSec: 0.0167,
    worldBoundsMin: -106,
    worldBoundsMax: 106,
    totalBodies: 0,
    staticBodiesCount: 0,
    dynamicBodiesCount: 0,
    kinematicBodiesCount: 0,
    characterBodiesCount: 0,
    activeCollisionPairs: 0,
    collisionChecksPerFrame: 0,
    raycastsPerFrame: 0,
    shapeCastsPerFrame: 0,
    blockedMovementsTotal: 0,
    penetrationCorrectionsTotal: 0,
    ceilingStandupBlocksTotal: 0,
    tunnelingPreventedTotal: 0,
    worldBoundaryClampsTotal: 0,
    vehicleBuildingImpactsTotal: 0,
    invalidLayerMaskCount: 0,
    bodies: [],
    recentContacts: [],
    blockedVectors: [],
    physicsWarnings: [],
    staticColliderBoxes: [],
    slopeWireframes: [],
    ladderWireframes: [],
    traversalIntegrityFlags: [],
  };

  private readonly rollingDamageSource = (windowSec: number): number =>
    this.buffer.getRollingDamage(windowSec, this.metrics.getElapsedSec());

  setMissionId(missionId: number): void {
    if (this.missionId !== missionId) {
      this.metrics.onMissionChanged();
    }
    this.missionId = missionId;
  }

  recordMissionRestart(): void {
    this.metrics.recordMissionRestart();
  }

  reset(): void {
    this.buffer.reset();
    this.metrics.reset();
    this.lastEnemyStates.clear();
    this.enemyTransitionCounts.clear();
    this.enemyTransitionDirectTracked.clear();
    this.latestFlightSamples = [];
  }

  tickExposure(dt: number, isPlayerExposedToAnyLos: boolean, isCriticalHp = false): void {
    this.metrics.tickExposure(dt, isPlayerExposedToAnyLos, isCriticalHp);
  }

  recordPlayerKill(weaponId: string): void {
    this.metrics.recordPlayerKill(weaponId);
  }

  getTotalKills(): number {
    return this.metrics.getTotalKills();
  }

  recordHealthRegenerated(amount: number): void {
    this.metrics.recordHealthRegenerated(amount);
  }

  recordArmorRestored(amount: number): void {
    this.metrics.recordArmorRestored(amount);
  }

  recordHealthPickupCollected(amount: number): void {
    this.metrics.recordHealthPickupCollected(amount);
  }

  recordSupplyCrateUsed(): void {
    this.metrics.recordSupplyCrateUsed();
  }

  getSurvivalBucket(timeSec?: number): SurvivalBucket {
    return this.metrics.getSurvivalBucket(timeSec);
  }

  getLastFiveDamageEvents(): DamageTelemetryRecord[] {
    return this.buffer.getLastFiveDamages();
  }

  getFatalDamageAttribution(): FatalDamageAttribution | null {
    return this.metrics.getFatalDamageAttribution();
  }

  getTotalDamageReceived(): number {
    return this.metrics.getTotalDamageReceived();
  }

  getPlayerDeathCount(): number {
    return this.metrics.getPlayerDeathCount();
  }

  getElapsedSec(): number {
    return this.metrics.getElapsedSec();
  }

  nextShotId(): number {
    return this.buffer.nextShotId();
  }

  nextExplosionId(): number {
    return this.buffer.nextExplosionId();
  }

  recordDuplicateDamageBlocked(): void {
    this.metrics.recordDuplicateDamageBlocked();
  }

  recordTunnelingBlocked(): void {
    this.metrics.recordTunnelingBlocked();
  }

  recordSpeedOutlier(): void {
    this.metrics.recordSpeedOutlier();
  }

  recordTokenLatency(ms: number): void {
    this.metrics.recordTokenLatency(ms);
  }

  recordTokenStarvation(): void {
    this.metrics.recordTokenStarvation();
  }

  recordInvalidAttackAttempt(): void {
    this.metrics.recordInvalidAttackAttempt();
  }

  recordRaycastTiming(ms: number, blockerCategory: BlockerCategory | null): void {
    this.metrics.recordRaycastTiming(ms, blockerCategory);
  }

  recordExplosion(rec: Omit<ExplosionTelemetryRecord, 'timestampSec'>): void {
    this.buffer.appendExplosion({
      ...rec,
      timestampSec: Number(this.metrics.getElapsedSec().toFixed(2)),
    });
    this.recordEvent(
      rec.isStrategic ? 'NUKE_EVENT' : 'EXPLOSION',
      rec.explosiveId,
      'ordnance',
      'ground',
      `${rec.explosiveId} detonated (r=${rec.outerRadius}m, hit=${rec.entitiesHit}, occluded=${rec.occludedCount}, dmg=${rec.totalDamageDealt.toFixed(0)})`
    );
  }

  recordDestruction(rec: Omit<DestructionTelemetryRecord, 'timestampSec'>): void {
    this.buffer.appendDestruction({
      ...rec,
      timestampSec: Number(this.metrics.getElapsedSec().toFixed(2)),
    });
    this.recordEvent(
      'DESTRUCTION',
      rec.id,
      'world',
      'ground',
      `${rec.kind} [${rec.id}] transitioned ${rec.previousState} -> ${rec.newState}`
    );
  }

  setPlayerMovementTelemetry(movement: PlayerMovementTelemetry): void {
    this.latestPlayerMovement = movement;
  }

  setFlightSamples(samples: FlightTelemetrySample[]): void {
    this.latestFlightSamples = samples;
  }

  setOrdnanceSummary(summary: OrdnanceTelemetrySummary): void {
    this.latestOrdnance = summary;
  }

  setPerformanceTelemetry(perf: PerformanceTelemetrySnapshot): void {
    this.latestPerformance = perf;
  }

  setResourceTelemetry(res: ResourceTelemetrySnapshot): void {
    this.latestResources = res;
  }

  setWarnings(warnings: DiagnosticWarning[]): void {
    this.buffer.setWarnings(warnings);
  }

  setPhysicsDiagnostics(physics: PhysicsWorldDiagnosticsSnapshot): void {
    this.latestPhysics = physics;
    this.metrics.applyPhysicsTunnelingCount(physics.tunnelingPreventedTotal);
  }

  recordPlayerDeath(): void {
    this.metrics.recordPlayerDeath(this.buffer.getLastDamage());
  }

  setPlayerWeaponTelemetry(
    shotsFired: number,
    shotsHit: number,
    zoneHits: { head: number; upper_torso: number; lower_body: number }
  ): void {
    this.metrics.setPlayerWeaponTelemetry(shotsFired, shotsHit, zoneHits);
  }

  setObjectiveCompletionTelemetry(timestamps: Record<string, number | null>): void {
    this.metrics.setObjectiveCompletionTelemetry(timestamps);
  }

  recordEvent(
    kind: CombatEventKind,
    unitId: string,
    squadId: string,
    domain: CombatDomain,
    summary: string
  ): number {
    this.metrics.noteEvent(kind, unitId);
    return this.buffer.appendEvent({
      timestampSec: Number(this.metrics.getElapsedSec().toFixed(2)),
      kind,
      unitId,
      squadId,
      domain,
      summary,
    });
  }

  recordShot(record: Omit<ShotTelemetryRecord, 'timestampSec'> & { timestampSec?: number }): void {
    this.metrics.recordShot(record);
    this.buffer.appendShot({
      ...record,
      timestampSec: record.timestampSec ?? Number(this.metrics.getElapsedSec().toFixed(2)),
    });
  }

  recordPlayerDamage(
    shotId: number,
    unitId: string,
    squadId: string,
    domain: CombatDomain,
    weaponClass: EnemyWeaponClass,
    hitZone: PlayerHitZone,
    damage: number,
    armorAbsorbed = 0,
    healthLost = damage,
    meta?: {
      rawDamage?: number;
      attackerArchetype?: string;
      attackerName?: string;
      weaponLabel?: string;
      distanceMeters?: number;
      inVehicle?: boolean;
      incomingAngleRad?: number;
    }
  ): void {
    if (damage <= 0) return;

    this.metrics.recordDamage(damage, armorAbsorbed, healthLost, hitZone, domain, weaponClass);

    const rec: DamageTelemetryRecord = {
      shotId,
      timestampSec: Number(this.metrics.getElapsedSec().toFixed(2)),
      unitId,
      squadId,
      domain,
      weaponClass,
      hitZone,
      damage: Number(damage.toFixed(2)),
      rawDamage: Number((meta?.rawDamage ?? damage).toFixed(2)),
      armorAbsorbed: Number(armorAbsorbed.toFixed(2)),
      healthLost: Number(healthLost.toFixed(2)),
      attackerArchetype: meta?.attackerArchetype ?? domain,
      attackerName: meta?.attackerName ?? unitId,
      weaponLabel: meta?.weaponLabel ?? weaponClass,
      distanceMeters: Number((meta?.distanceMeters ?? 0).toFixed(1)),
      inVehicle: Boolean(meta?.inVehicle),
      incomingAngleRad: Number((meta?.incomingAngleRad ?? 0).toFixed(3)),
    };
    this.buffer.appendDamage(rec);

    this.recordEvent(
      'PLAYER_DAMAGED',
      unitId,
      squadId,
      domain,
      `${rec.attackerName ?? unitId} (${rec.weaponLabel ?? weaponClass}) hit ${hitZone} for ${damage.toFixed(1)} dmg (HP -${healthLost.toFixed(1)}, ARM -${armorAbsorbed.toFixed(1)})`
    );
  }

  getRollingDamage(windowSec: number): number {
    return this.buffer.getRollingDamage(windowSec, this.metrics.getElapsedSec());
  }

  getEnemyStats(unitId: string): { damage: number; hits: number; shots: number } {
    return this.metrics.getEnemyStats(unitId);
  }

  recordStateTransition(
    unitId: string,
    squadId: string,
    domain: CombatDomain,
    prevState: EnemyAwarenessState,
    nextState: EnemyAwarenessState
  ): void {
    if (prevState === nextState) return;
    this.enemyTransitionDirectTracked.add(unitId);
    let counters = this.enemyTransitionCounts.get(unitId);
    if (!counters) {
      counters = { transitions: 0, invalid: 0, lastTransition: null };
      this.enemyTransitionCounts.set(unitId, counters);
    }
    const edge = `${prevState}->${nextState}`;
    counters.transitions++;
    counters.lastTransition = edge;
    if (!VALID_STATE_TRANSITIONS.has(edge)) {
      counters.invalid++;
      this.recordEvent(
        'ALERT_STATE',
        unitId,
        squadId,
        domain,
        `Unexpected FSM transition ${edge}`
      );
    }
    this.lastEnemyStates.set(unitId, nextState);
  }

  observeEnemyStates(enemies: EnemyDebugInspectorRow[]): void {
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      let counters = this.enemyTransitionCounts.get(e.id);
      if (!counters) {
        counters = { transitions: 0, invalid: 0, lastTransition: null };
        this.enemyTransitionCounts.set(e.id, counters);
      }
      if (!this.enemyTransitionDirectTracked.has(e.id)) {
        const prev = this.lastEnemyStates.get(e.id);
        if (prev && prev !== e.state) {
          const edge = `${prev}->${e.state}`;
          counters.transitions++;
          counters.lastTransition = edge;
          if (!VALID_STATE_TRANSITIONS.has(edge)) {
            counters.invalid++;
          }
        }
        this.lastEnemyStates.set(e.id, e.state);
      }
      e.stateTransitionCount = counters.transitions;
      e.invalidTransitionCount = counters.invalid;
      e.lastTransition = counters.lastTransition;
    }
  }

  buildSnapshot(
    coordinator: CoordinatorTelemetrySnapshot,
    enemies: EnemyDebugInspectorRow[],
    incomingProjectilesCount: number
  ): CombatDebugSnapshot {
    this.observeEnemyStates(enemies);

    let aware = 0;
    let aiming = 0;
    let firing = 0;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.state !== 'UNAWARE' && e.state !== 'DEAD') aware++;
      if (e.state === 'ALERTED' || e.state === 'ENGAGING' || e.state === 'SUPPRESSING') aiming++;
      if (e.allowedToFire && (e.state === 'ENGAGING' || e.state === 'SUPPRESSING')) firing++;
    }

    return {
      missionId: this.missionId,
      coordinator,
      metrics: this.metrics.buildMetrics(
        aware,
        aiming,
        firing,
        incomingProjectilesCount,
        this.rollingDamageSource,
        this.buffer.getLastFiveDamages()
      ),
      ballisticsStats: this.metrics.getBallisticsStats(),
      enemies,
      recentEvents: this.buffer.getEventsNewestFirst(),
      recentShots: this.buffer.getShotsTail(64),
      recentDamages: this.buffer.getDamagesNewestFirst(48),
      playerMovement: { ...this.latestPlayerMovement },
      flightSamples: [...this.latestFlightSamples],
      recentExplosions: this.buffer.getExplosionsNewestFirst(),
      recentDestructions: this.buffer.getDestructionsNewestFirst(),
      ordnanceSummary: { ...this.latestOrdnance },
      performance: {
        ...this.latestPerformance,
        phases: { ...this.latestPerformance.phases },
      },
      resources: { ...this.latestResources },
      warnings: this.buffer.getWarnings(),
      physics: this.latestPhysics,
    };
  }

  getBufferCounts(): { events: number; shots: number; damages: number; explosions: number } {
    return this.buffer.getBufferCounts();
  }
}
