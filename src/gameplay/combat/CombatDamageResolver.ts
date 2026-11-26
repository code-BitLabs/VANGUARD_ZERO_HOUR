import * as THREE from 'three';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceScope } from '@/src/core/ResourceManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { CollisionWorld, RayHit } from '@/src/physics/CollisionWorld';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import { DestructionSystem } from '@/src/world/DestructionSystem';
import type { IResettable } from '@/src/core/contracts/IResettable';
import { AirCombatManager, AirUnit } from '@/src/gameplay/vehicles/AirCombatManager';
import { SOLID_OBSTRUCTION_MASK } from './BallisticSolver';
import { CombatTelemetryRecorder } from './CombatTelemetryRecorder';
import { EnemyManager, EnemyUnit } from '@/src/gameplay/ai/EnemyManager';
import { ExplosiveCallbacks, ExplosiveManager } from './ExplosiveManager';
import type { BlastExposedOperator } from './ExplosionDamageMediator';
import { HealthPickupManager } from '@/src/gameplay/interactables/HealthPickupManager';
import { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import { Difficulty } from '@/src/schemas/common.schema';
import { HitKind, KillFeedItem } from '@/src/schemas/events.schema';
import { WeaponId } from '@/src/schemas/weapon.schema';
import { CombatFeedbackDirector } from './CombatFeedbackDirector';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { ExplosionEvent } from './ProjectileManager';
import { SustainmentEconomyManager } from '@/src/gameplay/interactables/SustainmentEconomyManager';
import { VehicleEntity, VehicleManager } from '@/src/gameplay/vehicles/VehicleManager';
import { HitscanTarget, WeaponSystem } from '@/src/gameplay/weapons/WeaponSystem';
import { SimulationClock } from '@/src/gameplay/simulation/SimulationClock';
import type { PhasePerfRecorder, MotionScaleSettings } from '@/src/gameplay/contracts/GameplayPorts';

/** Shared empty operator view so the no-squad blast path allocates nothing. */
const NO_FRIENDLY_OPERATORS: readonly BlastExposedOperator[] = Object.freeze([]);

export interface CombatDamageDependencies {
  readonly audio: AudioManager;
  readonly vfx: VFXPool;
  readonly collisionWorld: CollisionWorld;
  readonly player: PlayerController;
  readonly weapons: WeaponSystem;
  readonly enemies: EnemyManager;
  readonly vehicles: VehicleManager;
  readonly airCombat: AirCombatManager;
  readonly explosives: ExplosiveManager;
  readonly destruction: DestructionSystem;
  readonly healthPickups: HealthPickupManager;
  readonly sustainment?: SustainmentEconomyManager;
  readonly monitor?: PhasePerfRecorder;
  readonly telemetry?: CombatTelemetryRecorder;
  readonly getMissionDirector: () => MissionDirector | null;
  readonly getActiveScope: () => ResourceScope | null;
  readonly getDifficulty?: () => Difficulty;
  readonly onWeaponKill?: (weaponId: WeaponId) => void;
  readonly onNonObjectiveDestructibleDestroyed?: (id: string, kind: string) => void;
  readonly onHostileVehicleDestroyed?: (veh: VehicleEntity) => void;
  readonly onExplosionVfx?: (x: number, y: number, z: number, radius: number) => void;
  readonly feedbackDirector?: CombatFeedbackDirector;
  readonly simClock?: SimulationClock;
  readonly onEnemyImpactVfx?: (point: THREE.Vector3, hitKind: HitKind) => void;
  readonly onHitFeedback?: (isHeadshot: boolean, isKill: boolean, damage: number, hitKind: HitKind) => void;
  /**
   * Weapon hitscan readout hook. Called once per ground-enemy weapon hit; explosives, air units and
   * vehicle hits deliberately do not emit, so this stays a precise "what the bullet did" readout.
   */
  readonly onDamageNumber?: (
    x: number,
    y: number,
    z: number,
    damage: number,
    isHeadshot: boolean
  ) => void;
  readonly onKillFeed?: (entry: KillFeedItem) => void;
  readonly getMotionScaleSettings?: () => MotionScaleSettings;
  /**
   * Radial blast damage to the friendly squad, injected by the composition root. Combat must not
   * import the squad domain, so the effect and the operator source arrive as callbacks.
   */
  readonly onFriendlyOperatorDamaged?: (
    operatorId: string,
    damage: number,
    isExplosive: boolean
  ) => void;
  /** Friendly operators exposed to radial blasts. Returns the live squad array; never a copy. */
  readonly getFriendlyOperators?: () => readonly BlastExposedOperator[];
}

/**
 * TRN-02B: Extracted combat damage and target-resolution coordinator.
 * Centralizes hitscan target callbacks, vehicle turret raycast checks,
 * destructible world damage routing, and explosion event dispatch without
 * creating a second collision or combat authority.
 */
export class CombatDamageResolver implements IResettable {
  public reset(): void {
    this._hitscanTargetsScratch.length = 0;
    this._proxScratch.length = 0;
    this._preDestroyedSearchlightsScratch.clear();
    this.sequenceCounter = 0;
  }
  private readonly _hitscanTargetsScratch: HitscanTarget[] = [];
  private readonly _lockCandidatesScratch: Array<{
    id: string;
    alive: boolean;
    position: THREE.Vector3;
    label: string;
  }> = [];
  private readonly _proxScratch: Array<{ position: THREE.Vector3; radius: number }> = [];
  private readonly _turretRayHit: RayHit = {
    hit: false,
    distance: 110,
    pointX: 0,
    pointY: 0,
    pointZ: 0,
    normalX: 0,
    normalY: 1,
    normalZ: 0,
    collider: null,
  };
  private readonly _preDestroyedSearchlightsScratch = new Set<string>();
  private readonly _stationBlastOriginScratch = new THREE.Vector3();

  private readonly cachedExplosiveCallbacks: ExplosiveCallbacks;

  private sequenceCounter = 0;

  /**
   * Replaces host-owned callbacks after construction so the composition root can wire
   * live difficulty/scope/objective hooks onto the single resolver the world ticks.
   */
  public configure(overrides: Partial<CombatDamageDependencies>): void {
    this.deps = { ...this.deps, ...overrides };
  }

  private getKillFeedTimestamp(): number {
    return this.deps.simClock ? Math.round(this.deps.simClock.elapsedSec * 1000) : 0;
  }

  private getKillFeedId(prefix: string): string {
    if (this.deps.simClock) {
      return this.deps.simClock.nextSequenceId(`${prefix}_kf`);
    }
    this.sequenceCounter++;
    return `${prefix}_kf_${this.sequenceCounter}`;
  }

  constructor(private deps: CombatDamageDependencies) {
    this.cachedExplosiveCallbacks = {
      onEnemyKilled: (unit, weaponLabel) => {
        if (this.deps.feedbackDirector) {
          this.deps.feedbackDirector.queueImpactFeedback({
            hitKind: 'kill',
            isHeadshot: false,
            isKill: true,
            armorBroken: false,
            damage: 120,
          });
        } else {
          this.deps.onHitFeedback?.(false, true, 120, 'kill');
        }
        this.deps.telemetry?.recordPlayerKill(weaponLabel);
        this.deps.getMissionDirector()?.onEnemyKilled(false, 120);
        const scope = this.deps.getActiveScope();
        if (scope) {
          this.deps.healthPickups.tryEvaluateEnemyDrop(
            unit,
            this.deps.player.health,
            this.deps.player.maxHealth,
            scope,
            undefined,
            this.deps.getDifficulty?.() ?? 'normal'
          );
        }
        this.deps.onKillFeed?.({
          id: this.getKillFeedId(unit.id),
          killer: 'VANGUARD-1',
          victim: unit.displayName,
          weaponName: weaponLabel,
          isHeadshot: false,
          timestamp: this.getKillFeedTimestamp(),
        });
      },
      onAirKilled: (unit, weaponLabel) => {
        if (this.deps.feedbackDirector) {
          this.deps.feedbackDirector.queueImpactFeedback({
            hitKind: 'kill',
            isHeadshot: false,
            isKill: true,
            armorBroken: false,
            damage: 180,
          });
        } else {
          this.deps.onHitFeedback?.(false, true, 180, 'kill');
        }
        this.deps.telemetry?.recordPlayerKill(weaponLabel);
        this.deps.getMissionDirector()?.onAirUnitKilled(350, unit.type);
        this.deps.onKillFeed?.({
          id: this.getKillFeedId(unit.id),
          killer: 'VANGUARD-1',
          victim: unit.displayName,
          weaponName: weaponLabel,
          isHeadshot: false,
          timestamp: this.getKillFeedTimestamp(),
        });
      },
      onConvoyDestroyed: () => {
        this.deps.telemetry?.recordPlayerKill('Ordnance');
        this.deps.getMissionDirector()?.onConvoyVehicleDestroyed(400);
      },
      onDestructibleDestroyed: (id, kind, explosiveId, distanceMeters) => {
        const isAuthorizedC4 =
          explosiveId === 'c4_charge' && (distanceMeters ?? 0) <= 6.5;
        this.deps
          .getMissionDirector()
          ?.onDestructibleTargetDestroyed(
            300,
            kind,
            id,
            isAuthorizedC4 ? 'c4' : 'explosion'
          );
        this.deps.onNonObjectiveDestructibleDestroyed?.(id, kind);
      },
      onAlert: (msg, dur) => {
        this.deps.getMissionDirector()?.showAlert(msg, dur);
      },
      onBlastResolved: (ev) => {
        if (!this.deps.sustainment || ev.damage <= 0 || ev.radius <= 0) return;
        this._stationBlastOriginScratch.set(ev.x, ev.y, ev.z);
        const destroyedStations = this.deps.sustainment.damageStationsInRadius(
          this._stationBlastOriginScratch,
          ev.radius,
          ev.damage
        );
        if (destroyedStations.length > 0) {
          this.deps
            .getMissionDirector()
            ?.showSubtitle('TACTICAL: A field supply station was destroyed by blast damage.', 3.2);
        }
      },
      // Delegated rather than captured so a later `configure()` override is still honoured.
      onFriendlyOperatorDamaged: (operatorId, damage, isExplosive) => {
        this.deps.onFriendlyOperatorDamaged?.(operatorId, damage, isExplosive);
      },
      getFriendlyOperators: () => this.deps.getFriendlyOperators?.() ?? NO_FRIENDLY_OPERATORS,
    };
  }

  getExplosiveCallbacks(): ExplosiveCallbacks {
    return this.cachedExplosiveCallbacks;
  }

  collectFrameTargets(): {
    hitscanTargets: HitscanTarget[];
    lockCandidates: Array<{ id: string; alive: boolean; position: THREE.Vector3; label: string }>;
  } {
    this._hitscanTargetsScratch.length = 0;
    this.deps.enemies.fillHitscanTargets(this._hitscanTargetsScratch, this.onEnemyHitscanHit);
    this.deps.airCombat.fillHitscanTargets(this._hitscanTargetsScratch, this.onAirHitscanHit);
    this.deps.vehicles.fillHitscanTargets(this._hitscanTargetsScratch, this.onVehicleHitscanHit);

    this._lockCandidatesScratch.length = 0;
    this.deps.airCombat.fillLockCandidates(this._lockCandidatesScratch);
    this.deps.vehicles.fillLockCandidates(this._lockCandidatesScratch);

    return {
      hitscanTargets: this._hitscanTargetsScratch,
      lockCandidates: this._lockCandidatesScratch,
    };
  }

  collectProximityPositions(): Array<{ position: THREE.Vector3; radius: number }> {
    this._proxScratch.length = 0;
    this.deps.enemies.fillPositionsForProximity(this._proxScratch);
    this.deps.airCombat.fillPositionsForProximity(this._proxScratch);
    return this._proxScratch;
  }

  getHitscanTargetsScratch(): HitscanTarget[] {
    return this._hitscanTargetsScratch;
  }

  readonly handleExplosionEvent = (ev: ExplosionEvent): void => {
    if (this.deps.monitor?.recordScopedPhase) {
      this.deps.monitor.recordScopedPhase('explosions', () => this.resolveExplosionInternal(ev));
    } else {
      this.resolveExplosionInternal(ev);
    }
  };

  private resolveExplosionInternal(ev: ExplosionEvent): void {
    const reducedMotion = Boolean(this.deps.getMotionScaleSettings?.().reducedMotion);
    this._preDestroyedSearchlightsScratch.clear();
    const allDestructibles = this.deps.destruction.getAll();
    for (let i = 0; i < allDestructibles.length; i++) {
      const ent = allDestructibles[i];
      if (ent.kind === 'searchlight_tower' && ent.state === 'DESTROYED') {
        this._preDestroyedSearchlightsScratch.add(ent.id);
      }
    }
    this.deps.explosives.resolveExplosion(
      ev,
      this.deps.player,
      this.deps.collisionWorld,
      this.deps.enemies,
      this.deps.vehicles,
      this.deps.airCombat,
      this.deps.destruction,
      reducedMotion,
      this.cachedExplosiveCallbacks
    );
    for (let i = 0; i < allDestructibles.length; i++) {
      const ent = allDestructibles[i];
      if (
        ent.kind === 'searchlight_tower' &&
        ent.state === 'DESTROYED' &&
        !this._preDestroyedSearchlightsScratch.has(ent.id)
      ) {
        this.deps.onNonObjectiveDestructibleDestroyed?.(ent.id, ent.kind);
      }
    }
    this.deps.onExplosionVfx?.(ev.x, ev.y, ev.z, ev.radius);
  }

  readonly handleExplosion = (
    x: number,
    y: number,
    z: number,
    radius: number,
    damage: number
  ): void => {
    this.handleExplosionEvent({
      explosiveId: 'grenade_shell',
      category: 'launcher',
      x,
      y,
      z,
      innerRadius: Math.max(1.2, radius * 0.25),
      radius,
      damage,
      falloffExponent: 1.3,
      vehicleDamageMultiplier: 1.25,
      destructionPower: 1.35,
      fromPlayer: true,
      sourceUnitId: 'ordnance',
      sourceSquadId: 'ordnance',
      sourceDomain: 'ground',
    });
  };

  readonly onEnemyHitscanHit = (
    unit: EnemyUnit,
    dmg: number,
    isHead: boolean,
    killed: boolean
  ): void => {
    const hitKind: HitKind =
      unit.lastHitKind ?? (killed ? 'kill' : isHead ? 'headshot' : 'flesh');
    const armorBroken = Boolean(unit.lastArmorBroken);
    const impactPos = isHead ? unit.headPosition : unit.bodyCenter;

    // The number belongs at the hit point, not the enemy's feet: a headshot must read at head height.
    this.deps.onDamageNumber?.(
      impactPos.x,
      impactPos.y,
      impactPos.z,
      dmg,
      isHead
    );

    if (this.deps.onEnemyImpactVfx) {
      this.deps.onEnemyImpactVfx(impactPos, hitKind);
    } else {
      const vfxKind =
        hitKind === 'armor_deflect' || hitKind === 'armor_break' ? 'metal' : 'blood';
      this.deps.vfx.spawnImpact(impactPos.x, impactPos.y, impactPos.z, vfxKind);
    }

    if (this.deps.feedbackDirector) {
      this.deps.feedbackDirector.queueImpactFeedback({
        hitKind: killed && !isHead && !armorBroken ? 'kill' : hitKind,
        isHeadshot: isHead,
        isKill: killed,
        armorBroken,
        damage: dmg,
      });
    } else {
      this.deps.onHitFeedback?.(isHead, killed, dmg, hitKind);
      this.deps.audio.play2D(isHead ? 'headshot' : 'hit_marker', 8, 0.55);
    }
    if (killed) {
      const activeWep = this.deps.weapons.getActiveState().config;
      const wepLabel = activeWep.shortName;
      this.deps.onWeaponKill?.(activeWep.id);
      this.deps.telemetry?.recordPlayerKill(wepLabel);
      this.deps.getMissionDirector()?.onEnemyKilled(isHead, 120);
      const scope = this.deps.getActiveScope();
      if (scope) {
        this.deps.healthPickups.tryEvaluateEnemyDrop(
          unit,
          this.deps.player.health,
          this.deps.player.maxHealth,
          scope,
          undefined,
          this.deps.getDifficulty?.() ?? 'normal'
        );
      }
      this.deps.onKillFeed?.({
        id: this.getKillFeedId(unit.id),
        killer: 'VANGUARD-1',
        victim: unit.displayName,
        weaponName: wepLabel,
        isHeadshot: isHead,
        timestamp: this.getKillFeedTimestamp(),
      });
    }
  };

  readonly onAirHitscanHit = (unit: AirUnit, killed: boolean): void => {
    if (this.deps.feedbackDirector) {
      this.deps.feedbackDirector.queueImpactFeedback({
        hitKind: killed ? 'kill' : 'armor_deflect',
        isHeadshot: false,
        isKill: killed,
        armorBroken: false,
        damage: 25,
      });
    } else {
      this.deps.onHitFeedback?.(false, killed, 25, killed ? 'kill' : 'armor_deflect');
      this.deps.audio.play2D('hit_marker', 8, 0.5);
    }
    if (killed) {
      const activeWep = this.deps.weapons.getActiveState().config;
      const wepLabel = activeWep.shortName;
      this.deps.onWeaponKill?.(activeWep.id);
      this.deps.telemetry?.recordPlayerKill(wepLabel);
      this.deps.getMissionDirector()?.onAirUnitKilled(350, unit.type);
      this.deps.onKillFeed?.({
        id: this.getKillFeedId(unit.id),
        killer: 'VANGUARD-1',
        victim: unit.displayName,
        weaponName: wepLabel,
        isHeadshot: false,
        timestamp: this.getKillFeedTimestamp(),
      });
    }
  };

  readonly onVehicleHitscanHit = (veh: VehicleEntity, killed: boolean): void => {
    if (this.deps.feedbackDirector) {
      this.deps.feedbackDirector.queueImpactFeedback({
        hitKind: killed ? 'kill' : 'armor_deflect',
        isHeadshot: false,
        isKill: killed,
        armorBroken: false,
        damage: 20,
      });
    } else {
      this.deps.onHitFeedback?.(false, killed, 20, killed ? 'kill' : 'armor_deflect');
      this.deps.audio.play2D('hit_marker', 7, 0.45);
    }
    if (killed) {
      const activeWep = this.deps.weapons.getActiveState().config;
      const wepLabel = activeWep.shortName;
      this.deps.onWeaponKill?.(activeWep.id);
      this.deps.telemetry?.recordPlayerKill(wepLabel);
      this.deps.onHostileVehicleDestroyed?.(veh);
      if (veh.isConvoyTarget) {
        this.deps.getMissionDirector()?.onConvoyVehicleDestroyed(400);
      } else {
        this.deps.getMissionDirector()?.onEnemyKilled(false, 280);
      }
      this.deps.onKillFeed?.({
        id: this.getKillFeedId(veh.id),
        killer: 'VANGUARD-1',
        victim: veh.displayName,
        weaponName: wepLabel,
        isHeadshot: false,
        timestamp: this.getKillFeedTimestamp(),
      });
    }
  };

  readonly onDestructibleTargetDestroyed = (ent: { id: string; kind: string }): void => {
    this.deps.getMissionDirector()?.onDestructibleTargetDestroyed(300, ent.kind, ent.id, 'weapon');
  };

  readonly onWeaponApplyDestructionDamage = (colliderId: string, dmg: number): void => {
    const entBefore = this.deps.destruction.getById(colliderId);
    const wasDestroyed = entBefore?.state === 'DESTROYED';
    const destroyedNow = this.deps.destruction.applyDamage(
      colliderId,
      dmg,
      this.handleExplosion,
      this.onDestructibleTargetDestroyed
    );
    if (destroyedNow && !wasDestroyed && entBefore && !entBefore.isObjectiveTarget) {
      this.deps.onNonObjectiveDestructibleDestroyed?.(entBefore.id, entBefore.kind);
    }
  };

  readonly onVehicleConvoyDestroyed = (): void => {
    this.deps.getMissionDirector()?.onConvoyVehicleDestroyed(400);
  };

  readonly onTurretShotCheck = (origin: THREE.Vector3, dir: THREE.Vector3): void => {
    const playerVehicleId = this.deps.vehicles.getPlayerVehicle()?.collider.id;
    this._turretRayHit.hit = false;
    this._turretRayHit.distance = 110;
    this._turretRayHit.collider = null;

    const hitWall = this.deps.collisionWorld.sweptSegmentTest(
      origin.x,
      origin.y,
      origin.z,
      dir.x,
      dir.y,
      dir.z,
      110,
      SOLID_OBSTRUCTION_MASK,
      this._turretRayHit,
      playerVehicleId
    );

    let bestDist = hitWall ? this._turretRayHit.distance : 110;
    let hitTarget: HitscanTarget | null = null;
    let hitZone: 'head' | 'upper_torso' | 'lower_body' = 'upper_torso';

    for (let i = 0; i < this._hitscanTargetsScratch.length; i++) {
      const t = this._hitscanTargetsScratch[i];
      if (!t.alive) continue;

      const cMain = t.position;
      let toX = cMain.x - origin.x;
      let toY = cMain.y - origin.y;
      let toZ = cMain.z - origin.z;
      let proj = toX * dir.x + toY * dir.y + toZ * dir.z;
      if (proj >= 0 && proj <= bestDist) {
        const r = t.hitRadius + 0.45;
        if (toX * toX + toY * toY + toZ * toZ - proj * proj <= r * r) {
          bestDist = proj;
          hitTarget = t;
          hitZone = 'upper_torso';
        }
      }

      if (t.lowerBodyPosition && t.lowerBodyRadius) {
        const cLow = t.lowerBodyPosition;
        toX = cLow.x - origin.x;
        toY = cLow.y - origin.y;
        toZ = cLow.z - origin.z;
        proj = toX * dir.x + toY * dir.y + toZ * dir.z;
        if (proj >= 0 && proj <= bestDist) {
          const r = t.lowerBodyRadius + 0.45;
          if (toX * toX + toY * toY + toZ * toZ - proj * proj <= r * r) {
            bestDist = proj;
            hitTarget = t;
            hitZone = 'lower_body';
          }
        }
      }

      if (t.headPosition && t.headRadius) {
        const cHead = t.headPosition;
        toX = cHead.x - origin.x;
        toY = cHead.y - origin.y;
        toZ = cHead.z - origin.z;
        proj = toX * dir.x + toY * dir.y + toZ * dir.z;
        if (proj >= 0 && proj <= bestDist) {
          const r = t.headRadius + 0.45;
          if (toX * toX + toY * toY + toZ * toZ - proj * proj <= r * r) {
            bestDist = proj;
            hitTarget = t;
            hitZone = 'head';
          }
        }
      }
    }

    if (hitTarget) {
      const isHead = hitZone === 'head';
      const zoneMult = hitZone === 'head' ? 1.5 : hitZone === 'lower_body' ? 0.85 : 1.0;
      hitTarget.onHit(Math.round(26 * zoneMult), isHead, hitTarget.position, hitZone);
    } else if (hitWall) {
      const wallHit = this._turretRayHit as RayHit;
      if (wallHit.collider && wallHit.collider.layer & COLLISION_LAYER.DESTRUCTIBLE) {
        const entBefore = this.deps.destruction.getById(wallHit.collider.id);
        const wasDestroyed = entBefore?.state === 'DESTROYED';
        const destroyedNow = this.deps.destruction.applyDamage(
          wallHit.collider.id,
          26,
          this.handleExplosion,
          this.onDestructibleTargetDestroyed
        );
        if (destroyedNow && !wasDestroyed && entBefore && !entBefore.isObjectiveTarget) {
          this.deps.onNonObjectiveDestructibleDestroyed?.(entBefore.id, entBefore.kind);
        }
        this.deps.vfx.spawnImpact(wallHit.pointX, wallHit.pointY, wallHit.pointZ, 'metal');
      } else {
        this.deps.vfx.spawnImpact(wallHit.pointX, wallHit.pointY, wallHit.pointZ, 'concrete');
      }
    }
  };
}
