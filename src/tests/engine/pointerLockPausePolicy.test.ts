import { describe, expect, it } from 'vitest';
import { PointerLockPausePolicy } from '@/src/engine/input/PointerLockPausePolicy';

function makePolicy(overrides: Record<string, unknown> = {}) {
  const calls: string[] = [];
  let now = 1000;
  const ui = {
    pointerLocked: false,
    screen: 'playing',
    tacticalOverviewOpen: false,
    combatDebugOpen: false,
    setPointerLocked: (v: boolean) => {
      ui.pointerLocked = v;
      calls.push(`pointerLocked:${v}`);
    },
  };
  const policy = new PointerLockPausePolicy({
    ui,
    pause: () => calls.push('pause'),
    resume: () => calls.push('resume'),
    now: () => now,
    ...overrides,
  });
  return {
    policy,
    ui,
    calls,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('PointerLockPausePolicy', () => {
  it('tracks pointer lock without pausing when it is acquired', () => {
    const f = makePolicy();
    f.policy.onLockChange(true);
    expect(f.ui.pointerLocked).toBe(true);
    expect(f.calls).toEqual(['pointerLocked:true']);
  });

  it('pauses on an unexpected unlock during active play', () => {
    const f = makePolicy();
    f.policy.onLockChange(true);
    f.calls.length = 0;
    f.policy.onLockChange(false);
    expect(f.calls).toEqual(['pointerLocked:false', 'pause']);
  });

  it('does not pause when the unlock was explicitly suppressed', () => {
    const f = makePolicy();
    f.policy.onLockChange(true);
    f.calls.length = 0;
    f.policy.setSuppressNextAutoPause(true);
    f.policy.onLockChange(false);
    expect(f.calls).toEqual(['pointerLocked:false']);
  });

  it('does not pause on unlock outside active play or without a prior lock', () => {
    const idleUi = {
      pointerLocked: false,
      screen: 'title',
      tacticalOverviewOpen: false,
      combatDebugOpen: false,
      setPointerLocked: () => {},
    };
    const idle = makePolicy({ ui: idleUi });
    idle.policy.onLockChange(false);
    expect(idle.calls).not.toContain('pause');

    const neverLocked = makePolicy();
    neverLocked.policy.onLockChange(false);
    expect(neverLocked.calls).not.toContain('pause');
  });

  it('ignores a toggle request in the same event cycle as an unlock pause', () => {
    const f = makePolicy();
    f.policy.onLockChange(true);
    f.policy.onLockChange(false);
    f.calls.length = 0;
    f.advance(120);
    f.policy.onToggleRequest();
    expect(f.calls).toEqual([]);
  });

  it('toggles pause and resume once the debounce window has elapsed', () => {
    const f = makePolicy();
    f.policy.onLockChange(true);
    f.policy.onLockChange(false);
    f.calls.length = 0;
    f.advance(250);
    f.policy.onToggleRequest();
    expect(f.calls).toEqual(['pause']);

    f.ui.screen = 'paused';
    f.calls.length = 0;
    f.policy.onToggleRequest();
    expect(f.calls).toEqual(['resume']);
  });

  it('only allows player control while playing without overlays', () => {
    const f = makePolicy();
    expect(f.policy.canControlPlayer()).toBe(true);

    f.ui.tacticalOverviewOpen = true;
    expect(f.policy.canControlPlayer()).toBe(false);

    f.ui.tacticalOverviewOpen = false;
    f.ui.screen = 'paused';
    expect(f.policy.canControlPlayer()).toBe(false);
  });
});
