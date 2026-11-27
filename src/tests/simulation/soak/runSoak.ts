import type { ComposedWorld } from '@/src/tests/composition/SimulationCompositionHarness';
import { buildComposedWorld } from '@/src/tests/composition/SimulationCompositionHarness';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import { emptyPeaks, SoakProbe, type SoakTally } from './SoakProbe';
import {
  configureWalker,
  FIXED_DT,
  GRENADE_INTERVAL,
  HASH_INTERVAL,
  killEveryLiveUnit,
  SAMPLE_INTERVAL,
  scriptedFrame,
  SOAK_SCOPE,
  SOAK_TICKS,
  throwGrenadesAtEnemies,
  WARMUP_TICKS,
  WAVE_ARCHETYPES,
  WAVE_INTERVAL,
  WAVE_SIZE,
  waveCenter,
} from './soakPressure';

/**
 * One full horizon. Everything it mutates lives in the world it built, so two calls are independent.
 *
 * The whole thing runs through `buildComposedWorld`, the production composition root, so the pressure
 * lands on the assembled stack rather than on a hand-wired subset.
 */
export function runSoak(): SoakTally {
  const composed: ComposedWorld = buildComposedWorld({ deploymentMode: 'fireteam' });
  const world = composed.world;
  const probe = new SoakProbe();
  const peaks = emptyPeaks();
  const hashAtCheckpoints: number[] = [];
  let scriptedKills = 0;

  try {
    for (let tick = 1; tick <= SOAK_TICKS; tick++) {
      stepOrFailWithTick(world, tick);
      probe.recordTick(world, tick);

      if (tick % WAVE_INTERVAL === 0) {
        const waveIndex = tick / WAVE_INTERVAL;
        // Checkpoint-style respawn: the player is revived in place, keeping the AI pressure honest.
        world.player.spawn(0, 0, 0);
        scriptedKills += killEveryLiveUnit(world);
        const archetype = WAVE_ARCHETYPES[waveIndex % WAVE_ARCHETYPES.length];
        const center = waveCenter(waveIndex);
        world.enemies.spawnWave(
          archetype,
          WAVE_SIZE,
          center,
          1.5,
          world.collisionWorld,
          SOAK_SCOPE,
          `soak_squad_${waveIndex % 3}`
        );
        // Walk the new wave outward through its spawn bearing: dense enough to share separation
        // cells, moving for the whole 6s a corpse takes to expire.
        const heading = Math.atan2(center.z, center.x);
        for (const unit of world.enemies.getUnits()) if (unit.alive) configureWalker(unit, heading);
        probe.recordSpawn(world);
      } else if (tick % WAVE_INTERVAL === WAVE_INTERVAL / 2) {
        // Mid-interval kill: corpses now expire at a different phase of the AI stride, which is what
        // puts a swap-pop inside the separation-grid walk rather than at a quiet tick.
        const units = world.enemies.getUnits();
        if (units.length > 0 && world.enemies.damageUnit(units[0], 9_999, false)) scriptedKills++;
        if (units.length > 2 && world.enemies.damageUnit(units[2], 9_999, false)) scriptedKills++;
      }

      if (tick % GRENADE_INTERVAL === 0) throwGrenadesAtEnemies(world, tick / WAVE_INTERVAL);

      if (tick === WARMUP_TICKS) peaks.sceneChildrenBaseline = world.scene.children.length;
      if (tick % SAMPLE_INTERVAL === 0) probe.sample(world, tick, peaks);
      if (tick % HASH_INTERVAL === 0) hashAtCheckpoints.push(world.computeStateHash());
    }

    return {
      ticks: world.clock.tickIndex,
      unitsSpawned: probe.registeredCount(),
      deaths: probe.deaths,
      scriptedKills,
      corpseRemovals: probe.corpseRemovals(),
      peakLive: peaks.live,
      peakCorpses: peaks.corpses,
      peakProjectiles: peaks.projectiles,
      peakVfxActive: peaks.vfx,
      peakSceneChildren: peaks.sceneChildren,
      peakRegisteredIds: peaks.registered,
      hashAtCheckpoints,
      finalHash: world.computeStateHash(),
    };
  } finally {
    composed.dispose();
  }
}

/** A thrown tick must name the tick and the pressure, not just hand back a stack. */
function stepOrFailWithTick(world: SimulationWorld, tick: number): void {
  try {
    world.stepFixedTick(FIXED_DT, scriptedFrame(tick));
  } catch (error) {
    const live = world.enemies.getActiveCount();
    const corpses = world.enemies.getUnits().length - live;
    throw new Error(
      `soak tick ${tick} threw inside SimulationWorld.stepFixedTick ` +
        `(live=${live} corpses=${corpses} projectiles=${world.projectiles.getActiveCount()})`,
      { cause: error }
    );
  }
}
