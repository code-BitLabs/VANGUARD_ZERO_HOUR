import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearMemoryStorageFallbackForTests,
  safeGetItem,
  safeRemoveItem,
  safeSetItem,
} from '@/src/storage/safeStorage';
import { getIgnoredFailureCount, resetIgnoredFailureTracking } from '@/src/core/safeIgnore';
import { SaveManager } from '@/src/storage/SaveManager';

const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

function installStorage(storage: Storage): void {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: storage,
  });
}

function installThrowingStorageAccess(message: string): void {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new Error(message);
    },
  });
}

function memoryStorage(overrides: Partial<Storage> = {}): Storage {
  const backing = new Map<string, string>();
  return {
    get length() {
      return backing.size;
    },
    clear: () => backing.clear(),
    getItem: (key: string) => backing.get(key) ?? null,
    key: (index: number) => Array.from(backing.keys())[index] ?? null,
    removeItem: (key: string) => {
      backing.delete(key);
    },
    setItem: (key: string, value: string) => {
      backing.set(key, String(value));
    },
    ...overrides,
  };
}

describe('safeStorage best-effort failure handling', () => {
  beforeEach(() => {
    resetIgnoredFailureTracking();
    clearMemoryStorageFallbackForTests();
  });

  afterEach(() => {
    if (originalLocalStorage) {
      Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
    }
    clearMemoryStorageFallbackForTests();
  });

  it('routes reads and writes to memory when localStorage access throws, and counts why', () => {
    installThrowingStorageAccess('SecurityError: storage blocked');

    expect(safeSetItem('vanguard:test', 'value')).toEqual({
      ok: true,
      quotaExceeded: false,
      usedMemoryFallback: true,
    });
    expect(safeGetItem('vanguard:test')).toBe('value');
    expect(getIgnoredFailureCount('storage:resolve-local-storage')).toBeGreaterThan(0);
  });

  it('does not count anything when localStorage is healthy', () => {
    installStorage(memoryStorage());

    expect(safeSetItem('vanguard:test', 'value')).toEqual({
      ok: true,
      quotaExceeded: false,
      usedMemoryFallback: false,
    });
    expect(getIgnoredFailureCount('storage:resolve-local-storage')).toBe(0);
  });

  it('returns a failed result, does not throw, and counts a failing removeItem', () => {
    installStorage(
      memoryStorage({
        removeItem: () => {
          throw new Error('removal denied');
        },
      })
    );

    const result = safeRemoveItem('vanguard:test');

    expect(result).toEqual({ ok: false, quotaExceeded: false, usedMemoryFallback: false });
    expect(getIgnoredFailureCount('storage:remove-item')).toBe(1);
  });

  it('reports a quota-classified removal failure without throwing', () => {
    const quotaError = new Error('quota exceeded');
    quotaError.name = 'QuotaExceededError';
    installStorage(
      memoryStorage({
        removeItem: () => {
          throw quotaError;
        },
      })
    );

    expect(safeRemoveItem('vanguard:test')).toEqual({
      ok: false,
      quotaExceeded: true,
      usedMemoryFallback: false,
    });
  });

  it('reports a successful removeItem and does not count it', () => {
    installStorage(memoryStorage());
    safeSetItem('vanguard:test', 'value');

    expect(safeRemoveItem('vanguard:test')).toEqual({
      ok: true,
      quotaExceeded: false,
      usedMemoryFallback: false,
    });
    expect(getIgnoredFailureCount('storage:remove-item')).toBe(0);
    expect(safeGetItem('vanguard:test')).toBeNull();
  });

  it('succeeds against the memory mirror when no persistent storage exists', () => {
    installThrowingStorageAccess('SecurityError: storage blocked');

    const result = safeRemoveItem('vanguard:test');

    expect(result).toEqual({ ok: true, quotaExceeded: false, usedMemoryFallback: true });
    expect(getIgnoredFailureCount('storage:remove-item')).toBe(0);
  });

  it('records a wipe path that cannot remove its slots under its own scope', () => {
    installStorage(
      memoryStorage({
        removeItem: () => {
          throw new Error('removal denied');
        },
      })
    );

    // The reset still hands back a clean in-memory profile; the surviving slots are the diagnosable part.
    expect(SaveManager.resetProgression()).toMatchObject({ version: 2, xp: 0 });
    expect(getIgnoredFailureCount('storage:reset-progression')).toBe(1);
    expect(getIgnoredFailureCount('storage:remove-item')).toBe(3);
  });

  it('does not count a wipe path whose removals succeed', () => {
    installStorage(memoryStorage());

    SaveManager.resetProgression();

    expect(getIgnoredFailureCount('storage:reset-progression')).toBe(0);
  });
});
