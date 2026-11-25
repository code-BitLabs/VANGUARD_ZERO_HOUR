import { AUTHORITATIVE_COMBAT_CONFIG } from '@/src/schemas/combat.schema';
import type { EnemyAwarenessState } from '@/src/schemas/combat.schema';
import type { PlayerController } from '@/src/gameplay/player/PlayerController';
import type { EnemyUnit } from './EnemyTypes';

/**
 * Normalizes an angle into [-PI, PI].
 */
export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Computes active visual FOV degrees based on enemy awareness state and distance.
 */
export function computeActiveFovDeg(state: EnemyAwarenessState, dist: number): number {
  if (state === 'UNAWARE' || state === 'SUSPICIOUS' || state === 'INVESTIGATING') {
    return dist <= AUTHORITATIVE_COMBAT_CONFIG.peripheralRangeMeters
      ? AUTHORITATIVE_COMBAT_CONFIG.peripheralFovDeg
      : AUTHORITATIVE_COMBAT_CONFIG.primaryFovDeg;
  }
  return AUTHORITATIVE_COMBAT_CONFIG.alertedFovDeg;
}

/**
 * Determines whether the player position falls inside the enemy's horizontal vision cone.
 */
export function isWithinVisionCone(
  unitX: number,
  unitZ: number,
  unitYaw: number,
  playerX: number,
  playerZ: number,
  playerAlive: boolean,
  dist: number,
  detectionRange: number,
  activeFovDeg: number
): boolean {
  if (!playerAlive || dist > detectionRange) return false;
  const toPlayerX = playerX - unitX;
  const toPlayerZ = playerZ - unitZ;
  const angleToPlayer = Math.atan2(toPlayerX, toPlayerZ);
  const yawDiff = Math.abs(normalizeAngle(angleToPlayer - unitYaw));
  const halfFovRad = ((activeFovDeg * 0.5) * Math.PI) / 180;
  return yawDiff <= halfFovRad;
}

export interface AcousticPerceptionParams {
  unit: EnemyUnit;
  player: PlayerController;
  dist: number;
  nowSec: number;
}

export interface AcousticPerceptionResult {
  heard: boolean;
  closeProximitySense: boolean;
}

/**
 * Evaluates acoustic hearing radius and close-proximity spatial awareness.
 */
export function evaluateEnemyAcousticPerception(
  params: AcousticPerceptionParams
): AcousticPerceptionResult {
  const { unit, player, dist, nowSec } = params;

  if (!player.alive) {
    return { heard: false, closeProximitySense: false };
  }

  const acousticRadius = player.getActiveAcousticRadius(nowSec);
  const playerMoveSpeedSq =
    player.velocity.x * player.velocity.x + player.velocity.z * player.velocity.z;

  const closeProximitySense =
    dist <= 5.5 &&
    Math.abs(player.position.y - unit.position.y) < 3.2 &&
    (dist <= 3.0 || playerMoveSpeedSq > 0.36 || !player.grounded);

  const heard =
    (acousticRadius > 0 && dist <= acousticRadius) || closeProximitySense;

  return { heard, closeProximitySense };
}
