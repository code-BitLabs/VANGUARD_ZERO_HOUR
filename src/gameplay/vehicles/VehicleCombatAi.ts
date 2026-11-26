import * as THREE from 'three';
import {
  AUTHORITATIVE_COMBAT_CONFIG,
  DIFFICULTY_COMBAT_PROFILES,
  ENEMY_WEAPON_PROFILES,
} from '@/src/schemas/combat.schema';
import { normalizeAngleRad } from './VehicleAirCombatHelpers';
import { stepRangedCombatantCycle } from '@/src/gameplay/combat/RangedCombatCycle';
import type { CollisionWorld } from '@/src/physics/CollisionWorld';
import type { PlayerController } from '@/src/gameplay/player/PlayerController';
import type { BallisticSolver } from '@/src/gameplay/combat/BallisticSolver';
import type { CombatEngagementCoordinator } from '@/src/gameplay/combat/CombatEngagementCoordinator';
import type { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import type { AudioManager } from '@/src/audio/AudioManager';
import type { Difficulty } from '@/src/schemas/common.schema';
import type { VehicleEntity } from './VehicleTypes';

export class VehicleCombatAi {
  private readonly muzzlePos = new THREE.Vector3();

  stepHostileConvoyAndCombat(
    v: VehicleEntity,
    dt: number,
    nowSec: number,
    difficulty: Difficulty,
    roadWaypoints: THREE.Vector3[],
    player: PlayerController,
    collision: CollisionWorld,
    ballistics: BallisticSolver | null,
    coordinator: CombatEngagementCoordinator | null,
    telemetry: CombatTelemetryRecorder | null,
    audio: AudioManager,
    syncVehicleCollider: (v: VehicleEntity, collision: CollisionWorld) => void,
    updateVehicleSuspension: (v: VehicleEntity, dt: number, collision: CollisionWorld, netLongitudinal: number, impulse: number) => void
  ): void {
    const diffProf = DIFFICULTY_COMBAT_PROFILES[difficulty];
    const halfW = v.halfWidth;
    const halfL = v.halfLength;

    if (v.initialGraceTimerSec > 0) {
      v.initialGraceTimerSec = Math.max(0, v.initialGraceTimerSec - dt);
    }

    if (roadWaypoints.length > 0) {
      // Initialize staggered nearest waypoint along forward lane on first tick
      if (v.waypointIndex < 0) {
        let bestIdx = 0;
        let bestScore = Infinity;
        const fwdX = -Math.sin(v.yaw);
        const fwdZ = -Math.cos(v.yaw);
        for (let wi = 0; wi < roadWaypoints.length; wi++) {
          const cand = roadWaypoints[wi];
          const cdx = cand.x - v.position.x;
          const cdz = cand.z - v.position.z;
          const cDist = Math.hypot(cdx, cdz);
          if (cDist < 4) continue;
          const dot = (cdx * fwdX + cdz * fwdZ) / cDist;
          const score = cDist + (dot < 0 ? 35 : 0);
          if (score < bestScore) {
            bestScore = score;
            bestIdx = wi;
          }
        }
        v.waypointIndex = bestIdx;
      }

      const wp = roadWaypoints[v.waypointIndex % roadWaypoints.length];
      const dx = wp.x - v.position.x;
      const dz = wp.z - v.position.z;
      const distWp = Math.hypot(dx, dz);
      if (distWp < 6.5) {
        v.waypointIndex = (v.waypointIndex + 1) % roadWaypoints.length;
        v.stuckTimerSec = 0;
      } else {
        let desiredSpeed = v.maxSpeed;
        let targetYaw = Math.atan2(-dx, -dz);

        if (v.avoidanceTimerSec > 0) {
          v.avoidanceTimerSec = Math.max(0, v.avoidanceTimerSec - dt);
          // Reverse slightly then steer around the obstacle
          if (v.avoidanceTimerSec > 0.45) {
            desiredSpeed = -5.0;
            v.yaw += v.avoidanceSteerDir * 1.45 * dt;
          } else {
            targetYaw = v.yaw + v.avoidanceSteerDir * 0.75;
            desiredSpeed = v.maxSpeed * 0.65;
          }
        }

        const yawDiff = normalizeAngleRad(targetYaw - v.yaw);
        if (v.avoidanceTimerSec <= 0.45) {
          const yawStep = THREE.MathUtils.clamp(yawDiff, -2.4 * dt, 2.4 * dt);
          v.steerAngle = THREE.MathUtils.clamp(-yawDiff * 0.45, -0.5, 0.5);
          v.yaw += yawStep;
        }
        v.speed = THREE.MathUtils.lerp(v.speed, desiredSpeed, Math.min(1, dt * 4.5));
        const moveRes = collision.resolveVehicleMovement(
          v.position,
          v.yaw,
          v.speed,
          halfW,
          halfL,
          dt,
          v.id,
          v.collider.id
        );
        v.speed = moveRes.newSpeed;
        v.yaw = moveRes.newYaw;
        v.lastColliderHit = moveRes.lastBlockerId;
        v.activeContacts = moveRes.hitObstacle ? 1 : 0;

        if (moveRes.hitObstacle && Math.abs(moveRes.newSpeed) < 2.2) {
          v.stuckTimerSec += dt;
          if (v.stuckTimerSec >= 0.65 && v.avoidanceTimerSec <= 0) {
            v.stuckTimerSec = 0;
            v.avoidanceTimerSec = 0.85;
            v.avoidanceSteerDir = -v.avoidanceSteerDir;
            v.waypointIndex = (v.waypointIndex + 1) % roadWaypoints.length;
          }
        } else {
          v.stuckTimerSec = Math.max(0, v.stuckTimerSec - dt * 0.5);
        }

        syncVehicleCollider(v, collision);
      }
      updateVehicleSuspension(v, dt, collision, 0.35, 0);
    }

    if (!ballistics) {
      v.turretFireCooldown = Math.max(0, v.turretFireCooldown - dt);
      if (v.isReloading) {
        v.reloadTimerSec -= dt;
        if (v.reloadTimerSec <= 0) {
          v.isReloading = false;
          v.ammoInMag = v.magSize;
        }
      }
    }

    if (v.initialGraceTimerSec > 0) {
      return;
    }

    // Hostile turret perception, global lease check & physical spread raycast
    const dPlayer = v.position.distanceTo(player.position);
    const weaponClass = v.type === 'enemy_apc' ? 'enemy_autocannon' : 'enemy_lmg';
    const weaponProf = ENEMY_WEAPON_PROFILES[weaponClass];

    let rawLos = false;
    let exposedTargetPoint = player.position;
    let blockerId: string | null = null;

    if (player.alive && dPlayer < 68 && ballistics) {
      const losRes = ballistics.checkLineOfSight(
        v.position.x,
        v.position.y + 2.45,
        v.position.z,
        player,
        collision,
        68,
        v.collider.id
      );
      rawLos = losRes.visible;
      exposedTargetPoint = losRes.exposedPoint;
      blockerId = losRes.blockerId;
    }

    const prevLos = v.hasLos;
    const prevState = v.state;
    v.hasLos = rawLos;
    v.losBlockerId = blockerId;

    if (rawLos) {
      if (!prevLos && v.obstructionStartSec !== null) {
        const recovSec = Number(Math.max(0, nowSec - v.obstructionStartSec).toFixed(2));
        v.lastLosRecoverySec = recovSec;
        v.obstructionStartSec = null;
        if (recovSec > 0.05) {
          telemetry?.recordEvent(
            'ALERT_STATE',
            v.id,
            v.squadId,
            'vehicle',
            `${v.displayName} recovered LOS after ${recovSec.toFixed(2)}s`
          );
        }
      }
      v.losLostDurationSec = 0;
      if (!v.lastKnownPosition) v.lastKnownPosition = new THREE.Vector3();
      v.lastKnownPosition.copy(exposedTargetPoint);
      v.lkpTimestampSec = nowSec;
      if (!v.detectedPlayer) {
        v.detectedPlayer = true;
        telemetry?.recordEvent(
          'DETECTED',
          v.id,
          v.squadId,
          'vehicle',
          `${v.displayName} turret acquired player at ${dPlayer.toFixed(0)}m`
        );
      }
      if (v.state === 'UNAWARE' || v.state === 'SEARCHING') {
        v.state = 'ALERTED';
        v.reactionTimerSec = diffProf.reactionDelayBaseSec + 0.2;
      }
    } else {
      v.losLostDurationSec += dt;
      if (prevLos) {
        v.obstructionStartSec = nowSec;
        telemetry?.recordEvent(
          'LOST_LOS',
          v.id,
          v.squadId,
          'vehicle',
          `${v.displayName} lost visual contact (blocked by ${blockerId ?? 'cover'})`
        );
      }
      if (v.state === 'ENGAGING' || v.state === 'ALERTED') {
        if (v.losLostDurationSec >= AUTHORITATIVE_COMBAT_CONFIG.losGraceSec) {
          coordinator?.releaseLease(v.id, 'vehicle_lost_los');
          v.state = 'SEARCHING';
        }
      }
    }

    if (v.state === 'ALERTED') {
      v.reactionTimerSec = Math.max(0, v.reactionTimerSec - dt);
      if (v.reactionTimerSec <= 0 && rawLos) {
        const granted =
          coordinator?.requestLease({
            unitId: v.id,
            squadId: v.squadId,
            domain: 'vehicle',
            role: 'vehicle_turret',
            kind: 'DIRECT',
            distanceMeters: dPlayer,
            hasLos: true,
            isWeaponReady: !v.isReloading,
          }) ?? true;
        if (granted) {
          v.state = 'ENGAGING';
        }
      }
    }

    if (v.state !== prevState) {
      telemetry?.recordStateTransition(v.id, v.squadId, 'vehicle', prevState, v.state);
    }

    const lease = coordinator?.getUnitLease(v.id);
    const allowedToFire =
      v.state === 'ENGAGING' &&
      rawLos &&
      !v.isReloading &&
      player.alive &&
      (Boolean(lease) || !coordinator);

    if (
      v.state === 'ENGAGING' &&
      !rawLos &&
      !v.isReloading &&
      player.alive &&
      v.turretFireCooldown <= 0
    ) {
      v.blockedShotAttempts++;
      v.turretFireCooldown = 0.25;
      telemetry?.recordEvent(
        'SHOT_BLOCKED_COVER',
        v.id,
        v.squadId,
        'vehicle',
        `${v.displayName} shot blocked during grace (blocker=${blockerId ?? 'cover'})`
      );
    }

    if (ballistics) {
      const combatant = {
        id: v.id,
        squadId: v.squadId,
        domain: 'vehicle' as const,
        ammoInMag: v.ammoInMag,
        magSize: v.magSize,
        fireTimer: v.turretFireCooldown,
        burstShotsRemaining: v.burstShotsRemaining,
        burstShotIndex: v.burstShotIndex,
        isReloading: v.isReloading,
        reloadTimerSec: v.reloadTimerSec,
      };

      stepRangedCombatantCycle({
        combatant,
        dt,
        rpm: Math.round(60 / weaponProf.shotIntervalSec),
        burstSize: 4,
        burstPauseSec: v.type === 'enemy_apc' ? 1.45 : 1.75,
        burstPauseMultiplier: diffProf.burstPauseMultiplier,
        canFireCondition: allowedToFire,
        onFireShot: (burstIdx) => {
          this.muzzlePos.set(v.position.x, v.position.y + 2.45, v.position.z);
          const shotRes = ballistics.fireWeaponRay(
            {
              unitId: v.id,
              squadId: v.squadId,
              domain: 'vehicle',
              weaponClass,
              muzzleOrigin: this.muzzlePos,
              aimTarget: exposedTargetPoint,
              distanceMeters: dPlayer,
              unitAccuracy: v.type === 'enemy_apc' ? 0.56 : 0.48,
              isMoving: v.speed > 1.0,
              aimDurationSec: 0.4,
              burstShotIndex: burstIdx,
              isSuppressedOrStaggered: false,
              isSuppressionFire: false,
              difficultyProfile: diffProf,
              ignoreColliderId: v.collider.id,
              attackerArchetype: v.type,
              attackerName: v.displayName,
            },
            player,
            collision
          );

          audio.playSpatial('shot_lmg', v.position.x, v.position.y + 2, v.position.z, 5, 0.48);
          v.lastSpreadRad = shotRes.spreadRad;
          if (shotRes.hitPlayer && shotRes.damageApplied > 0) {
            v.lastDamageDealt = shotRes.damageApplied;
            v.lastDamageTimeSec = nowSec;
          }
        },
        onBurstComplete: () => {
          coordinator?.releaseLease(v.id, 'vehicle_burst_complete', true);
          const beforeCooldown = v.state;
          v.state = 'ALERTED';
          v.reactionTimerSec = 0.55;
          telemetry?.recordStateTransition(v.id, v.squadId, 'vehicle', beforeCooldown, 'ALERTED');
        },
        onReloadStart: () => {
          v.reloadTimerSec = weaponProf.reloadDurationSec;
          coordinator?.releaseLease(v.id, 'vehicle_reload');
        },
      });

      v.ammoInMag = combatant.ammoInMag;
      v.burstShotsRemaining = combatant.burstShotsRemaining;
      v.burstShotIndex = combatant.burstShotIndex;
      v.isReloading = combatant.isReloading;
      v.reloadTimerSec = combatant.reloadTimerSec;
      v.turretFireCooldown = combatant.fireTimer;
    }
  }
}
