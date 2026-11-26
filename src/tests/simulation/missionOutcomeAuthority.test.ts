import { describe, expect, it, vi } from 'vitest';
import { getMissionById } from '@/src/data/missions';
import { MissionAttemptContext } from '@/src/gameplay/missions/MissionCheckpoint';
import { MissionDirector } from '@/src/gameplay/missions/MissionDirector';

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

describe('MissionDirector terminal outcome', () => {
  it('does not end the mission when the player is downed', () => {
    const dir = makeDirector();

    const tick = dir.update(0.1, 0, 0);

    expect(tick.finished).toBe(false);
    expect(dir.isMissionEnded()).toBe(false);
    expect(dir.getOutcome()).toBeNull();
  });

  it('latches defeat and refuses to flip it after a revive', () => {
    const dir = makeDirector();

    dir.recordDefeat();
    expect(dir.getOutcome()).toEqual({ finished: true, victory: false });

    const revived = dir.update(0.1, 55, 25);

    expect(revived).toEqual({ finished: true, victory: false });
    expect(dir.isMissionEnded()).toBe(true);
  });

  it('does not report victory when objectives finish while the player is downed', () => {
    const dir = makeDirector();
    completeAllObjectives(dir);

    expect(dir.update(0.1, 0, 0).finished).toBe(false);

    const alive = dir.update(0.1, 55, 25);
    expect(alive).toEqual({ finished: true, victory: true });
  });

  it('latches victory once and emits the terminal alert exactly once', () => {
    const dir = makeDirector();
    completeAllObjectives(dir);
    const alert = vi.spyOn(dir, 'showAlert');

    expect(dir.update(0.1, 90, 80).victory).toBe(true);
    expect(dir.update(0.1, 90, 80).victory).toBe(true);
    expect(dir.update(0.1, 90, 80).victory).toBe(true);

    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert).toHaveBeenCalledWith('MISSION COMPLETE', 5.0);
  });

  it('reset clears a latched outcome so a restart can end again', () => {
    const dir = makeDirector();
    dir.recordDefeat();

    dir.reset();

    expect(dir.isMissionEnded()).toBe(false);
    expect(dir.getOutcome()).toBeNull();
    expect(dir.update(0.1, 90, 80)).toEqual({ finished: false, victory: false });
  });
});
