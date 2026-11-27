import { beforeEach, describe, expect, it } from 'vitest';
import { AudioVoicePool, type ActiveVoice } from '@/src/audio/AudioVoicePool';
import { MusicSynthWorkerClient } from '@/src/audio/MusicSynthWorkerClient';
import { SpatialAcousticEngine } from '@/src/audio/SpatialAcousticEngine';
import { getIgnoredFailureCount, resetIgnoredFailureTracking } from '@/src/core/safeIgnore';

function voice(stop: () => void): ActiveVoice {
  return {
    id: 'voice_1',
    soundId: 'shot_rifle',
    category: 'weapon_player',
    priority: 5,
    startedAt: 0,
    seq: 1,
    stop,
  };
}

describe('audio teardown best-effort failures', () => {
  beforeEach(() => {
    resetIgnoredFailureTracking();
  });

  it('clears every pooled voice when one stop() throws', () => {
    const pool = new AudioVoicePool();
    const stopped: string[] = [];
    pool.addVoice(
      voice(() => {
        throw new Error('already stopped');
      })
    );
    pool.addVoice(voice(() => stopped.push('alive')));

    pool.clear();

    expect(stopped).toEqual(['alive']);
    expect(pool.getActiveVoiceCount()).toBe(0);
    expect(getIgnoredFailureCount('audio:voice-stop-teardown')).toBe(1);
  });

  it('does not count a clean clear()', () => {
    const pool = new AudioVoicePool();
    pool.addVoice(voice(() => undefined));

    pool.clear();

    expect(getIgnoredFailureCount('audio:voice-stop-teardown')).toBe(0);
  });

  it('still completes disposal when worker termination throws', () => {
    const client = new MusicSynthWorkerClient();
    const internals = client as unknown as { worker: { terminate: () => void } | null };
    internals.worker = {
      terminate: () => {
        throw new Error('already terminated');
      },
    };

    expect(() => client.dispose()).not.toThrow();

    expect(internals.worker).toBeNull();
    expect(getIgnoredFailureCount('music:worker-terminate')).toBe(1);
  });

  it('still clears the shared reverb bus when a disconnect throws', () => {
    const engine = new SpatialAcousticEngine();
    const internals = engine as unknown as {
      sharedConvolver: { disconnect: () => void } | null;
      sharedSpaceFilter: unknown;
      sharedWetGain: unknown;
    };
    internals.sharedConvolver = {
      disconnect: () => {
        throw new Error('already disconnected');
      },
    };

    expect(() => engine.dispose()).not.toThrow();

    expect(internals.sharedConvolver).toBeNull();
    expect(getIgnoredFailureCount('audio:spatial-disconnect')).toBe(1);
  });
});
