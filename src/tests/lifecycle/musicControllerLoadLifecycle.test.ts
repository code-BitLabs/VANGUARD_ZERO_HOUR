import { afterEach, describe, expect, it, vi } from 'vitest';
import { MUSIC_TRACK_CATALOG } from '@/src/audio/MusicCatalog';
import { MusicPlayerController, MusicTrackLoader } from '@/src/audio/MusicPlayerController';

function createFakeAudioBuffer(durationSec = 4): AudioBuffer {
  return { duration: durationSec } as AudioBuffer;
}

function createFakeGainNode(): GainNode {
  return {
    gain: {
      value: 1,
      setValueAtTime: () => undefined,
      linearRampToValueAtTime: () => undefined,
      setTargetAtTime: () => undefined,
    },
    connect: () => undefined,
    disconnect: () => undefined,
  } as unknown as GainNode;
}

function createFakeAudioContext(): AudioContext {
  const ctx = {
    currentTime: 0,
    sampleRate: 22050,
    state: 'running' as AudioContextState,
    destination: {},
    createGain: () => createFakeGainNode(),
    createBuffer: (_channels: number, length: number, sampleRate: number) =>
      createFakeAudioBuffer(length / sampleRate),
    createBufferSource: () =>
      ({
        buffer: null,
        loop: false,
        onended: null,
        connect: () => undefined,
        disconnect: () => undefined,
        start: () => undefined,
        stop: () => undefined,
      }) as unknown as AudioBufferSourceNode,
    resume: async () => undefined,
    suspend: async () => undefined,
  };
  return ctx as unknown as AudioContext;
}

interface ControlledLoader {
  loader: MusicTrackLoader;
  resolve: (trackId: string, buffer: AudioBuffer) => void;
  pendingTrackIds: () => string[];
}

function createControlledLoader(): ControlledLoader {
  const resolvers = new Map<string, (buffer: AudioBuffer) => void>();
  return {
    loader: {
      loadTrack: (track) =>
        new Promise<AudioBuffer>((resolve) => {
          resolvers.set(track.id, resolve);
        }),
    },
    resolve: (trackId, buffer) => {
      const resolve = resolvers.get(trackId);
      if (!resolve) throw new Error(`no pending load for ${trackId}`);
      resolvers.delete(trackId);
      resolve(buffer);
    },
    pendingTrackIds: () => Array.from(resolvers.keys()),
  };
}

describe('MusicPlayerController load lifecycle', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('aborts a pending load on dispose, clears isLoading, and ignores the late buffer', async () => {
    const controlled = createControlledLoader();
    const ctrl = new MusicPlayerController({ customLoader: controlled.loader });
    ctrl.attachAudioContext(createFakeAudioContext(), createFakeGainNode());

    const playPromise = ctrl.play({ fromUser: true });
    expect(ctrl.getSnapshot().isLoading).toBe(true);
    expect(controlled.pendingTrackIds()).toEqual([MUSIC_TRACK_CATALOG[0].id]);

    ctrl.dispose();
    await expect(playPromise).resolves.toBe(false);

    expect(ctrl.getSnapshot().isLoading).toBe(false);
    expect(ctrl.getSnapshot().lastError).toBeNull();

    controlled.resolve(MUSIC_TRACK_CATALOG[0].id, createFakeAudioBuffer());
    await Promise.resolve();
    await Promise.resolve();
    expect(ctrl.getSnapshot().isLoading).toBe(false);
    expect(ctrl.getSnapshot().isPlaying).toBe(false);
  });

  it('keeps isLoading true while a superseded load is still in flight', async () => {
    const controlled = createControlledLoader();
    const ctrl = new MusicPlayerController({ customLoader: controlled.loader });
    ctrl.attachAudioContext(createFakeAudioContext(), createFakeGainNode());

    const firstPlay = ctrl.play({ fromUser: true });
    const secondPlay = ctrl.next(true);
    expect(ctrl.getSnapshot().isLoading).toBe(true);

    const firstTrackId = MUSIC_TRACK_CATALOG[0].id;
    const secondTrackId = MUSIC_TRACK_CATALOG[1].id;
    controlled.resolve(firstTrackId, createFakeAudioBuffer());
    await expect(firstPlay).resolves.toBe(false);
    expect(ctrl.getSnapshot().isLoading).toBe(true);

    controlled.resolve(secondTrackId, createFakeAudioBuffer());
    await expect(secondPlay).resolves.toBe(true);
    expect(ctrl.getSnapshot().isLoading).toBe(false);
    expect(ctrl.getSnapshot().activeSourceCount).toBe(1);

    ctrl.dispose();
  });

  it('times out a hanging load instead of leaving isLoading stuck forever', async () => {
    vi.useFakeTimers();
    const controlled = createControlledLoader();
    const ctrl = new MusicPlayerController({
      tracks: [MUSIC_TRACK_CATALOG[0]],
      customLoader: controlled.loader,
    });
    ctrl.attachAudioContext(createFakeAudioContext(), createFakeGainNode());

    const playPromise = ctrl.play({ fromUser: true });
    expect(ctrl.getSnapshot().isLoading).toBe(true);

    await vi.advanceTimersByTimeAsync(12_000);
    await expect(playPromise).resolves.toBe(false);

    const snapshot = ctrl.getSnapshot();
    expect(snapshot.isLoading).toBe(false);
    expect(snapshot.lastError).not.toBeNull();
    expect(snapshot.isPlaying).toBe(false);

    ctrl.dispose();
  });

  it('clears isLoading after a failing load and reports the error', async () => {
    const failingLoader: MusicTrackLoader = {
      loadTrack: async () => {
        throw new Error('decode failed');
      },
    };
    const ctrl = new MusicPlayerController({
      tracks: [MUSIC_TRACK_CATALOG[0]],
      customLoader: failingLoader,
    });
    ctrl.attachAudioContext(createFakeAudioContext(), createFakeGainNode());

    await expect(ctrl.play({ fromUser: true })).resolves.toBe(false);

    const snapshot = ctrl.getSnapshot();
    expect(snapshot.isLoading).toBe(false);
    expect(snapshot.lastError).not.toBeNull();
    expect(snapshot.errorTrackIds).toContain(MUSIC_TRACK_CATALOG[0].id);

    ctrl.dispose();
  });
});
