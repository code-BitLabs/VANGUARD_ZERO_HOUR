import { describe, expect, it, vi } from 'vitest';
import { GameLoop, type GameLoopCallbacks } from '@/src/engine/GameLoop';

function makeCallbacks(overrides: Partial<GameLoopCallbacks> = {}): GameLoopCallbacks {
  return {
    sampleInput: vi.fn(),
    fixedStep: vi.fn(),
    endSubstep: vi.fn(),
    endSubsteps: vi.fn(),
    updateAnimationAndVfx: vi.fn(),
    updateAudio: vi.fn(),
    render: vi.fn(),
    publishUiSnapshot: vi.fn(),
    onFrameMeasured: vi.fn(),
    onFrameError: vi.fn(),
    ...overrides,
  };
}

/**
 * Builds a loop whose `fixedStep` can call `loop.stop()`, which requires the loop to exist before
 * the callback is implemented.
 */
function makeStoppingLoop(stopOnSubstep: number) {
  const fixedStep = vi.fn();
  const callbacks = makeCallbacks({ fixedStep });
  const loop = new GameLoop(callbacks);
  let fixedSteps = 0;
  fixedStep.mockImplementation(() => {
    fixedSteps++;
    if (fixedSteps === stopOnSubstep) loop.stop();
  });
  return { loop, callbacks, fixedStep };
}

describe('GameLoop stop during a multi-substep frame', () => {
  it('runs three substeps when nothing stops the loop', () => {
    const callbacks = makeCallbacks();
    const loop = new GameLoop(callbacks);

    loop.stepFrameForTest(3 / 60);

    expect(callbacks.fixedStep).toHaveBeenCalledTimes(3);
  });

  it('runs exactly one fixed step when stop() is issued during substep 1 of 3', () => {
    const { loop, callbacks, fixedStep } = makeStoppingLoop(1);

    loop.stepFrameForTest(3 / 60);

    expect(fixedStep).toHaveBeenCalledTimes(1);
    // The completed substep still gets its one-shot input edges consumed.
    expect(callbacks.endSubstep).toHaveBeenCalledTimes(1);
    expect(callbacks.endSubsteps).toHaveBeenCalledTimes(1);
  });

  it('does not let a stop() from a previous frame leak into the next one', () => {
    const { loop, fixedStep } = makeStoppingLoop(1);

    loop.stepFrameForTest(3 / 60);
    loop.stepFrameForTest(3 / 60);

    expect(fixedStep).toHaveBeenCalledTimes(1 + 3);
  });
});
