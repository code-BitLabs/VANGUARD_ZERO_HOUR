import * as THREE from 'three';
import { CollisionWorld, RayHit } from '@/src/physics/CollisionWorld';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import { EXPLOSIVE_BY_ID, ExplosiveId } from '@/src/schemas/explosive.schema';
import { AirCombatManager, AirUnit } from '@/src/gameplay/vehicles/AirCombatManager';
import { EnemyManager, EnemyUnit } from '@/src/gameplay/ai/EnemyManager';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { ExplosionEvent } from './ProjectileManager';
import { VehicleEntity, VehicleManager } from '@/src/gameplay/vehicles/VehicleManager';
import { DestructionSystem } from '@/src/world/DestructionSystem';
import { CombatTelemetryRecorder } from './CombatTelemetryRecorder';

export interface ExplosionCallbacks {
  onEnemyKilled: (u: EnemyUnit, weaponLabel: string) => void;
  onDestructibleDestroyed: (
    id: string,
    kind: string,
    explosiveId?: ExplosiveId,
    distanceM?: number
  ) => void;
  onConvoyDestroyed: (veh: VehicleEntity) => void;
  onAirKilled: (u: AirUnit, weaponLabel: string) => void;
  /**
   * Outbound effect for one friendly operator caught in a blast. Injected rather than imported:
   * the combat layer must not depend on the squad domain, and SimulationWorld owns both sides.
   */
  onFriendlyOperatorDamaged?: (operatorId: string, damage: number, isExplosive: boolean) => void;
}

/**
 * Minimal structural view of a friendly operator for blast exposure. Declared here rather than
 * imported from the squad domain so this mediator keeps its one-way dependency on combat: it needs
 * an id, a world position, and the lifecycle state that makes an operator ineligible for damage.
 */
export interface BlastExposedOperator {
  readonly id: string;
  /** Squad lifecycle state; only `'MIA'` changes blast eligibility. */
  readonly state: string;
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
}

export interface ExplosionDamageContext {
  explosionId: number;
  /** Root id of the blast chain; the player is damaged at most once per chain. */
  playerDamageExplosionId: number;
  player: PlayerController;
  collision: CollisionWorld;
  enemies: EnemyManager;
  vehicles: VehicleManager;
  airCombat: AirCombatManager;
  destruction: DestructionSystem;
  reducedMotion: boolean;
  callbacks: ExplosionCallbacks;
  telemetry: CombatTelemetryRecorder | null;
  damagedIds: Set<string>;
  /**
   * Called once per destroyed destructible. Each invocation starts an independent
   * blast, so the handler must supply its own dedup set; reusing the parent's set
   * would suppress chain-reaction damage for entities already grazed by the root blast.
   */
  onCascadeExplosion: (cascadeEv: ExplosionEvent) => void;
}

export interface ExplosionDamageResult {
  entitiesHit: number;
  totalDamageDealt: number;
  occludedCount: number;
}

/**
 * Vertical offsets (metres, relative to the target's chest point) of the three blast occlusion
 * samples. Blast rays start at the explosion centre, so these three heights are what distinguishes a
 * blast that clears low cover from one that is stopped by it.
 *
 * Frozen and hoisted out of `checkOcclusion`, which runs per target per explosion: rebuilding the
 * array there allocated a fresh array for every entity caught in every blast. The values and their
 * order are blast geometry, not an implementation detail - re-spacing or sorting them changes damage.
 */
const BLAST_SAMPLE_OFFSETS: readonly [number, number, number] = Object.freeze([
  -0.45, 0.0, 0.55,
] as const);

/**
 * Stage 4 & Batch R3A: Dedicated mediator for computing bounded radial blast physics,
 * geometry occlusion falloff, entity damage attribution, and cascade destructible chains.
 * Fully deterministic and decouples damage distribution from ExplosiveManager resource management.
 */
export class ExplosionDamageMediator {
  /** Deliberate survivability floor: self-inflicted splash can never exceed this. */
  public static readonly MAX_SELF_SPLASH_DAMAGE = 45;

  private readonly _blastOrigin = new THREE.Vector3();
  private readonly _occHit: RayHit = {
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

  public applyRadialExplosionDamage(
    ev: ExplosionEvent,
    ctx: ExplosionDamageContext,
    friendlyOperators?: readonly BlastExposedOperator[]
  ): ExplosionDamageResult {
    const {
      explosionId,
      playerDamageExplosionId,
      player,
      collision,
      enemies,
      vehicles,
      airCombat,
      destruction,
      callbacks,
      telemetry,
      damagedIds,
      onCascadeExplosion,
    } = ctx;

    let entitiesHit = 0;
    let totalDamageDealt = 0;
    let occludedCount = 0;
    const isStrategic = ev.explosiveId === 'strategic_nuclear_weapon';

    const shakeRange = isStrategic ? ev.radius * 2.5 : ev.radius * 1.5;
    const distToPlayer = Math.hypot(
      player.position.x - ev.x,
      player.position.y + 1 - ev.y,
      player.position.z - ev.z
    );
    if (distToPlayer < shakeRange) {
      player.addCameraShake(
        Math.max(0.15, (isStrategic ? 1.0 : 0.78) * (1 - distToPlayer / shakeRange))
      );
    }

    const occupiedVeh = vehicles.getPlayerVehicle();
    const label = EXPLOSIVE_BY_ID[ev.explosiveId]?.shortName ?? 'EXPLOSIVE';

    // 1. Player radial splash & physical blast impulse
    if (!occupiedVeh && distToPlayer <= ev.radius && player.alive) {
      if (damagedIds.has('player')) {
        telemetry?.recordDuplicateDamageBlocked();
      } else {
        damagedIds.add('player');
        const falloff = this._computeFalloff(distToPlayer, ev);
        const occ = this._checkOcclusion(
          player.position.x,
          player.position.y + 1.0,
          player.position.z,
          ev,
          collision,
          isStrategic
        );
        if (ExplosionDamageMediator._isBlastOccluded(occ)) occludedCount++;
        if (occ > 0.05 && distToPlayer > 0.1) {
          const pushStrength = Math.min(8.5, (ev.damage / 120) * 5.2 * falloff * occ);
          const pdx = (player.position.x - ev.x) / distToPlayer;
          const pdz = (player.position.z - ev.z) / distToPlayer;
          player.velocity.x += pdx * pushStrength;
          player.velocity.z += pdz * pushStrength;
          player.velocity.y = Math.max(player.velocity.y, Math.min(4.2, pushStrength * 0.45));
        }
        const selfScale = ev.fromPlayer && !isStrategic ? 0.35 : 0.48;
        const rawSelfDamage = ev.damage * selfScale * falloff * occ;
        const dmg =
          ev.fromPlayer && !isStrategic
            ? Math.min(ExplosionDamageMediator.MAX_SELF_SPLASH_DAMAGE, rawSelfDamage)
            : rawSelfDamage;
        const applied = player.applyValidatedExplosionDamage(
          playerDamageExplosionId,
          dmg,
          ev.x,
          ev.z
        );
        if (applied > 0) {
          entitiesHit++;
          totalDamageDealt += applied;
          const { armorAbsorbed, healthLost } = player.getLastDamageBreakdown();
          const shotId = telemetry?.nextShotId() ?? explosionId;
          telemetry?.recordPlayerDamage(
            shotId,
            ev.sourceUnitId,
            ev.sourceSquadId,
            ev.sourceDomain,
            'enemy_rocket',
            'splash',
            applied,
            armorAbsorbed,
            healthLost,
            {
              attackerArchetype: ev.fromPlayer ? 'self_ordnance' : 'rocket_trooper',
              attackerName: ev.fromPlayer ? 'Friendly Ordnance' : 'Hostile Ordnance',
              weaponLabel: label,
              distanceMeters: Number(distToPlayer.toFixed(1)),
              rawDamage: Number(dmg.toFixed(2)),
              inVehicle: false,
              incomingAngleRad: player.computeRelativeThreatAngle(ev.x, ev.z),
            }
          );
        }
      }
    }

    // 2. Ground Enemies
    for (const u of enemies.getUnits()) {
      if (!u.alive) continue;
      const dist = Math.hypot(u.position.x - ev.x, u.position.y + 1 - ev.y, u.position.z - ev.z);
      if (dist > ev.radius) continue;
      if (damagedIds.has(u.id)) {
        telemetry?.recordDuplicateDamageBlocked();
        continue;
      }
      damagedIds.add(u.id);
      const falloff = this._computeFalloff(dist, ev);
      const occ = this._checkOcclusion(
        u.position.x,
        u.position.y + 1.0,
        u.position.z,
        ev,
        collision,
        isStrategic
      );
      if (ExplosionDamageMediator._isBlastOccluded(occ)) occludedCount++;
      const dmg = ev.damage * falloff * occ;
      if (dmg > 0.5) {
        entitiesHit++;
        totalDamageDealt += dmg;
        const killed = enemies.damageUnit(u, dmg, false);
        if (killed) {
          callbacks.onEnemyKilled(u, label);
        }
      }
    }

    // 3. Vehicles
    for (const v of vehicles.getVehicles()) {
      if (!v.alive) continue;
      const dist = Math.hypot(v.position.x - ev.x, v.position.y + 1 - ev.y, v.position.z - ev.z);
      if (dist > ev.radius + 1.8) continue;
      if (damagedIds.has(v.id)) {
        telemetry?.recordDuplicateDamageBlocked();
        continue;
      }
      damagedIds.add(v.id);
      const falloff = Math.max(0.2, this._computeFalloff(Math.max(0, dist - 1.5), ev));
      const occ = this._checkOcclusion(
        v.position.x,
        v.position.y + 1.2,
        v.position.z,
        ev,
        collision,
        isStrategic
      );
      if (ExplosionDamageMediator._isBlastOccluded(occ)) occludedCount++;
      const dmg = ev.damage * ev.vehicleDamageMultiplier * falloff * occ;
      if (dmg > 0.5) {
        entitiesHit++;
        totalDamageDealt += dmg;
        const wasPlayerOccupied = v.occupiedByPlayer;
        const destroyed = vehicles.damageVehicle(v, dmg, callbacks.onConvoyDestroyed, player, collision);
        if (wasPlayerOccupied && destroyed && player.alive && !damagedIds.has('player')) {
          damagedIds.add('player');
          const breachDmg = Math.min(28, dmg * 0.25);
          const applied = player.applyValidatedExplosionDamage(
            playerDamageExplosionId,
            breachDmg,
            ev.x,
            ev.z
          );
          if (applied > 0) {
            totalDamageDealt += applied;
            const { armorAbsorbed, healthLost } = player.getLastDamageBreakdown();
            const shotId = telemetry?.nextShotId() ?? explosionId;
            telemetry?.recordPlayerDamage(
              shotId,
              ev.sourceUnitId,
              ev.sourceSquadId,
              ev.sourceDomain,
              'enemy_rocket',
              'splash',
              applied,
              armorAbsorbed,
              healthLost,
              {
                attackerArchetype: 'vehicle_breach',
                attackerName: `${v.displayName} Hull Breach`,
                weaponLabel: label,
                distanceMeters: Number(dist.toFixed(1)),
                rawDamage: Number(breachDmg.toFixed(2)),
                inVehicle: true,
                incomingAngleRad: player.computeRelativeThreatAngle(ev.x, ev.z),
              }
            );
          }
        }
      }
    }

    // 4. Air Units
    const airRadius = isStrategic ? ev.radius * 1.25 : ev.radius + 3.2;
    for (const a of airCombat.getUnits()) {
      if (!a.alive || a.crashing) continue;
      const dist = Math.hypot(a.position.x - ev.x, a.position.y - ev.y, a.position.z - ev.z);
      if (dist > airRadius) continue;
      if (damagedIds.has(a.id)) {
        telemetry?.recordDuplicateDamageBlocked();
        continue;
      }
      damagedIds.add(a.id);
      const falloff = isStrategic
        ? Math.max(0.45, 1 - dist / airRadius)
        : Math.max(0.35, 1 - dist / (airRadius + 0.5));
      const dmg = ev.damage * ev.vehicleDamageMultiplier * falloff;
      if (dmg > 0.5) {
        entitiesHit++;
        totalDamageDealt += dmg;
        airCombat.damageUnit(a, dmg, (unit) => callbacks.onAirKilled(unit, label));
      }
    }

    // 5. Friendly Operators — radial blasts only; friendly-fire hitscan stays deliberately unwired
    // (whether an ally's bullet hurts a squadmate is a balance decision, not a wiring gap). Without
    // this channel the fireteam is invulnerable to its own grenades and the triage/revive state
    // machine can never be reached from real play.
    if (callbacks.onFriendlyOperatorDamaged && friendlyOperators) {
      for (let i = 0; i < friendlyOperators.length; i++) {
        const op = friendlyOperators[i];
        if (op.state === 'MIA') continue;
        // Identical geometry to the ground-enemy loop above: chest-height distance, the same
        // computeFalloff curve and the same three-sample occlusion. Operators must not get a
        // second damage curve.
        const dist = Math.hypot(
          op.position.x - ev.x,
          op.position.y + 1 - ev.y,
          op.position.z - ev.z
        );
        if (dist > ev.radius) continue;
        if (damagedIds.has(op.id)) {
          telemetry?.recordDuplicateDamageBlocked();
          continue;
        }
        damagedIds.add(op.id);
        const falloff = this._computeFalloff(dist, ev);
        const occ = this._checkOcclusion(
          op.position.x,
          op.position.y + 1.0,
          op.position.z,
          ev,
          collision,
          isStrategic
        );
        if (ExplosionDamageMediator._isBlastOccluded(occ)) occludedCount++;
        const dmg = ev.damage * falloff * occ;
        if (dmg <= 0.5) continue;
        entitiesHit++;
        totalDamageDealt += dmg;
        callbacks.onFriendlyOperatorDamaged(op.id, dmg, true);
      }
    }

    // 6. Destructible Cover & Objective Targets (chain-guarded by damagedIds)
    this._blastOrigin.set(ev.x, ev.y, ev.z);
    for (const d of destruction.getAll()) {
      if (d.state === 'DESTROYED') continue;
      const dist = d.position.distanceTo(this._blastOrigin);
      if (dist > ev.radius) continue;
      if (damagedIds.has(d.id)) {
        telemetry?.recordDuplicateDamageBlocked();
        continue;
      }
      damagedIds.add(d.id);
      const prevState = d.state;
      const falloff = this._computeFalloff(dist, ev);
      const dmg = ev.damage * ev.destructionPower * Math.max(0.25, falloff);
      entitiesHit++;
      totalDamageDealt += dmg;
      destruction.applyDamage(
        d.id,
        dmg,
        (cx, cy, cz, cr, cd) => {
          onCascadeExplosion({
            explosiveId: 'grenade_shell',
            category: 'launcher',
            x: cx,
            y: cy,
            z: cz,
            innerRadius: 1.5,
            radius: cr,
            damage: cd,
            falloffExponent: 1.3,
            vehicleDamageMultiplier: 1.2,
            destructionPower: 1.3,
            fromPlayer: ev.fromPlayer,
            sourceUnitId: d.id,
            sourceSquadId: 'world',
            sourceDomain: 'ground',
          });
        },
        (destroyedEnt) =>
          callbacks.onDestructibleDestroyed(
            destroyedEnt.id,
            destroyedEnt.kind,
            ev.explosiveId,
            dist
          )
      );
      if (d.state !== prevState) {
        telemetry?.recordDestruction({
          id: d.id,
          kind: d.kind,
          previousState: prevState,
          newState: d.state,
          isObjective: d.isObjectiveTarget,
        });
      }
    }

    return { entitiesHit, totalDamageDealt, occludedCount };
  }

  /**
   * Bounded radial falloff for one blast: 1.0 inside `innerRadius`, 0 beyond `radius`, and a power
   * curve between them.
   *
   * Takes the explosive definition as an argument instead of closing over it. This used to be an
   * arrow built per explosion, which allocated a closure on every detonation; the mediator is also
   * re-entered by nested cascade detonations, so the per-blast values cannot live on the instance.
   */
  private _computeFalloff(dist: number, ev: ExplosionEvent): number {
    if (dist > ev.radius) return 0;
    if (dist <= ev.innerRadius) return 1;
    const t = (dist - ev.innerRadius) / Math.max(0.5, ev.radius - ev.innerRadius);
    return Math.pow(Math.max(0, 1 - t), ev.falloffExponent);
  }

  /**
   * Mean transmittance of the three blast rays from the explosion centre to `(tx, ty, tz)`:
   * 1.0 per clear sample, 0.3 behind low cover or a window sill, 0.0 behind a solid wall.
   *
   * Same reasoning as `_computeFalloff` for the explicit `ev` / `collision` / `isStrategic`
   * parameters. The blocked-sample tally stays in the caller's frame: `_isBlastOccluded` derives it
   * from the returned factor, so nothing per-blast is written back onto this shared instance.
   */
  private _checkOcclusion(
    tx: number,
    ty: number,
    tz: number,
    ev: ExplosionEvent,
    collision: CollisionWorld,
    isStrategic: boolean
  ): number {
    if (isStrategic) return 1.0;
    let totalFactor = 0;

    for (let s = 0; s < BLAST_SAMPLE_OFFSETS.length; s++) {
      const sy = ty + BLAST_SAMPLE_OFFSETS[s];
      const dx = tx - ev.x;
      const dy = sy - (ev.y + 0.35);
      const dz = tz - ev.z;
      const len = Math.hypot(dx, dy, dz);
      if (len < 0.6) {
        totalFactor += 1.0;
        continue;
      }
      const blocked = collision.sweptSegmentTest(
        ev.x,
        ev.y + 0.35,
        ev.z,
        dx / len,
        dy / len,
        dz / len,
        Math.max(0.1, len - 0.35),
        COLLISION_LAYER.WORLD | COLLISION_LAYER.COVER | COLLISION_LAYER.WINDOW_SILL,
        this._occHit
      );
      if (blocked) {
        const hitCollider = this._occHit.collider;
        // Solid building walls and interior walls completely block blast rays (0.0);
        // low cover barriers and window sills attenuate blast waves (0.30).
        const isSolidBuildingWall =
          hitCollider &&
          (hitCollider.tag === 'building_wall' ||
            hitCollider.tag === 'building_interior_wall' ||
            hitCollider.tag === 'building_ceiling' ||
            ((hitCollider.layer & COLLISION_LAYER.WORLD) !== 0 &&
              hitCollider.maxY - hitCollider.minY >= 2.2));
        totalFactor += isSolidBuildingWall ? 0.0 : 0.3;
      } else {
        totalFactor += 1.0;
      }
    }

    return totalFactor / BLAST_SAMPLE_OFFSETS.length;
  }

  /**
   * True when at least one of the three blast samples was intercepted. `_checkOcclusion` only
   * returns 1.0 when all three samples were clear (three exact 1.0s average to exactly 1.0), and any
   * blocked sample contributes 0.3 or 0.0, so the comparison is exact rather than a tolerance.
   */
  private static _isBlastOccluded(occlusionFactor: number): boolean {
    return occlusionFactor < 1;
  }
}
