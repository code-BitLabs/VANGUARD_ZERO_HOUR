import * as THREE from 'three';
import {
  AUTHORITATIVE_COMBAT_CONFIG,
  DIFFICULTY_COMBAT_PROFILES,
  ENEMY_WEAPON_PROFILES,
} from '@/src/schemas/combat.schema';
import type { CollisionWorld } from '@/src/physics/CollisionWorld';
import type { PlayerController } from '@/src/gameplay/player/PlayerController';
import type { BallisticSolver } from '@/src/gameplay/combat/BallisticSolver';
import type { CombatEngagementCoordinator } from '@/src/gameplay/combat/CombatEngagementCoordinator';
import type { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import type { AudioManager } from '@/src/audio/AudioManager';
import type { Difficulty } from '@/src/schemas/common.schema';
import type { AirUnit } from './AirCombatTypes';

export class HelicopterCombatAi {
  private readonly muzzlePos = new THREE.Vector3();

  stepCombat(
    u: AirUnit,
    dt: number,
    nowSec: number,
    difficulty: Difficulty,
    player: PlayerController,
    audio: AudioManager,
    collision?: CollisionWorld,
    ballistics?: BallisticSolver,
    coordinator?: CombatEngagementCoordinator,
    telemetry?: CombatTelemetryRecorder
  ): void {
    const diffProf = DIFFICULTY_COMBAT_PROFILES[difficulty];
    const weaponProf = ENEMY_WEAPON_PROFILES.enemy_autocannon;

    if (u.type === 'transport') return;

    // Respect initial air reconnaissance grace timer so aircraft never shred the player at t = 0
    if (u.initialGraceTimerSec > 0) {
      u.initialGraceTimerSec = Math.max(0, u.initialGraceTimerSec - dt);
      return;
    }

    if (u.isReloading) {
      u.reloadTimerSec -= dt;
      if (u.reloadTimerSec <= 0) {
        u.isReloading = false;
        u.ammoInMag = u.magSize;
      }
    }

    const dist = u.position.distanceTo(player.position);
    let rawLos = false;
    let exposedTargetPoint = player.position;
    let blockerId: string | null = null;

    if (player.alive && dist <= 115 && collision && ballistics) {
      const losRes = ballistics.checkLineOfSight(
        u.position.x,
        u.position.y - 0.6,
        u.position.z,
        player,
        collision,
        115
      );
      rawLos = losRes.visible;
      exposedTargetPoint = losRes.exposedPoint;
      blockerId = losRes.blockerId;
    } else if (player.alive && dist <= 115 && !collision) {
      rawLos = true;
    }

    const prevLos = u.hasLos;
    const prevState = u.state;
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
            'air',
            `${u.displayName} recovered LOS after ${recovSec.toFixed(2)}s`
          );
        }
      }
      u.losLostDurationSec = 0;
      if (!u.lastKnownPosition) u.lastKnownPosition = new THREE.Vector3();
      u.lastKnownPosition.copy(exposedTargetPoint);
      u.lkpTimestampSec = nowSec;
      if (!u.detectedPlayer) {
        u.detectedPlayer = true;
        telemetry?.recordEvent(
          'DETECTED',
          u.id,
          u.squadId,
          'air',
          `${u.displayName} acquired visual on player at ${dist.toFixed(0)}m`
        );
      }
      if (u.state === 'UNAWARE' || u.state === 'SEARCHING') {
        u.state = 'ALERTED';
        u.reactionTimerSec = diffProf.reactionDelayBaseSec + 0.25;
      }
    } else {
      u.losLostDurationSec += dt;
      if (prevLos) {
        u.obstructionStartSec = nowSec;
        telemetry?.recordEvent(
          'LOST_LOS',
          u.id,
          u.squadId,
          'air',
          `${u.displayName} lost visual contact (blocked by ${blockerId ?? 'cover'})`
        );
      }
      if (u.state === 'ENGAGING' || u.state === 'ALERTED') {
        if (u.losLostDurationSec >= AUTHORITATIVE_COMBAT_CONFIG.losGraceSec) {
          coordinator?.releaseLease(u.id, 'air_lost_los');
          u.state = 'SEARCHING';
        }
      }
    }

    if (u.state === 'ALERTED') {
      u.reactionTimerSec = Math.max(0, u.reactionTimerSec - dt);
      if (u.reactionTimerSec <= 0 && rawLos) {
        const leaseKind = u.type === 'gunship' ? 'HEAVY' : 'DIRECT';
        const granted =
          coordinator?.requestLease({
            unitId: u.id,
            squadId: u.squadId,
            domain: 'air',
            role: 'air_strike',
            kind: leaseKind,
            distanceMeters: dist,
            hasLos: true,
            isWeaponReady: !u.isReloading,
          }) ?? true;
        if (granted) {
          u.state = 'ENGAGING';
        }
      }
    }

    if (u.state !== prevState) {
      telemetry?.recordStateTransition(u.id, u.squadId, 'air', prevState, u.state);
    }

    // Boss attack phase state machine for heavy rotorcraft (PATROL -> SALVO_TELEGRAPH -> ROCKET_SALVO -> COOLING_VULNERABLE)
    if ((u.type === 'gunship' || u.type === 'helicopter') && u.detectedPlayer && player.alive) {
      u.bossPhaseTimerSec = Math.max(0, u.bossPhaseTimerSec - dt);
      if (u.bossAttackPhase === 'PATROL') {
        u.isVulnerable = false;
        if (u.bossPhaseTimerSec <= 0 && rawLos && dist <= 95) {
          u.bossAttackPhase = 'SALVO_TELEGRAPH';
          u.bossPhaseTimerSec = 2.2;
          audio.playSpatial('lock_beep', u.position.x, u.position.y, u.position.z, 7, 0.7);
        }
      } else if (u.bossAttackPhase === 'SALVO_TELEGRAPH') {
        u.isVulnerable = false;
        if (u.bossPhaseTimerSec <= 0) {
          u.bossAttackPhase = 'ROCKET_SALVO';
          u.bossPhaseTimerSec = 2.6;
          u.bossSalvoShotsRemaining = u.type === 'gunship' ? 5 : 3;
          u.fireTimer = 0.08;
        }
      } else if (u.bossAttackPhase === 'ROCKET_SALVO') {
        u.isVulnerable = false;
        if (u.bossPhaseTimerSec <= 0 || u.bossSalvoShotsRemaining <= 0) {
          u.bossAttackPhase = 'COOLING_VULNERABLE';
          u.bossPhaseTimerSec = 4.0;
          u.isVulnerable = true;
          u.flightPhase = 'STANDOFF_HOVER';
          u.phaseTimerSec = 4.0;
        }
      } else if (u.bossAttackPhase === 'COOLING_VULNERABLE') {
        u.isVulnerable = true;
        if (u.bossPhaseTimerSec <= 0) {
          u.bossAttackPhase = 'PATROL';
          u.bossPhaseTimerSec = u.type === 'gunship' ? 6.5 : 8.0;
          u.isVulnerable = false;
        }
      }
    } else {
      u.isVulnerable = false;
    }

    u.fireTimer = Math.max(0, u.fireTimer - dt);
    const lease = coordinator?.getUnitLease(u.id);
    const suppressedByBossPhase =
      (u.type === 'gunship' || u.type === 'helicopter') &&
      (u.bossAttackPhase === 'SALVO_TELEGRAPH' || u.bossAttackPhase === 'COOLING_VULNERABLE');
    const allowedToFire =
      u.state === 'ENGAGING' &&
      rawLos &&
      !u.isReloading &&
      !suppressedByBossPhase &&
      player.alive &&
      (Boolean(lease) || !coordinator);

    if (
      u.state === 'ENGAGING' &&
      !rawLos &&
      !u.isReloading &&
      player.alive &&
      u.fireTimer <= 0
    ) {
      u.blockedShotAttempts++;
      u.fireTimer = 0.25;
      telemetry?.recordEvent(
        'SHOT_BLOCKED_COVER',
        u.id,
        u.squadId,
        'air',
        `${u.displayName} shot blocked during grace (blocker=${blockerId ?? 'cover'})`
      );
    }

    if (allowedToFire && u.fireTimer <= 0 && collision && ballistics) {
      if (u.burstShotsRemaining <= 0) {
        u.burstShotsRemaining = Math.min(u.ammoInMag, u.type === 'attack_drone' ? 3 : 4);
        u.burstShotIndex = 0;
      }

      this.muzzlePos.set(u.position.x, u.position.y - 0.6, u.position.z);
      const shotRes = ballistics.fireWeaponRay(
        {
          unitId: u.id,
          squadId: u.squadId,
          domain: 'air',
          weaponClass: 'enemy_autocannon',
          muzzleOrigin: this.muzzlePos,
          aimTarget: exposedTargetPoint,
          distanceMeters: dist,
          unitAccuracy: u.type === 'gunship' ? 0.58 : 0.48,
          isMoving: u.velocity.length() > 1.5,
          aimDurationSec: 0.4,
          burstShotIndex: u.burstShotIndex,
          isSuppressedOrStaggered: false,
          isSuppressionFire: false,
          difficultyProfile: diffProf,
          attackerArchetype: u.type,
          attackerName: u.displayName,
        },
        player,
        collision
      );

      audio.playSpatial('shot_lmg', u.position.x, u.position.y, u.position.z, 4, 0.45);
      u.lastSpreadRad = shotRes.spreadRad;
      if (shotRes.hitPlayer && shotRes.damageApplied > 0) {
        u.lastDamageDealt = shotRes.damageApplied;
        u.lastDamageTimeSec = nowSec;
      }

      u.ammoInMag--;
      u.burstShotsRemaining--;
      u.burstShotIndex++;
      if (u.bossAttackPhase === 'ROCKET_SALVO' && u.bossSalvoShotsRemaining > 0) {
        u.bossSalvoShotsRemaining--;
      }

      if (u.ammoInMag <= 0) {
        u.isReloading = true;
        u.reloadTimerSec = weaponProf.reloadDurationSec;
        coordinator?.releaseLease(u.id, 'air_reload');
      } else if (u.burstShotsRemaining > 0) {
        u.fireTimer = weaponProf.shotIntervalSec;
      } else {
        u.fireTimer =
          (u.type === 'gunship' ? 1.5 : u.type === 'attack_drone' ? 1.8 : 2.1) *
          diffProf.burstPauseMultiplier;
        coordinator?.releaseLease(u.id, 'air_strafe_complete', true);
        const beforeCooldown = u.state;
        u.state = 'ALERTED';
        u.reactionTimerSec = 0.65;
        telemetry?.recordStateTransition(u.id, u.squadId, 'air', beforeCooldown, 'ALERTED');
      }
    }
  }
}
