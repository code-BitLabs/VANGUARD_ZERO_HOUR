import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearMemoryStorageFallbackForTests,
  safeGetItem,
  safeRemoveItem,
  safeSetItem,
} from '@/src/storage/safeStorage';
import { getIgnoredFailureCount, resetIgnoredFailureTracking } from '@/src/core/safeIgnore';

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

  it('swallows a failing removeItem without throwing, and counts it', () => {
    installStorage(
      memoryStorage({
        removeItem: () => {
          throw new Error('removal denied');
        },
      })
    );

    expect(() => safeRemoveItem('vanguard:test')).not.toThrow();
    expect(getIgnoredFailureCount('storage:remove-item')).toBe(1);
  });

  it('does not count a healthy removeItem', () => {
    installStorage(memoryStorage());
    safeSetItem('vanguard:test', 'value');

    expect(() => safeRemoveItem('vanguard:test')).not.toThrow();
    expect(getIgnoredFailureCount('storage:remove-item')).toBe(0);
    expect(safeGetItem('vanguard:test')).toBeNull();
  });
});
