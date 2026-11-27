import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import {
  getIgnoredFailureCount,
  ignoreSafely,
  listIgnoredScopes,
  resetIgnoredFailureTracking,
} from '@/src/core/safeIgnore';

/** An object whose every coercion trap throws, standing in for a hostile host object. */
function hostThrowingOnCoercion(): object {
  return {
    toString(): string {
      throw new Error('toString exploded');
    },
    valueOf(): number {
      throw new Error('valueOf exploded');
    },
    [Symbol.toPrimitive](): string {
      throw new Error('toPrimitive exploded');
    },
  };
}

describe('ignoreSafely', () => {
  beforeEach(() => {
    resetIgnoredFailureTracking();
    (globalThis as { __VANGUARD_DEBUG__?: unknown }).__VANGUARD_DEBUG__ = true;
  });

  afterEach(() => {
    delete (globalThis as { __VANGUARD_DEBUG__?: unknown }).__VANGUARD_DEBUG__;
    resetIgnoredFailureTracking();
    vi.restoreAllMocks();
  });

  it('never throws, even for hostile inputs and a broken console', () => {
    const warn = vi.spyOn(console, 'warn');

    expect(() => ignoreSafely('test:ordinary', new Error('boom'))).not.toThrow();
    expect(() => ignoreSafely('test:hostile-error', hostThrowingOnCoercion())).not.toThrow();
    expect(() =>
      ignoreSafely(undefined as unknown as string, undefined)
    ).not.toThrow();
    expect(() =>
      ignoreSafely({ toString: () => { throw new Error('scope exploded'); } } as unknown as string, null)
    ).not.toThrow();

    warn.mockImplementation(() => {
      throw new Error('console exploded');
    });
    expect(() => ignoreSafely('test:broken-console', new Error('boom'))).not.toThrow();
  });

  it('counts every call but logs at most once per scope', () => {
    const warn = vi.spyOn(console, 'warn');

    ignoreSafely('test:audio-disconnect', new Error('first'));
    ignoreSafely('test:audio-disconnect', new Error('second'));
    ignoreSafely('test:audio-disconnect', new Error('third'));
    ignoreSafely('test:fullscreen-exit', new Error('other scope'));

    expect(getIgnoredFailureCount('test:audio-disconnect')).toBe(3);
    expect(getIgnoredFailureCount('test:fullscreen-exit')).toBe(1);
    expect(getIgnoredFailureCount('test:never-used')).toBe(0);
    expect(listIgnoredScopes()).toEqual(['test:audio-disconnect', 'test:fullscreen-exit']);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0]?.[0])).toContain('test:audio-disconnect');
  });

  it('stays silent when debug logging is off', () => {
    delete (globalThis as { __VANGUARD_DEBUG__?: unknown }).__VANGUARD_DEBUG__;
    const warn = vi.spyOn(console, 'warn');

    // Outside a debug build nothing is printed, but the counter still records the failure.
    const originalDev = import.meta.env.DEV;
    import.meta.env.DEV = false;
    try {
      ignoreSafely('test:prod-silent', new Error('boom'));
    } finally {
      import.meta.env.DEV = originalDev;
    }

    expect(getIgnoredFailureCount('test:prod-silent')).toBe(1);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('ignoreSafely at a real call site', () => {
  const globalWithAudio = globalThis as { AudioContext?: unknown };
  let originalAudioContext: unknown;

  beforeEach(() => {
    resetIgnoredFailureTracking();
    originalAudioContext = globalWithAudio.AudioContext;
  });

  afterEach(() => {
    if (originalAudioContext === undefined) {
      delete globalWithAudio.AudioContext;
    } else {
      globalWithAudio.AudioContext = originalAudioContext;
    }
    resetIgnoredFailureTracking();
  });

  /** A context that constructs but cannot build a graph, mimicking a blocked/headless audio stack. */
  class UnbuildableAudioContext {
    public readonly state = 'running';
    public readonly currentTime = 0;
    public readonly destination = {};
    public createGain(): never {
      throw new Error('audio graph unavailable');
    }
    public close(): Promise<void> {
      return Promise.resolve();
    }
    public suspend(): Promise<void> {
      return Promise.resolve();
    }
    public resume(): Promise<void> {
      return Promise.resolve();
    }
  }

  it('keeps AudioManager usable and records the scope when unlock cannot build a graph', () => {
    globalWithAudio.AudioContext = UnbuildableAudioContext;
    const audio = new AudioManager(new ResourceManager(), {});

    expect(() => audio.unlock()).not.toThrow();
    expect(getIgnoredFailureCount('audio:unlock')).toBe(1);

    // The failure is non-fatal: the manager still accepts settings, ticks and tears down.
    expect(() => audio.applySettings({ muted: true })).not.toThrow();
    expect(() => audio.tick(0.016)).not.toThrow();
    expect(() => audio.dispose()).not.toThrow();
  });
});
