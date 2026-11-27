import * as THREE from 'three';
import type { EnemyUnit } from '@/src/gameplay/ai/EnemyTypes';
import type { PlayerInputFrame } from '@/src/gameplay/contracts/SimulationContracts';
import { ACTION_BITS } from '@/src/gameplay/simulation/InputCommandLog';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import type { EnemyArchetype } from '@/src/schemas/enemy.schema';

/**
 * Deterministic pressure for the long-run soak: the horizon, the wave schedule, and the three things
 * it does to the world (kill, spawn, walk the new wave).
 *
 * Kept apart from the invariant checker because these are the *stimulus*: changing the pressure must
 * not look like changing the checks, and the checks must be readable without the wave bookkeeping.
 */

export const FIXED_DT = 1 / 60;
/** 10,000 ticks = 166.7 simulated seconds, 41 wave cycles of 5 units. */
export const SOAK_TICKS = 10_000;
export const SAMPLE_INTERVAL = 60;
export const WAVE_INTERVAL = 240;
export const WAVE_SIZE = 5;
export const GRENADE_INTERVAL = 600;
export const HASH_INTERVAL = 1_000;
export const SOAK_SCOPE = 'mission:soak' as const;

/** Wave order is fixed, so the same archetype rotation and rig-pool keys repeat every run. */
export const WAVE_ARCHETYPES: readonly EnemyArchetype[] = [
  'infantry',
  'heavy_armor',
  'sniper',
  'elite_assault',
];

/** One full rotation of the wave archetypes: the rig pool has seen every key and must plateau. */
export const WARMUP_TICKS = WAVE_ARCHETYPES.length * WAVE_INTERVAL;
/** One wave's worth of rigs plus a survivable-overlap margin; a ceiling, not an equality. */
export const SCENE_CHILDREN_SLACK = WAVE_SIZE * 3;

/** Golden-angle spread so successive waves do not all come from the same bearing. */
export function waveCenter(waveIndex: number): { x: number; y: number; z: number } {
  const angle = (waveIndex * 2.399963) % (Math.PI * 2);
  return { x: Math.cos(angle) * 22, y: 0, z: Math.sin(angle) * 22 };
}

/**
 * Deterministic input: walk, strafe, sweep the aim, and fire in bursts. No wall-clock or random
 * source, so two runs of the soak must produce the same state hash.
 */
export function scriptedFrame(tick: number): PlayerInputFrame {
  const phase = tick % 120;
  return {
    tick,
    forward: phase < 30 ? 1 : 0,
    right: phase >= 30 && phase < 60 ? (phase % 2 === 0 ? 1 : -1) : 0,
    lookYawDelta: tick % 7 === 0 ? 0.05 : 0,
    lookPitchDelta: tick % 23 === 0 ? -0.03 : 0,
    actionsHeldMask: phase < 8 ? ACTION_BITS.fire : 0,
    actionsPressedMask: phase === 0 ? ACTION_BITS.fire : 0,
  };
}

/**
 * Puts a freshly spawned unit into a long walk away from the player.
 *
 * This is not decoration: `accumulateSeparation` only runs for a unit that is actually moving
 * (`shouldMove && moveLen > 0.35 && desiredSpeed > 0.05`). Units that spawned next to the player
 * reach it, engage, and then stand still — so at the tick a corpse's `deathTimer` crosses 6s the only
 * units left are stationary, the separation grid is never read, and the stale-index path is never
 * entered. A wave that keeps walking is what makes the grid live during a mid-tick swap-pop.
 */
export function configureWalker(unit: EnemyUnit, headingRad: number): void {
  const targetX = unit.position.x + Math.cos(headingRad) * 70;
  const targetZ = unit.position.z + Math.sin(headingRad) * 70;
  unit.velocity.set(0, 0, 0);
  unit.grounded = true;
  unit.yaw = headingRad;
  unit.patrolYaw = headingRad;
  unit.state = 'INVESTIGATING';
  unit.stateTimerSec = 12;
  unit.initialGraceTimerSec = 0;
  unit.lkpTimestampSec = 0;
  unit.hasLos = false;
  unit.squadOrder = null;
  unit.aiAccum = 0;
  if (unit.lastKnownPosition === null) unit.lastKnownPosition = new THREE.Vector3();
  unit.lastKnownPosition.set(targetX, 0, targetZ);
  unit.waypoint.set(targetX, 0, targetZ);
  unit.hasValidWaypoint = true;
}

/** Returns how many units this call actually killed, so combat kills stay separable. */
export function killEveryLiveUnit(world: SimulationWorld): number {
  let kills = 0;
  for (const unit of world.enemies.getUnits()) {
    if (unit.alive && world.enemies.damageUnit(unit, 9_999, false)) kills++;
  }
  return kills;
}

/**
 * Throws grenades at up to three live units, keeping the shared projectile pool cycling:
 * acquire → flight → fuse detonation → release, with each detonation going through the real
 * `handleExplosionEvent` path. A grenade thrown from the player travels a roughly fixed ~15 m before
 * it lands, so the blast is treated as pool/detonation pressure rather than a guaranteed kill source.
 */
export function throwGrenadesAtEnemies(world: SimulationWorld, fallbackWaveIndex: number): void {
  const targets: Array<{ x: number; z: number }> = [];
  for (const unit of world.enemies.getUnits()) {
    if (unit.alive && targets.length < 3) targets.push({ x: unit.position.x, z: unit.position.z });
  }
  if (targets.length === 0) targets.push(waveCenter(fallbackWaveIndex));

  const origin = new THREE.Vector3(
    world.player.position.x,
    world.player.position.y + 1.6,
    world.player.position.z
  );
  for (const target of targets) {
    world.projectiles.spawn({
      kind: 'hand_grenade',
      fromPlayer: true,
      origin,
      direction: new THREE.Vector3(target.x - origin.x, 0.35, target.z - origin.z),
    });
  }
}
