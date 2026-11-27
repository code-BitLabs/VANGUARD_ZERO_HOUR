import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameLoop, type GameLoopCallbacks } from '@/src/engine/GameLoop';

const FRAME_MS = 16;

/** Captures the frames the loop schedules so `tick` can be driven deterministically. */
function stubAnimationFrames(frames: FrameRequestCallback[]): void {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback): number => {
    frames.push(callback);
    return frames.length;
  });
  vi.stubGlobal('cancelAnimationFrame', (): void => {});
}

function takeScheduledFrame(frames: FrameRequestCallback[]): FrameRequestCallback {
  const frame = frames.shift();
  if (!frame) throw new Error('expected the loop to have a frame scheduled');
  return frame;
}

function createLoop(
  frames: FrameRequestCallback[],
  errors: unknown[],
  fixedStep: () => void
): GameLoop {
  stubAnimationFrames(frames);
  const callbacks: GameLoopCallbacks = {
    sampleInput: () => {},
    fixedStep,
    updateAnimationAndVfx: () => {},
    updateAudio: () => {},
    render: () => {},
    publishUiSnapshot: () => {},
    onFrameMeasured: () => {},
    onFrameError: (error) => {
      errors.push(error);
    },
  };
  return new GameLoop(callbacks);
}

describe('GameLoop frame error handling', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('catches a throwing fixed step, reports it, and keeps the loop scheduled', () => {
    const frames: FrameRequestCallback[] = [];
    const errors: unknown[] = [];
    const failure = new Error('supply station exploded');
    let clockMs = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => clockMs);

    const loop = createLoop(frames, errors, () => {
      throw failure;
    });

    loop.start();
    expect(frames).toHaveLength(1);

    clockMs += FRAME_MS * 2;
    const firstFrame = takeScheduledFrame(frames);
    expect(() => firstFrame(clockMs)).not.toThrow();

    expect(errors).toEqual([failure]);
    // The next frame was requested before the failing work ran, and the loop was not stopped.
    expect(frames.length).toBeGreaterThan(0);
    expect(loop.isPaused()).toBe(false);

    loop.stop();
  });

  it('bounds reports for a persistent fault instead of reporting once per tick', () => {
    const frames: FrameRequestCallback[] = [];
    const errors: unknown[] = [];
    let clockMs = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => clockMs);

    const ticks = 240;
    const loop = createLoop(frames, errors, () => {
      throw new Error('every frame throws');
    });
    loop.start();

    for (let tick = 0; tick < ticks; tick++) {
      clockMs += FRAME_MS;
      takeScheduledFrame(frames)(clockMs);
    }

    // The first occurrence is never swallowed, and a 1 s report interval bounds the rest.
    const elapsedMs = ticks * FRAME_MS;
    const reportBudget = Math.floor(elapsedMs / 1000) + 1;
    expect(errors.length).toBeGreaterThan(1);
    expect(errors.length).toBeLessThanOrEqual(reportBudget);
    expect(errors.length).toBeLessThan(ticks);

    loop.stop();
  });
});
