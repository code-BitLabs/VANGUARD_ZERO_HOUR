import * as THREE from 'three';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { formatCollisionLayer } from '@/src/physics/contracts/PhysicsLayers';
import type { PhysicsBodyInspectorRow } from '@/src/physics/contracts/PhysicsTypes';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import {
  DIFFICULTY_COMBAT_PROFILES,
  ENEMY_WEAPON_PROFILES,
} from '@/src/schemas/combat.schema';
import { Difficulty } from '@/src/schemas/common.schema';
import { MiniMapBlip } from '@/src/schemas/events.schema';
import {
  AIR_FLIGHT_PROFILES,
} from '@/src/schemas/explosive.schema';
import { AirUnitType } from '@/src/schemas/mission.schema';
import { buildAirRig } from '@/src/world/rigs/AirRigBuilder';
import {
  computeRadialDamageFalloff,
  formatSpreadDeg,
} from './VehicleAirCombatHelpers';
import { BallisticSolver } from '@/src/gameplay/combat/BallisticSolver';
import { SimulationRng } from '@/src/gameplay/simulation/SimulationRng';
import type { SimulationProbeCounters } from '@/src/gameplay/simulation/SimulationProbeCounters';
import { CombatEngagementCoordinator } from '@/src/gameplay/combat/CombatEngagementCoordinator';
import { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import type { EnemyDebugInspectorRow, FlightTelemetrySample } from '@/src/core/contracts/telemetry';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { HitscanTarget } from '@/src/gameplay/weapons/WeaponSystem';
import type { IResettable } from '@/src/core/contracts/IResettable';

import {
  AirFlightPhase,
  AirUnit,
} from './air/AirCombatTypes';
import { HelicopterFlightPhysics } from './air/HelicopterFlightPhysics';
import { HelicopterCombatAi } from './air/HelicopterCombatAi';
import { LockSlot, LockSlotPool } from './LockSlotPool';

export type { AirFlightPhase, BossAttackPhase, AirUnit } from './air/AirCombatTypes';

export class AirCombatManager implements IResettable {
  private units: AirUnit[] = [];
  private readonly flightPhysics = new HelicopterFlightPhysics();
  private readonly combatAi = new HelicopterCombatAi();
  private seq = 0;
  private difficulty: Difficulty = 'normal';
  private readonly _muzzlePos = new THREE.Vector3();
  private readonly _hitscanPool: Array<{
    target: HitscanTarget;
    unit: AirUnit | null;
    cb: ((unit: AirUnit, killed: boolean) => void) | null;
  }> = [];
  private readonly _lockSlots = new LockSlotPool();
  private readonly _proxPool: Array<{ position: THREE.Vector3; radius: number }> = [];
  private readonly _blipPool: MiniMapBlip[] = [];
  private onObjectAddedToScene?: (obj: THREE.Object3D) => void;
  public rng: SimulationRng = new SimulationRng(42);

  constructor(
    private readonly scene: THREE.Scene,
    private readonly resourceManager: ResourceManager,
    private readonly vfx: VFXPool,
    private readonly audio: AudioManager,
    private readonly coordinator?: CombatEngagementCoordinator,
    private readonly ballistics?: BallisticSolver,
    private readonly telemetry?: CombatTelemetryRecorder,
    private readonly probeCounters?: SimulationProbeCounters
  ) {}

  setOnObjectAddedToScene(cb?: (obj: THREE.Object3D) => void): void {
    this.onObjectAddedToScene = cb;
  }

  setDifficulty(difficulty: Difficulty): void {
    this.difficulty = difficulty;
  }

  getUnits(): readonly AirUnit[] {
    return this.units;
  }

  /**
   * First live unit of any of the given types. Linear scan: air counts are single digits and the
   * marker tracker calls this every fixed tick, so it deliberately allocates nothing.
   */
  findLiveUnitByType(types: readonly AirUnitType[]): AirUnit | null {
    for (let i = 0; i < this.units.length; i++) {
      const unit = this.units[i];
      if (unit.alive && types.includes(unit.type)) return unit;
    }
    return null;
  }

  spawnUnit(
    type: AirUnitType,
    altitude: number,
    orbitRadius: number,
    startAngle: number,
    scope: ResourceScope
  ): void {
    const profile = AIR_FLIGHT_PROFILES[type];
    const rig = buildAirRig(type, scope, this.resourceManager);
    const effectiveRadius = Math.max(orbitRadius, profile.minTurnRadiusMeters * 0.75);
    const x = Math.cos(startAngle) * effectiveRadius;
    const z = Math.sin(startAngle) * effectiveRadius;
    const headingYaw = startAngle + Math.PI * 0.5;

    rig.root.position.set(x, altitude, z);
    this.scene.add(rig.root);
    this.onObjectAddedToScene?.(rig.root);
    this.resourceManager.register('object3d', scope, () => this.scene.remove(rig.root));

    const id = `air_${++this.seq}`;
    const squadId = 'squad_air_wing';
    this.coordinator?.registerUnit(id, squadId);

    const diffProf = DIFFICULTY_COMBAT_PROFILES[this.difficulty];
    const weaponProf = ENEMY_WEAPON_PROFILES.enemy_autocannon;

    const initialPhase: AirFlightPhase =
      type === 'fighter_jet' || type === 'transport'
        ? 'INBOUND_APPROACH'
        : type === 'attack_drone'
          ? 'CRUISE'
          : 'APPROACH';

    const initVel = new THREE.Vector3(
      Math.sin(headingYaw) * profile.initialSpeed,
      0,
      Math.cos(headingYaw) * profile.initialSpeed
    );

    const nextAngle = startAngle + 0.85;
    const wp = new THREE.Vector3(
      Math.cos(nextAngle) * effectiveRadius,
      altitude,
      Math.sin(nextAngle) * effectiveRadius
    );

    this.units.push({
      id,
      squadId,
      type,
      displayName: profile.displayName,
      profile,
      alive: true,
      crashing: false,
      health: profile.maxHealth,
      maxHealth: profile.maxHealth,
      altitude,
      orbitRadius: effectiveRadius,
      orbitAngle: startAngle,
      flightPhase: initialPhase,
      phaseTimerSec: 3.5,
      flightTimeSec: 0,
      position: new THREE.Vector3(x, altitude, z),
      velocity: initVel,
      waypoint: wp,
      headingYaw,
      rollBankRad: 0,
      pitchRad: 0,
      lastTurnRateDegPerSec: 0,
      lastAccelMag: 0,
      state: 'UNAWARE',
      hasLos: false,
      losBlockerId: null,
      losLostDurationSec: 0,
      obstructionStartSec: null,
      blockedShotAttempts: 0,
      lastLosRecoverySec: null,
      detectedPlayer: false,
      lastKnownPosition: null,
      lkpTimestampSec: -999,
      initialGraceTimerSec: diffProf.airInitialGraceSec + (this.seq % 3) * 0.65,
      reactionTimerSec: 0,
      fireTimer: 1.4 + (this.seq % 4) * 0.45,
      burstShotsRemaining: 0,
      burstShotIndex: 0,
      ammoInMag: weaponProf.magazineSize,
      magSize: weaponProf.magazineSize,
      isReloading: false,
      reloadTimerSec: 0,
      lastSpreadRad: weaponProf.baseSpreadRad,
      lastDamageDealt: 0,
      lastDamageTimeSec: null,
      crashTimer: 0,
      bossAttackPhase: 'PATROL',
      bossPhaseTimerSec: type === 'gunship' ? 6.5 : 8.0,
      bossSalvoShotsRemaining: 0,
      isVulnerable: false,
      meshRoot: rig.root,
      rotor: rig.rotor,
    });
  }

  spawnDynamicDrone(x: number, y: number, z: number, scope: ResourceScope): void {
    const angle = Math.atan2(z, x);
    this.spawnUnit('attack_drone', Math.max(10, y), Math.max(18, Math.hypot(x, z)), angle, scope);
    // Call-site counter for the gated E2E probe; one integer write, no allocation.
    if (this.probeCounters) this.probeCounters.droneSpawns++;
  }

  damageUnit(unit: AirUnit, damage: number, onAirKilled?: (u: AirUnit) => void): boolean {
    if (!unit.alive || unit.crashing) return false;
    const effectiveDamage = unit.isVulnerable ? damage * 1.45 : damage;
    unit.health -= effectiveDamage;
    if (unit.health <= 0) {
      const prevState = unit.state;
      unit.health = 0;
      unit.alive = false;
      unit.crashing = true;
      unit.state = 'DEAD';
      unit.crashTimer = 0;
      this.telemetry?.recordStateTransition(unit.id, unit.squadId, 'air', prevState, 'DEAD');
      this.coordinator?.notifyUnitDisabled(unit.id, unit.squadId, 'air', 'death');
      this.vfx.spawnExplosion(unit.position.x, unit.position.y, unit.position.z, 1.5);
      this.audio.playSpatial('explosion', unit.position.x, unit.position.y, unit.position.z, 8, 0.9);
      onAirKilled?.(unit);
      return true;
    }
    return false;
  }

  applyRadialExplosion(
    x: number,
    y: number,
    z: number,
    radius: number,
    damage: number,
    onAirKilled?: (u: AirUnit) => void
  ): void {
    for (const u of this.units) {
      if (!u.alive || u.crashing) continue;
      const dist = Math.hypot(u.position.x - x, u.position.y - y, u.position.z - z);
      if (dist <= radius + 3.2) {
        const falloff = computeRadialDamageFalloff(dist, radius, 3.5, 0.35);
        this.damageUnit(u, damage * falloff, onAirKilled);
      }
    }
  }

  fillHitscanTargets(
    out: HitscanTarget[],
    onAirHit: (unit: AirUnit, killed: boolean) => void
  ): void {
    let slotIdx = 0;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u.alive || u.crashing) continue;
      const hitRadius = u.type === 'attack_drone' ? 1.5 : u.type === 'gunship' ? 4.4 : 3.2;
      let slot = this._hitscanPool[slotIdx];
      if (!slot) {
        const newSlot: {
          target: HitscanTarget;
          unit: AirUnit | null;
          cb: ((unit: AirUnit, killed: boolean) => void) | null;
        } = {
          unit: null,
          cb: null,
          target: {
            id: u.id,
            kind: 'air',
            name: u.displayName,
            alive: true,
            position: u.position,
            hitRadius,
            onHit: (damage) => {
              const cur = newSlot.unit;
              if (!cur) return;
              const killed = this.damageUnit(cur, damage);
              newSlot.cb?.(cur, killed);
            },
          },
        };
        this._hitscanPool.push(newSlot);
        slot = newSlot;
      }
      slot.unit = u;
      slot.cb = onAirHit;
      slot.target.id = u.id;
      slot.target.name = u.displayName;
      slot.target.alive = u.alive;
      slot.target.position = u.position;
      slot.target.hitRadius = hitRadius;
      out.push(slot.target);
      slotIdx++;
    }
  }

  fillLockCandidates(out: LockSlot[]): void {
    this._lockSlots.beginFrame();
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u.alive || u.crashing) continue;
      out.push(this._lockSlots.slotFor(u.id, u.alive, u.position, u.displayName.toUpperCase()));
    }
    this._lockSlots.endFrame();
  }

  fillPositionsForProximity(out: Array<{ position: THREE.Vector3; radius: number }>): void {
    let slotIdx = 0;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u.alive || u.crashing) continue;
      const radius = u.type === 'attack_drone' ? 1.8 : 3.8;
      let slot = this._proxPool[slotIdx];
      if (!slot) {
        slot = { position: u.position, radius };
        this._proxPool.push(slot);
      } else {
        slot.position = u.position;
        slot.radius = radius;
      }
      out.push(slot);
      slotIdx++;
    }
  }

  getActiveBossInfo(context?: {
    playerPosition?: THREE.Vector3;
    isPrimaryObjective?: boolean;
    lockStatus?: 'none' | 'scanning' | 'acquiring' | 'locked';
  }): { label: string; healthPct: number; phaseLabel: string; isVulnerable: boolean } | null {
    const boss = this.units.find((u) => u.alive && !u.crashing && (u.type === 'gunship' || u.type === 'helicopter'));
    if (!boss) return null;

    if (context) {
      const nowSec = this.telemetry?.getElapsedSec() ?? 0;
      const damaged = boss.health < boss.maxHealth;
      const activelyAttackingPlayer =
        boss.lastDamageDealt > 0 &&
        boss.lastDamageTimeSec !== null &&
        nowSec - boss.lastDamageTimeSec <= 8;
      const lockedOn = context.lockStatus === 'acquiring' || context.lockStatus === 'locked';
      const primaryObj = Boolean(context.isPrimaryObjective);

      if (!damaged && !activelyAttackingPlayer && !lockedOn && !primaryObj) {
        return null;
      }
    }

    const phaseLabel =
      boss.bossAttackPhase === 'SALVO_TELEGRAPH'
        ? 'CHARGING SALVO — SEEK COVER'
        : boss.bossAttackPhase === 'ROCKET_SALVO'
          ? 'BARRAGE ACTIVE'
          : boss.bossAttackPhase === 'COOLING_VULNERABLE'
            ? 'TURBINE COOLING — 1.45× VULNERABLE'
            : 'AIRBORNE PATROL';

    return {
      label: boss.displayName.toUpperCase(),
      healthPct: boss.health / boss.maxHealth,
      phaseLabel,
      isVulnerable: boss.isVulnerable,
    };
  }

  getActiveBossThreatWarning(player: PlayerController): {
    kind: 'rocket';
    label: string;
    progress: number;
    angleRad: number;
  } | null {
    const boss = this.units.find(
      (u) =>
        u.alive &&
        !u.crashing &&
        (u.type === 'gunship' || u.type === 'helicopter') &&
        u.bossAttackPhase === 'SALVO_TELEGRAPH'
    );
    if (!boss) return null;
    const progress = Math.min(1, Math.max(0, 1 - boss.bossPhaseTimerSec / 2.2));
    return {
      kind: 'rocket',
      label: `${boss.displayName.toUpperCase()} SALVO LOCK — TAKE COVER`,
      progress: Number(progress.toFixed(2)),
      angleRad: player.computeRelativeThreatAngle(boss.position.x, boss.position.z),
    };
  }

  fillMiniMapBlips(out: MiniMapBlip[]): void {
    let slotIdx = 0;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u.alive) continue;
      let slot = this._blipPool[slotIdx];
      if (!slot) {
        slot = { id: u.id, x: u.position.x, z: u.position.z, kind: 'air' };
        this._blipPool.push(slot);
      } else {
        slot.id = u.id;
        slot.x = u.position.x;
        slot.z = u.position.z;
        slot.kind = 'air';
      }
      out.push(slot);
      slotIdx++;
    }
  }

  update(rawDt: number, player: PlayerController, collision?: CollisionWorld): void {
    const dt = Math.min(rawDt, 0.05);
    const nowSec = this.telemetry?.getElapsedSec() ?? 0;

    for (const u of this.units) {
      if (u.rotor) {
        u.rotor.rotation.y += dt * (u.crashing ? 6 : 24);
      }

      if (u.crashing) {
        u.crashTimer += dt;
        u.velocity.y -= 13.5 * dt;
        u.position.addScaledVector(u.velocity, dt);
        u.meshRoot.position.copy(u.position);
        u.meshRoot.rotation.z += dt * 2.2;
        u.meshRoot.rotation.x += dt * 1.4;
        const crashFloorY = collision
          ? Math.max(0.5, collision.getMaxObstacleHeightInArea(u.position.x, u.position.z, 2.2) + 0.5)
          : 0.5;
        if (u.position.y <= crashFloorY) {
          u.crashing = false;
          u.meshRoot.visible = false;
          this.vfx.spawnExplosion(u.position.x, crashFloorY, u.position.z, 2.0);
        }
        continue;
      }

      if (!u.alive) continue;

      u.flightTimeSec += dt;
      this.flightPhysics.stepKinematics(u, dt, player, this.rng, collision);

      this.combatAi.stepCombat(
        u,
        dt,
        nowSec,
        this.difficulty,
        player,
        this.audio,
        collision,
        this.ballistics,
        this.coordinator,
        this.telemetry
      );
    }
  }

  getFlightTelemetrySamples(): FlightTelemetrySample[] {
    const samples: FlightTelemetrySample[] = [];
    for (const u of this.units) {
      if (!u.alive || u.crashing) continue;
      const speed = u.velocity.length();
      const inv = speed > 0.001 ? 1 / speed : 0;
      const speedOutlier = speed > u.profile.maxSpeed * 1.06;
      if (speedOutlier) {
        this.telemetry?.recordSpeedOutlier();
      }
      samples.push({
        id: u.id,
        domain: 'aircraft',
        category: u.type,
        x: Number(u.position.x.toFixed(1)),
        y: Number(u.position.y.toFixed(1)),
        z: Number(u.position.z.toFixed(1)),
        speed: Number(speed.toFixed(2)),
        acceleration: Number(u.lastAccelMag.toFixed(1)),
        maxSpeed: u.profile.maxSpeed,
        dirX: Number((speed > 0.001 ? u.velocity.x * inv : Math.sin(u.headingYaw)).toFixed(2)),
        dirY: Number((speed > 0.001 ? u.velocity.y * inv : 0).toFixed(2)),
        dirZ: Number((speed > 0.001 ? u.velocity.z * inv : Math.cos(u.headingYaw)).toFixed(2)),
        turnRateDegPerSec: Number(u.lastTurnRateDegPerSec.toFixed(1)),
        maxTurnRateDegPerSec: u.profile.maxTurnRateDegPerSec,
        flightTimeSec: Number(u.flightTimeSec.toFixed(2)),
        remainingLifeSec: null,
        trackingState: u.detectedPlayer ? 'ENGAGED' : 'PATROL',
        timeToImpactSec: null,
        stateLabel: u.flightPhase,
        speedOutlier,
      });
    }
    return samples;
  }

  getDebugInspectorRows(player: PlayerController): EnemyDebugInspectorRow[] {
    const nowSec = this.telemetry?.getElapsedSec() ?? 0;
    const rows: EnemyDebugInspectorRow[] = [];

    for (const u of this.units) {
      if (!u.alive || u.crashing || u.type === 'transport') continue;
      const dist = u.position.distanceTo(player.position);
      const lease = this.coordinator?.getUnitLease(u.id) ?? null;
      const waiting = this.coordinator?.isUnitWaiting(u.id) ?? false;
      const stats = this.telemetry?.getEnemyStats(u.id) ?? { damage: 0, hits: 0, shots: 0 };

      rows.push({
        id: u.id,
        displayName: u.displayName,
        squadId: u.squadId,
        domain: 'air',
        role: 'air_strike',
        state: u.state,
        detectedPlayer: u.detectedPlayer,
        hasLos: u.hasLos,
        losBlockerId: u.losBlockerId,
        distanceMeters: Number(dist.toFixed(1)),
        x: Number(u.position.x.toFixed(1)),
        y: Number(u.position.y.toFixed(1)),
        z: Number(u.position.z.toFixed(1)),
        yaw: u.headingYaw,
        fovDeg: 120,
        detectionRange: 115,
        hearingRange: 0,
        lkpX: u.lastKnownPosition ? Number(u.lastKnownPosition.x.toFixed(1)) : null,
        lkpY: u.lastKnownPosition ? Number(u.lastKnownPosition.y.toFixed(1)) : null,
        lkpZ: u.lastKnownPosition ? Number(u.lastKnownPosition.z.toFixed(1)) : null,
        lkpAgeSec: u.lastKnownPosition ? Number(Math.max(0, nowSec - u.lkpTimestampSec).toFixed(1)) : 0,
        reactionTimerSec: Number(Math.max(u.initialGraceTimerSec, u.reactionTimerSec).toFixed(2)),
        fireCooldownSec: Number(u.fireTimer.toFixed(2)),
        ammoInMag: u.ammoInMag,
        magSize: u.magSize,
        isReloading: u.isReloading,
        currentSpreadDeg: formatSpreadDeg(u.lastSpreadRad),
        accuracyPct: stats.shots > 0 ? Number(((stats.hits / stats.shots) * 100).toFixed(0)) : 50,
        tokenStatus: lease ? lease.kind : waiting ? 'WAITING' : 'NONE',
        allowedToFire: Boolean(lease) && u.hasLos && !u.isReloading,
        blockedByCover: !u.hasLos && u.losBlockerId !== null,
        shotsFired: stats.shots,
        shotsHit: stats.hits,
        totalDamageDealt: Number(stats.damage.toFixed(1)),
        lastDamageAmount: Number(u.lastDamageDealt.toFixed(1)),
        lastDamageTimeSec: u.lastDamageTimeSec !== null ? Number(u.lastDamageTimeSec.toFixed(1)) : null,
        obstructionDurationSec:
          u.obstructionStartSec !== null ? Number(Math.max(0, nowSec - u.obstructionStartSec).toFixed(2)) : 0,
        blockedShotAttempts: u.blockedShotAttempts,
        lastLosRecoverySec: u.lastLosRecoverySec,
      });
    }

    return rows;
  }

  hasAnyUnitWithLos(): boolean {
    for (const u of this.units) {
      if (u.alive && !u.crashing && u.hasLos) return true;
    }
    return false;
  }

  clear(): void {
    this.units = [];
    // Per-mission counter, not application state: `seq` also seeds each unit's initial grace timer
    // and fire timer, so leaving it monotonic made a second deployment's aircraft open fire on a
    // different schedule than the first for the same mission and seed.
    this.seq = 0;
    for (let i = 0; i < this._hitscanPool.length; i++) {
      this._hitscanPool[i].unit = null;
      this._hitscanPool[i].cb = null;
      this._hitscanPool[i].target.alive = false;
      this._hitscanPool[i].target.position = this._muzzlePos;
    }
    this._lockSlots.clear();
    this._proxPool.length = 0;
    this._blipPool.length = 0;
  }

  public reset(): void {
    this.clear();
  }

  getPhysicsInspectorRows(): PhysicsBodyInspectorRow[] {
    const out: PhysicsBodyInspectorRow[] = [];
    for (const u of this.units) {
      if (!u.alive && !u.crashing) continue;
      const spd = u.velocity.length();
      const r = u.type === 'attack_drone' ? 1.5 : u.type === 'gunship' ? 4.4 : 3.2;
      out.push({
        id: u.id,
        entityType: 'aircraft',
        classification: 'kinematic',
        shape: 'sphere',
        dimensions: `r=${r}m`,
        x: Number(u.position.x.toFixed(2)),
        y: Number(u.position.y.toFixed(2)),
        z: Number(u.position.z.toFixed(2)),
        yaw: Number(u.meshRoot.rotation.y.toFixed(2)),
        vx: Number(u.velocity.x.toFixed(2)),
        vy: Number(u.velocity.y.toFixed(2)),
        vz: Number(u.velocity.z.toFixed(2)),
        ax: 0,
        ay: 0,
        az: 0,
        speed: Number(spd.toFixed(2)),
        massKg: u.type === 'attack_drone' ? 140 : 4200,
        layer: COLLISION_LAYER.ENEMY,
        layerLabel: formatCollisionLayer(COLLISION_LAYER.ENEMY),
        mask: COLLISION_LAYER.WORLD | COLLISION_LAYER.PROJECTILE,
        maskLabel: formatCollisionLayer(COLLISION_LAYER.WORLD | COLLISION_LAYER.PROJECTILE),
        physicalState: 'HOVERING',
        lastCollisionId: null,
        lastNormalX: 0,
        lastNormalY: 1,
        lastNormalZ: 0,
        contactCount: 0,
      });
    }
    return out;
  }
}
