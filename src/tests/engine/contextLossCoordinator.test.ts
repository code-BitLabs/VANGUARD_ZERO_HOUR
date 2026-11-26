import { describe, expect, it, vi } from 'vitest';
import { ContextLossCoordinator } from '@/src/engine/composition/ContextLossCoordinator';

function makeParticipants() {
  const calls: string[] = [];
  const loop = {
    isPaused: () => false,
    setPaused: (v: boolean) => calls.push(`setPaused:${v}`),
    start: () => calls.push('start'),
    stop: () => calls.push('stop'),
  };
  const input = { clearAllInputs: () => calls.push('clearAllInputs') };
  const audio = {
    suspend: () => calls.push('suspend'),
    resume: () => calls.push('resume'),
  };
  const ui = {
    screen: 'playing',
    setContextLost: (v: boolean) => calls.push(`contextLost:${v}`),
  };
  const markTexturesNeedUpdate = vi.fn(() => calls.push('markTextures'));
  return {
    participants: { loop, input, audio, ui, markTexturesNeedUpdate },
    calls,
    markTexturesNeedUpdate,
  };
}

describe('ContextLossCoordinator', () => {
  it('pauses the loop, clears input, suspends audio and flags the UI on loss', () => {
    const fakes = makeParticipants();
    const coordinator = new ContextLossCoordinator();
    coordinator.bind(fakes.participants as never);

    coordinator.handleLost();

    expect(fakes.calls).toEqual([
      'setPaused:true',
      'stop',
      'clearAllInputs',
      'suspend',
      'contextLost:true',
    ]);
  });

  it('restores textures, audio and the loop, and resumes play that was running before loss', () => {
    const fakes = makeParticipants();
    const coordinator = new ContextLossCoordinator();
    coordinator.bind(fakes.participants as never);

    coordinator.handleLost();
    fakes.calls.length = 0;
    coordinator.handleRestored();

    expect(fakes.markTexturesNeedUpdate).toHaveBeenCalledTimes(1);
    expect(fakes.calls).toEqual([
      'markTextures',
      'contextLost:false',
      'resume',
      'start',
      'setPaused:false',
    ]);
  });

  it('does not resume a loop that was already paused before the context loss', () => {
    const calls: string[] = [];
    const coordinator = new ContextLossCoordinator();
    coordinator.bind({
      loop: {
        isPaused: () => true,
        setPaused: (v: boolean) => calls.push(`setPaused:${v}`),
        start: () => calls.push('start'),
        stop: () => calls.push('stop'),
      },
      input: { clearAllInputs: () => calls.push('clearAllInputs') },
      audio: { suspend: () => calls.push('suspend'), resume: () => calls.push('resume') },
      ui: { screen: 'playing', setContextLost: (v: boolean) => calls.push(`contextLost:${v}`) },
      markTexturesNeedUpdate: () => calls.push('markTextures'),
    } as never);

    coordinator.handleLost();
    calls.length = 0;
    coordinator.handleRestored();

    expect(calls).not.toContain('setPaused:false');
  });

  it('stays inert when an event arrives before binding', () => {
    const coordinator = new ContextLossCoordinator();
    expect(() => coordinator.handleLost()).not.toThrow();
    expect(() => coordinator.handleRestored()).not.toThrow();
  });
});
