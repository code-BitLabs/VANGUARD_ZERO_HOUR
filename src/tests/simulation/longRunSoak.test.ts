import { describe, expect, it } from 'vitest';
import { getMissionById } from '@/src/data/missions';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import { buildComposedWorld } from '@/src/tests/composition/SimulationCompositionHarness';
import { independentStreamStates, runMissionSegment } from './soak/missionCycling';
import { runSoak } from './soak/runSoak';
import { FIXED_DT, SOAK_TICKS, WAVE_SIZE } from './soak/soakPressure';

/**
 * Long-run soak of the composed world.
 *
 * Two defects in this phase were found by accident rather than by the suite, and both are lifecycle
 * defects that only appear after a world has run long enough to cycle entities:
 *
 * - R40: the separation grid stored array indices, and a corpse swap-popped mid-tick left
 *   `accumulateSeparation` dereferencing a stale index (`TypeError: … reading 'alive'`). Reaching it
 *   needs a corpse that expires *while* its neighbours are walking.
 * - R39/R41: the managers' random streams are application-lifetime, so a mission transition that
 *   forgot to rewind them made the next mission's recoil/AI/air jitter depend on how long the
 *   previous mission ran.
 *
 * The unit tests cover both in isolation and at 240 ticks. This file is the pressure test: 10,000
 * fixed ticks with waves killed and re-spawned throughout, invariants sampled every 60 ticks (so a
 * failure names the tick, not just a stack), and the whole horizon run twice to prove the composition
 * is still deterministic at scale. The harness lives in `./soak/`.
 */
describe('long-run soak of the composed world', () => {
  it(
    `survives ${SOAK_TICKS} ticks of kill/respawn pressure with every invariant intact and a stable hash`,
    { timeout: 55_000 },
    () => {
      const first = runSoak();
      const second = runSoak();

      // Pressure actually happened. A soak that never killed anything proves nothing about corpses,
      // swap-pop removal, rig recycling or the stream lifecycle.
      expect(first.deaths).toBeGreaterThan(100);
      expect(first.unitsSpawned).toBeGreaterThan(100);
      expect(first.corpseRemovals).toBeGreaterThan(100);
      expect(first.peakLive).toBeGreaterThanOrEqual(WAVE_SIZE);
      expect(first.peakCorpses).toBeGreaterThan(0);
      expect(first.peakProjectiles).toBeGreaterThan(0);
      // Some deaths must come through combat rather than the soak's own `damageUnit` calls, or the
      // damage pipeline is not actually running under the pressure.
      expect(first.deaths - first.scriptedKills).toBeGreaterThan(0);

      // Determinism at scale, not just for 240 ticks: the same horizon, twice, tick for tick.
      expect(second.hashAtCheckpoints).toEqual(first.hashAtCheckpoints);
      expect(second.finalHash).toBe(first.finalHash);
      expect(second.deaths).toBe(first.deaths);
      expect(second.scriptedKills).toBe(first.scriptedKills);
      expect(second.corpseRemovals).toBe(first.corpseRemovals);

      expect(first.ticks).toBe(SOAK_TICKS);
    }
  );

  it(
    'reseeds every random stream across repeated mission load/unload cycles',
    { timeout: 30_000 },
    () => {
      const composed = buildComposedWorld({ deploymentMode: 'fireteam' });
      const world = composed.world;
      // The state a freshly constructed world gives its independent streams. Every mission teardown
      // must restore it, or mission B inherits mission A's draw position.
      const seedStates = independentStreamStates(world);

      try {
        // Load → run → unload, five times across different missions: R39's exact transition shape.
        for (const missionId of [2, 4, 3, 5, 1]) {
          runMissionSegment(world, missionId, 240);
          world.reset();

          expect(independentStreamStates(world)).toEqual(seedStates);
          expect(world.enemies.getUnits()).toHaveLength(0);
          expect(world.activeMissionConfig).toBeNull();
          // The unloaded world still has to step: a tick landing in the unload→redeploy window is
          // the production case, and it must not see a half-torn-down world.
          for (let tick = 0; tick < 10; tick++) world.stepFixedTick(FIXED_DT);
        }
      } finally {
        composed.dispose();
      }
    }
  );

  /**
   * R39's teardown fix rewound `weapons.rng`, but `WeaponSystem.update` adopts the world stream on
   * the first tick, so `weapons.rng` and `rng` become one object. Rewinding it therefore rewound the
   * world stream too and discarded the mission seed `GameEngine.startMission` writes *immediately
   * before* the unload — every mission after the first started at the construction seed instead of
   * `1337 + mission.id`, which is what the `resetRandomStreams` contract promises.
   */
  it('keeps the mission seed the deployment writes when the unload rewinds application-lifetime streams', () => {
    const composed = buildComposedWorld({ deploymentMode: 'fireteam' });
    const world = composed.world;
    try {
      // One mission segment first: `weapons.rng` only becomes the world stream after a tick, and the
      // defect only exists once they are the same object.
      runMissionSegment(world, 2, 30);
      expect(world.weapons.rng).toBe(world.rng);

      for (const missionId of [2, 3, 4]) {
        const seed = 1337 + getMissionById(missionId).id;
        // `GameEngine.startMission` order: seed, then unload (which is `world.reset()`).
        world.rng.setSeed(seed);
        world.reset();
        expect(world.rng.getState()).toBe(seed);
      }
    } finally {
      composed.dispose();
    }
  });

  /**
   * R42: the unit's spawn facing is derived from the spawn sequence, so the sequence has to be as
   * reproducible as the random streams.
   *
   * `EnemyUnitSpawner` used `this.seq` — a counter that only ever incremented — for the id, the
   * patrol yaw, `deathFallSign` and `flankParity`. Nothing reset it on mission teardown and nothing
   * restored it from a checkpoint, so two missions deployed from the same seed and fed the same
   * input spawned their units facing different directions depending on how many units the process
   * spawned before, and every downstream AI decision followed.
   *
   * Reproduction: a fresh world runs mission 3, then mission 2, then mission 3 again. Both mission-3
   * runs use the same seed and the same input, and their tick-1 positions and every RNG stream are
   * identical, but `unit.yaw` already differed — verified by observation, not inference — and the
   * 300-tick state hash diverged.
   *
   * Fix: `EnemyManager.clear()` (the teardown every mission transition funnels through) resets the
   * counter with the wave numbering, and a checkpoint snapshot carries it so a restarted attempt
   * numbers the waves it spawns afterwards exactly as the recorded attempt did.
   */
  it('replays a mission bit-identically after an in-place restart', () => {
    const composed = buildComposedWorld({ deploymentMode: 'fireteam' });
    const world: SimulationWorld = composed.world;
    try {
      const first = runMissionSegment(world, 3, 300);
      runMissionSegment(world, 2, 240);
      const second = runMissionSegment(world, 3, 300);
      expect(second).toBe(first);
    } finally {
      composed.dispose();
    }
  });
});
