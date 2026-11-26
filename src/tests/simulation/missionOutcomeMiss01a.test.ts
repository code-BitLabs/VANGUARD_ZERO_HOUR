import { describe, expect, it } from 'vitest';
import { getMissionById } from '@/src/data/missions';
import { MissionAttemptContext } from '@/src/gameplay/missions/MissionCheckpoint';
import { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';

function makeDirector(): MissionDirector {
  const attempt: MissionAttemptContext = {
    missionId: 1,
    difficulty: 'normal',
    cumulativeElapsedSec: 0,
    checkpointDeathsCount: 0,
  };
  return new MissionDirector(getMissionById(1), 'normal', attempt);
}

function completeAllObjectives(dir: MissionDirector): void {
  for (let i = 0; i < 10; i++) {
    dir.onEnemyKilled(false, 120);
  }
  dir.onDestructibleTargetDestroyed(300, 'radar_relay');
  dir.onDestructibleTargetDestroyed(300, 'radar_relay');
  dir.onAirUnitKilled(350, 'helicopter');
}

describe('MISS-01a: the last objective on the tick the player goes down', () => {
  it('keeps evaluating the director while downed so a revive still wins', () => {
    const world = new SimulationWorld({ fixedDt: 1 / 60 });
    const director = makeDirector();
    world.missionDirector = director;
    world.activeMissionConfig = getMissionById(1);
    world.player.health = 0;
    world.player.armor = 0;
    world.player.alive = false;

    // The final objective completes on the same tick the player enters the bleed-out window.
    completeAllObjectives(director);

    world.stepFixedTick(1 / 60);

    // The old `if (player.alive)` guard skipped the director entirely while downed.
    expect(director.elapsedSec).toBeGreaterThan(0);
    expect(director.getOutcome()).toBeNull();
    expect(director.isMissionEnded()).toBe(false);

    // Trauma revive inside the bleed-out window: the completed objectives must still count.
    world.player.health = 55;
    world.player.armor = 25;
    world.player.alive = true;

    world.stepFixedTick(1 / 60);

    expect(director.getOutcome()).toEqual({ finished: true, victory: true });
  });
});
