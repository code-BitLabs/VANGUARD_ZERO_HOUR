import { beforeEach, describe, expect, it } from 'vitest';
import { ResourceManager } from '@/src/core/ResourceManager';
import { getIgnoredFailureCount, resetIgnoredFailureTracking } from '@/src/core/safeIgnore';

/**
 * The ResourceManager catches exist so one bad disposal cannot abort a whole unload. These tests pin that
 * contract: teardown still completes, and the failure is now countable instead of invisible.
 */
describe('ResourceManager best-effort disposal', () => {
  beforeEach(() => {
    resetIgnoredFailureTracking();
  });

  it('disconnects an audio node when stop() and disconnect() both fail', () => {
    const rm = new ResourceManager();
    const node = {
      disconnect: () => {
        throw new Error('already disconnected');
      },
    } as unknown as AudioNode;
    const stoppable = {
      stop: () => {
        throw new Error('already stopped');
      },
    };

    rm.registerAudioNode(node, 'mission:audio', stoppable);

    expect(rm.unloadScope('mission:audio')).toBe(1);
    expect(getIgnoredFailureCount('audio:voice-stop')).toBe(1);
    expect(getIgnoredFailureCount('audio:node-disconnect')).toBe(1);
    expect(rm.getSnapshot().missionCount).toBe(0);
  });

  it('keeps the hostile audio node out of the counters on a clean teardown', () => {
    const rm = new ResourceManager();
    rm.registerAudioNode({ disconnect: () => undefined } as unknown as AudioNode, 'mission:audio');

    expect(rm.unloadScope('mission:audio')).toBe(1);
    expect(getIgnoredFailureCount('audio:voice-stop')).toBe(0);
    expect(getIgnoredFailureCount('audio:node-disconnect')).toBe(0);
  });

  it('continues unloading remaining entries when one dispose function throws', () => {
    const rm = new ResourceManager();
    const disposed: string[] = [];
    rm.register(
      'other',
      'mission:leak',
      () => {
        throw new Error('destroyer exploded');
      },
      'broken'
    );
    rm.register('other', 'mission:leak', () => disposed.push('healthy'), 'healthy');

    expect(rm.unloadScope('mission:leak')).toBe(2);
    // Reverse insertion order: the healthy entry is disposed first, then the broken one is counted.
    expect(disposed).toEqual(['healthy']);
    expect(getIgnoredFailureCount('resources:dispose-entry')).toBe(1);
    // Both entries are untracked and accounted for even though one failed.
    expect(rm.getSnapshot().missionCount).toBe(0);
    expect(rm.getSnapshot().totalDisposed).toBe(2);
  });
});
