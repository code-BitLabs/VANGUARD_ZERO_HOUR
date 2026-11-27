import { getMissionById } from '@/src/data/missions';
import { applyMissionDeployment } from '@/src/engine/composition/applyMissionDeployment';
import { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import { FIXED_DT, scriptedFrame } from './soakPressure';

/**
 * Mission-transition support for the soak: the R39 random-stream contract at composition scale.
 *
 * `weapons` is deliberately absent from the stream snapshot. `SimulationWorld` injects its own stream
 * into `WeaponSystem.update`, which adopts it, so from the first tick on `weapons.rng` *is* `rng`: the
 * weapon stream has no construction seed to return to, it follows the mission seed the deployment
 * writes. `ballistics`, `enemies` and `airCombat` are never aliased, so those are the streams a
 * mission teardown must rewind.
 */
export interface IndependentStreamStates {
  readonly ballistics: number;
  readonly enemies: number;
  readonly airCombat: number;
}

/** Canonical uint32 form: `next()` accumulates unbounded, every Mulberry32 op is mod 2^32. */
export function independentStreamStates(world: SimulationWorld): IndependentStreamStates {
  return {
    ballistics: world.ballistics.rng.getState() >>> 0,
    enemies: world.enemies.rng.getState() >>> 0,
    airCombat: world.airCombat.rng.getState() >>> 0,
  };
}

/**
 * One mission load → run cycle, in `GameEngine.startMission` order: seed the world stream from the
 * mission id, unload the previous world, then deploy. `world.reset()` is the teardown every unload
 * funnels through; the next call's `setSeed` + `reset` is the unload for the previous segment.
 */
export function runMissionSegment(
  world: SimulationWorld,
  missionId: number,
  ticks: number
): number {
  const mission = getMissionById(missionId);
  world.rng.setSeed(1337 + mission.id);
  world.reset();
  applyMissionDeployment({
    world,
    deploymentMode: 'solo',
    difficulty: 'normal',
    baseFov: 75,
    coverNodes: [],
    roadWaypoints: [],
    workerBridge: null,
    scope: `mission:${mission.id}`,
    onSpawnDrone: null,
    reinforcementSpawner: null,
    sustainmentContext: null,
  });
  world.activeMissionConfig = mission;
  world.missionDirector = new MissionDirector(mission, 'normal', {
    missionId: mission.id,
    difficulty: 'normal',
    cumulativeElapsedSec: 0,
    checkpointDeathsCount: 0,
  });
  world.enemies.spawnWave(
    'infantry',
    4,
    { x: 0, y: 0, z: -16 },
    3,
    world.collisionWorld,
    `mission:${mission.id}:entities`,
    `soak_mission_${mission.id}`
  );
  // Deployment spawns the player (`MissionDeploymentBuilder` Stage 6), and `PlayerController.reset()`
  // deliberately does not restore aim: yaw/pitch are mission state the spawn sets. Building the
  // segment without this left the player pointing wherever the previous segment ended, so two runs
  // of the same mission and the same input never started from the same state.
  world.player.spawn(
    mission.playerSpawn.x,
    mission.playerSpawn.y,
    mission.playerSpawn.z,
    mission.playerYaw,
    world.collisionWorld
  );
  for (let tick = 1; tick <= ticks; tick++) world.stepFixedTick(FIXED_DT, scriptedFrame(tick));
  return world.computeStateHash();
}
