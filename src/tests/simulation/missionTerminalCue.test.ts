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

describe('terminal mission cue ownership', () => {
  it('queues the terminal alert once on the victory tick', () => {
    const world = new SimulationWorld({ fixedDt: 1 / 60 });
    const director = makeDirector();
    world.missionDirector = director;
    world.activeMissionConfig = getMissionById(1);
    completeAllObjectives(director);

    world.stepFixedTick(1 / 60);

    expect(director.getOutcome()).toEqual({ finished: true, victory: true });
    const alerts: string[] = [];
    world.cueBuffer.drainUi((cue) => {
      if (cue.kind === 'alert' && cue.text) alerts.push(cue.text);
    });
    expect(alerts.filter((text) => text === 'MISSION COMPLETE')).toHaveLength(1);
  });
});
