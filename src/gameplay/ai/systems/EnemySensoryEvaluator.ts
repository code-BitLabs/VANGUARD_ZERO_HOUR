import * as THREE from 'three';
import { EnemyUnit } from '@/src/gameplay/ai/EnemyTypes';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { BallisticSolver } from '@/src/gameplay/combat/BallisticSolver';
import { computeActiveFovDeg, isWithinVisionCone } from '@/src/gameplay/ai/EnemyPerceptionSystem';
import { ENEMY_BY_ARCHETYPE } from '@/src/data/enemies';
import { CombatEngagementCoordinator } from '@/src/gameplay/combat/CombatEngagementCoordinator';
import { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';

export interface EnemySensoryOutput {
  rawLos: boolean;
  blockerId: string | null;
  exposedTargetPoint: THREE.Vector3;
  heardPlayer: boolean;
  closeProximitySense: boolean;
  sharedSighting: { position: THREE.Vector3; ageSec: number } | null;
  lkpAgeSec: number;
}

export class EnemySensoryEvaluator {
  public evaluateSensory(
    u: EnemyUnit,
    cfg: (typeof ENEMY_BY_ARCHETYPE)[EnemyUnit['archetype']],
    dt: number,
    dist: number,
    collision: CollisionWorld,
    player: PlayerController,
    ballistics: BallisticSolver | null,
    nowSec: number,
    detailedTelemetryActive: boolean,
    coordinator: CombatEngagementCoordinator | undefined,
    telemetry: CombatTelemetryRecorder | null
  ): EnemySensoryOutput {
    const sq = coordinator?.getOrCreateSquad(u.squadId);

    // 1. Vision Cone & 5-Point Physical LOS Check
    const activeFovDeg = computeActiveFovDeg(u.state, dist);
    const withinVisionCone = isWithinVisionCone(
      u.position.x,
      u.position.z,
      u.yaw,
      player.position.x,
      player.position.z,
      player.alive,
      dist,
      cfg.detectionRange,
      activeFovDeg
    );

    let rawLos = u.hasLos;
    let exposedTargetPoint = u.lastExposedPoint ?? player.position;
    let blockerId: string | null = u.losBlockerId;

    u.losProbeCooldownSec = Math.max(0, (u.losProbeCooldownSec ?? 0) - dt);
    u.outOfFovProbeCooldownSec = Math.max(0, (u.outOfFovProbeCooldownSec ?? 0) - dt);

    if (withinVisionCone && ballistics) {
      if (u.losProbeCooldownSec <= 0) {
        const losRes = ballistics.checkLineOfSight(
          u.position.x,
          u.position.y + 1.56,
          u.position.z,
          player,
          collision,
          cfg.detectionRange
        );
        rawLos = losRes.visible;
        if (!u.lastExposedPoint) u.lastExposedPoint = new THREE.Vector3();
        u.lastExposedPoint.copy(losRes.exposedPoint);
        exposedTargetPoint = u.lastExposedPoint;
        blockerId = losRes.blockerId;
        const activeCombatProbe =
          (u.state === 'ENGAGING' || u.state === 'ALERTED' || u.state === 'SUPPRESSING') &&
          dist < 42;
        u.losProbeCooldownSec = activeCombatProbe ? 0.048 : 0.11;
      }
    } else {
      rawLos = false;
      if (
        detailedTelemetryActive &&
        player.alive &&
        dist <= cfg.detectionRange &&
        ballistics
      ) {
        if (u.outOfFovProbeCooldownSec <= 0) {
          const losRes = ballistics.checkLineOfSight(
            u.position.x,
            u.position.y + 1.56,
            u.position.z,
            player,
            collision,
            cfg.detectionRange
          );
          blockerId = losRes.blockerId;
          u.outOfFovProbeCooldownSec = 0.25;
        }
      } else {
        blockerId = null;
      }
    }

    const prevLos = u.hasLos;
    u.hasLos = rawLos;
    u.losBlockerId = blockerId;

    if (rawLos) {
      if (!prevLos && u.obstructionStartSec !== null) {
        const recovSec = Number(Math.max(0, nowSec - u.obstructionStartSec).toFixed(2));
        u.lastLosRecoverySec = recovSec;
        u.obstructionStartSec = null;
        if (recovSec > 0.05) {
          telemetry?.recordEvent(
            'ALERT_STATE',
            u.id,
            u.squadId,
            'ground',
            `${u.id} recovered LOS after ${recovSec.toFixed(2)}s`
          );
        }
      }
      u.losLostDurationSec = 0;
      if (!u.lastKnownPosition) u.lastKnownPosition = new THREE.Vector3();
      u.lastKnownPosition.copy(exposedTargetPoint);
      u.lkpTimestampSec = nowSec;
      sq?.reportSighting(exposedTargetPoint.x, exposedTargetPoint.y, exposedTargetPoint.z, nowSec);

      if (!u.detectedPlayer) {
        u.detectedPlayer = true;
        telemetry?.recordEvent(
          'DETECTED',
          u.id,
          u.squadId,
          'ground',
          `${u.id} (${u.role}) visually acquired player at ${dist.toFixed(1)}m`
        );
      }
    } else {
      u.losLostDurationSec += dt;
      if (prevLos) {
        u.obstructionStartSec = nowSec;
        telemetry?.recordEvent(
          'LOST_LOS',
          u.id,
          u.squadId,
          'ground',
          `${u.id} lost visual contact (blocked by ${blockerId ?? 'cover/fov'})`
        );
      }
    }

    // 2. Acoustic Hearing, Close-Proximity Spatial Sense & Squad Radio Sighting Check
    const acousticRadius = player.getActiveAcousticRadius(nowSec);
    const playerMoveSpeedSq =
      player.velocity.x * player.velocity.x + player.velocity.z * player.velocity.z;
    const closeProximitySense =
      player.alive &&
      dist <= 5.5 &&
      Math.abs(player.position.y - u.position.y) < 3.2 &&
      (dist <= 3.0 || playerMoveSpeedSq > 0.36 || !player.grounded);
    const heardPlayer =
      (player.alive && acousticRadius > 0 && dist <= acousticRadius) || closeProximitySense;
    if (heardPlayer && !rawLos) {
      if (!u.lastKnownPosition) u.lastKnownPosition = new THREE.Vector3();
      u.lastKnownPosition.set(player.position.x, player.position.y + 1.0, player.position.z);
      u.lkpTimestampSec = nowSec;
      if (closeProximitySense) {
        u.initialGraceTimerSec = 0;
      }
    }

    const sharedSighting = sq?.getSharedSighting(nowSec) ?? null;
    if (
      !rawLos &&
      sharedSighting &&
      (!u.lastKnownPosition || sharedSighting.ageSec < nowSec - u.lkpTimestampSec)
    ) {
      if (!u.lastKnownPosition) u.lastKnownPosition = new THREE.Vector3();
      u.lastKnownPosition.copy(sharedSighting.position);
      u.lkpTimestampSec = nowSec - sharedSighting.ageSec;
    }

    const lkpAgeSec = u.lastKnownPosition ? Math.max(0, nowSec - u.lkpTimestampSec) : 999;

    return {
      rawLos,
      blockerId,
      exposedTargetPoint,
      heardPlayer,
      closeProximitySense,
      sharedSighting,
      lkpAgeSec,
    };
  }
}
