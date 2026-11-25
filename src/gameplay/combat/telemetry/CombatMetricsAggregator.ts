import type { CombatDomain, EnemyWeaponClass, PlayerHitZone } from '@/src/schemas/combat.schema';
import type {
  BallisticsTelemetryStats,
  BlockerCategory,
  CombatAggregateMetrics,
  CombatEventKind,
  DamageTelemetryRecord,
  FatalDamageAttribution,
  ShotTelemetryRecord,
  SurvivalBucket,
} from '@/src/core/contracts/telemetry';

/**
 * Owns combat statistics: counters, timing, per-weapon/enemy attribution and
 * exposure tracking. Emits `CombatAggregateMetrics` for snapshot assembly.
 *
 * Does not own record storage (see `CombatEventRingBuffer`) or snapshot shaping
 * (see `CombatTelemetryRecorder`).
 */
export class CombatMetricsAggregator {
  private elapsedSec = 0;

  private totalShotsFired = 0;
  private totalShotsHit = 0;
  private totalShotsMissed = 0;
  private totalShotsBlockedByCover = 0;
  private totalDamageReceived = 0;
  private totalArmorAbsorbed = 0;
  private totalHealthLost = 0;
  private duplicateDamageBlockedCount = 0;
  private tunnelingBlockedCount = 0;
  private speedOutliersCount = 0;
  private tokenStarvationCount = 0;
  private invalidAttackAttempts = 0;
  private tokenLatencySumMs = 0;
  private tokenLatencySamples = 0;

  private raycastsExecuted = 0;
  private raycastMsSum = 0;
  private raycastMaxMs = 0;
  private blockedByCategory: Record<BlockerCategory, number> = {
    WORLD: 0,
    COVER: 0,
    VEHICLE: 0,
    DESTRUCTIBLE: 0,
  };

  private hitZoneCounts: Record<PlayerHitZone, number> = {
    head: 0,
    upper_torso: 0,
    lower_body: 0,
    splash: 0,
  };

  private detectedSet = new Set<string>();
  private grantedTokenSet = new Set<string>();
  private firedSet = new Set<string>();

  private timeFirstDetectionSec: number | null = null;
  private timeFirstDamageSec: number | null = null;
  private timePlayerDeathSec: number | null = null;
  private playerDeathCount = 0;
  private timeBelowCriticalHpSec = 0;
  private fatalDamageSource: FatalDamageAttribution | null = null;
  private timeFirstKillSec: number | null = null;
  private killsByWeapon = new Map<string, number>();
  private totalHealthRegenerated = 0;
  private totalArmorRestored = 0;
  private healthPickupsCollected = 0;
  private supplyCratesUsed = 0;
  private playerShotsFired = 0;
  private playerShotsHit = 0;
  private playerEnemyZoneHits = { head: 0, upper_torso: 0, lower_body: 0 };
  private objectiveCompletedAtSec: Record<string, number | null> = {};
  private missionRestartCount = 0;
  private timeSpentExposedSec = 0;
  private timeSpentInCoverSec = 0;
  private currentlyExposed = false;
  private lastLeftCoverTimeSec: number | null = null;
  private leaveCoverToFirstHitSec: number | null = null;

  private damageByDomain: Record<CombatDomain, number> = {
    ground: 0,
    air: 0,
    vehicle: 0,
  };
  private damageByWeapon = new Map<string, number>();
  private statsByEnemy = new Map<string, { damage: number; hits: number; shots: number }>();

  public reset(): void {
    this.elapsedSec = 0;
    this.totalShotsFired = 0;
    this.totalShotsHit = 0;
    this.totalShotsMissed = 0;
    this.totalShotsBlockedByCover = 0;
    this.totalDamageReceived = 0;
    this.totalArmorAbsorbed = 0;
    this.totalHealthLost = 0;
    this.duplicateDamageBlockedCount = 0;
    this.tunnelingBlockedCount = 0;
    this.speedOutliersCount = 0;
    this.tokenStarvationCount = 0;
    this.invalidAttackAttempts = 0;
    this.tokenLatencySumMs = 0;
    this.tokenLatencySamples = 0;
    this.raycastsExecuted = 0;
    this.raycastMsSum = 0;
    this.raycastMaxMs = 0;
    this.blockedByCategory = { WORLD: 0, COVER: 0, VEHICLE: 0, DESTRUCTIBLE: 0 };
    this.hitZoneCounts = { head: 0, upper_torso: 0, lower_body: 0, splash: 0 };
    this.detectedSet.clear();
    this.grantedTokenSet.clear();
    this.firedSet.clear();
    this.timeFirstDetectionSec = null;
    this.timeFirstDamageSec = null;
    this.timePlayerDeathSec = null;
    this.timeBelowCriticalHpSec = 0;
    this.fatalDamageSource = null;
    this.timeFirstKillSec = null;
    this.killsByWeapon.clear();
    this.totalHealthRegenerated = 0;
    this.totalArmorRestored = 0;
    this.healthPickupsCollected = 0;
    this.supplyCratesUsed = 0;
    this.playerShotsFired = 0;
    this.playerShotsHit = 0;
    this.playerEnemyZoneHits = { head: 0, upper_torso: 0, lower_body: 0 };
    this.objectiveCompletedAtSec = {};
    this.timeSpentExposedSec = 0;
    this.timeSpentInCoverSec = 0;
    this.currentlyExposed = false;
    this.lastLeftCoverTimeSec = null;
    this.leaveCoverToFirstHitSec = null;
    this.damageByDomain = { ground: 0, air: 0, vehicle: 0 };
    this.damageByWeapon.clear();
    this.statsByEnemy.clear();
  }

  /** Called when the recorder observes a different mission id. */
  public onMissionChanged(): void {
    this.missionRestartCount = 0;
    this.playerDeathCount = 0;
  }

  public getElapsedSec(): number {
    return this.elapsedSec;
  }

  public tickExposure(dt: number, isPlayerExposedToAnyLos: boolean, isCriticalHp = false): void {
    this.elapsedSec += dt;
    if (isCriticalHp) {
      this.timeBelowCriticalHpSec += dt;
    }
    if (isPlayerExposedToAnyLos) {
      if (!this.currentlyExposed) {
        this.currentlyExposed = true;
        this.lastLeftCoverTimeSec = this.elapsedSec;
      }
      this.timeSpentExposedSec += dt;
    } else {
      this.currentlyExposed = false;
      this.timeSpentInCoverSec += dt;
    }
  }

  public recordMissionRestart(): void {
    this.missionRestartCount++;
  }

  public noteEvent(kind: CombatEventKind, unitId: string): void {
    if (kind === 'DETECTED') {
      this.detectedSet.add(unitId);
      if (this.timeFirstDetectionSec === null) {
        this.timeFirstDetectionSec = this.elapsedSec;
      }
    } else if (kind === 'TOKEN_ACQUIRED') {
      this.grantedTokenSet.add(unitId);
    }
  }

  public recordShot(record: Omit<ShotTelemetryRecord, 'timestampSec'> & { timestampSec?: number }): void {
    this.totalShotsFired++;
    this.firedSet.add(record.unitId);

    const enemyStat = this.statsByEnemy.get(record.unitId) ?? { damage: 0, hits: 0, shots: 0 };
    enemyStat.shots++;

    if (record.outcome === 'hit_player') {
      this.totalShotsHit++;
      enemyStat.hits++;
      enemyStat.damage += record.damageDealt;
    } else if (record.outcome === 'blocked_cover') {
      this.totalShotsBlockedByCover++;
    } else {
      this.totalShotsMissed++;
    }
    this.statsByEnemy.set(record.unitId, enemyStat);
  }

  public recordDamage(
    damage: number,
    armorAbsorbed: number,
    healthLost: number,
    hitZone: PlayerHitZone,
    domain: CombatDomain,
    weaponClass: EnemyWeaponClass
  ): void {
    if (damage <= 0) return;

    if (this.timeFirstDamageSec === null) {
      this.timeFirstDamageSec = this.elapsedSec;
    }
    if (this.lastLeftCoverTimeSec !== null && this.leaveCoverToFirstHitSec === null) {
      this.leaveCoverToFirstHitSec = Math.max(0, this.elapsedSec - this.lastLeftCoverTimeSec);
    }

    this.totalDamageReceived += damage;
    this.totalArmorAbsorbed += armorAbsorbed;
    this.totalHealthLost += healthLost;
    this.hitZoneCounts[hitZone] = (this.hitZoneCounts[hitZone] ?? 0) + 1;
    this.damageByDomain[domain] = (this.damageByDomain[domain] ?? 0) + damage;
    this.damageByWeapon.set(weaponClass, (this.damageByWeapon.get(weaponClass) ?? 0) + damage);
  }

  public recordPlayerDeath(lastDamage: DamageTelemetryRecord | null): void {
    if (this.timePlayerDeathSec !== null) return;
    this.timePlayerDeathSec = Number(this.elapsedSec.toFixed(2));
    this.playerDeathCount++;
    if (lastDamage) {
      this.fatalDamageSource = {
        unitId: lastDamage.unitId,
        squadId: lastDamage.squadId,
        domain: lastDamage.domain,
        weaponClass: lastDamage.weaponClass,
        hitZone: lastDamage.hitZone,
        timestampSec: lastDamage.timestampSec,
        attackerArchetype: lastDamage.attackerArchetype ?? lastDamage.domain,
        attackerName: lastDamage.attackerName ?? lastDamage.unitId,
        weaponLabel: lastDamage.weaponLabel ?? lastDamage.weaponClass,
        distanceMeters: lastDamage.distanceMeters ?? 0,
        rawDamage: lastDamage.rawDamage ?? lastDamage.damage,
        healthLost: lastDamage.healthLost,
        armorAbsorbed: lastDamage.armorAbsorbed,
        inVehicle: Boolean(lastDamage.inVehicle),
        incomingAngleRad: lastDamage.incomingAngleRad ?? 0,
      };
    }
  }

  public recordPlayerKill(weaponId: string): void {
    if (this.timeFirstKillSec === null) {
      this.timeFirstKillSec = Number(this.elapsedSec.toFixed(2));
    }
    this.killsByWeapon.set(weaponId, (this.killsByWeapon.get(weaponId) ?? 0) + 1);
  }

  public recordHealthRegenerated(amount: number): void {
    if (amount > 0) {
      this.totalHealthRegenerated += amount;
    }
  }

  public recordArmorRestored(amount: number): void {
    if (amount > 0) {
      this.totalArmorRestored += amount;
    }
  }

  public recordHealthPickupCollected(amount: number): void {
    this.healthPickupsCollected++;
    if (amount > 0) {
      this.totalHealthRegenerated += amount;
    }
  }

  public recordSupplyCrateUsed(): void {
    this.supplyCratesUsed++;
  }

  public recordDuplicateDamageBlocked(): void {
    this.duplicateDamageBlockedCount++;
  }

  public recordTunnelingBlocked(): void {
    this.tunnelingBlockedCount++;
  }

  public recordSpeedOutlier(): void {
    this.speedOutliersCount++;
  }

  public recordTokenLatency(ms: number): void {
    this.tokenLatencySumMs += ms;
    this.tokenLatencySamples++;
  }

  public recordTokenStarvation(): void {
    this.tokenStarvationCount++;
  }

  public recordInvalidAttackAttempt(): void {
    this.invalidAttackAttempts++;
  }

  public recordRaycastTiming(ms: number, blockerCategory: BlockerCategory | null): void {
    this.raycastsExecuted++;
    this.raycastMsSum += ms;
    if (ms > this.raycastMaxMs) this.raycastMaxMs = ms;
    if (blockerCategory) {
      this.blockedByCategory[blockerCategory] = (this.blockedByCategory[blockerCategory] ?? 0) + 1;
    }
  }

  public setPlayerWeaponTelemetry(
    shotsFired: number,
    shotsHit: number,
    zoneHits: { head: number; upper_torso: number; lower_body: number }
  ): void {
    this.playerShotsFired = shotsFired;
    this.playerShotsHit = shotsHit;
    this.playerEnemyZoneHits = { ...zoneHits };
  }

  public setObjectiveCompletionTelemetry(timestamps: Record<string, number | null>): void {
    this.objectiveCompletedAtSec = { ...timestamps };
  }

  public applyPhysicsTunnelingCount(count: number): void {
    if (count > this.tunnelingBlockedCount) {
      this.tunnelingBlockedCount = count;
    }
  }

  public getTotalKills(): number {
    let total = 0;
    this.killsByWeapon.forEach((count) => {
      total += count;
    });
    return total;
  }

  public getTotalDamageReceived(): number {
    return Number(this.totalDamageReceived.toFixed(1));
  }

  public getPlayerDeathCount(): number {
    return this.playerDeathCount;
  }

  public getFatalDamageAttribution(): FatalDamageAttribution | null {
    return this.fatalDamageSource ? { ...this.fatalDamageSource } : null;
  }

  public getSurvivalBucket(timeSec = this.timePlayerDeathSec ?? this.elapsedSec): SurvivalBucket {
    if (timeSec < 15) return '0-15s';
    if (timeSec < 30) return '15-30s';
    if (timeSec < 60) return '30-60s';
    return '>60s';
  }

  public getEnemyStats(unitId: string): { damage: number; hits: number; shots: number } {
    return this.statsByEnemy.get(unitId) ?? { damage: 0, hits: 0, shots: 0 };
  }

  public buildMetrics(
    aware: number,
    aiming: number,
    firing: number,
    incomingProjectilesCount: number,
    rollingDamage: (windowSec: number) => number,
    lastFiveDamageEvents: DamageTelemetryRecord[]
  ): CombatAggregateMetrics {
    const damageByWeaponObj: Record<string, number> = {};
    this.damageByWeapon.forEach((v, k) => {
      damageByWeaponObj[k] = Number(v.toFixed(1));
    });

    const killsByWeaponObj: Record<string, number> = {};
    this.killsByWeapon.forEach((v, k) => {
      killsByWeaponObj[k] = v;
    });

    const damageByEnemyArr = Array.from(this.statsByEnemy.entries())
      .map(([unitId, st]) => ({
        unitId,
        damage: Number(st.damage.toFixed(1)),
        hits: st.hits,
        shots: st.shots,
      }))
      .sort((a, b) => b.damage - a.damage)
      .slice(0, 12);

    const hitPct =
      this.totalShotsFired > 0
        ? Number(((this.totalShotsHit / this.totalShotsFired) * 100).toFixed(1))
        : 0;
    const blockedPct =
      this.totalShotsFired > 0
        ? Number(((this.totalShotsBlockedByCover / this.totalShotsFired) * 100).toFixed(1))
        : 0;

    const firstDetectToFirstDamageSec =
      this.timeFirstDetectionSec !== null && this.timeFirstDamageSec !== null
        ? Number(Math.max(0, this.timeFirstDamageSec - this.timeFirstDetectionSec).toFixed(2))
        : null;

    const totalZoneHits =
      this.playerEnemyZoneHits.head +
      this.playerEnemyZoneHits.upper_torso +
      this.playerEnemyZoneHits.lower_body;
    const zoneRatios =
      totalZoneHits > 0
        ? {
            head: Number(((this.playerEnemyZoneHits.head / totalZoneHits) * 100).toFixed(1)),
            upper_torso: Number(((this.playerEnemyZoneHits.upper_torso / totalZoneHits) * 100).toFixed(1)),
            lower_body: Number(((this.playerEnemyZoneHits.lower_body / totalZoneHits) * 100).toFixed(1)),
          }
        : { head: 0, upper_torso: 0, lower_body: 0 };

    return {
      elapsedSec: Number(this.elapsedSec.toFixed(1)),
      enemiesAwareCount: aware,
      enemiesAimingCount: aiming,
      enemiesFiringCount: firing,
      incomingProjectilesCount,
      damageLast2s: Number(rollingDamage(2).toFixed(1)),
      damageLast5s: Number(rollingDamage(5).toFixed(1)),
      damageLast10s: Number(rollingDamage(10).toFixed(1)),
      damageLast30s: Number(rollingDamage(30).toFixed(1)),
      totalDamageReceived: Number(this.totalDamageReceived.toFixed(1)),
      totalArmorAbsorbed: Number(this.totalArmorAbsorbed.toFixed(1)),
      totalHealthLost: Number(this.totalHealthLost.toFixed(1)),
      duplicateDamageBlockedCount: this.duplicateDamageBlockedCount,
      hitZoneCounts: { ...this.hitZoneCounts },
      totalShotsFired: this.totalShotsFired,
      totalShotsHit: this.totalShotsHit,
      totalShotsMissed: this.totalShotsMissed,
      totalShotsBlockedByCover: this.totalShotsBlockedByCover,
      enemyHitPercentage: hitPct,
      coverBlockedPercentage: blockedPct,
      uniqueEnemiesDetectedPlayer: this.detectedSet.size,
      uniqueEnemiesGrantedToken: this.grantedTokenSet.size,
      uniqueEnemiesFired: this.firedSet.size,
      timeFirstDetectionSec:
        this.timeFirstDetectionSec !== null ? Number(this.timeFirstDetectionSec.toFixed(2)) : null,
      timeFirstDamageSec:
        this.timeFirstDamageSec !== null ? Number(this.timeFirstDamageSec.toFixed(2)) : null,
      firstDetectToFirstDamageSec,
      timeSpentExposedSec: Number(this.timeSpentExposedSec.toFixed(1)),
      timeSpentInCoverSec: Number(this.timeSpentInCoverSec.toFixed(1)),
      timeBelowCriticalHpSec: Number(this.timeBelowCriticalHpSec.toFixed(1)),
      survivalBucket: this.getSurvivalBucket(),
      playerDeathCount: this.playerDeathCount,
      lastLeftCoverTimeSec:
        this.lastLeftCoverTimeSec !== null ? Number(this.lastLeftCoverTimeSec.toFixed(2)) : null,
      leaveCoverToFirstHitSec:
        this.leaveCoverToFirstHitSec !== null
          ? Number(this.leaveCoverToFirstHitSec.toFixed(2))
          : null,
      damageByDomain: {
        ground: Number(this.damageByDomain.ground.toFixed(1)),
        air: Number(this.damageByDomain.air.toFixed(1)),
        vehicle: Number(this.damageByDomain.vehicle.toFixed(1)),
      },
      damageByWeapon: damageByWeaponObj,
      damageByEnemy: damageByEnemyArr,
      tokenAcquisitionAvgMs:
        this.tokenLatencySamples > 0
          ? Number((this.tokenLatencySumMs / this.tokenLatencySamples).toFixed(2))
          : 0,
      tokenStarvationCount: this.tokenStarvationCount,
      invalidAttackAttempts: this.invalidAttackAttempts,
      tunnelingBlockedCount: this.tunnelingBlockedCount,
      speedOutliersCount: this.speedOutliersCount,
      timePlayerDeathSec: this.timePlayerDeathSec,
      fatalDamageSource: this.fatalDamageSource ? { ...this.fatalDamageSource } : null,
      lastFiveDamageEvents,
      timeFirstKillSec: this.timeFirstKillSec,
      killsByWeapon: killsByWeaponObj,
      playerShotsFired: this.playerShotsFired,
      playerShotsHit: this.playerShotsHit,
      playerAccuracyPct:
        this.playerShotsFired > 0
          ? Number(((this.playerShotsHit / this.playerShotsFired) * 100).toFixed(1))
          : 0,
      playerEnemyZoneHits: { ...this.playerEnemyZoneHits },
      playerEnemyZoneRatios: zoneRatios,
      totalHealthRegenerated: Number(this.totalHealthRegenerated.toFixed(1)),
      totalArmorRestored: Number(this.totalArmorRestored.toFixed(1)),
      healthPickupsCollected: this.healthPickupsCollected,
      supplyCratesUsed: this.supplyCratesUsed,
      objectiveCompletedAtSec: { ...this.objectiveCompletedAtSec },
      missionRestartCount: this.missionRestartCount,
    };
  }

  public getBallisticsStats(): BallisticsTelemetryStats {
    const rayAvg =
      this.raycastsExecuted > 0 ? Number((this.raycastMsSum / this.raycastsExecuted).toFixed(3)) : 0;
    return {
      raycastsExecuted: this.raycastsExecuted,
      raycastAvgMs: rayAvg,
      raycastMaxMs: Number(this.raycastMaxMs.toFixed(3)),
      blockedByCategory: { ...this.blockedByCategory },
    };
  }
}
