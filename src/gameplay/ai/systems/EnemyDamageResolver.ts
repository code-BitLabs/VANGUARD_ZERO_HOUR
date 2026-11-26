import * as THREE from 'three';
import { AUTHORITATIVE_COMBAT_CONFIG } from '@/src/schemas/combat.schema';
import type { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import type { CombatEngagementCoordinator } from '@/src/gameplay/combat/CombatEngagementCoordinator';
import type { EnemyUnit } from '../EnemyTypes';

/** Registry-side effects the resolver cannot own because they manipulate manager-owned state. */
export interface EnemyDamageResolverDeps {
  readonly coordinator?: CombatEngagementCoordinator;
  readonly telemetry: CombatTelemetryRecorder | null;
  /** Moves a freshly killed unit onto the corpse ring buffer. */
  onUnitDeath(unit: EnemyUnit): void;
  /** Drops any pending cargo-lift requests issued by a dead unit. */
  cancelLiftRequests(unitId: string): void;
}

/**
 * Owns the hostile damage model: plate armor mitigation by weapon penetration, hit reaction and
 * death-facing bookkeeping, awareness escalation under fire, and the death transition itself.
 *
 * Kept separate from the registry so armor/penetration rules and their telemetry stay testable
 * without constructing a scene, rigs, or waves.
 */
export class EnemyDamageResolver {
  constructor(private readonly deps: EnemyDamageResolverDeps) {}

  /**
   * Applies one damage instance. Returns true when this hit killed the unit.
   *
   * Armor soaks a penetration-dependent share of body damage; headshots bypass plates entirely.
   * Surviving units set their hit-reaction/facing state; unaware units escalate to INVESTIGATING.
   */
  public damageUnit(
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
    this.deps.coordinator?.releaseLease(unit.id, 'staggered_by_hit');

    const nowSec = this.deps.telemetry?.getElapsedSec() ?? 0;
    if (unit.state === 'UNAWARE' || unit.state === 'SUSPICIOUS') {
      const prev = unit.state;
      unit.state = 'INVESTIGATING';
      unit.stateTimerSec = AUTHORITATIVE_COMBAT_CONFIG.investigateDurationSec;
      this.deps.telemetry?.recordStateTransition(unit.id, unit.squadId, 'ground', prev, 'INVESTIGATING');
      if (stimulusOrigin) {
        if (!unit.lastKnownPosition) unit.lastKnownPosition = new THREE.Vector3();
        unit.lastKnownPosition.copy(stimulusOrigin);
        unit.lkpTimestampSec = nowSec;
      }
      this.deps.telemetry?.recordEvent(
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
      // A corpse is not carried by the deck anymore: leaving this set zeroes gravity and strands it
      // at deck height once the lift departs.
      unit.isRidingLift = false;
      this.deps.onUnitDeath(unit);
      this.deps.cancelLiftRequests(unit.id);
      this.deps.telemetry?.recordStateTransition(unit.id, unit.squadId, 'ground', prevBeforeDeath, 'DEAD');
      this.deps.coordinator?.notifyUnitDisabled(unit.id, unit.squadId, 'ground', 'death');
      return true;
    }
    return false;
  }

  /** Radial falloff explosion damage with 28% floor at the blast edge. */
  public applyRadialExplosion(
    enemies: readonly EnemyUnit[],
    x: number,
    y: number,
    z: number,
    radius: number,
    damage: number,
    onEnemyKilled: (unit: EnemyUnit) => void
  ): void {
    for (let i = 0; i < enemies.length; i++) {
      const u = enemies[i];
      if (!u.alive) continue;
      const dist = Math.hypot(u.position.x - x, u.position.y + 1 - y, u.position.z - z);
      if (dist <= radius) {
        const falloff = 1 - (dist / radius) * 0.72;
        const killed = this.damageUnit(u, damage * falloff, false);
        if (killed) onEnemyKilled(u);
      }
    }
  }

  private normalizeAngle(a: number): number {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }
}
