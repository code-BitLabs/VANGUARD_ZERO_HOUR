import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GameLoop, type GameLoopCallbacks } from '@/src/engine/GameLoop';
import { getIgnoredFailureCount, resetIgnoredFailureTracking } from '@/src/core/safeIgnore';

function noop(): void {
  // intentional
}

function callbacks(overrides: Partial<GameLoopCallbacks> = {}): GameLoopCallbacks {
  return {
    sampleInput: noop,
    fixedStep: noop,
    updateAnimationAndVfx: noop,
    updateAudio: noop,
    render: noop,
    publishUiSnapshot: noop,
    onFrameMeasured: noop,
    ...overrides,
  };
}

interface LoopInternals {
  pendingSync: WebGLSync | null;
  frameErrorCount: number;
  reportFrameError(error: unknown): void;
}

function internals(loop: GameLoop): LoopInternals {
  return loop as unknown as LoopInternals;
}

function softwareGlContext(deleteSync: (sync: WebGLSync) => void): WebGL2RenderingContext {
  return {
    fenceSync: () => ({}) as WebGLSync,
    clientWaitSync: () => 0,
    deleteSync,
  } as unknown as WebGL2RenderingContext;
}

describe('GameLoop best-effort failure handling', () => {
  beforeEach(() => {
    resetIgnoredFailureTracking();
  });

  it('releases the pending fence when deleteSync throws on a lost context', () => {
    const loop = new GameLoop(callbacks());
    loop.setSoftwareGlSyncContext(
      softwareGlContext(() => {
        throw new Error('context lost');
      })
    );
    internals(loop).pendingSync = {} as WebGLSync;

    expect(() => loop.setSoftwareGlSyncContext(null)).not.toThrow();

    expect(internals(loop).pendingSync).toBeNull();
    expect(getIgnoredFailureCount('gameloop:delete-sync')).toBe(1);
  });

  it('does not count a healthy fence release', () => {
    const loop = new GameLoop(callbacks());
    loop.setSoftwareGlSyncContext(softwareGlContext(() => undefined));
    internals(loop).pendingSync = {} as WebGLSync;

    loop.setSoftwareGlSyncContext(null);

    expect(getIgnoredFailureCount('gameloop:delete-sync')).toBe(0);
  });

  it('survives a throwing onFrameError sink instead of rethrowing into rAF', () => {
    const sink = vi.fn(() => {
      throw new Error('sink exploded');
    });
    const loop = new GameLoop(callbacks({ onFrameError: sink }));

    expect(() => internals(loop).reportFrameError(new Error('frame fault'))).not.toThrow();

    expect(sink).toHaveBeenCalledTimes(1);
    expect(internals(loop).frameErrorCount).toBe(1);
    expect(getIgnoredFailureCount('gameloop:frame-error-sink')).toBe(1);
  });

  it('does not count a healthy frame-error sink', () => {
    const sink = vi.fn();
    const loop = new GameLoop(callbacks({ onFrameError: sink }));

    internals(loop).reportFrameError(new Error('frame fault'));

    expect(sink).toHaveBeenCalledWith(expect.any(Error));
    expect(getIgnoredFailureCount('gameloop:frame-error-sink')).toBe(0);
  });
});
