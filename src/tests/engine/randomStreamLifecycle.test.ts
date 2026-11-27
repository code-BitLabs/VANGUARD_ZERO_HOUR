import { describe, expect, it } from 'vitest';
import { getMissionById } from '@/src/data/missions';
import { BattlefieldVfxSystem } from '@/src/effects/BattlefieldVfxSystem';
import { SurfaceDecalManager } from '@/src/effects/SurfaceDecalManager';
import { HudSnapshotPublisher } from '@/src/engine/adapters/HudSnapshotPublisher';
import { MissionSession } from '@/src/engine/lifecycle/MissionSession';
import type { InPlaceCheckpointResetContext } from '@/src/engine/lifecycle/MissionSession';
import { DiagnosticRulesEngine } from '@/src/gameplay/diagnostics/DiagnosticRulesEngine';
import type { MissionRandomStreamStates } from '@/src/gameplay/missions/MissionCheckpoint';
import { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import { createTestWorld } from '@/src/tests/harnesses/createTestWorld';

/**
 * Lifecycle coverage for the independent simulation random streams.
 *
 * `computeStateHash()` observes five generators: the world stream plus the four managers'
 * streams. Two lifecycle operations must keep them honest:
 * - a checkpoint restore returns every stream to its checkpoint position, so a restart is
 *   bit-exact rather than resuming recoil/AI/air jitter from after the checkpoint;
 * - a mission reset returns every stream to the seed it was created with, because the managers
 *   outlive the mission and would otherwise inherit the previous mission's draw history.
 *
 * Draws are applied directly to each stream. That is deliberate: it isolates the stream lifecycle
 * from gameplay, so a failure here cannot be caused by a combat rule or a spawn count.
 */
const SEED = 20261127;

/**
 * Canonical stream state. `SimulationRng.next()` accumulates an unbounded counter while every
 * Mulberry32 operation is modulo 2^32, and `setState` normalises to uint32, so comparisons use the
 * same canonical form a restore produces.
 */
function streamState(stream: { getState(): number }): number {
  return stream.getState() >>> 0;
}

function captureStreamStates(world: SimulationWorld): MissionRandomStreamStates {
  return {
    ballistics: streamState(world.ballistics.rng),
    weapons: streamState(world.weapons.rng),
    enemies: streamState(world.enemies.rng),
    airCombat: streamState(world.airCombat.rng),
  };
}

function advanceEveryStream(world: SimulationWorld, draws: number): void {
  for (let i = 0; i < draws; i++) {
    world.ballistics.rng.next();
    world.weapons.rng.next();
    world.enemies.rng.next();
    world.airCombat.rng.next();
  }
}

function makeWorld(): SimulationWorld {
  return createTestWorld({
    fixedDt: 1 / 60,
    seed: SEED,
    difficulty: 'normal',
    deploymentMode: 'solo',
  });
}

describe('simulation random stream lifecycle', () => {
  it('returns every stream to its checkpoint position on an in-place checkpoint restore', () => {
    const world = makeWorld();
    const mission = getMissionById(1);
    const session = new MissionSession();
    const director = new MissionDirector(mission, 'normal');

    advanceEveryStream(world, 5);
    const checkpointHash = world.computeStateHash();

    const snapshot = session.captureSnapshot({
      mission,
      difficulty: 'normal',
      missionDirector: director,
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
    if (!snapshot) {
      throw new Error('a checkpoint snapshot must exist for an enabled mission');
    }
    expect(snapshot.randomStreams).toEqual(captureStreamStates(world));

    advanceEveryStream(world, 7);
    expect(world.computeStateHash()).not.toBe(checkpointHash);

    const resetContext: InPlaceCheckpointResetContext = {
      scene: world.scene,
      resourceManager: world.resourceManager,
      entityScope: `mission:${mission.id}:entities`,
      vfx: world.vfx,
      battlefieldVfx: new BattlefieldVfxSystem(world.scene, false, world.resourceManager),
      surfaceDecals: new SurfaceDecalManager(world.scene, 16),
      projectiles: world.projectiles,
      explosives: world.explosives,
      enemies: world.enemies,
      vehicles: world.vehicles,
      airCombat: world.airCombat,
      healthPickups: world.healthPickups,
      sustainment: world.sustainment,
      friendlySquad: world.friendlySquad,
      destruction: world.destruction,
      cargoLiftManager: world.cargoLifts,
      weapons: world.weapons,
      ballistics: world.ballistics,
      player: world.player,
      collisionWorld: world.collisionWorld,
      coordinator: world.coordinator,
      telemetry: world.telemetry,
      rulesEngine: new DiagnosticRulesEngine(),
      hudPublisher: new HudSnapshotPublisher(),
      telemetryPublisher: { reset: () => undefined },
      simClock: world.clock,
      rng: world.rng,
      snapshot,
    };
    session.resetDynamicStateInPlace(resetContext);

    expect(world.computeStateHash()).toBe(checkpointHash);
    expect(captureStreamStates(world)).toEqual(snapshot.randomStreams);
  });

  it('returns every stream to its seed state on a mission reset', () => {
    const world = makeWorld();
    const seedStates = captureStreamStates(world);

    advanceEveryStream(world, 11);
    expect(captureStreamStates(world)).not.toEqual(seedStates);

    world.reset();

    expect(captureStreamStates(world)).toEqual(seedStates);
  });

  it('makes a mission-B run independent of how far mission A advanced the streams', () => {
    const runMissionB = (missionADraws: number): number => {
      const world = makeWorld();
      advanceEveryStream(world, missionADraws);
      world.reset();
      world.enemies.spawnWave(
        'infantry',
        2,
        { x: 0, y: 0, z: -14 },
        3,
        world.collisionWorld,
        'mission:test',
        'sq_determinism'
      );
      for (let tick = 1; tick <= 120; tick++) {
        world.stepFixedTick(1 / 60, {
          tick,
          forward: tick % 40 < 20 ? 1 : 0,
          right: 0,
          lookYawDelta: tick % 9 === 0 ? 0.04 : 0,
          lookPitchDelta: 0,
          actionsHeldMask: 0,
          actionsPressedMask: 0,
        });
      }
      return world.computeStateHash();
    };

    expect(runMissionB(37)).toBe(runMissionB(0));
  });
});
