import { describe, expect, it } from 'vitest';
import { getMissionById } from '@/src/data/missions';
import type { MissionCheckpointSnapshot } from '@/src/gameplay/missions/MissionCheckpoint';
import {
  applyCheckpointRandomState,
  applyCheckpointSpawnSequence,
} from '@/src/gameplay/missions/MissionCheckpoint';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import { MissionSession } from '@/src/engine/lifecycle/MissionSession';
import { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import { createTestWorld } from '@/src/tests/harnesses/createTestWorld';

/**
 * R42: the enemy spawn sequence is checkpoint state.
 *
 * `EnemyUnitSpawner.seq` is not only the id (`enemy_N`): the unit's patrol yaw, `deathFallSign` and
 * `flankParity` are derived from it, so a restart that resumed the counter instead of rewinding it
 * respawned the checkpoint's units facing the wrong way. The soak's replay test covers the whole
 * world; these pin the two properties that make that safe — the snapshot carries the value, and a
 * restore can never move the counter underneath ids that already exist.
 */

const SCOPE = 'mission:test:entities';

function makeWorld(): SimulationWorld {
  return createTestWorld({
    fixedDt: 1 / 60,
    seed: 20261127,
    difficulty: 'normal',
    deploymentMode: 'solo',
  });
}

function spawnLine(world: SimulationWorld, squadId: string): void {
  world.enemies.spawnWave(
    'infantry',
    4,
    { x: 0, y: 0, z: -16 },
    3,
    world.collisionWorld,
    SCOPE,
    squadId
  );
}

function captureSnapshot(world: SimulationWorld): MissionCheckpointSnapshot {
  const mission = getMissionById(1);
  const snapshot = new MissionSession().captureSnapshot({
    mission,
    difficulty: 'normal',
    missionDirector: new MissionDirector(mission, 'normal'),
    player: world.player,
    weapons: world.weapons,
    explosives: world.explosives,
    sustainment: world.sustainment,
    disableCheckpoints: false,
    simClock: world.clock,
    rng: world.rng,
    ballistics: world.ballistics,
    enemies: world.enemies,
    airCombat: world.airCombat,
  });
  if (!snapshot) throw new Error('checkpoint capture must succeed when checkpoints are enabled');
  return snapshot;
}

function restoreStreams(world: SimulationWorld, snapshot: MissionCheckpointSnapshot): void {
  applyCheckpointRandomState(
    {
      world: world.rng,
      ballistics: world.ballistics.rng,
      weapons: world.weapons.rng,
      enemies: world.enemies.rng,
      airCombat: world.airCombat.rng,
    },
    snapshot
  );
}

function unitFingerprint(world: SimulationWorld): Array<{ id: string; yaw: number; fall: number }> {
  return world.enemies
    .getUnits()
    .map((u) => ({ id: u.id, yaw: u.yaw, fall: u.deathFallSign }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

describe('enemy spawn sequence checkpoint fidelity', () => {
  it('rewinds a restarted attempt onto the ids and facings the checkpoint recorded', () => {
    const world = makeWorld();
    spawnLine(world, 'squad_first');
    const firstSpawn = unitFingerprint(world);

    const snapshot = captureSnapshot(world);
    expect(snapshot.enemySpawnSequence).toBe(4);

    // The attempt continues past the checkpoint: the next wave takes ids 5-8 and their facings.
    spawnLine(world, 'squad_second');
    expect(world.enemies.getSpawnSequence()).toBe(8);
    const recordedContinuation = unitFingerprint(world).slice(4);

    // Checkpoint restart, in production order: entities unload, streams rewind, the deployment
    // respawns the mission's units, and only then does the counter resume from the snapshot.
    world.enemies.clear();
    expect(world.enemies.getSpawnSequence()).toBe(0);
    restoreStreams(world, snapshot);
    spawnLine(world, 'squad_first');
    expect(unitFingerprint(world)).toEqual(firstSpawn);
    applyCheckpointSpawnSequence(world.enemies, snapshot);
    expect(world.enemies.getSpawnSequence()).toBe(4);

    spawnLine(world, 'squad_second');
    expect(unitFingerprint(world).slice(4)).toEqual(recordedContinuation);
  });

  it('never rewinds the sequence below an id the deployment already emitted', () => {
    const world = makeWorld();
    spawnLine(world, 'squad_deployed');
    expect(world.enemies.getSpawnSequence()).toBe(4);

    // A checkpoint captured before this deployment (the full-rebuild path restores after the
    // redeploy) must not hand the next wave an id that is already in the registry.
    world.enemies.restoreSpawnSequence(2);
    expect(world.enemies.getSpawnSequence()).toBe(4);

    spawnLine(world, 'squad_reinforcement');
    const ids = world.enemies.getUnits().map((u) => u.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(['enemy_1', 'enemy_2', 'enemy_3', 'enemy_4', 'enemy_5', 'enemy_6', 'enemy_7', 'enemy_8']);
  });

  it('starts every mission from zero so a reused world spawns what a fresh one would', () => {
    const fresh = makeWorld();
    spawnLine(fresh, 'squad_first');
    const freshSpawn = unitFingerprint(fresh);

    const reused = makeWorld();
    spawnLine(reused, 'squad_other_mission');
    reused.reset();
    spawnLine(reused, 'squad_first');

    expect(unitFingerprint(reused)).toEqual(freshSpawn);
  });

  it('leaves the sequence where it is for a snapshot without the field', () => {
    const world = makeWorld();
    spawnLine(world, 'squad_first');
    const snapshot = captureSnapshot(world);
    delete snapshot.enemySpawnSequence;

    world.enemies.clear();
    spawnLine(world, 'squad_second');
    spawnLine(world, 'squad_third');
    applyCheckpointSpawnSequence(world.enemies, snapshot);

    expect(world.enemies.getSpawnSequence()).toBe(8);
  });
});
