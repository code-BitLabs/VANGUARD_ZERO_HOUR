import * as THREE from 'three';
import { AUTHORITATIVE_COMBAT_CONFIG } from '@/src/schemas/combat.schema';
import type { DifficultyCombatProfile } from '@/src/schemas/combat.schema';
import type { CombatEngagementCoordinator } from '@/src/gameplay/combat/CombatEngagementCoordinator';
import type { AudioManager } from '@/src/audio/AudioManager';
import type { CollisionWorld } from '@/src/physics/CollisionWorld';
import type { EnemyUnit } from './EnemyTypes';

export interface EnemyFsmStepParams {
  unit: EnemyUnit;
  dt: number;
  dist: number;
  rawLos: boolean;
  heardPlayer: boolean;
  closeProximitySense: boolean;
  sharedSighting: { ageSec: number; position: THREE.Vector3 } | null;
  lkpAgeSec: number;
  diffProfile: DifficultyCombatProfile;
  attackRange: number;
  canUseRockets: boolean;
  coverNodes: THREE.Vector3[];
  collision: CollisionWorld;
  playerPosition: THREE.Vector3;
  coordinator?: CombatEngagementCoordinator;
  audio?: AudioManager;
  findCover: (
    u: EnemyUnit,
    coverNodes: THREE.Vector3[],
    targetPos: THREE.Vector3,
    isRetreat: boolean,
    collision: CollisionWorld
  ) => THREE.Vector3 | null;
  computeReactionDelay: (
    u: EnemyUnit,
    dist: number,
    diffProfile: DifficultyCombatProfile,
    isAlerted: boolean
  ) => number;
}

/**
 * Authoritative 9-State Awareness & Tactical FSM transition solver for enemy ground units.
 */
export function stepEnemyAwarenessFsm(params: EnemyFsmStepParams): void {
  const {
    unit: u,
    dt,
    dist,
    rawLos,
    heardPlayer,
    closeProximitySense,
    sharedSighting,
    lkpAgeSec,
    diffProfile,
    attackRange,
    canUseRockets,
    coverNodes,
    collision,
    playerPosition,
    coordinator,
    audio,
    findCover,
    computeReactionDelay,
  } = params;

  if (u.health < u.maxHealth * 0.28 && u.state !== 'RETREATING') {
    u.state = 'RETREATING';
    u.stateTimerSec = 4.5;
    u.coverTarget = findCover(
      u,
      coverNodes,
      u.lastKnownPosition ?? playerPosition,
      true,
      collision
    );
    coordinator?.releaseLease(u.id, 'retreating');
    return;
  }

  switch (u.state) {
    case 'UNAWARE': {
      if (rawLos) {
        u.state = 'ALERTED';
        u.reactionTimerSec = computeReactionDelay(u, dist, diffProfile, false);
        audio?.playSpatial('enemy_callout', u.position.x, u.position.y + 1.5, u.position.z, 3, 0.45);
      } else if (closeProximitySense) {
        u.state = 'ALERTED';
        u.reactionTimerSec = Math.min(0.28, computeReactionDelay(u, dist, diffProfile, true));
        audio?.playSpatial('enemy_callout', u.position.x, u.position.y + 1.5, u.position.z, 3, 0.45);
      } else if (heardPlayer || (sharedSighting && sharedSighting.ageSec < 3.0)) {
        u.state = 'SUSPICIOUS';
        u.stateTimerSec = AUTHORITATIVE_COMBAT_CONFIG.suspiciousDurationSec;
      }
      break;
    }

    case 'SUSPICIOUS': {
      u.stateTimerSec -= dt;
      if (rawLos) {
        u.state = 'ALERTED';
        u.reactionTimerSec = computeReactionDelay(u, dist, diffProfile, true);
        audio?.playSpatial('enemy_callout', u.position.x, u.position.y + 1.5, u.position.z, 3, 0.45);
      } else if (u.stateTimerSec <= 0) {
        if (u.lastKnownPosition && lkpAgeSec < AUTHORITATIVE_COMBAT_CONFIG.lkpDecaySec) {
          u.state = 'INVESTIGATING';
          u.stateTimerSec = AUTHORITATIVE_COMBAT_CONFIG.investigateDurationSec;
        } else {
          u.state = 'UNAWARE';
        }
      }
      break;
    }

    case 'INVESTIGATING': {
      u.stateTimerSec -= dt;
      if (rawLos) {
        u.state = 'ALERTED';
        u.reactionTimerSec = computeReactionDelay(u, dist, diffProfile, true);
        audio?.playSpatial('enemy_callout', u.position.x, u.position.y + 1.5, u.position.z, 3, 0.45);
      } else if (u.stateTimerSec <= 0 || lkpAgeSec > AUTHORITATIVE_COMBAT_CONFIG.lkpDecaySec) {
        u.state = 'UNAWARE';
      }
      break;
    }

    case 'ALERTED': {
      u.reactionTimerSec = Math.max(0, u.reactionTimerSec - dt);
      if (u.reactionTimerSec <= 0) {
        if (rawLos && dist <= attackRange) {
          const leaseKind = canUseRockets ? 'HEAVY' : 'DIRECT';
          const granted =
            coordinator?.requestLease({
              unitId: u.id,
              squadId: u.squadId,
              domain: 'ground',
              role: u.role,
              kind: leaseKind,
              distanceMeters: dist,
              hasLos: true,
              isWeaponReady: !u.isReloading && u.hitReactTimer <= 0,
            }) ?? true;

          if (granted) {
            u.state = 'ENGAGING';
          } else {
            u.state = 'REPOSITIONING';
            u.stateTimerSec = 1.6;
            u.coverTarget = findCover(
              u,
              coverNodes,
              u.lastKnownPosition ?? u.position,
              false,
              collision
            );
          }
        } else if (!rawLos && u.lastKnownPosition && lkpAgeSec <= AUTHORITATIVE_COMBAT_CONFIG.suppressionMaxAgeSec) {
          const grantedSuppress =
            (u.role === 'suppressor' || u.role === 'rifleman') &&
            (coordinator?.requestLease({
              unitId: u.id,
              squadId: u.squadId,
              domain: 'ground',
              role: u.role,
              kind: 'SUPPRESS',
              distanceMeters: dist,
              hasLos: false,
              isWeaponReady: !u.isReloading && u.hitReactTimer <= 0,
            }) ?? false);

          u.state = grantedSuppress ? 'SUPPRESSING' : 'SEARCHING';
          u.stateTimerSec = grantedSuppress ? 2.6 : 6.0;
        } else {
          u.state = 'SEARCHING';
          u.stateTimerSec = 6.0;
        }
      }
      break;
    }

    case 'ENGAGING': {
      if (u.isReloading || u.hitReactTimer > 0) {
        coordinator?.releaseLease(u.id, u.isReloading ? 'reloading' : 'staggered');
        u.state = 'REPOSITIONING';
        u.stateTimerSec = 1.4;
        if (!u.coverTarget) {
          u.coverTarget = findCover(
            u,
            coverNodes,
            u.lastKnownPosition ?? playerPosition,
            false,
            collision
          );
        }
        break;
      }

      if (!rawLos) {
        if (u.losLostDurationSec >= AUTHORITATIVE_COMBAT_CONFIG.losGraceSec) {
          coordinator?.releaseLease(u.id, 'los_grace_expired');
          if (
            u.lastKnownPosition &&
            lkpAgeSec <= AUTHORITATIVE_COMBAT_CONFIG.suppressionMaxAgeSec &&
            (u.role === 'suppressor' || u.role === 'rifleman')
          ) {
            const supGranted =
              coordinator?.requestLease({
                unitId: u.id,
                squadId: u.squadId,
                domain: 'ground',
                role: u.role,
                kind: 'SUPPRESS',
                distanceMeters: dist,
                hasLos: false,
                isWeaponReady: !u.isReloading,
              }) ?? false;
            u.state = supGranted ? 'SUPPRESSING' : 'SEARCHING';
            u.stateTimerSec = supGranted ? 2.4 : 6.0;
          } else {
            u.state = 'SEARCHING';
            u.stateTimerSec = 6.0;
          }
        }
      } else {
        // Confirm lease is still active (e.g., not rotated out by anti-starvation)
        const leaseKind = canUseRockets ? 'HEAVY' : 'DIRECT';
        const stillHasLease =
          coordinator?.requestLease({
            unitId: u.id,
            squadId: u.squadId,
            domain: 'ground',
            role: u.role,
            kind: leaseKind,
            distanceMeters: dist,
            hasLos: true,
            isWeaponReady: !u.isReloading && u.hitReactTimer <= 0,
          }) ?? true;

        if (!stillHasLease) {
          u.state = 'REPOSITIONING';
          u.stateTimerSec = 1.5;
          u.coverTarget = findCover(
            u,
            coverNodes,
            u.lastKnownPosition ?? u.position,
            false,
            collision
          );
        } else if (u.squadOrder?.shouldRelocateOverwatch && !u.isReloading) {
          coordinator?.releaseLease(u.id, 'tactical_relocate');
          u.shotsFiredSinceRelocate = 0;
          u.state = 'REPOSITIONING';
          u.stateTimerSec = 2.0;
          u.coverTarget = findCover(
            u,
            coverNodes,
            u.lastKnownPosition ?? playerPosition,
            u.squadOrder.order === 'REGROUP_FALLBACK',
            collision
          );
        } else if (u.squadOrder?.order === 'REGROUP_FALLBACK') {
          coordinator?.releaseLease(u.id, 'squad_fallback');
          u.state = 'RETREATING';
          u.stateTimerSec = 4.5;
          u.coverTarget = findCover(
            u,
            coverNodes,
            u.lastKnownPosition ?? playerPosition,
            true,
            collision
          );
        }
      }
      break;
    }

    case 'SUPPRESSING': {
      u.stateTimerSec -= dt;
      if (rawLos) {
        coordinator?.releaseLease(u.id, 'regained_los');
        u.state = 'ALERTED';
        u.reactionTimerSec = 0.18;
      } else if (
        u.isReloading ||
        u.stateTimerSec <= 0 ||
        lkpAgeSec > AUTHORITATIVE_COMBAT_CONFIG.suppressionMaxAgeSec
      ) {
        coordinator?.releaseLease(u.id, 'suppression_complete');
        u.state = 'SEARCHING';
        u.stateTimerSec = 5.5;
      }
      break;
    }

    case 'REPOSITIONING': {
      u.stateTimerSec -= dt;
      if (u.stateTimerSec <= 0) {
        if (rawLos) {
          u.state = 'ALERTED';
          u.reactionTimerSec = 0.2;
        } else {
          u.state = 'SEARCHING';
          u.stateTimerSec = 5.5;
        }
      }
      break;
    }

    case 'SEARCHING': {
      u.stateTimerSec -= dt;
      if (rawLos) {
        u.state = 'ALERTED';
        u.reactionTimerSec = computeReactionDelay(u, dist, diffProfile, true);
      } else if (lkpAgeSec > AUTHORITATIVE_COMBAT_CONFIG.lkpDecaySec || u.stateTimerSec <= 0) {
        u.state = 'INVESTIGATING';
        u.stateTimerSec = 3.0;
      }
      break;
    }

    case 'RETREATING': {
      u.stateTimerSec -= dt;
      const reachedCover = u.coverTarget !== null && u.position.distanceTo(u.coverTarget) < 2.2;
      if (reachedCover || !u.coverTarget || u.stateTimerSec <= 0) {
        u.state = rawLos ? 'ALERTED' : 'SEARCHING';
        u.reactionTimerSec = 0.35;
        u.stateTimerSec = 4.0;
      }
      break;
    }
  }
}
