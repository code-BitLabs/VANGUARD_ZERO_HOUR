import { beforeEach, describe, expect, it } from 'vitest';
import { InputCommandLog } from '@/src/gameplay/simulation/InputCommandLog';
import { getIgnoredFailureCount, resetIgnoredFailureTracking } from '@/src/core/safeIgnore';

describe('InputCommandLog replay parsing', () => {
  beforeEach(() => {
    resetIgnoredFailureTracking();
  });

  it('returns an empty log for corrupt JSON and counts the discarded replay', () => {
    const log = InputCommandLog.deserializeJson('{ this is not json');

    expect(log.getFrames()).toEqual([]);
    expect(getIgnoredFailureCount('replay:log-parse')).toBe(1);
  });

  it('keeps valid frames and does not count a successful parse', () => {
    const frame = {
      tick: 0,
      forward: 1,
      right: 0,
      yawDelta: 0,
      pitchDelta: 0,
      actionsMask: 0,
    };
    const log = InputCommandLog.deserializeJson(JSON.stringify([frame]));

    expect(log.getFrames()).toEqual([frame]);
    expect(getIgnoredFailureCount('replay:log-parse')).toBe(0);
  });
});
